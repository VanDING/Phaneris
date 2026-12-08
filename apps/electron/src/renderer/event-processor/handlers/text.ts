/**
 * Text Event Handlers
 *
 * Handles text_delta and text_complete events.
 * Pure functions that return new state - no side effects.
 */

import type { SessionState, StreamingState, TextDeltaEvent, TextCompleteEvent, TextDiscardEvent } from '../types'
import { recordMessageTextUpdate } from '@phaneris/core/utils'
import type { Message } from '../../../shared/types'
import {
  findStreamingMessage,
  updateMessageAt,
  appendMessage,
  generateMessageId
} from '../helpers'

/** Discard only the failed attempt's unfinished text, never completed history. */
export function handleTextDiscard(state: SessionState, event: TextDiscardEvent): SessionState {
  return {
    session: {
      ...state.session,
      messages: state.session.messages.filter(m => !(
        m.role === 'assistant' && m.turnId === event.turnId && (m.isStreaming || m.isPending)
      )),
    },
    streaming: state.streaming?.turnId === event.turnId ? null : state.streaming,
  }
}

/**
 * Handle text_delta - accumulate streaming content
 *
 * Creates a new streaming message if none exists, otherwise updates existing.
 * Uses turnId for lookup, never position.
 */
export function handleTextDelta(
  state: SessionState,
  event: TextDeltaEvent
): SessionState {
  // Output may have been batched before a retry began. Only an explicit retry
  // lifecycle event can clear the backoff indicator.
  const { session, streaming } = state

  // Find existing streaming message by turnId
  const cachedIndex = streaming?.messageIndex
  const cachedMessage = cachedIndex === undefined ? undefined : session.messages[cachedIndex]
  const streamingIndex = cachedMessage?.id === streaming?.messageId
    && cachedMessage?.isStreaming
    && (!event.turnId || cachedMessage.turnId === event.turnId)
    ? cachedIndex!
    : findStreamingMessage(session.messages, event.turnId)

  const currentMessage = session.messages[streamingIndex]
  const nextStream = {
    content: (currentMessage?.content ?? '') + event.delta,
    turnId: event.turnId ?? currentMessage?.turnId,
    messageId: currentMessage?.id ?? generateMessageId(),
    messageIndex: currentMessage ? streamingIndex : session.messages.length,
  } satisfies StreamingState

  if (currentMessage) {
    const updatedSession = updateMessageAt(session, streamingIndex, { content: nextStream.content })
    recordMessageTextUpdate(session.messages, updatedSession.messages, streamingIndex)
    return { session: updatedSession, streaming: nextStream }
  }

  // No streaming message found - create new one
  // Don't update lastMessageAt for streaming messages (they're intermediate)
  const newMessage: Message = {
    id: nextStream.messageId,
    role: 'assistant',
    content: nextStream.content,
    timestamp: Date.now(),
    isStreaming: true,
    isPending: true,
    turnId: event.turnId,
  }

  return {
    session: appendMessage(session, newMessage, false),
    streaming: nextStream,
  }
}

/**
 * Handle text_complete - finalize the streaming message
 *
 * Sets isStreaming: false, isPending: false.
 * If message not found, CREATES it (fixes race condition bug).
 * The SDK text wins over partial text from the same message.
 */
export function handleTextComplete(
  state: SessionState,
  event: TextCompleteEvent
): SessionState {
  const { session, streaming } = state

  // SDK turn IDs can repeat after the agent restarts. A completed message
  // may only be updated by an event with its authoritative message ID.
  const committedIndex = event.messageId
    ? session.messages.findLastIndex(message => message.role === 'assistant' && message.id === event.messageId)
    : -1
  const msgIndex = committedIndex === -1 ? findStreamingMessage(session.messages, event.turnId) : committedIndex
  const existingMessage = session.messages[msgIndex]
  const resolvedContent = event.text || existingMessage?.content || ''
  const completesStream = (existingMessage && streaming?.messageId === existingMessage.id)
    || (committedIndex === -1 && streaming?.turnId === event.turnId)
  const pendingStream = completesStream ? null : streaming

  if (msgIndex !== -1) {
    // Update existing message with final content
    // Only update lastMessageAt for final (non-intermediate) messages
    const shouldUpdateTimestamp = !event.isIntermediate
    const updatedSession = updateMessageAt(session, msgIndex, {
      // Replace temporary renderer-generated ID with authoritative main-process ID
      // so branchFromMessageId always resolves against persisted session.jsonl.
      ...(event.messageId ? { id: event.messageId } : {}),
      content: resolvedContent,
      isStreaming: false,
      isPending: false,
      isIntermediate: event.isIntermediate,
      turnId: event.turnId,
      parentToolUseId: event.parentToolUseId,
      // Overwrite text_delta's Date.now() with main process monotonic timestamp
      // This ensures reload order matches live order
      ...(event.timestamp ? { timestamp: event.timestamp } : {}),
      // Full provider usage + request ordinal for trajectory per-request buckets.
      ...(event.usage ? { usage: event.usage } : {}),
      ...(event.requestSeq !== undefined ? { requestSeq: event.requestSeq } : {}),
      ...(event.promptSnapshot !== undefined ? { promptSnapshot: event.promptSnapshot } : {}),
      ...(event.contextSnapshot !== undefined ? { contextSnapshot: event.contextSnapshot } : {}),
      ...(event.assistantMetrics !== undefined ? { assistantMetrics: event.assistantMetrics } : {}),
      ...(event.outputBlocks !== undefined ? { outputBlocks: event.outputBlocks } : {}),
      ...(event.assistantTaskDispatches ? { assistantTaskDispatches: event.assistantTaskDispatches } : {}),
      durableOperationId: event.durableOperationId,
      durableSeq: event.durableSeq,
    }, shouldUpdateTimestamp)
    return { session: updatedSession, streaming: pendingStream }
  }

  // Message not found - CREATE IT
  // This handles the race condition where text_complete arrives
  // before text_delta's setSessions has been processed
  const newMessage: Message = {
    id: event.messageId ?? generateMessageId(),
    role: 'assistant',
    content: resolvedContent,
    timestamp: event.timestamp ?? Date.now(),
    isStreaming: false,
    isPending: false,
    isIntermediate: event.isIntermediate,
    turnId: event.turnId,
    parentToolUseId: event.parentToolUseId,
    usage: event.usage,
    requestSeq: event.requestSeq,
    promptSnapshot: event.promptSnapshot,
    contextSnapshot: event.contextSnapshot,
    assistantMetrics: event.assistantMetrics,
    outputBlocks: event.outputBlocks,
    ...(event.assistantTaskDispatches ? { assistantTaskDispatches: event.assistantTaskDispatches } : {}),
    durableOperationId: event.durableOperationId,
    durableSeq: event.durableSeq,
  }

  // Only update lastMessageAt for final (non-intermediate) messages
  const shouldUpdateTimestamp = !event.isIntermediate

  return {
    session: appendMessage(session, newMessage, shouldUpdateTimestamp),
    streaming: pendingStream,
  }
}
