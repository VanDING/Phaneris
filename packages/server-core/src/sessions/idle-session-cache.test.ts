import { PiRuntimeDriver } from '../runtime-adapters/pi-driver'
import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getSessionPath } from '@phaneris/shared/sessions'
import { createManagedSession, SessionManager } from './SessionManager'

test('idle eviction flushes pending changes and reloads the complete transcript', async () => {
  const rootPath = mkdtempSync(join(tmpdir(), 'craft-idle-reload-'))
  const runtime = new SessionManager() as any
  const now = Date.now()
  const session = createManagedSession({ id: 'reload', name: 'saved title' }, { id: 'ws', rootPath } as any, {
    messagesLoaded: true, lastAccessAt: now - 20 * 60_000,
    messages: [{ id: 'a', role: 'assistant', content: '完整内容 🌍', timestamp: 1 }],
  })
  ;(runtime as any).registerManagedSession(session)
  try {
    runtime.enqueuePersist(session)
    await runtime.releaseIdleSessions(now)
    expect(session.messagesLoaded).toBe(false)
    expect(session.messages).toEqual([])
    await runtime.ensureMessagesLoaded(session)
    expect(session.messagesLoaded).toBe(true)
    expect(session.messages.map((message: { id: string; content: string }) => [message.id, message.content]))
      .toEqual([['a', '完整内容 🌍']])
    expect(session.name).toBe('saved title')
  } finally {
    await runtime.flushSession(session.id)
    // Release the durable-runtime SQLite handles; Windows cannot delete an
    // open .db/.db-wal/.db-shm while the runtime still owns them.
    await runtime.cleanup()
    rmSync(rootPath, { recursive: true, force: true })
  }
})

test('idle cleanup protects running work and retires eligible runtime resources', async () => {
  const manager = new SessionManager()
  const runtime = manager as any
  const now = Date.now()
  const workspace = { id: 'test', name: 'test', rootPath: '/tmp/unused-idle-test', createdAt: now }
  const make = (id: string) => createManagedSession({ id }, workspace as any, {
    messagesLoaded: true,
    lastAccessAt: now - 20 * 60_000,
    messages: [{ id: `message-${id}`, role: 'assistant', content: 'saved answer', timestamp: 1 }],
  })
  const idle = make('idle')
  const running = make('running')
  true && (runtime as any).execution.begin({ sessionId: running.id, workspaceRootPath: running.workspace.rootPath })
  const pending = make('pending')
  ;(runtime as any).execution.installDriver(pending.id, new PiRuntimeDriver({ canHibernate: () => false } as any))
  let disposed = 0
  ;(runtime as any).execution.installDriver(idle.id, new PiRuntimeDriver({ canHibernate: () => true, disposeForRestart: async () => { disposed++ } } as any))
  ;(runtime as any).registerManagedSession(idle)
  ;(runtime as any).registerManagedSession(running)
  ;(runtime as any).registerManagedSession(pending)
  runtime.flushSession = async () => {}
  await runtime.releaseIdleSessions(now)
  expect(disposed).toBe(1)
  expect(idle.runtime.agent).toBeNull()
  expect(idle.messagesLoaded).toBe(false)
  expect(idle.messages).toEqual([])
  expect(idle.messageCount).toBe(1)
  expect(running.messagesLoaded).toBe(true)
  expect(pending.messagesLoaded).toBe(true)
})

test('a session accessed during flush is not evicted', async () => {
  const manager = new SessionManager()
  const runtime = manager as any
  const now = Date.now()
  const session = createManagedSession({ id: 'raced' }, { id: 'ws', rootPath: '/tmp/unused-idle-test' } as any, {
    messagesLoaded: true, lastAccessAt: now - 20 * 60_000,
    messages: [{ id: 'a', role: 'assistant', content: 'keep', timestamp: 1 }],
  })
  ;(runtime as any).registerManagedSession(session)
  runtime.flushSession = async () => { session.lastAccessAt = now }
  await runtime.releaseIdleSessions(now)
  expect(session.messagesLoaded).toBe(true)
  expect(session.messages).toHaveLength(1)
})

test('a failed idle write retains its transcript while other sessions can be evicted', async () => {
  const runtime = new SessionManager()
  const now = Date.now()
  const rootPath = mkdtempSync(join(tmpdir(), 'phaneris-idle-write-'))
  const workspace = { id: 'ws', name: 'Workspace', slug: 'ws', rootPath, createdAt: now }
  const idle = (id: string) => createManagedSession({ id }, workspace, {
    messagesLoaded: true, lastAccessAt: now - 20 * 60_000,
    messages: [{ id: 'a', role: 'assistant', content: id, timestamp: 1 }],
  })
  const blocked = idle('idle-blocked')
  const healthy = idle('idle-healthy')
  try {
    const sessionDir = getSessionPath(rootPath, blocked.id)
    mkdirSync(sessionDir, { recursive: true })
    const obstruction = join(sessionDir, 'tmp')
    // A file in place of the writer's temporary directory fails on Windows and POSIX.
    writeFileSync(obstruction, 'blocked', { flag: 'wx' })
    try {
      for (const session of [blocked, healthy]) {
        runtime['registerManagedSession'](session)
        runtime['enqueuePersist'](session)
      }
      await runtime['releaseIdleSessions'](now)
      await expect(runtime.flushSession(blocked.id)).rejects.toThrow()
      expect(blocked.messagesLoaded).toBe(true)
      expect(blocked.messages.map(message => message.content)).toEqual([blocked.id])
      expect(healthy.messagesLoaded).toBe(false)
    } finally {
      unlinkSync(obstruction)
      runtime['enqueuePersist'](blocked)
    }
    await runtime['releaseIdleSessions'](now)
    expect(blocked.messagesLoaded).toBe(false)
    for (const session of [blocked, healthy]) {
      await runtime['ensureMessagesLoaded'](session)
      expect(session.messages.map(message => message.content)).toEqual([session.id])
    }
  } finally {
    await runtime.cleanup()
    rmSync(rootPath, { recursive: true, force: true })
  }
})

test('a new turn during runtime retirement retains its history', async () => {
  const runtime = new SessionManager() as any
  const now = Date.now()
  const session = createManagedSession({ id: 'resume' }, { id: 'ws', rootPath: '/tmp/unused-idle-test' } as any, {
    messagesLoaded: true, lastAccessAt: now - 20 * 60_000,
    messages: [{ id: 'a', role: 'assistant', content: 'keep', timestamp: 1 }],
  })
  let finish!: () => void
  let retiring!: () => void
  const started = new Promise<void>(resolve => { retiring = resolve })
  ;(runtime as any).execution.installDriver(session.id, new PiRuntimeDriver({ canHibernate: () => true, disposeForRestart: () => {
    retiring()
    return new Promise<void>(resolve => { finish = resolve })
  } } as any))
  ;(runtime as any).registerManagedSession(session)
  runtime.flushSession = async () => {}
  const sweep = runtime.releaseIdleSessions(now)
  await started
  expect(runtime.agentRefreshLocks.has(session.id)).toBe(true)
  true && (runtime as any).execution.begin({ sessionId: session.id, workspaceRootPath: session.workspace.rootPath })
  session.lastAccessAt = now
  finish()
  await sweep
  expect(session.messagesLoaded).toBe(true)
  expect(session.messages).toHaveLength(1)
  expect(runtime.agentRefreshLocks.has(session.id)).toBe(false)
})
