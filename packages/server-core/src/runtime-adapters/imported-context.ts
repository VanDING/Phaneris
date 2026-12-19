import type { RuntimeEvent } from '@phaneris/shared/durable-runtime'
import type { DurableRuntime } from '../durable-runtime/index.js'
import { redactDurablePayload } from '../durable-runtime/index.js'
import { modelHistoryText } from '../sessions/reference-context.js'

// Imported history supplies model context only. It cannot authorize a dispatch or replay.
export function importHistoryContext(
  runtime: DurableRuntime,
  workspaceRootPath: string,
  sessionId: string,
  messages: import('@phaneris/core/types').Message[],
  importedAt = Date.now(),
): number[] {
  const operationId = `history-import:${sessionId}`
  const events: RuntimeEvent[] = messages.flatMap((message, index) => {
    const kind = message.toolUseId
      ? 'tool'
      : message.role === 'user'
        ? 'user'
        : message.role === 'assistant'
          ? 'assistant'
          : undefined
    if (!kind) return []
    return [{
      eventId: `${operationId}:${index}:${message.toolUseId ?? message.id}`,
      sessionId,
      turnId: message.turnId,
      operationId,
      type: 'history_context_imported' as const,
      schemaVersion: 1 as const,
      modelVisible: true,
      partial: false,
      payload: redactDurablePayload({
        provenance: 'imported_history_unverified',
        dispatchEvidence: false,
        kind,
        messageId: message.id,
        // Imported turns have no local admission record. Preserve both views here.
        content: kind === 'user' ? modelHistoryText(message) : message.content,
        ...(kind === 'user' && message.references && { body: message.content, references: message.references }),
        toolCallId: message.toolUseId,
        toolName: message.toolName,
        args: message.toolInput,
        result: message.toolResult,
        isError: message.isError ?? message.toolStatus === 'error',
        hasOutcome: (message.toolStatus === 'completed' || message.toolStatus === 'error')
          && message.toolResult !== undefined,
      }),
      createdAt: message.timestamp || importedAt,
    }]
  })
  return events.length > 0 ? runtime.evidence.appendExternalFacts(workspaceRootPath, events) : []
}
