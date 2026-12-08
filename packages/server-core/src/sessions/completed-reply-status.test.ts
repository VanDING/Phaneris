import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AssistantTurnResult } from '@phaneris/core'
import type { SessionEvent } from '@phaneris/shared/protocol'
import { loadSession } from '@phaneris/shared/sessions/storage'
import { getDefaultStatusConfig, saveStatusConfig } from '@phaneris/shared/statuses/storage'
import type { DurableRunStopReason } from '../durable-runtime/coordinator'
import { createManagedSession, SessionManager } from './SessionManager'

describe('session status after a reply', () => {
  let rootPath: string
  let manager: SessionManager

  beforeEach(() => {
    rootPath = mkdtempSync(join(tmpdir(), 'phaneris-reply-status-'))
    manager = new SessionManager()
    manager['decisionFeatureActive'] = () => false
  })

  afterEach(async () => {
    await manager.cleanup()
    rmSync(rootPath, { recursive: true, force: true })
  })

  function start(sessionStatus?: string) {
    const workspace = { id: 'workspace', name: 'Workspace', slug: 'workspace', rootPath, createdAt: 1 }
    const session = createManagedSession({ id: 'chat', sessionStatus }, workspace, { messagesLoaded: true })
    manager['registerManagedSession'](session)
    const events: string[] = []
    const outcomes: AssistantTurnResult[] = []
    manager.setEventSink((_channel, _target, event) => {
      const status = event as SessionEvent
      events.push(status.type)
      if (status.type === 'turn_settled') outcomes.push(status.turnResult)
    })
    const runtime = manager['execution']
    const handle = runtime.begin({ sessionId: session.id, workspaceRootPath: rootPath })
    session.turnStartMessageCount = session.messages.length
    runtime.accept(handle, { operationId: 'run', userMessageId: 'input', userMessage: 'Hello' })
    // Runtime observers run asynchronously after the durable commit.
    const project = mock(manager['applyRuntimeSettlement'].bind(manager))
    manager['applyRuntimeSettlement'] = project
    return {
      session, events, outcomes,
      reply: (isIntermediate = false) => manager['processEvent'](session, {
        type: 'text_complete', text: 'Reply', turnId: 'input', isIntermediate,
      }),
      async finish(reason: DurableRunStopReason = 'complete') {
        await runtime.finish(handle, reason, { advanceQueue: false })
        expect(project).toHaveBeenCalledTimes(1)
        await project.mock.results[0]!.value
      },
    }
  }

  it.each([
    ['foreground', true, 'todo'],
    ['background', false, undefined],
  ] as const)('persists and broadcasts Needs Review in the %s', async (_label, viewing, status) => {
    const turn = start(status)
    if (viewing) manager.setActiveViewingSession(turn.session.id, turn.session.workspace.id)
    await turn.reply()
    await turn.finish()
    expect(turn.events.filter(type => type === 'session_status_changed' || type === 'complete'))
      .toEqual(['session_status_changed', 'complete'])
    const stored = loadSession(rootPath, turn.session.id)
    expect(stored?.sessionStatus).toBe('needs-review')
    expect(stored?.hasUnread === true).toBe(!viewing)
  })

  it.each(['interrupted', 'error', 'timeout'] as const)('keeps Todo when the run ends with %s', async reason => {
    const turn = start('todo')
    await turn.reply()
    await turn.finish(reason)
    expect(turn.session.sessionStatus).toBe('todo')
  })

  it('keeps Todo when only an intermediate reply follows a previous final reply', async () => {
    const turn = start('todo')
    turn.session.messages.push({ id: 'old', role: 'assistant', content: 'Previous reply', timestamp: 1 })
    turn.session.turnStartMessageCount = turn.session.messages.length
    await turn.reply(true)
    await turn.finish()
    expect(turn.session.sessionStatus).toBe('todo')
    expect(turn.outcomes[0]?.final).toBeUndefined()
    expect(turn.outcomes[0]?.recentProgressMessageId).toBeTruthy()
  })

  it('waits for queued work to finish', async () => {
    const turn = start('todo')
    manager['execution'].enqueue(turn.session.id, { message: 'Next', messageId: 'next' })
    await turn.reply()
    await turn.finish()
    expect(turn.session.sessionStatus).toBe('todo')
    expect(turn.outcomes[0]?.final?.text).toBe('Reply')
  })

  it('respects a status selected during execution', async () => {
    const turn = start('todo')
    await turn.reply()
    await manager.setSessionStatus(turn.session.id, 'backlog')
    await turn.finish()
    expect(turn.session.sessionStatus).toBe('backlog')
  })

  it('respects a workspace that removed Needs Review', async () => {
    const config = getDefaultStatusConfig()
    saveStatusConfig(rootPath, { ...config, statuses: config.statuses.filter(status => status.id !== 'needs-review') })
    const turn = start('todo')
    await turn.reply()
    await turn.finish()
    expect(turn.session.sessionStatus).toBe('todo')
  })
})
