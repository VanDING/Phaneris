import { describe, expect, it } from 'bun:test'
import { groupMessagesByTurn, reuseStableTurns } from '@phaneris/ui/chat/turn-utils'
import { handleUserMessage } from '../session'
import type { SessionState, UserMessageEvent } from '../../types'

function makeState(messages: any[]): SessionState {
  return {
    session: {
      id: 'session-1',
      messages,
      lastMessageAt: 0,
      isProcessing: true,
    } as any,
    streaming: null,
  }
}

function processingEvent(timestamp: number): UserMessageEvent {
  return {
    type: 'user_message',
    sessionId: 'session-1',
    message: {
      id: 'backend-follow-up',
      role: 'user',
      content: 'follow up',
      timestamp,
    },
    status: 'processing',
    optimisticMessageId: 'optimistic-follow-up',
  }
}

describe('handleUserMessage queued replay', () => {
  it('keeps a separate submission with identical text when no identity matches', () => {
    const event = { ...processingEvent(300), optimisticMessageId: undefined }
    const local = { ...event.message, timestamp: 200, id: 'optimistic', isPending: true }
    const result = handleUserMessage(makeState([local]), event)
    expect(result.state.session.messages.map(m => m.id)).toEqual(['optimistic', event.message.id])
    const replay = handleUserMessage(result.state, event)
    expect(replay.state.session.messages).toHaveLength(2)
    expect(replay.state.session.messages[0]?.isPending).toBe(true)
  })

  it('reconciles selection-only receipts by identity and never merges two empty bodies by time', () => {
    const event = processingEvent(300)
    event.message.content = ''
    event.message.references = { version: 1, items: [
      { kind: 'message', role: 'assistant', messageId: 'answer', id: 'one', quote: 'first paragraph', note: 'expand' },
    ] }
    const optimistic = { ...event.message, timestamp: 200, id: event.optimisticMessageId, references: undefined }
    const state = makeState([optimistic])
    const previous = groupMessagesByTurn(state.session.messages)
    const confirmed = handleUserMessage(state, event)
    const turns = reuseStableTurns(previous, groupMessagesByTurn(confirmed.state.session.messages))
    expect(turns).toHaveLength(1)
    expect(turns[0]?.type === 'user' && turns[0].message.references).toEqual(event.message.references)
    const other = handleUserMessage(state, { ...event, optimisticMessageId: undefined })
    expect(other.state.session.messages).toHaveLength(2)
  })

  it('keeps canonical automation metadata when a visible input is confirmed and regrouped', () => {
    const event = processingEvent(300)
    event.message.inputSource = { kind: 'automation', automationId: 'abc123', trigger: 'manual', triggeredAt: 190 }
    const state = makeState([{ ...event.message, id: event.optimisticMessageId, inputSource: undefined }])
    const previous = groupMessagesByTurn(state.session.messages)
    const next = handleUserMessage(state, event)
    const [turn] = reuseStableTurns(previous, groupMessagesByTurn(next.state.session.messages))
    expect(turn?.type === 'user' && turn.message.inputSource).toEqual(event.message.inputSource)
  })

  it('applies the canonical replay timestamp without replacing the optimistic id', () => {
    const state = makeState([
      {
        id: 'optimistic-follow-up',
        role: 'user',
        content: 'follow up',
        timestamp: 200,
        isPending: false,
        isQueued: true,
      },
    ])

    const next = handleUserMessage(state, processingEvent(300))
    const message = next.state.session.messages[0]

    expect(message.id).toBe('optimistic-follow-up')
    expect(message.timestamp).toBe(300)
    expect(message.isPending).toBe(false)
    expect(message.isQueued).toBe(false)
  })

  it('keeps the completed prior answer above the replayed message in live grouping', () => {
    const state = makeState([
      { id: 'initial-user', role: 'user', content: 'question', timestamp: 100 },
      {
        id: 'optimistic-follow-up',
        role: 'user',
        content: 'follow up',
        timestamp: 200,
        isQueued: true,
      },
      {
        id: 'prior-answer',
        role: 'assistant',
        content: 'complete answer',
        timestamp: 250,
      },
    ])

    const next = handleUserMessage(state, processingEvent(300))
    const turns = groupMessagesByTurn(next.state.session.messages)

    expect(turns.map(turn => turn.type)).toEqual(['user', 'assistant', 'user'])
    const assistantTurn = turns[1]
    expect(assistantTurn?.type).toBe('assistant')
    if (assistantTurn?.type === 'assistant') {
      expect(assistantTurn.response?.text).toBe('complete answer')
    }
  })

  it('ignores a late queued event after the message is already processing', () => {
    const state = makeState([
      {
        id: 'optimistic-follow-up',
        role: 'user',
        content: 'follow up',
        timestamp: 300,
        isQueued: false,
      },
    ])
    const lateQueuedEvent: UserMessageEvent = {
      ...processingEvent(200),
      status: 'queued',
    }

    const next = handleUserMessage(state, lateQueuedEvent)

    expect(next.state).toBe(state)
    expect(next.state.session.messages[0]?.timestamp).toBe(300)
    expect(next.state.session.messages[0]?.isQueued).toBe(false)
  })
})
