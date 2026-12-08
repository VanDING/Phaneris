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
  const final = reason === 'complete' ? messages.findLast(isFinalAssistantMessage) : undefined
  const progress = messages.findLast(message => message.role === 'assistant' && !message.hidden
    && !message.parentToolUseId && message.isIntermediate && message.content.trim())
  const plan = messages.findLast(message => message.role === 'plan' && !message.hidden)
  return {
    reason,
    ...(final ? { final: { messageId: final.id, text: final.content } } : {}),
    ...(progress ? { recentProgressMessageId: progress.id } : {}),
    ...(plan ? { planMessageId: plan.id } : {}),
  }
}
