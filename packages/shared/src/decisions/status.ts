/**
 * Decision model — status + connectivity test for the Settings UI (and RPC).
 */

import { getLlmConnections } from '../config/connections.ts';
import { DECISION_PROVIDER_IDS, toDecisionFailure, type DecisionFailure, type DecisionProviderId, type DecisionRequest } from './types.ts';
import { DECISION_PROVIDER_PRESETS, decisionProviderForConnection, isPiDecisionProvider } from './providers.ts';
import { getDecisionCredentialSource, readDecideModelSettings, resolveDecisionClient, type DecisionCredentialSource } from './resolve.ts';
import { mergeDecideModelSettings, normalizeDecideModelSettings, type DecideModelSettings, type DecideModelSettingsPatch } from './settings.ts';

export interface DecisionProviderPresetSummary {
  id: DecisionProviderId;
  label: string;
  baseUrl: string;
  defaultModel: string;
  /** Catalog for the selected provider's model picker. */
  models?: Array<{ id: string; name: string }>;
  keyPlaceholder: string;
  dashboardUrl?: string;
  docsUrl?: string;
  requiresKey: boolean;
  /** Runs on the user's machine; the Settings card shows a server probe instead of a key hint. */
  local?: boolean;
  installHint?: string;
}

export interface DecisionReusableConnection {
  slug: string;
  name: string;
  provider: DecisionProviderId;
}

export interface DecideModelStatus {
  settings: DecideModelSettings;
  /** Providers with a stored `decision_api_key`. */
  providersWithKey: DecisionProviderId[];
  /** LLM connections whose provider and credentials match a decision preset. */
  reusableConnections: DecisionReusableConnection[];
  presets: DecisionProviderPresetSummary[];
}

export async function getDecideModelStatus(credentialManager: DecisionCredentialSource = getDecisionCredentialSource()): Promise<DecideModelStatus> {
  const providersWithKey: DecisionProviderId[] = [];
  for (const provider of DECISION_PROVIDER_IDS) {
    if (await credentialManager.getDecisionApiKey(provider)) providersWithKey.push(provider);
  }

  const reusableConnections: DecisionReusableConnection[] = [];
  for (const connection of getLlmConnections()) {
    const provider = decisionProviderForConnection(connection.piAuthProvider);
    if (!provider) continue;
    const available = provider === 'github-copilot' ? connection.authType === 'oauth' && (await credentialManager.getLlmOAuth?.(connection.slug))?.refreshToken
      : connection.authType === 'api_key' && await credentialManager.getLlmApiKey(connection.slug);
    if (available) reusableConnections.push({ slug: connection.slug, name: connection.name, provider });
  }

  const settings = readDecideModelSettings();
  let models = isPiDecisionProvider(settings.provider) && settings.provider !== 'github-copilot'
    ? (await import('./pi-classifier.ts')).getPiClassifierModels(settings.provider).map(({ id, name }) => ({ id, name }))
    : undefined;
  if (settings.provider === 'github-copilot') {
    const slug = reusableConnections.find(connection => connection.slug === settings.connectionSlug && connection.provider === 'github-copilot')?.slug;
    const token = slug && (await credentialManager.getLlmOAuth?.(slug))?.refreshToken;
    models = slug && token ? await (await import('../auth/copilot-account.ts')).copilotClassifiers(slug, token)
      .then(account => account.models.map(({ id, name }) => ({ id, name })), () => []) : [];
  }
  return {
    settings,
    providersWithKey,
    reusableConnections,
    presets: DECISION_PROVIDER_IDS.map(id => {
      const preset = DECISION_PROVIDER_PRESETS[id];
      const summary: DecisionProviderPresetSummary = {
        id,
        label: preset.label,
        baseUrl: preset.baseUrl,
        defaultModel: preset.defaultModel,
        keyPlaceholder: preset.keyPlaceholder,
        requiresKey: preset.requiresKey,
      };
      if (preset.dashboardUrl) summary.dashboardUrl = preset.dashboardUrl;
      if (models && id === settings.provider) summary.models = models;
      if (preset.docsUrl) summary.docsUrl = preset.docsUrl;
      if (preset.local) summary.local = true;
      if (preset.installHint) summary.installHint = preset.installHint;
      return summary;
    }),
  };
}

export type DecisionTestResult =
  | { ok: true; provider: DecisionProviderId; endpoint: string; model: string; latencyMs: number; noul: number }
  | { ok: false; provider?: DecisionProviderId; endpoint?: string; failure: DecisionFailure };

export interface DecisionTestOptions {
  /** Unsaved edits from the Settings form, applied over the stored settings (`null` clears a field). */
  settings?: DecideModelSettingsPatch;
  /** Unsaved key typed into the Settings form. */
  apiKey?: string;
  credentialManager?: DecisionCredentialSource;
  fetch?: typeof globalThis.fetch;
}

/** One canned noul question; the answer is expected to lean "yes". */
export const DECISION_TEST_REQUEST: DecisionRequest = {
  state: { deployment: 'All 42 checks passed and the service is serving traffic.' },
  questions: {
    succeeded: {
      type: 'noul',
      instructions: 'Did the deployment succeed?',
    },
  },
  deadlineMs: 10_000,
};

/**
 * Round-trip one canned question through the configured provider. Works with
 * decide disabled so users can verify the connection before enabling the tool.
 */
export async function testDecisionConnection(options: DecisionTestOptions = {}): Promise<DecisionTestResult> {
  const stored = readDecideModelSettings();
  const settings = normalizeDecideModelSettings(mergeDecideModelSettings(stored, options.settings ?? {}));
  const resolution = await resolveDecisionClient({
    settings: { ...settings, enabled: true },
    credentialManager: options.credentialManager,
    apiKeyOverride: options.apiKey,
    fetch: options.fetch,
  });
  if (!resolution.ok) return { ok: false, failure: resolution.failure };

  const { client, provider, endpoint } = resolution.value;
  try {
    const result = await client.decide(DECISION_TEST_REQUEST);
    const answer = result.answers.succeeded;
    return {
      ok: true,
      provider,
      endpoint: endpoint.endpoint,
      model: result.model,
      latencyMs: result.latencyMs,
      noul: answer?.type === 'noul' ? answer.noul : 0,
    };
  } catch (error) {
    return { ok: false, provider, endpoint: endpoint.endpoint, failure: toDecisionFailure(error) };
  }
}
