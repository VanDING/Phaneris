import type { Message } from '@phaneris/core/types'
import type { TrajectoryContextGroup, TrajectoryRequestContext } from './trajectory-context'
import { contextItemChanges } from './RunContextChanges'
import type { CategoryChanges } from './trajectory-context-history'

const toolRoles = new Set(['tool', 'toolResult', 'tool_result'])
const amount = (group: TrajectoryContextGroup | undefined) => group?.attributedTokens ?? group?.estimatedTokens ?? 0

export function charsToTokens(chars: number): number {
  return chars === 0 ? 0 : Math.max(1, Math.ceil(chars / 4))
}

/** Only anchor output when its response extends the same observable conversation. */
function retainedOutput(previous: Message, current: Message) {
  const before = previous.contextSnapshot, after = current.contextSnapshot
  const output = previous.usage?.output
  if (!before || !after || output === undefined || !Number.isFinite(output) || output < 0
    || current.requestSeq !== previous.requestSeq! + 1
    || before.provider !== after.provider || before.model !== after.model
    || before.messages.length >= after.messages.length) return undefined
  if (!before.messages.every((entry, index) => {
    const next = after.messages[index]!
    return entry.role === next.role && (entry.content?.hash ?? entry.hash) === (next.content?.hash ?? next.hash)
  })) return undefined
  const added = after.messages.slice(before.messages.length)
  const assistant = added.filter(entry => entry.role === 'assistant')
  if (assistant.length !== 1) return undefined
  const blocks = previous.outputBlocks ?? []
  const calls = blocks.filter(block => block.type === 'tool-call')
  const capturedCalls = assistant[0]!.content?.toolCalls
  if (assistant[0]!.content && (calls.length !== (capturedCalls?.length ?? 0)
    || calls.some((call, index) => call.callId !== capturedCalls?.[index]?.id))) return undefined
  const text = blocks.some(block => block.type === 'text' && block.content?.trim()) || !!previous.content.trim()
  if (blocks.length === 0 && added.some(entry => toolRoles.has(entry.role))) return undefined
  const chars = blocks.filter(block => block.type === 'text' || block.type === 'thinking')
    .reduce((sum, block) => sum + (block.content?.length ?? 0), 0) + (blocks.some(block => block.type === 'text') ? 0 : previous.content.length)
  if (assistant[0]!.content && assistant[0]!.content.textChars !== chars) return undefined
  const reasoning = previous.usage?.reasoning
  // Mixed text + calls has no measured split; leave that uncertainty visible.
  if (calls.length && (text || reasoning === undefined || !Number.isFinite(reasoning) || reasoning < 0 || reasoning > output)) return undefined
  return { output: Math.round(output), assistant: Math.round(calls.length ? reasoning! : output), added, capturedCalls }
}

/**
 * A measured total constrains attribution, not unchanged content. Start with
 * retained estimates and keep a visible remainder. As intact responses enter
 * the next request, output/reasoning metering constrains their contribution.
 * A single new result category can then receive the remaining input increment.
 * Ambiguous changes keep their estimates; the remainder absorbs uncertainty.
 */
export function attributeContextTokens(
  current: TrajectoryRequestContext,
  previous: TrajectoryRequestContext | undefined,
  request: Message,
  previousRequest: Message | undefined,
  historyChanges?: CategoryChanges,
): readonly TrajectoryContextGroup[] {
  const input = current.inputTokens
  if (input === undefined) return current.groups
  const sameMeter = previous?.inputTokens !== undefined
    && previous.provider === current.provider && previous.model === current.model
  const before = new Map(previous?.groups.map(group => [group.category, group]))
  const changes = new Map(current.groups.map(group => [group.category,
    historyChanges?.get(group.category) ?? contextItemChanges(group.items, before.get(group.category)?.items ?? [])]))
  const isUnchanged = (group: TrajectoryContextGroup) => {
    const old = before.get(group.category)
    return !!old && !changes.get(group.category)!.length && group.chars === old.chars && group.imageCount === old.imageCount
  }
  const amounts = new Map(current.groups.map(group => {
    const old = sameMeter ? before.get(group.category) : undefined
    return [group.category, old && old.attributedTokens !== null
      ? Math.max(0, amount(old) + (isUnchanged(group) ? 0 : group.estimatedTokens - old.estimatedTokens))
      : group.estimatedTokens]
  }))
  const retained = sameMeter && previousRequest ? retainedOutput(previousRequest, request) : undefined
  if (retained && previous!.groups.every(group => group.attributedTokens !== null) && input - previous!.inputTokens! >= retained.output) {
    const assistantBefore = before.get('assistant')
    amounts.set('assistant', amount(assistantBefore) + retained.assistant)
    const resultCategories = current.groups.filter(group => (group.category === 'tool' || group.category === 'skill')
      && changes.get(group.category)!.some(change => change.change === 'added'))
    const category = resultCategories.length === 1 ? resultCategories[0]!.category : undefined
    const unchangedRest = category && previous!.groups.every(group => group.category === 'unknown' || amounts.has(group.category))
      && current.groups.every(group => group.category === 'assistant' || group.category === category || isUnchanged(group))
    if (category && unchangedRest && retained.added.every(entry => entry.role === 'assistant' || toolRoles.has(entry.role))) {
      amounts.set(category, amount(before.get(category))
        + input - previous!.inputTokens! - retained.assistant)
    } else if (category && retained.capturedCalls?.length) {
      // Prompt or schema changes can obscure the result size. The metered
      // non-reasoning output still belongs to these identifiable tool calls.
      const newResults = new Set(changes.get(category)!.filter(change => change.change === 'added').map(item => item.callId))
      if (retained.capturedCalls.every(call => newResults.has(call.id))) {
        const estimatedCalls = retained.capturedCalls.reduce((sum, call) => sum + charsToTokens(call.textChars), 0)
        amounts.set(category, Math.max(0, amounts.get(category)! - estimatedCalls + retained.output - retained.assistant))
      }
    }
  }
  let classified = [...amounts.values()].reduce((total, tokens) => total + tokens, 0)
  const conflicting = classified > input
  // A conflicting estimate for new content need not erase classifications
  // already established for an intact, unchanged part of the same request.
  if (conflicting) {
    for (const group of current.groups) {
      if (!retained || before.get(group.category)?.attributedTokens === null || !isUnchanged(group)) amounts.delete(group.category)
    }
    classified = [...amounts.values()].reduce((total, tokens) => total + tokens, 0)
    if (classified > input) {
      amounts.clear()
      classified = 0
    }
  }
  const remainder = input - classified
  const groups: TrajectoryContextGroup[] = current.groups.map(group => ({ ...group,
    attributedTokens: amounts.get(group.category) ?? null,
    share: input > 0 ? (amounts.get(group.category) ?? 0) / input : 0,
  }))
  if (remainder > 0 || conflicting) groups.push({ category: 'unknown', items: [], chars: 0, estimatedTokens: 0,
    imageCount: 0, attributedTokens: remainder, share: input > 0 ? remainder / input : 0 })
  return groups
}
