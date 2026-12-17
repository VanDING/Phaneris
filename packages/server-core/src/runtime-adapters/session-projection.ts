import { sumTokenUsage } from '@phaneris/core/utils'
import type { PiUsage, Message } from '@phaneris/core/types'
import type { RuntimeEvent, ToolOutcome } from '@phaneris/shared/durable-runtime'
import type { RuntimeUsageRow } from '../durable-runtime/index.js'

/** Historical product IDs stay stable; a committed cursor supplies an unambiguous alias. */
export function indexSessionMessages(events: RuntimeEvent[], messages: Message[]): Map<string, Message> {
  const indexed = new Map(messages.map(message => [message.id, message]))
  const byCursor = new Map<string, Message[]>()
  for (const message of messages) {
    if (message.role !== 'assistant' || !message.durableOperationId || message.durableSeq === undefined) continue
    const key = `${message.durableOperationId}:${message.durableSeq}`
    byCursor.set(key, [...byCursor.get(key) ?? [], message])
  }
  const byEventId = new Map(events.map(event => [event.eventId, event]))
  for (const event of events) {
    if (event.type !== 'assistant_message_committed') continue
    const payload = event.payload as { messageId?: string; modelOperationId?: string }
    if (!payload.messageId || indexed.has(payload.messageId) || !payload.modelOperationId) continue
    const outcome = byEventId.get(`${payload.modelOperationId}:outcome`)
    const request = outcome?.payload as { providerRequestId?: string } | undefined
    // commitModelOutcome returns the last event in its transaction, including usage.
    const usage = request?.providerRequestId
      ? byEventId.get(`model:${event.operationId}:${request.providerRequestId}:committed`) : undefined
    const matches = new Set([event.seq, usage?.seq].flatMap(cursor =>
      cursor === undefined ? [] : byCursor.get(`${event.operationId}:${cursor}`) ?? []))
    if (matches.size === 1) indexed.set(payload.messageId, [...matches][0]!)
  }
  return indexed
}

/** Attach authoritative evidence to stable UI tool rows without replacing queued user messages. */
export function annotateToolSources(events: RuntimeEvent[], messages: Message[], inputIds: readonly string[]): void {
  const start = messages.findIndex(message => inputIds.includes(message.id))
  if (start < 0) return
  const tools = new Map<string, Message[]>()
  for (const message of messages.slice(start + 1)) if (message.role === 'tool' && message.durableOperationId) tools.set(message.durableOperationId, [...tools.get(message.durableOperationId) ?? [], message])
  const calls = new Map<string, { toolName: string; args: Record<string, unknown> }>()
  for (const event of events) {
    if (event.partial || event.type !== 'tool_call_observed') continue
    const payload = event.payload as { providerToolCallId: string; toolName: string; args: Record<string, unknown>; toolOperationId?: string }
    if (!payload.toolOperationId) continue
    calls.set(payload.toolOperationId, { toolName: payload.toolName, args: payload.args })
  }
  for (const event of events) {
    if (event.partial || event.type !== 'tool_outcome_committed') continue
    const outcome = event.payload as ToolOutcome, call = calls.get(outcome.operationId), rows = tools.get(outcome.operationId)
    if (!call || rows?.length !== 1) continue
    Object.assign(rows[0]!, { toolName: call.toolName, toolInput: call.args, durableOperationId: outcome.operationId, durableSeq: event.seq,
      toolResult: typeof outcome.result === 'string' ? outcome.result : JSON.stringify(outcome.result), isError: outcome.isError, toolStatus: outcome.isError ? 'error' : 'completed' })
  }
}

/**
 * Reorder and overwrite the model-visible portion of the rich legacy UI cache
 * from canonical facts. Rich UI-only metadata remains a compatibility overlay;
 * execution order, content, tool input and settled outcome come from runtime.db.
 */
export function projectCanonicalSessionMessages(events: RuntimeEvent[], legacy: Message[]): Message[] {
  const byMessageId = indexSessionMessages(events, legacy)
  const origins = new Map(events.filter(event => event.type === 'user_input_admitted').map(event => {
    const input = event.payload as { messageId: string; content?: string; inputSource?: Message['inputSource']; options?: Pick<Message, 'references' | 'badges'> }
    return [input.messageId, input] as const
  }))
  const byToolCallId = new Map(legacy.filter(message => message.toolUseId).map(message => [message.toolUseId!, message]))
  const canonical: Message[] = []
  const canonicalToolIndex = new Map<string, number>()
  const ordered = [...events].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))

  for (const event of ordered) {
    if (!event.modelVisible || event.partial) continue
    if (event.type === 'legacy_context_imported') {
      const payload = event.payload as {
        kind?: unknown; messageId?: unknown; content?: unknown; toolCallId?: unknown
        body?: string; references?: Message['references']
        toolName?: unknown; args?: unknown; result?: unknown; isError?: unknown; hasOutcome?: unknown
      }
      if ((payload.kind === 'user' || payload.kind === 'assistant') && typeof payload.messageId === 'string' && typeof payload.content === 'string') {
        const cached = byMessageId.get(payload.messageId)
        canonical.push({ id: payload.messageId, role: payload.kind, timestamp: event.createdAt, turnId: event.turnId,
          ...cached, content: payload.body ?? payload.content,
          ...(payload.references && { references: cached?.references ?? payload.references }),
          durableOperationId: event.operationId, durableSeq: event.seq })
      } else if (payload.kind === 'tool' && typeof payload.toolCallId === 'string' && typeof payload.toolName === 'string') {
        const cached = byToolCallId.get(payload.toolCallId)
        canonicalToolIndex.set(payload.toolCallId, canonical.length)
        canonical.push({
          id: `tool:${payload.toolCallId}`, role: 'tool', content: '', timestamp: event.createdAt,
          turnId: event.turnId, toolUseId: payload.toolCallId, ...cached,
          toolName: payload.toolName,
          toolInput: payload.args && typeof payload.args === 'object' && !Array.isArray(payload.args) ? payload.args as Record<string, unknown> : cached?.toolInput,
          toolResult: payload.hasOutcome === true
            ? (typeof payload.result === 'string' ? payload.result : JSON.stringify(payload.result))
            : cached?.toolResult,
          toolStatus: payload.hasOutcome === true ? (payload.isError === true ? 'error' : 'completed') : cached?.toolStatus ?? 'unknown',
          isError: payload.hasOutcome === true ? payload.isError === true : cached?.isError,
          durableOperationId: event.operationId,
          durableSeq: event.seq,
        })
      }
      continue
    }

    if (event.type === 'user_message_committed' || event.type === 'assistant_message_committed') {
      const payload = event.payload as { messageId?: unknown; content?: unknown; isIntermediate?: boolean }
      if (typeof payload.messageId !== 'string' || typeof payload.content !== 'string') continue
      const cached = byMessageId.get(payload.messageId)
      const admitted = event.type === 'user_message_committed' ? origins.get(payload.messageId) : undefined
      const references = cached?.references ?? admitted?.options?.references
      canonical.push({
        id: payload.messageId, timestamp: event.createdAt, turnId: event.turnId,
        isIntermediate: payload.isIntermediate, ...cached,
        role: event.type === 'user_message_committed' ? 'user' : 'assistant',
        ...(event.type === 'user_message_committed' ? {
          inputSource: cached?.inputSource ?? admitted?.inputSource,
          references,
          badges: cached?.badges ?? admitted?.options?.badges,
        } : {}),
        // The model record includes the serialized reference context. Restore only the
        // original body from admission and keep portable/rebased file paths in the snapshot.
        content: references ? admitted?.content ?? cached?.content ?? payload.content : payload.content,
        durableOperationId: event.operationId,
        durableSeq: event.seq,
      })
      continue
    }
    if (event.type === 'tool_call_observed') {
      const payload = event.payload as { providerToolCallId?: unknown; toolName?: unknown; args?: unknown; toolOperationId?: unknown }
      if (typeof payload.providerToolCallId !== 'string' || typeof payload.toolName !== 'string') continue
      const cached = byToolCallId.get(payload.providerToolCallId)
      canonicalToolIndex.set(payload.providerToolCallId, canonical.length)
      canonical.push({
        id: `tool:${payload.toolOperationId ?? payload.providerToolCallId}`, role: 'tool', content: '',
        timestamp: event.createdAt, turnId: event.turnId, toolStatus: 'unknown', ...cached,
        toolUseId: payload.providerToolCallId,
        toolName: payload.toolName,
        toolInput: payload.args && typeof payload.args === 'object' && !Array.isArray(payload.args)
          ? payload.args as Record<string, unknown>
          : cached?.toolInput,
        durableOperationId: typeof payload.toolOperationId === 'string' ? payload.toolOperationId : cached?.durableOperationId,
        durableSeq: event.seq,
      })
      continue
    }
    if (event.type === 'tool_outcome_committed') {
      const outcome = event.payload as ToolOutcome
      const index = canonicalToolIndex.get(outcome.providerToolCallId)
      if (index === undefined) continue
      const cached = canonical[index]!
      canonical[index] = {
        ...cached,
        toolResult: typeof outcome.result === 'string' ? outcome.result : JSON.stringify(outcome.result),
        toolStatus: outcome.isError ? 'error' : 'completed',
        isError: outcome.isError,
        durableOperationId: outcome.operationId,
        durableSeq: event.seq,
      }
    }
  }

  // Preserve UI-only messages (warnings, plans, status/compaction records) in
  // their existing slots while replacing semantic slots in canonical order.
  let semanticIndex = 0
  const merged: Message[] = []
  for (const message of legacy) {
    // Empty assistant records carry request usage, not model-visible text.
    const modelVisible = message.role === 'user' || (message.role === 'assistant' && !(message.usage && !message.content)) || Boolean(message.toolUseId)
    if (modelVisible) {
      const replacement = canonical[semanticIndex++]
      if (replacement) merged.push(replacement)
    } else {
      merged.push(message)
    }
  }
  merged.push(...canonical.slice(semanticIndex))
  return merged
}

export interface DurableUsageProjection {
  attempts: number
  inputTokens: number
  outputTokens: number
  totalTokens: number
  contextTokens: number
  costUsd: number
  knownCostRequests: number
  unknownCostRequests: number
  estimatedCostRequests: number
  cacheReadTokens: number
  cacheCreationTokens: number
  full: PiUsage
  lastFullUsage?: PiUsage
}

/** Rebuild cumulative usage exclusively from unique request facts. */
export function projectDurableUsage(rows: RuntimeUsageRow[]): DurableUsageProjection {
  const ordered = [...new Map(rows.map(row => [row.usageId, row])).values()]
    .sort((left, right) => left.createdAt - right.createdAt || left.usageId.localeCompare(right.usageId))
  const usages = ordered.map(row => {
    const payload = row.payload as { usage?: Partial<PiUsage> } | undefined
    const usage = payload?.usage
    return sumTokenUsage([{
      input: row.inputTokens ?? usage?.input ?? 0,
      output: row.outputTokens ?? usage?.output ?? 0,
      cacheRead: usage?.cacheRead ?? 0,
      cacheWrite: usage?.cacheWrite ?? 0,
      reasoning: usage?.reasoning,
      cacheWrite1h: usage?.cacheWrite1h,
      totalTokens: 0,
      cost: {
        input: usage?.cost?.input ?? 0,
        output: usage?.cost?.output ?? 0,
        cacheRead: usage?.cost?.cacheRead ?? 0,
        cacheWrite: usage?.cost?.cacheWrite ?? 0,
        total: row.costUsd ?? usage?.cost?.total ?? 0,
      },
    }])
  })
  const full = sumTokenUsage(usages)
  // Auxiliary usage contributes to totals, never to conversational context.
  const lastConversationIndex = ordered.findLastIndex(row =>
    !['cache_warm', 'decision', 'image_generation', 'compaction'].includes((row.payload as { kind?: string } | undefined)?.kind ?? ''))
  const lastFullUsage = lastConversationIndex >= 0 ? usages[lastConversationIndex] : undefined
  return {
    attempts: ordered.length,
    inputTokens: full.input + full.cacheRead + full.cacheWrite,
    outputTokens: full.output,
    totalTokens: full.totalTokens,
    contextTokens: lastFullUsage?.totalTokens ?? 0,
    costUsd: full.cost.total,
    knownCostRequests: ordered.filter(row => {
      const payload = row.payload as { usage?: PiUsage } | undefined
      const cost = row.costUsd ?? payload?.usage?.cost?.total
      return typeof cost === 'number' && Number.isFinite(cost)
    }).length,
    unknownCostRequests: ordered.filter(row => {
      const payload = row.payload as { metering?: { status: string }; usage?: PiUsage } | undefined
      return ['partial', 'unavailable'].includes(payload?.metering?.status ?? '')
        || (row.costUsd === undefined && payload?.usage?.cost?.total === undefined)
    }).length,
    estimatedCostRequests: ordered.filter(row => ['estimated', 'pi_sdk_estimate'].includes((row.payload as { costSource?: string } | undefined)?.costSource ?? '')).length,
    cacheReadTokens: full.cacheRead,
    cacheCreationTokens: full.cacheWrite,
    full,
    lastFullUsage,
  }
}
