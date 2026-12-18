// Browser-safe configuration for the explicit decide tool.
import { DecisionError, isDecisionProviderId, type DecisionProviderId } from './types.ts';
import { DECISION_PROVIDER_PRESETS, classifierEndpoint, type DecisionProviderPreset } from './providers.ts';

export interface DecideModelSettings {
  enabled: boolean;
  provider: DecisionProviderId;
  connectionSlug?: string;
  baseUrl?: string;
  model?: string;
}

export type DecideModelStoredSettings = Partial<DecideModelSettings>;
export type DecideModelSettingsPatch = {
  enabled?: boolean;
  provider?: DecisionProviderId;
  connectionSlug?: string | null;
  baseUrl?: string | null;
  model?: string | null;
};

export const DEFAULT_DECIDE_MODEL_SETTINGS: DecideModelSettings = { enabled: false, provider: 'typesafe' };

function cleanString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

// Older installations used a second switch for the tool. A disabled tool must stay disabled.
export function normalizeDecideModelSettings(stored?: DecideModelStoredSettings | null): DecideModelSettings {
  const source = stored ?? {};
  const legacy = source as { features?: { decideTool?: boolean } };
  const settings: DecideModelSettings = {
    enabled: source.enabled === true && legacy.features?.decideTool !== false,
    provider: isDecisionProviderId(source.provider) ? source.provider : DEFAULT_DECIDE_MODEL_SETTINGS.provider,
  };
  const connectionSlug = cleanString(source.connectionSlug);
  if (connectionSlug) settings.connectionSlug = connectionSlug;
  const baseUrl = cleanString(source.baseUrl);
  if (baseUrl) settings.baseUrl = baseUrl;
  const model = cleanString(source.model);
  if (model) settings.model = model;
  return settings;
}

// Overrides belong to a single provider and connection. Never send a new key to a stale URL.
export function mergeDecideModelSettings(
  current: DecideModelStoredSettings | undefined,
  patch: Partial<Record<keyof DecideModelStoredSettings, unknown>>,
): DecideModelStoredSettings {
  const next = normalizeDecideModelSettings(current);
  const previousProvider = current?.provider ?? DEFAULT_DECIDE_MODEL_SETTINGS.provider;
  const providerChanged = isDecisionProviderId(patch.provider) && patch.provider !== previousProvider;
  const connectionChanged = 'connectionSlug' in patch && (cleanString(patch.connectionSlug) ?? undefined) !== current?.connectionSlug;
  if (providerChanged || connectionChanged) {
    delete next.baseUrl;
    delete next.model;
  }

  if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
  if (isDecisionProviderId(patch.provider)) next.provider = patch.provider;
  for (const key of ['connectionSlug', 'baseUrl', 'model'] as const) {
    if (!(key in patch)) continue;
    const value = patch[key];
    if (value === null || value === '') delete next[key];
    else {
      const cleaned = cleanString(value);
      if (cleaned) next[key] = cleaned;
    }
  }

  return next;
}

export interface ResolvedDecisionEndpoint {
  provider: DecisionProviderId;
  preset: DecisionProviderPreset;
  baseUrl: string;
  endpoint: string;
  model: string;
  extraHeaders: Record<string, string>;
}

/**
 * Turn settings into a concrete endpoint. `providerOverride` is used when the
 * key comes from an LLM connection (the connection decides the provider).
 * Throws `DecisionError('unconfigured')` for `custom` without a base URL.
 */
export function resolveDecisionEndpoint(settings: DecideModelSettings, providerOverride?: DecisionProviderId): ResolvedDecisionEndpoint {
  const provider = providerOverride ?? settings.provider;
  const preset = DECISION_PROVIDER_PRESETS[provider];
  const baseUrl = settings.baseUrl ?? preset.baseUrl;
  if (!baseUrl) {
    throw new DecisionError('unconfigured', 'Decision model: a base URL is required for the custom provider');
  }
  const model = settings.model ?? preset.defaultModel;
  if (!model) throw new DecisionError('unconfigured', `Choose a decision model for ${preset.label} in Settings > Models`);
  let endpoint: string;
  try {
    endpoint = classifierEndpoint(provider, baseUrl, model);
    new URL(endpoint);
  } catch {
    throw new DecisionError('unconfigured', 'Decision model: the base URL is not a valid URL');
  }
  return {
    provider,
    preset,
    baseUrl,
    endpoint,
    model,
    extraHeaders: { ...(preset.extraHeaders ?? {}) },
  };
}
