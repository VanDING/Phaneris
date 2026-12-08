import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import {
  getSessionFilePath,
  loadSession,
  writeSessionJsonl,
  type StoredSession,
} from '@phaneris/shared/sessions'
import type { StoredMessage } from '@phaneris/core/types'
import type { SessionEvent } from '@phaneris/shared/protocol'
import { SessionManager, createManagedSession } from './SessionManager.ts'

// Regression test for the silent-drop bug in persistSession:
//
//   On startup, sessions load with messagesLoaded=false and only get loaded
//   on first getSession(). The old persistSession early-returned in that
//   state to avoid wiping the JSONL with []. As a result, status/label/rename
//   changes on sessions the user hadn't opened since restart were never
//   written to disk and were lost on the next restart.
//
// The fix routes cold-session persists through ensureMessagesLoaded so the
// existing JSONL messages are loaded first, then the full record (with the
// new metadata) is enqueued. flushSession awaits the in-flight load+enqueue
// so durability holds for sync mutate-then-flush callers.

describe('cold-session metadata persistence', () => {
  let tmpRoot: string
  let sm: SessionManager

  beforeEach(() => {
    tmpRoot = mkdtempSync(join(tmpdir(), 'sm-cold-meta-'))
    sm = new SessionManager()
  })

  afterEach(async () => {
    await sm.cleanup()
    rmSync(tmpRoot, { recursive: true, force: true })
  })

  function buildWorkspace() {
    return {
      id: 'ws_test',
      name: 'Test Workspace',
      slug: 'ws_test',
      rootPath: tmpRoot,
      createdAt: Date.now(),
    }
  }

  // Seed a session JSONL on disk to simulate a session present from a
  // previous app run, then register it in the SessionManager with the
  // post-restart `messagesLoaded: false` state — i.e. metadata only.
  function seedColdSession(
    sessionId: string,
    opts: {
      name?: string
      sessionStatus?: string
      labels?: string[]
      messages?: StoredMessage[]
      unread?: boolean
    } = {},
  ) {
    const filePath = getSessionFilePath(tmpRoot, sessionId)
    mkdirSync(dirname(filePath), { recursive: true })
    const stored: StoredSession = {
      id: sessionId,
      workspaceRootPath: tmpRoot,
      name: opts.name ?? 'cold session',
      sessionStatus: opts.sessionStatus ?? 'todo',
      labels: opts.labels ?? [],
      createdAt: Date.now(),
      lastUsedAt: Date.now(),
      messages: opts.messages ?? [],
      hasUnread: opts.unread,
    } as StoredSession
    writeSessionJsonl(filePath, stored)

    const managed = createManagedSession(
      {
        id: sessionId,
        name: stored.name,
        sessionStatus: stored.sessionStatus,
        labels: stored.labels,
        createdAt: stored.createdAt,
        hasUnread: stored.hasUnread,
        messageCount: stored.messages.length,
      },
      buildWorkspace(),
      // messagesLoaded defaults to false — this is the cold-session state.
    )
    sm['registerManagedSession'](managed)
    return managed
  }

  function readDiskHeader(sessionId: string): Record<string, unknown> {
    const path = getSessionFilePath(tmpRoot, sessionId)
    const firstLine = readFileSync(path, 'utf-8').split('\n')[0]
    return JSON.parse(firstLine)
  }

  function readDiskMessageIds(sessionId: string): string[] {
    const path = getSessionFilePath(tmpRoot, sessionId)
    if (!existsSync(path)) return []
    const lines = readFileSync(path, 'utf-8').trim().split('\n').slice(1)
    return lines.map(l => JSON.parse(l)).map(m => m.id as string)
  }

  function makeUserMessage(id: string, content: string): StoredMessage {
    return { id, type: 'user', content, timestamp: Date.now() } as StoredMessage
  }

  it('setSessionStatus on a cold session is on disk after flushSession resolves', async () => {
    const sessionId = 'cold-status'
    seedColdSession(sessionId, { sessionStatus: 'todo' })

    await sm.setSessionStatus(sessionId, 'done')

    const header = readDiskHeader(sessionId)
    expect(header.sessionStatus).toBe('done')

    // Independently re-load from disk via the production loader to confirm
    // round-trip integrity.
    const reloaded = loadSession(tmpRoot, sessionId)
    expect(reloaded?.sessionStatus).toBe('done')
  })

  it('setSessionLabels on a cold session is on disk after flushSession resolves', async () => {
    const sessionId = 'cold-labels'
    seedColdSession(sessionId, { labels: [] })

    await sm.setSessionLabels(sessionId, ['urgent', 'bug'])

    const header = readDiskHeader(sessionId)
    expect(header.labels).toEqual(['urgent', 'bug'])

    const reloaded = loadSession(tmpRoot, sessionId)
    expect(reloaded?.labels).toEqual(['urgent', 'bug'])
  })

  it('renameSession on a cold session persists (with explicit flushSession)', async () => {
    const sessionId = 'cold-rename'
    seedColdSession(sessionId, { name: 'old name' })

    // renameSession does not flush internally; mirror the production order
    // (rename → flushSession). Without the cold-load fix, this assertion fails
    // because persistSession silently dropped the enqueue.
    await sm.renameSession(sessionId, 'new name')
    await sm.flushSession(sessionId)

    const header = readDiskHeader(sessionId)
    expect(header.name).toBe('new name')
  })

  it('cold-session persist preserves existing messages on disk', async () => {
    const sessionId = 'cold-preserve-msgs'
    const seededMessages = [
      makeUserMessage('m1', 'hello'),
      makeUserMessage('m2', 'world'),
      makeUserMessage('m3', 'three'),
    ]
    seedColdSession(sessionId, { messages: seededMessages })

    // Sanity: messages are on disk before mutation.
    expect(readDiskMessageIds(sessionId)).toEqual(['m1', 'm2', 'm3'])

    await sm.setSessionStatus(sessionId, 'done')

    // Header reflects the new status…
    expect(readDiskHeader(sessionId).sessionStatus).toBe('done')
    // …and the seeded messages survive (regression: original guard's intent).
    expect(readDiskMessageIds(sessionId)).toEqual(['m1', 'm2', 'm3'])
  })

  it('concurrent cold-session status changes serialize to last-writer-wins on disk', async () => {
    const sessionId = 'cold-concurrent'
    seedColdSession(sessionId, { sessionStatus: 'todo' })

    // Fire two mutations back-to-back without awaiting the first. Both flow
    // through the cold-persist path; ensureMessagesLoaded dedupes the load,
    // and the persistence queue debounces enqueues. Both calls must resolve
    // and disk must reflect the second value with no JSONL corruption.
    const p1 = sm.setSessionStatus(sessionId, 'in-progress')
    const p2 = sm.setSessionStatus(sessionId, 'done')
    await Promise.all([p1, p2])

    // Disk header has the last value.
    expect(readDiskHeader(sessionId).sessionStatus).toBe('done')

    // JSONL is well-formed: every line parses, none is empty.
    const lines = readFileSync(getSessionFilePath(tmpRoot, sessionId), 'utf-8')
      .trim()
      .split('\n')
    for (const line of lines) {
      expect(line.length).toBeGreaterThan(0)
      expect(() => JSON.parse(line)).not.toThrow()
    }
  })

  it('flushSession on a cold session returns only after the disk write lands', async () => {
    const sessionId = 'cold-flush-ordering'
    seedColdSession(sessionId, { sessionStatus: 'todo' })

    // Mirror the production pattern where a caller mutates and immediately
    // flushes (e.g. setSessionStatus, or any UI flow that quits the app
    // right after a metadata change). The disk must reflect the new value
    // by the time flushSession resolves — no debounce window.
    const managed = (sm as unknown as { sessions: Map<string, { sessionStatus?: string }> })
      .sessions.get(sessionId)!
    managed.sessionStatus = 'cancelled'
    ;(sm as unknown as { persistSession: (m: unknown) => void }).persistSession(managed)
    await sm.flushSession(sessionId)

    expect(readDiskHeader(sessionId).sessionStatus).toBe('cancelled')
  })
  it('archives a cold session without rewriting its conversation', async () => {
    const chat = seedColdSession('cold-archive', { unread: true, messages: [makeUserMessage('input', 'Keep this')] })
    await sm.archiveSession(chat.id)
    expect(chat.messagesLoaded).toBe(false)
    expect(chat.isArchived).toBe(true)
    expect(readDiskHeader(chat.id)).toMatchObject({ isArchived: true })
    expect(readDiskMessageIds(chat.id)).toEqual(['input'])

    await sm.unarchiveSession(chat.id)
    expect(readDiskHeader(chat.id)).toMatchObject({ isArchived: false })
    expect(readDiskHeader(chat.id).archivedAt).toBeUndefined()
  })

  it('marks only committed, visible and idle chats read, and broadcasts their metadata', async () => {
    seedColdSession('eligible', {
      unread: true,
      messages: [{ id: 'reply', type: 'assistant', content: 'Done', timestamp: 1 }],
    })
    seedColdSession('archived', { unread: true }).isArchived = true
    seedColdSession('hidden', { unread: true }).hidden = true
    seedColdSession('other-workspace', { unread: true }).workspace = { ...buildWorkspace(), id: 'other' }
    const active = seedColdSession('processing', { unread: true })
    active.runtime = { ...active.runtime, isProcessing: true }
    seedColdSession('failed', { unread: true })
    const repository = sm['productRepository']
    const commitMetadata = repository.commitMetadata.bind(repository)
    repository.commitMetadata = (...args) => args[1] === 'failed'
      ? Promise.reject(new Error('Injected write failure'))
      : commitMetadata(...args)

    const changes: SessionEvent[] = []
    sm.setEventSink((_channel, _target, payload) => {
      const event = payload as SessionEvent
      if (event.type === 'session_metadata_changed') changes.push(event)
    })

    expect(await sm.markAllSessionsRead('ws_test')).toEqual({ changedIds: ['eligible'], failedIds: ['failed'] })
    expect(changes).toEqual([expect.objectContaining({
      sessionId: 'eligible',
      changes: { hasUnread: false, lastReadMessageId: 'reply' },
    })])
    expect(readDiskHeader('eligible')).toMatchObject({ hasUnread: false, lastReadMessageId: 'reply' })
    expect(readDiskMessageIds('eligible')).toEqual(['reply'])
    expect(sm.getUnreadSummary().byWorkspace.ws_test).toBe(2)
    for (const id of ['archived', 'hidden', 'other-workspace', 'processing', 'failed']) {
      expect(readDiskHeader(id).hasUnread).toBe(true)
    }
  })
})
