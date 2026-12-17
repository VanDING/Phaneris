export type CustomEndpointInput = 'text' | 'image'
import type { ModelDefinition } from '@phaneris/shared/config/models'

/** Custom endpoint protocol — determines which streaming adapter Pi SDK uses. */
export type CustomEndpointApi = 'openai-completions' | 'anthropic-messages' | 'openai-responses'

export interface CustomEndpointModelDefaults {
  supportsImages?: boolean
  baseUrl?: string
}

export interface CustomEndpointModelOverrides {
  contextWindow?: number
  maxTokens?: number
  supportsImages?: boolean
  supportsThinking?: boolean
  thinkingLevelMap?: Partial<Record<'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max', string | null>>
  inputLimits?: ModelDefinition['inputLimits']
  promptCache?: ModelDefinition['promptCache']
  cost?: ModelDefinition['cost']
}

export interface CustomEndpointModelEntry extends CustomEndpointModelOverrides {
  id: string
}

export type CustomEndpointModelConfig = string | {
  id: string
  contextWindow?: number
  maxTokens?: number
  supportsImages?: boolean
  supportsThinking?: boolean
  thinkingLevelMap?: CustomEndpointModelOverrides['thinkingLevelMap']
  inputLimits?: CustomEndpointModelOverrides['inputLimits']
  promptCache?: CustomEndpointModelOverrides['promptCache']
  cost?: CustomEndpointModelOverrides['cost']
}

/** Strip bare model IDs (remove pi/ prefix if present). */
export function stripPiPrefix(id: string): string {
  return id.startsWith('pi/') ? id.slice(3) : id
}

/**
 * Normalize a user-configured custom endpoint model for Pi SDK registration.
 *
 * Keep explicit per-model capability overrides intact. In particular,
 * `supportsImages: false` is meaningful because it can override a global
 * endpoint default of `supportsImages: true` for text-only models.
 */
export function normalizeCustomEndpointModelEntry(model: CustomEndpointModelConfig): CustomEndpointModelEntry {
  if (typeof model === 'string') {
    return { id: stripPiPrefix(model) }
  }

  return {
    id: stripPiPrefix(model.id),
    ...(model.contextWindow !== undefined ? { contextWindow: model.contextWindow } : {}),
    ...(model.maxTokens !== undefined ? { maxTokens: model.maxTokens } : {}),
    ...(model.supportsImages !== undefined ? { supportsImages: model.supportsImages } : {}),
    ...(model.supportsThinking !== undefined ? { supportsThinking: model.supportsThinking } : {}),
    ...(model.thinkingLevelMap ? { thinkingLevelMap: model.thinkingLevelMap } : {}),
    ...(model.inputLimits ? { inputLimits: model.inputLimits } : {}),
    ...(model.promptCache ? { promptCache: model.promptCache } : {}),
    ...(model.cost ? { cost: model.cost } : {}),
  }
}

/**
 * Build a synthetic model definition for a custom endpoint.
 * Uses conservative defaults for context window and max tokens since we can't
 * query the endpoint for its actual capabilities. Image support must be
 * explicitly enabled either at the connection level or per-model.
 *
 * For `openai-completions` endpoints we set `compat.supportsStore = false` so the
 * pi-ai driver omits the OpenAI-platform-specific `store` param entirely. Third-party
 * OpenAI-compatible gateways gain nothing from `store`, and strict ones reject unknown
 * params with a 400 — which made those connections unusable. See craft-agents-oss#1022.
 */
export function buildCustomEndpointModelDef(
  id: string,
  defaults?: CustomEndpointModelDefaults,
  overrides?: CustomEndpointModelOverrides,
  api?: CustomEndpointApi,
) {
  const supportsImages = overrides?.supportsImages ?? defaults?.supportsImages ?? false
  const input: CustomEndpointInput[] = supportsImages ? ['text', 'image'] : ['text']
  let deepseek = false
  let thinkingLevelMap = overrides?.thinkingLevelMap
  try {
    const host = new URL(defaults?.baseUrl ?? '').hostname
    // The gateway validates the wire enum before selecting the upstream
    // model. Catalog mappings for Gemini and DeepSeek can use minimal/none.
    // Apply this at registration so previously discovered models also work.
    if (host === 'api.commandcode.ai' && api === 'openai-completions' && overrides?.supportsThinking) {
      // Keep nulls (disabled levels) and valid provider-specific overrides.
      thinkingLevelMap = { minimal: 'low', ...thinkingLevelMap }
      for (const level of Object.keys(thinkingLevelMap) as (keyof typeof thinkingLevelMap)[]) {
        if (thinkingLevelMap[level] === 'none') thinkingLevelMap[level] = 'off'
        if (thinkingLevelMap[level] === 'minimal') thinkingLevelMap[level] = 'low'
      }
    }
    deepseek = /^deepseek(?:-|\/)/i.test(id) && (host === 'api.deepseek.com' || host === 'opencode.ai')
  } catch { /* Unknown endpoints retain the generic protocol. */ }

  return {
    id,
    name: id,
    reasoning: overrides?.supportsThinking ?? false,
    ...(thinkingLevelMap ? { thinkingLevelMap } : {}),
    input,
    cost: overrides?.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    ...(overrides?.inputLimits ? { inputLimits: overrides.inputLimits } : {}),
    ...(overrides?.promptCache ? { promptCache: overrides.promptCache } : {}),
    contextWindow: overrides?.contextWindow ?? 131_072,
    maxTokens: overrides?.maxTokens ?? 16_384,
    ...(api === 'openai-completions' ? { compat: { supportsStore: false,
      ...(deepseek ? { thinkingFormat: 'deepseek' as const, maxTokensField: 'max_tokens' as const, requiresReasoningContentOnAssistantMessages: true } : {}),
    } } : {}),
  }
}
