import { sumTokenUsage } from '@phaneris/core/utils'
import type { PiUsage, Message } from '@phaneris/core/types'
import type { RuntimeEvent, ToolOutcome } from '@phaneris/shared/durable-runtime'
import type { RuntimeUsageRow } from '../durable-runtime/index.js'

export function indexSessionMessages(messages: Message[]): Map<string, Message> {
  const indexed = new Map(messages.map(message => [message.id, message]))
  if (indexed.size !== messages.length) throw new Error('Duplicate session message identity')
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

/** Restore committed facts by identity without consuming queued inputs or UI-only rows. */
export function projectCanonicalSessionMessages(events: RuntimeEvent[], messages: Message[]): Message[] {
  const byMessageId = indexSessionMessages(messages)
  const origins = new Map(events.filter(event => event.type === 'user_input_admitted').map(event => {
    const input = event.payload as { messageId: string; content?: string; inputSource?: Message['inputSource']; options?: Pick<Message, 'references' | 'badges'> }
    return [input.messageId, input] as const
  }))
  const byOperation = new Map<string, Message>()
  for (const row of messages) {
    if (row.role !== 'tool' || !row.durableOperationId || row.durableOperationId.startsWith('history-import:')) continue
    if (byOperation.has(row.durableOperationId)) throw new Error('Ambiguous tool operation')
    byOperation.set(row.durableOperationId, row)
  }
  const canonical: Message[] = []
  const canonicalToolIndex = new Map<string, number>()
  const ordered = [...events].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))

  for (const event of ordered) {
    if (!event.modelVisible || event.partial) continue
    if (event.type === 'history_context_imported') {
      const payload = event.payload as {
        kind?: unknown; messageId?: unknown; content?: unknown; toolCallId?: unknown
        body?: string; references?: Message['references']
        toolName?: unknown; args?: unknown; result?: unknown; isError?: unknown; hasOutcome?: unknown
      }
      if ((payload.kind === 'user' || payload.kind === 'assistant') && typeof payload.messageId === 'string' && typeof payload.content === 'string') {
        const cached = byMessageId.get(payload.messageId)
        canonical.push({ id: payload.messageId, timestamp: event.createdAt, turnId: event.turnId,
          ...cached, role: payload.kind, content: cached?.content ?? payload.body ?? payload.content,
          ...(payload.references && { references: cached?.references ?? payload.references }),
          durableOperationId: event.operationId, durableSeq: event.seq })
      } else if (payload.kind === 'tool' && typeof payload.toolCallId === 'string' && typeof payload.toolName === 'string') {
        if (typeof payload.messageId !== 'string') throw new Error('Missing imported message identity')
        const cached = byMessageId.get(payload.messageId)
        canonical.push({
          id: payload.messageId, role: 'tool', content: '', timestamp: event.createdAt,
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
        content: event.type === 'user_message_committed'
          ? cached?.content ?? admitted?.content ?? payload.content
          : payload.content,
        durableOperationId: event.operationId,
        durableSeq: event.seq,
      })
      continue
    }
    if (event.type === 'tool_call_observed') {
      const payload = event.payload as { providerToolCallId?: unknown; toolName?: unknown; args?: unknown; toolOperationId?: unknown }
      if (typeof payload.providerToolCallId !== 'string' || typeof payload.toolName !== 'string') continue
      if (typeof payload.toolOperationId !== 'string') throw new Error('Missing tool operation identity')
      const cached = byOperation.get(payload.toolOperationId)
      if (cached && cached.toolUseId !== payload.providerToolCallId) throw new Error('Conflicting tool call identity')
      canonicalToolIndex.set(payload.toolOperationId, canonical.length)
      canonical.push({
        id: `tool:${payload.toolOperationId}`, role: 'tool', content: '',
        timestamp: event.createdAt, turnId: event.turnId, toolStatus: 'unknown', ...cached,
        toolUseId: payload.providerToolCallId,
        toolName: payload.toolName,
        toolInput: payload.args && typeof payload.args === 'object' && !Array.isArray(payload.args)
          ? payload.args as Record<string, unknown>
          : cached?.toolInput,
        durableOperationId: payload.toolOperationId,
        durableSeq: event.seq,
      })
      continue
    }
    if (event.type === 'tool_outcome_committed') {
      const outcome = event.payload as ToolOutcome
      const index = canonicalToolIndex.get(outcome.operationId)
      if (index === undefined) continue
      const cached = canonical[index]!
      if (cached.toolUseId !== outcome.providerToolCallId) throw new Error('Conflicting tool outcome identity')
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

  const positions = new Map(canonical.map((message, index) => [message.id, index]))
  if (positions.size !== canonical.length) throw new Error('Multiple committed messages share an identity')
  // Product-only records stay after their previous stable anchor. Insert newly recovered
  // facts before the next matching anchor, or before any trailing queued inputs.
  const merged: Message[] = []
  let cursor = 0
  let afterAnchor = 0
  for (const row of messages) {
    const index = positions.get(row.id)
    if (index === undefined) { merged.push(row); continue }
    const fact = canonical[index]!
    if (fact.role !== row.role ||
        (row.durableOperationId && row.durableOperationId !== fact.durableOperationId)) {
      throw new Error('Conflicting session history at message ' + row.id)
    }
    // Concurrent resident notifications can update the snapshot in a different
    // order from commit. The stable id has already been emitted at its ledger position.
    if (index < cursor) continue
    while (cursor <= index) merged.push(canonical[cursor++]!)
    afterAnchor = merged.length
  }
  const queued = merged.findIndex((row, index) => index >= afterAnchor && !!row.isQueued)
  const tail = queued < 0 ? [] : merged.splice(queued)
  return merged.concat(canonical.slice(cursor), tail)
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
