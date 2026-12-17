import { getModelDisplayName, type ModelDefinition } from '@phaneris/shared/config/models'
import { getThinkingLevelsForModel, THINKING_LEVEL_IDS, type ThinkingLevel } from '@phaneris/shared/agent/thinking-levels'
import type { ContextBadgeUsage } from '@/lib/context-usage'

export type ModelContextStatus = Partial<ContextBadgeUsage> & { isCompacting?: boolean }

/** Use the same model for the trigger, thinking menu and window fallback, including locked connections. */
export function getModelPickerDetails(
  models: readonly (ModelDefinition | string)[],
  modelId: string,
  thinkingLevel: ThinkingLevel,
  isCustom: boolean,
) {
  const entry = models.find(model => (typeof model === 'string' ? model : model.id) === modelId)
  const model = typeof entry === 'string' ? undefined : entry
  const name = model?.name || (entry ? modelId : getModelDisplayName(modelId))
  // Bare custom IDs have no advertised reasoning support. The runtime defaults to off.
  const capability = model ?? (isCustom ? { supportsThinking: false } : undefined)
  const levels = getThinkingLevelsForModel(capability)
  // Match Pi's clamp while waiting for the session to report a model switch:
  // take the requested level or next supported level, then the model's ceiling.
  const requested = THINKING_LEVEL_IDS.indexOf(thinkingLevel)
  const selected = levels.find(level => THINKING_LEVEL_IDS.indexOf(level.id) >= requested) ?? levels.at(-1)
  return {
    name: stripPiPrefixForDisplay(name),
    contextWindow: model?.contextWindow,
    levels,
    selected,
    thinkingDisabled: capability?.supportsThinking === false,
  }
}

/** A missing measurement is distinct from a measured empty window. */
export function getContextMeter(status?: ModelContextStatus, modelWindow?: number) {
  const used = status?.inputTokens
  const windowSize = status?.contextWindow ?? modelWindow
  const tokens = !status?.isUsageUnknown && used != null && Number.isFinite(used) && used >= 0 ? used : undefined
  const capacity = windowSize != null && Number.isFinite(windowSize) && windowSize > 0 ? windowSize : undefined
  return {
    tokens,
    capacity,
    percent: tokens != null && capacity ? (tokens / capacity) * 100 : undefined,
    isCompacting: status?.isCompacting,
    isUsageUnknown: status?.isUsageUnknown,
  }
}

/**
 * Format token count for display (e.g., 1500 -> "1.5k", 200000 -> "200k").
 * Shared by the desktop model dropdown and the compact (drawer) model picker.
 */
export function formatTokenCount(tokens: number): string {
  if (tokens >= 1000000) {
    return `${(tokens / 1000000).toFixed(1)}M`
  }
  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(tokens >= 10000 ? 0 : 1)}k`
  }
  return tokens.toString()
}

/**
 * Strip the "pi/" prefix from model IDs/display names so the user sees a
 * provider-agnostic label in the picker (e.g., "pi/claude-opus" → "claude-opus").
 */
export function stripPiPrefixForDisplay(value: string): string {
  return value.startsWith('pi/') ? value.slice(3) : value
}
