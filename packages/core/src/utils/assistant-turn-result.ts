import type { Message } from '../types/message.ts'

export function isAssistantResponseMessage(message: Message): boolean {
  return message.role === 'assistant' && !message.hidden && !message.isError && !message.isIntermediate
    && !message.isPending && !message.parentToolUseId
}

export function isFinalAssistantMessage(message: Message): boolean {
  return isAssistantResponseMessage(message) && !message.isStreaming
}

export interface AssistantTurnResult {
  reason: 'complete' | 'interrupted' | 'error' | 'timeout'
  final?: { messageId: string; text: string }
  recentProgressMessageId?: string
  planMessageId?: string
}

export function describeAssistantTurn(messages: readonly Message[], reason: AssistantTurnResult['reason']): AssistantTurnResult {
  const turn: AssistantTurnResult = { reason }
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]!
    if (!turn.final && reason === 'complete' && isFinalAssistantMessage(message)) {
      turn.final = { messageId: message.id, text: message.content }
    } else if (!turn.recentProgressMessageId && message.role === 'assistant' && !message.hidden
      && !message.parentToolUseId && message.isIntermediate && message.content.trim()) {
      turn.recentProgressMessageId = message.id
    } else if (!turn.planMessageId && message.role === 'plan' && !message.hidden) {
      turn.planMessageId = message.id
    }
  }
  return turn
}
