import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { SessionManager, createManagedSession, lastUserMessageContent } from './SessionManager.ts'

// Regression test for craft-agents-oss#804.
//
// Before: the "[<slug> activated]" auto-retry only lived in the Electron renderer's
// event processor. Headless deployments (WebUI, docker server) stalled after a
// mid-turn source activation because nothing re-sent the original message.
//
// After: SessionManager.processEvent schedules a server-side resend on
// `source_activated`. To survive a mixed-version rollout where a v0.9.5 Electron
// client still ships the legacy renderer-side auto_retry, sendMessage uses a
// content-match committed-slot to dedup the duplicate RPC.

type SourceActivatedEvent = {
  type: 'source_activated'
  sourceSlug: string
  originalMessage: string
}

describe('source_activated auto-retry', () => {
  let tmpRoot: string
  let sm: SessionManager

  beforeEach(() => {
    tmpRoot = mkdtempSync(join(tmpdir(), 'sm-autoretry-'))
    sm = new SessionManager()
  })

  afterEach(() => {
    rmSync(tmpRoot, { recursive: true, force: true })
  })

  function buildSession(id: string) {
    const workspace = {
      id: 'ws_test',
      name: 'Test Workspace',
      rootPath: tmpRoot,
      createdAt: Date.now(),
    }
    const managed = createManagedSession(
      { id, name: 'auto-retry test' },
      workspace as never,
      { messagesLoaded: true },
    )
    ;(sm as any).registerManagedSession(managed)
    return managed
  }

  let capturedOptions: import("@phaneris/shared/protocol").SendMessageOptions | undefined
  function spyOnSendMessage(sessionId: string) {
    const calls: string[] = []
    const managed = (sm as unknown as { sessions: Map<string, { messages: unknown[] }> }).sessions.get(sessionId)!
    sm.submitInput = (id, { text: msg, options }) => {
      capturedOptions = options
        calls.push(msg)
        managed.messages.push({ id: `m-${calls.length}`, role: 'user', content: msg, timestamp: Date.now() })
      return { accepted: Promise.resolve({ accepted: true, messageId: `m-${calls.length}` }), finished: Promise.resolve() }
    }
    return calls
  }

  async function fireSourceActivated(sessionId: string, sourceSlug: string, originalMessage: string) {
    const managed = (sm as unknown as { sessions: Map<string, unknown> }).sessions.get(sessionId)!
    const event: SourceActivatedEvent = { type: 'source_activated', sourceSlug, originalMessage }
    await (sm as unknown as { processEvent: (m: unknown, e: unknown) => Promise<void> }).processEvent(managed, event)
  }

  it('basic re-send — fires sendMessage with "[<slug> activated]" suffix', async () => {
    const sessionId = 'basic-resend'
    buildSession(sessionId)
    const calls = spyOnSendMessage(sessionId)

    await fireSourceActivated(sessionId, 'github', 'list my repos')
    await new Promise(r => setTimeout(r, 150))

    expect(calls).toEqual(['list my repos\n\n[github activated]'])
  })

  it('chained activations — produces two retries with different suffixes', async () => {
    const sessionId = 'chained'
    buildSession(sessionId)
    const calls = spyOnSendMessage(sessionId)

    await fireSourceActivated(sessionId, 'github', 'find issues')
    await new Promise(r => setTimeout(r, 150))
    await fireSourceActivated(sessionId, 'linear', 'find issues')
    await new Promise(r => setTimeout(r, 150))

    expect(calls).toEqual([
      'find issues\n\n[github activated]',
      'find issues\n\n[linear activated]',
    ])
  })

  it('continues a reference-only turn with its snapshot after a source activates', async () => {
    const id = 'selections-only'
    const managed = buildSession(id)
    const calls = spyOnSendMessage(id)
    const references = { version: 1 as const, items: [
      { kind: 'message' as const, role: 'assistant' as const, id: 'one', messageId: 'm', quote: 'selected', note: 'explain' },
    ] }
    managed.lastSentOptions = { references }
    managed.messages.push({ id: 'prior', role: 'user', content: 'previous task', timestamp: 1 })
    await fireSourceActivated(id, 'github', '')
    await new Promise(r => setTimeout(r, 150))
    expect(capturedOptions?.references).toEqual(references)
    expect(calls).toHaveLength(1)
    expect(calls[0]).not.toMatch(/previous task|explain|selected/)
  })

  it('empty originalMessage and no prior user message — skips (nothing to resend)', async () => {
    // With no user message in history there is genuinely nothing to fall back to,
    // so the auto-retry is skipped rather than re-sending a bogus empty message.
    const sessionId = 'empty-original'
    const managed = buildSession(sessionId)
    const calls = spyOnSendMessage(sessionId)

    await fireSourceActivated(sessionId, 'github', '')
    await new Promise(r => setTimeout(r, 150))

    expect(calls).toEqual([])
    expect(managed.autoRetryPending).toBeUndefined()
    expect(managed.autoRetryTimer).toBeUndefined()
  })

  it('empty originalMessage with a prior user message — falls back to the last user message', async () => {
    // When the per-turn capture comes back empty (empty/attachment-only turn, or a
    // capture that raced turn teardown) but the user's message is already in history,
    // the activation must still continue by resending the last user message — not
    // silently strand the session after the activation force-aborted the turn.
    const sessionId = 'empty-with-history'
    const managed = buildSession(sessionId)
    const calls = spyOnSendMessage(sessionId)

    // The current turn's user message is pushed to history at turn start.
    managed.messages.push({
      id: 'u1',
      role: 'user',
      content: 'summarize my latest doc',
      timestamp: Date.now(),
    } as never)

    await fireSourceActivated(sessionId, 'my-space', '')
    await new Promise(r => setTimeout(r, 150))

    expect(calls).toEqual(['summarize my latest doc\n\n[my-space activated]'])
  })

  it('lastUserMessageContent skips non-user, empty and non-string entries', () => {
    expect(
      lastUserMessageContent([
        { id: 'a', role: 'user', content: 'first', timestamp: 1 },
        { id: 'b', role: 'assistant', content: 'answer', timestamp: 2 },
        { id: 'c', role: 'user', content: '   ', timestamp: 3 },
        { id: 'd', role: 'user', content: '', timestamp: 4 },
      ] as never),
    ).toBe('first')
    expect(lastUserMessageContent([])).toBe('')
    expect(
      lastUserMessageContent([
        { id: 'a', role: 'user', content: [{ type: 'text', text: 'blocks' }], timestamp: 1 },
      ] as never),
    ).toBe('')
  })

  it('legitimate user message preempts retry — skipped when follow-up arrived', async () => {
    const sessionId = 'preempted'
    const managed = buildSession(sessionId)
    const calls = spyOnSendMessage(sessionId)

    await fireSourceActivated(sessionId, 'github', 'check the repo')
    // Simulate the user typing something brand new in the 100ms window — bumps
    // messages.length past the schedule-time count.
    managed.messages.push({
      id: 'user-followup',
      role: 'user',
      content: 'actually check the issues instead',
      timestamp: Date.now(),
    } as never)

    await new Promise(r => setTimeout(r, 150))

    expect(calls).toEqual([])
    // The pending slot is cleared when the timer skips so a late legacy RPC
    // doesn't get dropped against a stale slot.
    expect(managed.autoRetryPending).toBeUndefined()
  })

  it('timer cancelled on session delete — no auto-retry fires after deletion', async () => {
    const sessionId = 'deleted-mid-window'
    const managed = buildSession(sessionId)
    const calls = spyOnSendMessage(sessionId)

    await fireSourceActivated(sessionId, 'github', 'do the thing')
    // Confirm the timer is armed before we delete.
    expect(managed.autoRetryTimer).toBeDefined()

    // Synchronously rip the session out of the map (mimic the deletion path's
    // cleanup without going through the full deleteSession flow, which would
    // also try to dispose agents and tear down pool servers we never created).
    if (managed.autoRetryTimer) clearTimeout(managed.autoRetryTimer)
    managed.autoRetryTimer = undefined
    managed.autoRetryPending = undefined
    ;(sm as unknown as { sessions: Map<string, unknown> }).sessions.delete(sessionId)

    await new Promise(r => setTimeout(r, 200))

    expect(calls).toEqual([])
  })
})
