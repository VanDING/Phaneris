/** Resolve the configured classifier for decide or an explicit connection test. */

import { getCredentialManager } from '../credentials/index.ts';
import { getLlmConnection } from '../config/connections.ts';
import { loadStoredConfig } from '../config/repository.ts';
import { SystemOneClient } from './client.ts';
import { resolveDecisionAccounting } from './accounting.ts';
import { DECISION_PROVIDER_PRESETS, decisionProviderForConnection } from './providers.ts';
import {
  normalizeDecideModelSettings,
  resolveDecisionEndpoint,
  type DecideModelSettings,
  type ResolvedDecisionEndpoint,
} from './settings.ts';
import { isDecisionError, type DecisionFailure, type DecisionProviderId } from './types.ts';

/** Credential access needed by the decide tool and its connection test. */
export interface DecisionCredentialSource {
  /** Key stored for a decision provider (`decision_api_key::{provider}`). */
  getDecisionApiKey(provider: DecisionProviderId): Promise<string | null>;
  /** Key of an existing LLM connection, reused when settings set `connectionSlug`. */
  getLlmApiKey(connectionSlug: string): Promise<string | null>;
  getLlmOAuth?: Pick<ReturnType<typeof getCredentialManager>, 'getLlmOAuth'>['getLlmOAuth'];
}

export function getDecisionCredentialSource(): DecisionCredentialSource {
  return getCredentialManager();
}

export function readDecideModelSettings(): DecideModelSettings {
  const config = loadStoredConfig();
  return normalizeDecideModelSettings(config?.decideModel ?? config?.decisionLayer);
}

export interface ResolvedDecisionClient {
  client: SystemOneClient;
  settings: DecideModelSettings;
  provider: DecisionProviderId;
  endpoint: ResolvedDecisionEndpoint;
  /** Where the key came from. `none` only for providers that do not require one. */
  keySource: 'connection' | 'provider' | 'none';
}

export type DecisionClientResolution =
  | { ok: true; value: ResolvedDecisionClient }
  | { ok: false; failure: DecisionFailure };

export interface ResolveDecisionClientOptions {
  sessionId?: string;
  /** Defaults to the stored settings. */
  settings?: DecideModelSettings;
  credentialManager?: DecisionCredentialSource;
  /** Use this key instead of looking one up (unsaved key typed into Settings). */
  apiKeyOverride?: string;
  fetch?: typeof globalThis.fetch;
}

export function isDecideToolEnabled(): boolean {
  return readDecideModelSettings().enabled;
}

function fail(failure: DecisionFailure): DecisionClientResolution {
  return { ok: false, failure };
}

export async function resolveDecisionClient(options: ResolveDecisionClientOptions = {}): Promise<DecisionClientResolution> {
  const settings = options.settings ?? readDecideModelSettings();
  if (!settings.enabled) {
    return fail({ kind: 'disabled', message: 'Enable decide in Settings > Models to use this tool.' });
  }

  const credentialManager = options.credentialManager ?? getDecisionCredentialSource();
  let provider: DecisionProviderId = settings.provider;
  let apiKey: string | undefined;
  let accountBaseUrl: string | undefined;
  let accountModels: string[] | undefined;
  let keySource: ResolvedDecisionClient['keySource'] = 'none';

  if (options.apiKeyOverride?.trim()) {
    apiKey = options.apiKeyOverride.trim();
    keySource = 'provider';
  } else if (settings.connectionSlug) {
    const connection = getLlmConnection(settings.connectionSlug);
    if (!connection) {
      return fail({ kind: 'unconfigured', message: `Decision model: LLM connection '${settings.connectionSlug}' no longer exists` });
    }
    const derived = decisionProviderForConnection(connection.piAuthProvider);
    if (!derived || connection.authType !== (derived === 'github-copilot' ? 'oauth' : 'api_key')) {
      return fail({ kind: 'unconfigured', message: `Decision model: connection '${connection.name}' cannot supply credentials for a decision provider` });
    }
    provider = derived;
    if (provider === 'github-copilot') {
      const token = (await credentialManager.getLlmOAuth?.(connection.slug))?.refreshToken;
      if (!token) return fail({ kind: 'unconfigured', message: 'Reconnect this GitHub Copilot account to discover classifiers.' });
      try {
        const { copilotClassifiers } = await import('../auth/copilot-account.ts');
        const { models, auth } = await copilotClassifiers(connection.slug, token);
        accountModels = models.map(model => model.id);
        if (!accountModels.length || (settings.model && !accountModels.includes(settings.model))) {
          return fail({ kind: 'unconfigured', message: 'The Copilot account has no matching enabled classifier.' });
        }
        apiKey = auth.apiKey;
        accountBaseUrl = auth.baseUrl;
      } catch {
        return fail({ kind: 'unavailable', message: 'Could not load the classifier catalog for this Copilot account.' });
      }
    } else {
      apiKey = (await credentialManager.getLlmApiKey(connection.slug)) ?? undefined;
      if (!apiKey) return fail({ kind: 'unconfigured', message: `Decision model: connection '${connection.name}' has no API key stored` });
      if (provider === 'cloudflare-workers-ai') accountBaseUrl = connection.baseUrl;
    }
    keySource = 'connection';
  } else {
    const key = await credentialManager.getDecisionApiKey(provider);
    if (key) {
      apiKey = key;
      keySource = 'provider';
    } else if (DECISION_PROVIDER_PRESETS[provider].requiresKey) {
      return fail({
        kind: 'unconfigured',
        message: `Decision model: no API key stored for ${DECISION_PROVIDER_PRESETS[provider].label}. Add one in Settings > Models`,
      });
    }
  }

  let endpoint: ResolvedDecisionEndpoint;
  try {
    if (provider === 'github-copilot' && !accountModels) {
      return fail({ kind: 'unconfigured', message: 'Select an authenticated GitHub Copilot connection.' });
    }
    if (provider === 'cloudflare-workers-ai') {
      const configured = settings.baseUrl ?? accountBaseUrl;
      const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
      accountBaseUrl = configured && /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[a-f0-9]{32}\/ai\/?$/i.test(configured) ? configured :
        accountId && /^[a-f0-9]{32}$/i.test(accountId) ? DECISION_PROVIDER_PRESETS[provider].baseUrl.replace('{CLOUDFLARE_ACCOUNT_ID}', accountId) : undefined;
      if (!accountBaseUrl) return fail({ kind: 'unconfigured', message: 'Enter the Workers AI account endpoint or set CLOUDFLARE_ACCOUNT_ID.' });
    }
    endpoint = resolveDecisionEndpoint({ ...settings, baseUrl: accountBaseUrl ?? settings.baseUrl, model: settings.model ?? accountModels?.[0] }, provider);
  } catch (error) {
    if (isDecisionError(error)) return fail(error.toFailure());
    throw error;
  }

  const client = new SystemOneClient({
    provider, allowedModels: accountModels,
    accounting: resolveDecisionAccounting({ sessionId: options.sessionId, provider, model: endpoint.model }),
    baseUrl: endpoint.baseUrl,
    apiKey,
    model: endpoint.model,
    extraHeaders: endpoint.extraHeaders,
    // Some servers enforce a smaller state cap than the client default (laya-serve: 50k chars).
    maxStateBytes: endpoint.preset.maxStateBytes,
    fetch: options.fetch,
  });

  return { ok: true, value: { client, settings, provider, endpoint, keySource } };
}
