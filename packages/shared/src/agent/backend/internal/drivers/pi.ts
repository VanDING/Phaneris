import type { ProviderDriver, DriverTestConnectionArgs } from '../driver-types.ts';
import type { ModelDefinition } from '../../../../config/models.ts';
import { RADIUS_DEFAULT_MODEL } from '../../../../config/llm-connections.ts';
import { getAllPiModels, getPiModelsForAuthProvider, piModelToDefinition } from '../../../../config/models-pi.ts';
import { DEFAULT_RADIUS_GATEWAY, getRadiusModelsFromConfig, loadRadiusGatewayConfig } from '@earendil-works/pi-ai/providers/radius-config';
import { getPiProviderBaseUrl } from '../../../../config/models-pi.ts';
import { discoverCustomEndpointModels, parseDiscoveredModels } from './custom-model-discovery.ts';

/** Pi owns the account entitlement list. Only live-only IDs need another request for display metadata. */
async function fetchCopilotModels(slug: string, githubToken: string, timeoutMs: number): Promise<ModelDefinition[]> {
  const { getCopilotAccount, copilotAccountAuth } = await import('../../../../auth/copilot-account.ts');
  const catalog = getPiModelsForAuthProvider('github-copilot');
  const byId = new Map(catalog.map(model => [model.id.replace(/^pi\//, ''), model]));
  const signal = AbortSignal.timeout(timeoutMs);
  const credential = await getCopilotAccount(slug, githubToken, timeoutMs, true)
    .catch(() => { console.warn('[Copilot] Account catalog unavailable'); return undefined; });
  if (!credential) return catalog;
  const available = credential.availableModelIds;
  if (!Array.isArray(available) || !available.every((id): id is string => typeof id === 'string')) return catalog;
  const classifiers = new Set(Array.isArray(credential.availableClassifierModelIds) ? credential.availableClassifierModelIds : []);
  const ids = available.filter(id => !classifiers.has(id) && !/^gpt-(?:4|3\.5)/.test(id));
  const missing = ids.filter(id => !byId.has(id));
  if (missing.length) {
    const auth = await copilotAccountAuth(credential);
    const live = await fetch(`${auth.baseUrl}/models`, { headers: { ...auth.headers, Authorization: `Bearer ${auth.apiKey}`, Accept: 'application/json' }, signal })
      .then(async response => response.ok ? await response.json() : undefined).catch(() => undefined);
    const rows = parseDiscoveredModels(live ?? { data: [] });
    for (const model of rows) if (missing.includes(model.id)) byId.set(model.id, model);
  }
  return ids.map(id => ({ ...(byId.get(id) ?? { name: id, shortName: id, description: '', provider: 'pi' as const, contextWindow: 200_000 }), id }));
}

/**
 * Lightweight direct HTTP test for Pi providers that expose an Anthropic-compatible
 * messages endpoint. Avoids spawning a full Pi subprocess (which can exceed the
 * 20s test timeout due to SDK initialization overhead).
 */
async function testAnthropicCompatible(
  apiKey: string,
  baseUrl: string,
  model: string,
  timeoutMs: number,
): Promise<{ success: boolean; error?: string }> {
  const url = `${baseUrl.replace(/\/$/, '')}/v1/messages`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 16,
        messages: [{ role: 'user', content: 'Say ok' }],
      }),
    });

    if (res.ok) return { success: true };

    const text = await res.text().catch(() => '');
    return { success: false, error: `${res.status} ${text}`.slice(0, 500) };
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      return { success: false, error: 'Connection test timed out' };
    }
    return { success: false, error: (err as Error).message };
  } finally {
    clearTimeout(timer);
  }
}

export const piDriver: ProviderDriver = {
  provider: 'pi',
  buildRuntime: ({ context, providerOptions, resolvedPaths }) => ({
    paths: {
      piServer: resolvedPaths.piServerPath,
      interceptor: resolvedPaths.interceptorBundlePath,
      node: resolvedPaths.nodeRuntimePath,
    },
    piAuthProvider: providerOptions?.piAuthProvider || context.connection?.piAuthProvider,
    baseUrl: context.connection?.baseUrl,
    customEndpoint: context.connection?.customEndpoint,
    customModels: context.connection?.models?.map(m => {
      if (typeof m === 'string') return m;
      const supportsImages = typeof m.supportsImages === 'boolean'
        ? m.supportsImages
        : undefined;
      const supportsThinking = typeof m.supportsThinking === 'boolean'
        ? m.supportsThinking
        : undefined;
      if (m.contextWindow || m.maxTokens || supportsImages !== undefined || supportsThinking !== undefined || m.thinkingLevelMap || m.inputLimits || m.promptCache || m.cost) {
        return {
          id: m.id,
          ...(m.contextWindow ? { contextWindow: m.contextWindow } : {}),
          ...(m.maxTokens ? { maxTokens: m.maxTokens } : {}),
          ...(supportsImages !== undefined ? { supportsImages } : {}),
          ...(supportsThinking !== undefined ? { supportsThinking } : {}),
          ...(m.thinkingLevelMap ? { thinkingLevelMap: m.thinkingLevelMap } : {}),
          ...(m.inputLimits ? { inputLimits: m.inputLimits } : {}),
          ...(m.promptCache ? { promptCache: m.promptCache } : {}),
          ...(m.cost ? { cost: m.cost } : {}),
        };
      }
      return m.id;
    }),
  }),
  fetchModels: async ({ connection, credentials, timeoutMs }) => {
    // Arbitrary Pi-compatible endpoints: query their live model-list API, then
    // enrich matching IDs with Pi's model capabilities. Existing manual models
    // are retained as overrides/fallbacks for endpoints with incomplete lists.
    if (connection.providerType === 'pi_compat') {
      const baseUrl = connection.baseUrl?.trim();
      const api = connection.customEndpoint?.api;
      if (!baseUrl || !api) {
        throw new Error('Custom endpoint requires both a base URL and protocol');
      }

      const knownModels = getAllPiModels();
      let discovered: ModelDefinition[] = [];
      try {
        discovered = await discoverCustomEndpointModels({
          baseUrl,
          api,
          apiKey: credentials.apiKey ?? credentials.oauthAccessToken,
          timeoutMs,
          knownModels,
        });
      } catch (error) {
        if (!connection.models?.length) throw error;
        console.warn(`[piDriver] Custom endpoint listing unavailable; enriching ${connection.models.length} configured model(s)`);
      }
      const merged = new Map(discovered.map(model => [model.id, model]));
      const discoveredIds = new Set(merged.keys());

      for (const configured of connection.models ?? []) {
        const id = typeof configured === 'string' ? configured : configured.id;
        const inferred = parseDiscoveredModels({ data: [{ id }] }, knownModels)[0];
        const existing = merged.get(id) ?? inferred;
        if (!existing) continue;
        merged.set(id, typeof configured === 'string'
          ? existing
          : { ...existing, ...configured, id,
              // A different provider's same-named model can have another output
              // ceiling. Live endpoint discovery must replace that cached cap.
              ...(discoveredIds.has(id) ? { maxTokens: existing.maxTokens } : {}),
            });
      }

      const models = [...merged.values()];
      return { models };
    }

    // DeepSeek authenticates GET /models even when the account has no credit.
    // Keep native SDK capabilities and IDs for models this key can actually see.
    if (connection.piAuthProvider === 'deepseek' && credentials.apiKey) {
      const baseUrl = connection.baseUrl || getPiProviderBaseUrl('deepseek');
      if (!baseUrl) throw new Error('DeepSeek API endpoint unavailable');
      const listed = await discoverCustomEndpointModels({
        baseUrl, api: 'openai-completions', apiKey: credentials.apiKey, timeoutMs,
      });
      const ids = new Set(listed.map(model => `pi/${model.id}`));
      const models = getPiModelsForAuthProvider('deepseek').filter(model => ids.has(model.id));
      if (!models.length) throw new Error('DeepSeek returned no supported chat models');
      return { models };
    }

    // Copilot OAuth: fetch models directly from the Copilot API via HTTP.
    // Uses the GitHub OAuth token (our refreshToken) to exchange for a
    // Copilot API token, then queries GET /models for the live model list.
    const copilotGitHubToken = credentials.oauthRefreshToken || credentials.oauthAccessToken;
    if (connection.piAuthProvider === 'github-copilot' && copilotGitHubToken) {
      const models = await fetchCopilotModels(connection.slug, copilotGitHubToken, timeoutMs);
      return { models };
    }

    if (connection.piAuthProvider === 'radius') {
      const token = connection.authType === 'oauth' ? credentials.oauthAccessToken : credentials.apiKey;
      if (!token) throw new Error('A Radius credential is required to load account models');
      const config = await loadRadiusGatewayConfig(DEFAULT_RADIUS_GATEWAY, token, AbortSignal.timeout(timeoutMs));
      const models = getRadiusModelsFromConfig('radius', config).map(piModelToDefinition);
      return { models, serverDefault: models.find(model => model.id === `pi/${RADIUS_DEFAULT_MODEL}`)?.id };
    }

    // All other Pi providers: use static Pi SDK model registry
    const models = connection.piAuthProvider
      ? getPiModelsForAuthProvider(connection.piAuthProvider)
      : getAllPiModels();

    if (models.length === 0) {
      throw new Error(
        `No Pi models found for provider: ${connection.piAuthProvider ?? 'all'}`,
      );
    }

    return { models };
  },
  testConnection: async (args: DriverTestConnectionArgs): Promise<{ success: boolean; error?: string } | null> => {
    const piAuthProvider = args.connection?.piAuthProvider;
    if (!piAuthProvider) {
      // No provider hint — fall back to generic subprocess path
      return null;
    }

    // Resolve the model's API type from the Pi SDK registry.
    // For anthropic-messages providers, do a lightweight direct HTTP test
    // instead of spawning a full Pi subprocess (which can exceed the timeout).
    let modelApi: string | undefined;
    let modelBaseUrl: string | undefined;
    try {
      const { getBuiltinModels } = await import('@earendil-works/pi-ai/providers/all');
      const models = getBuiltinModels(piAuthProvider as Parameters<typeof getBuiltinModels>[0]);
      const requestedId = args.model.startsWith('pi/') ? args.model.slice(3) : args.model;
      const match = models.find(m => m.id === requestedId) || models[0];
      if (match) {
        modelApi = (match as { api?: string }).api;
        modelBaseUrl = (match as { baseUrl?: string }).baseUrl;
      }
    } catch { /* ignore — fall through to subprocess */ }

    if (modelApi !== 'anthropic-messages') {
      // Non-Anthropic API types need the full Pi SDK — let factory.ts handle it
      return null;
    }

    const baseUrl = args.baseUrl?.trim() || modelBaseUrl || getPiProviderBaseUrl(piAuthProvider);
    if (!baseUrl) {
      return { success: false, error: 'Could not determine API endpoint for provider' };
    }

    // Strip Pi SDK's 'pi/' prefix — Anthropic-compatible endpoints only accept bare model IDs
    let bareModel = args.model.startsWith('pi/') ? args.model.slice(3) : args.model;
    // MiniMax CN API doesn't accept the 'MiniMax-' prefix on model names
    if (piAuthProvider === 'minimax-cn' && bareModel.startsWith('MiniMax-')) {
      bareModel = bareModel.slice('MiniMax-'.length);
    }
    return testAnthropicCompatible(args.apiKey, baseUrl, bareModel, args.timeoutMs);
  },
  validateStoredConnection: async () => ({ success: true }),
};
