import type { LlmConnection } from './llm-connections.ts';

export const AGNES_AI = {
  url: 'https://apihub.agnes-ai.com/v1',
  chatModels: [
    { id: 'agnes-3.0-flash', name: 'Agnes 3.0 Flash' },
    { id: 'agnes-3.0-pro', name: 'Agnes 3.0 Pro' },
  ],
  imageModel: { id: 'agnes-image-2.5-flash', name: 'Agnes Image 2.5 Flash' },
} as const;

export type ImageProvider = 'openai' | 'openrouter' | 'agnes' | 'openai-compatible';
type ImageConnection = Pick<LlmConnection, 'providerType' | 'piAuthProvider' | 'authType' | 'customEndpoint' | 'baseUrl'>;

/** Only an exact, official API base identifies a provider. Never route by display name or model prefix. */
export function knownImageBase(baseUrl?: string | null): Exclude<ImageProvider, 'openai-compatible'> | undefined {
  if (!baseUrl) return;
  let url: URL;
  try { url = new URL(baseUrl.trim()); } catch { return; }
  if (url.username || url.password || url.search || url.hash) return;
  switch (url.href.replace(/\/+$/, '')) {
    case AGNES_AI.url: return 'agnes';
    case 'https://api.openai.com/v1': return 'openai';
    case 'https://openrouter.ai/api/v1': return 'openrouter';
  }
}

export function imageProviderForConnection(connection: ImageConnection): ImageProvider | undefined {
  if (connection.providerType === 'pi_compat' && connection.authType === 'api_key_with_endpoint'
      && connection.baseUrl && connection.customEndpoint) {
    return knownImageBase(connection.baseUrl) ??
      (connection.customEndpoint.api === 'openai-completions' ? 'openai-compatible' : undefined);
  }
  if (connection.providerType === 'pi' && connection.authType === 'api_key' &&
      (connection.piAuthProvider === 'openai' || connection.piAuthProvider === 'openrouter')) return connection.piAuthProvider;
}

/** Image output defaults are separate from conversation models and image input. */
export interface ImageGenerationSettings {
  connectionSlug?: string;
  model?: string;
}

export interface ImageGenerationStatus {
  settings: ImageGenerationSettings;
  effective?: { connectionSlug: string; connectionName: string; model: string };
  /** The native account automatic selection would use, even while another is pinned. */
  automatic?: { connectionSlug: string; connectionName: string; model: string };
  error?: string;
  connections: Array<{ slug: string; name: string; provider: ImageProvider; available: boolean; defaultModel?: string; models: Array<{ id: string; name: string }> }>;
}

export function supportsNativeImageGeneration(connection: ImageConnection): boolean {
  return !!imageProviderForConnection(connection);
}

export function normalizeImageGenerationSettings(input: unknown): ImageGenerationSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Image generation settings must be an object.');
  const settings: ImageGenerationSettings = {};
  for (const key of ['connectionSlug', 'model'] as const) {
    const value = (input as Record<string, unknown>)[key];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' || value.trim().length > 256) throw new Error(`Invalid image generation ${key}.`);
    if (value.trim()) settings[key] = value.trim();
  }
  return settings;
}
