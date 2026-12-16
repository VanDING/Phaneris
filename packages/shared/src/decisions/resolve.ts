/**
 * Decision layer — resolve a ready-to-use client from settings + credentials.
 *
 * Gate order (all must pass, otherwise `{ ok: false }`):
 *   1. `DecisionLayerSettings.enabled` — the Settings > Decision model switch is the only master gate
 *   2. the requested feature toggle (optional)
 *   3. a key: from an LLM connection (`connectionSlug`) or `decision_api_key::{provider}`
 *   4. a valid endpoint (custom provider needs a base URL)
 *
 * Callers on hot paths use `getDecisionClient()` and treat `null` as "behave as
 * before" (invariant 2). Callers that explain themselves (Settings → Test) use
 * `resolveDecisionClient()` and read the failure.
 */

import { getCredentialManager } from '../credentials/index.ts';
import { RETIRED_DECISION_FEATURES } from './settings.ts';
import { getLlmConnection } from '../config/connections.ts';
import { loadStoredConfig } from '../config/repository.ts';
import { type StoredConfig } from '../config/persisted-types.ts';
import { SystemOneClient } from './client.ts';
import { resolveDecisionAccounting } from './accounting.ts';
import { DECISION_PROVIDER_PRESETS, decisionProviderForConnection } from './providers.ts';
import {
  normalizeDecisionLayerSettings,
  resolveDecisionEndpoint,
  type DecisionLayerFeature,
  type DecisionLayerSettings,
  type DecisionLayerStoredSettings,
  type ResolvedDecisionEndpoint,
} from './settings.ts';
import { isDecisionError, type DecisionFailure, type DecisionProviderId } from './types.ts';

/**
 * The narrow slice of the credential vault the decision layer is allowed to
 * touch. `credentials/manager.ts` implements it (`getDecisionApiKey` +
 * `getLlmApiKey`); depending on this shape instead of the concrete
 * `CredentialManager` class keeps this module unit-testable and stops decision
 * code from reaching any other secret.
 */
export interface DecisionCredentialSource {
  /** Key stored for a decision provider (`decision_api_key::{provider}`). */
  getDecisionApiKey(provider: DecisionProviderId): Promise<string | null>;
  /** Key of an existing LLM connection, reused when settings set `connectionSlug`. */
  getLlmApiKey(connectionSlug: string): Promise<string | null>;
  getLlmOAuth?: Pick<ReturnType<typeof getCredentialManager>, 'getLlmOAuth'>['getLlmOAuth'];
}

/**
 * The process-wide vault, seen through the slice above.
 *
 * `credentials/manager.ts` gains `getDecisionApiKey` in the batch that first
 * stores a decision key (`setDecisionApiKey`); the upstream anchors are
 * `manager.ts:167` (`getLlmApiKey`) and the `decision_api_key` credential type.
 * Until that method exists a stored decision key cannot be read and the layer
 * fails closed — no key means `unconfigured`, which is invariant 2 by another
 * route — so the cast below documents the contract instead of widening the
 * interface to `any`.
 */
export function getDecisionCredentialSource(): DecisionCredentialSource {
  return getCredentialManager() as unknown as DecisionCredentialSource;
}

/** `config.json` → `decisionLayer`. The field lands with the settings-storage batch. */
type StoredConfigWithDecisionLayer = StoredConfig & { decisionLayer?: DecisionLayerStoredSettings };

/**
 * Read the stored decision-layer settings.
 *
 * `config/storage.ts` owns `config.json`; this is the decision layer's read path
 * onto it. It goes through the canonical `loadStoredConfig()` loader and the
 * same normalizer as `config/storage.ts:getDecisionLayerSettings()` (the
 * RPC-facing accessor), so both callers see identical settings without this
 * module importing a decisions-specific accessor.
 */
export function readDecisionLayerSettings(): DecisionLayerSettings {
  const config = loadStoredConfig() as unknown as StoredConfigWithDecisionLayer | null;
  return normalizeDecisionLayerSettings(config?.decisionLayer);
}

export interface ResolvedDecisionClient {
  /** An explicitly configured budget is a hard cap, including on cold calls. */
  deadlineIsExplicit?: boolean;
  client: SystemOneClient;
  settings: DecisionLayerSettings;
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
  settings?: DecisionLayerSettings;
  credentialManager?: DecisionCredentialSource;
  /** Also require this feature toggle to be on. */
  feature?: DecisionLayerFeature;
  /** Skip the enabled + feature gates (Settings → Test must work before enabling). */
  skipGates?: boolean;
  /** Use this key instead of looking one up (unsaved key typed into Settings). */
  apiKeyOverride?: string;
  fetch?: typeof globalThis.fetch;
}

/** Master switch on. Sync; no key check. */
export function isDecisionLayerActive(settings: DecisionLayerSettings = readDecisionLayerSettings()): boolean {
  return settings.enabled;
}

/** Master switch on AND the feature toggle on. Sync; no key check. */
export function isDecisionFeatureActive(feature: DecisionLayerFeature, settings: DecisionLayerSettings = readDecisionLayerSettings()): boolean {
  return !RETIRED_DECISION_FEATURES.includes(feature) && isDecisionLayerActive(settings) && settings.features[feature];
}

function fail(failure: DecisionFailure): DecisionClientResolution {
  return { ok: false, failure };
}

export async function resolveDecisionClient(options: ResolveDecisionClientOptions = {}): Promise<DecisionClientResolution> {
  const stored = options.settings ? undefined : loadStoredConfig()?.decisionLayer;
  const settings = options.settings ?? normalizeDecisionLayerSettings(stored);
  const deadlineIsExplicit = !!options.settings || stored?.deadlineMs !== undefined;

  if (!options.skipGates) {
    if (!settings.enabled) {
      return fail({ kind: 'disabled', message: 'The decision model is disabled in Settings > Decision model' });
    }
    if (options.feature && !settings.features[options.feature]) {
      return fail({ kind: 'disabled', message: `The decision model feature '${options.feature}' is disabled in Settings > Decision model` });
    }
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
        message: `Decision model: no API key stored for ${DECISION_PROVIDER_PRESETS[provider].label}. Add one in Settings > Decision model`,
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
    accounting: resolveDecisionAccounting({ sessionId: options.sessionId, feature: options.feature, provider, model: endpoint.model }),
    baseUrl: endpoint.baseUrl,
    apiKey,
    model: endpoint.model,
    defaultDeadlineMs: settings.deadlineMs,
    extraHeaders: endpoint.extraHeaders,
    // Some servers enforce a smaller state cap than the client default (laya-serve: 50k chars).
    maxStateBytes: endpoint.preset.maxStateBytes,
    fetch: options.fetch,
  });

  return { ok: true, value: { client, settings, provider, endpoint, keySource, deadlineIsExplicit } };
}

/** Fail-closed convenience: `null` whenever the layer cannot be used. */
export async function getDecisionClient(options: ResolveDecisionClientOptions = {}): Promise<ResolvedDecisionClient | null> {
  try {
    const resolution = await resolveDecisionClient(options);
    return resolution.ok ? resolution.value : null;
  } catch {
    return null;
  }
}
