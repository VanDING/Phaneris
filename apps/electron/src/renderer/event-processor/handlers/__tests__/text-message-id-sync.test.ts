import { describe, expect, it } from 'bun:test'
import type { Message } from '../../../../shared/types'
import { processEvent } from '../../processor'
import { handleTextComplete } from '../text'
import type { SessionState, TextCompleteEvent } from '../../types'

function makeState(messages: any[]): SessionState {
  return {
    session: {
      id: 'session-1',
      messages,
      lastMessageAt: Date.now(),
    } as any,
    streaming: null,
  }
}

describe('handleTextComplete messageId synchronization', () => {
  const historicalReply = {
    id: 'history',
    role: 'assistant',
    content: 'An answer to a closed topic',
    turnId: 'pi-turn-4__m0',
    isIntermediate: false,
    timestamp: 100,
  } satisfies Message

  it('keeps tool-only output empty when a historical reply has the same turnId', () => {
    const state = makeState([historicalReply])
    const event: TextCompleteEvent = {
      type: 'text_complete',
      sessionId: 'session-1',
      turnId: historicalReply.turnId,
      messageId: 'current-tool-step',
      timestamp: 200,
      text: '',
      isIntermediate: true,
      outputBlocks: [{ type: 'tool-call', callId: 'tool-1', toolName: 'assistant_work', content: '{}' }],
    }

    const next = processEvent(state, event).state

    expect(next.session.messages).toHaveLength(2)
    expect(next.session.messages[0]).toBe(historicalReply)
    expect(next.session.messages[1]).toMatchObject({
      id: event.messageId,
      content: '',
      timestamp: event.timestamp,
      isIntermediate: true,
      outputBlocks: event.outputBlocks,
    })
  })

  it('upserts an exact message ID without overwriting an older response or a newer stream', () => {
    const event: TextCompleteEvent = {
      type: 'text_complete',
      sessionId: 'session-1',
      turnId: historicalReply.turnId,
      messageId: 'current-reply',
      timestamp: 200,
      text: 'Answer to the current request',
    }
    const history = makeState([historicalReply])
    const first = processEvent(history, event).state
    const streaming = processEvent(first, {
      type: 'text_delta', sessionId: 'session-1', turnId: historicalReply.turnId, delta: 'New unfinished answer',
    }).state
    const replay = processEvent(streaming, event).state

    expect(replay.session.messages).toHaveLength(3)
    expect(replay.session.messages[0]).toBe(historicalReply)
    expect(replay.session.messages[1]).toMatchObject({ id: event.messageId, content: event.text })
    expect(replay.session.messages[2]).toBe(streaming.session.messages[2])
    expect(replay.streaming).toBe(streaming.streaming)
  })

  it('never uses or finalizes a different turn’s live text for an empty completion', () => {
    const streaming = processEvent(makeState([historicalReply]), {
      type: 'text_delta', sessionId: 'session-1', turnId: 'another-turn', delta: 'Text still streaming elsewhere',
    }).state
    const next = processEvent(streaming, {
      type: 'text_complete',
      sessionId: 'session-1',
      turnId: historicalReply.turnId,
      messageId: 'current-tool-step',
      text: '',
      isIntermediate: true,
    }).state

    expect(next.session.messages).toHaveLength(3)
    expect(next.session.messages[0]).toBe(historicalReply)
    expect(next.session.messages[1]).toBe(streaming.session.messages[1])
    expect(next.session.messages[2]).toMatchObject({ id: 'current-tool-step', content: '' })
    expect(next.streaming).toBe(streaming.streaming)
  })

  it('keeps interleaved text and thinking in their own streaming messages', () => {
    let state = processEvent(makeState([]), {
      type: 'text_delta', sessionId: 'session-1', turnId: 'turn-1', delta: 'First answer',
    }).state
    state = processEvent(state, {
      type: 'thinking_delta', sessionId: 'session-1', turnId: 'turn-2', delta: 'Second thought', blockIndex: 0, complete: false,
    }).state
    state = processEvent(state, {
      type: 'text_delta', sessionId: 'session-1', turnId: 'turn-1', delta: ' continued',
    }).state
    const next = processEvent(state, {
      type: 'text_complete', sessionId: 'session-1', turnId: 'turn-2', messageId: 'thinking-only', text: '', isIntermediate: true,
    }).state

    expect(next.session.messages).toHaveLength(2)
    expect(next.session.messages[0]).toMatchObject({ turnId: 'turn-1', content: 'First answer continued', isStreaming: true })
    expect(next.session.messages[1]).toMatchObject({
      id: 'thinking-only', turnId: 'turn-2', content: '',
      outputBlocks: [{ type: 'thinking', content: 'Second thought' }],
    })
    expect(next.streaming).toBe(state.streaming)
  })

  it('overwrites existing streaming message id with authoritative messageId', () => {
    const state = makeState([
      {
        id: 'msg-local-temp-1',
        role: 'assistant',
        content: 'partial',
        isStreaming: true,
        isPending: true,
        turnId: 'turn-1',
        timestamp: 100,
      },
    ])

    const event: TextCompleteEvent = {
      type: 'text_complete',
      sessionId: 'session-1',
      text: 'final response',
      turnId: 'turn-1',
      messageId: 'msg-main-1',
      timestamp: 200,
    }

    const next = handleTextComplete(state, event)
    const msg = next.session.messages[0] as any

    expect(msg.id).toBe('msg-main-1')
    expect(msg.content).toBe('final response')
    expect(msg.isStreaming).toBe(false)
    expect(msg.isPending).toBe(false)
    expect(msg.timestamp).toBe(200)
  })

  it('uses authoritative messageId when creating message in race path', () => {
    const state = makeState([])

    const event: TextCompleteEvent = {
      type: 'text_complete',
      sessionId: 'session-1',
      text: 'created from complete',
      turnId: 'turn-race',
      messageId: 'msg-main-race',
      timestamp: 300,
    }

    const next = handleTextComplete(state, event)
    expect(next.session.messages).toHaveLength(1)
    expect((next.session.messages[0] as any).id).toBe('msg-main-race')
  })

  it('keeps backward compatibility when messageId is missing', () => {
    const state = makeState([])

    const event: TextCompleteEvent = {
      type: 'text_complete',
      sessionId: 'session-1',
      text: 'legacy payload',
      turnId: 'turn-legacy',
      timestamp: 400,
    }

    const next = handleTextComplete(state, event)
    const id = (next.session.messages[0] as any).id as string

    expect(id.startsWith('msg-')).toBe(true)
    expect(id).not.toBe('')
  })
})
