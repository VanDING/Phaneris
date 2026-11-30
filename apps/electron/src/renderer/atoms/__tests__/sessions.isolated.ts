import { afterEach, describe, expect, it } from 'bun:test'
import { createStore } from 'jotai'
import type { Message, Session } from '../../../shared/types'
import {
  sessionAtomFamily,
  sessionMetaMapAtom,
  sessionIdsAtom,
  loadedSessionsAtom,
  ensureSessionMessagesLoadedAtom,
  forceSessionMessagesReloadAtom,
  refreshSessionsMetadataAtom,
  initializeSessionsAtom,
  replaceLoadedSessionAtom,
  updateSessionAtom,
  pinSessionCacheAtom,
  pruneSessionCacheAtom,
} from '../sessions'

function msg(id: string, role: Message['role'] = 'user'): Message {
  return {
    id,
    role,
    content: `content:${id}`,
    timestamp: Date.now(),
  }
}

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: overrides.id ?? 'session-1',
    workspaceId: overrides.workspaceId ?? 'workspace-1',
    messages: overrides.messages ?? [],
    permissionMode: overrides.permissionMode ?? 'ask',
    supportsBranching: overrides.supportsBranching ?? true,
    ...overrides,
  } as Session
}

describe('session message loading atoms', () => {
  const originalWindow = globalThis.window

  it('merges full history with live updates even when streaming finishes during the read', async () => {
    const store = createStore()
    const readStarted = Promise.withResolvers<void>()
    const history = Promise.withResolvers<Session>()
    globalThis.window = {
      electronAPI: {
        getSessionMessages: () => {
          readStarted.resolve()
          return history.promise
        },
      },
    } as unknown as typeof window
    store.set(sessionAtomFamily('race'), makeSession({ id: 'race', isProcessing: true }))
    const pending = store.set(ensureSessionMessagesLoadedAtom, 'race')
    await readStarted.promise
    store.set(sessionAtomFamily('race'), makeSession({ id: 'race', isProcessing: false, messages: [{ ...msg('answer', 'assistant'), content: 'complete' }, msg('new')] }))
    history.resolve(makeSession({ id: 'race', messages: [msg('history'), { ...msg('answer', 'assistant'), content: 'partial' }] }))
    const result = await pending
    expect(result?.messages.map(m => m.id)).toEqual(['history', 'answer', 'new'])
    expect(result?.messages[1]?.content).toBe('complete')
  })

  afterEach(() => {
    if (originalWindow) {
      globalThis.window = originalWindow
    } else {
      // @ts-expect-error test cleanup for window shim
      delete globalThis.window
    }
  })

  it('replaceLoadedSessionAtom marks authoritative full sessions as loaded', () => {
    const store = createStore()
    const sessionId = 'session-1'

    store.set(replaceLoadedSessionAtom, makeSession({
      id: sessionId,
      messages: [msg('m1'), msg('m2', 'assistant')],
    }))

    expect(store.get(loadedSessionsAtom).has(sessionId)).toBe(true)
    expect(store.get(sessionAtomFamily(sessionId))?.messages.map((message) => message.id)).toEqual(['m1', 'm2'])
    expect(store.get(sessionMetaMapAtom).get(sessionId)?.messageCount).toBe(2)
  })

  it('forceSessionMessagesReloadAtom reloads an empty-but-loaded session', async () => {
    const store = createStore()
    const sessionId = 'session-1'
    const calls: string[] = []

    globalThis.window = {
      electronAPI: {
        getSessionMessages: async (id: string) => {
          calls.push(id)
          return makeSession({
            id,
            messages: [msg('m1'), msg('m2', 'assistant')],
          })
        },
      },
    } as unknown as typeof window

    store.set(sessionAtomFamily(sessionId), makeSession({ id: sessionId, messages: [] }))
    store.set(loadedSessionsAtom, new Set([sessionId]))

    const normalResult = await store.set(ensureSessionMessagesLoadedAtom, sessionId)
    expect(calls).toEqual([])
    expect(normalResult?.messages).toHaveLength(0)

    const forcedResult = await store.set(forceSessionMessagesReloadAtom, sessionId)
    expect(calls).toEqual([sessionId])
    expect(forcedResult?.messages.map((message) => message.id)).toEqual(['m1', 'm2'])
    expect(store.get(sessionAtomFamily(sessionId))?.messages.map((message) => message.id)).toEqual(['m1', 'm2'])
    expect(store.get(loadedSessionsAtom).has(sessionId)).toBe(true)
  })

  it('does not mark stale empty-response fallback as loaded', async () => {
    const store = createStore()
    const sessionId = 'session-1'
    const calls: string[] = []

    globalThis.window = {
      electronAPI: {
        getSessionMessages: async (id: string) => {
          calls.push(id)
          if (calls.length === 1) {
            return makeSession({ id, messages: [] })
          }
          return makeSession({
            id,
            messages: [msg('m1'), msg('m2', 'assistant')],
          })
        },
      },
    } as unknown as typeof window

    store.set(sessionAtomFamily(sessionId), makeSession({
      id: sessionId,
      messages: [msg('local-1'), msg('local-2', 'assistant')],
    }))

    const firstResult = await store.set(ensureSessionMessagesLoadedAtom, sessionId)
    expect(firstResult?.messages.map((message) => message.id)).toEqual(['local-1', 'local-2'])
    expect(store.get(loadedSessionsAtom).has(sessionId)).toBe(false)

    const secondResult = await store.set(forceSessionMessagesReloadAtom, sessionId)
    expect(calls).toEqual([sessionId, sessionId])
    expect(secondResult?.messages.map((message) => message.id)).toEqual(['m1', 'm2'])
    expect(store.get(loadedSessionsAtom).has(sessionId)).toBe(true)
  })
})

describe('streaming session metadata', () => {
  it('updates the transcript without notifying list subscribers for text-only deltas', () => {
    const store = createStore()
    const session = makeSession({ messages: [msg('assistant', 'assistant')], isProcessing: true })
    store.set(replaceLoadedSessionAtom, session)
    const metadata = store.get(sessionMetaMapAtom)
    let notifications = 0
    const unsubscribe = store.sub(sessionMetaMapAtom, () => { notifications++ })
    try {
      for (let i = 0; i < 20; i++) {
        store.set(updateSessionAtom, session.id, previous => ({
          ...previous!,
          messages: [{ ...previous!.messages[0]!, content: `delta ${i}` }],
        }))
      }
      expect(store.get(sessionAtomFamily(session.id))?.messages[0]?.content).toBe('delta 19')
      expect(store.get(sessionMetaMapAtom)).toBe(metadata)
      expect(notifications).toBe(0)

      store.set(updateSessionAtom, session.id, previous => ({ ...previous!, isProcessing: false, hasUnread: true }))
      expect(notifications).toBe(1)
      expect(store.get(sessionMetaMapAtom).get(session.id)).toMatchObject({ isProcessing: false, hasUnread: true })
    } finally {
      unsubscribe()
    }
  })

  it('publishes appended messages, changed metadata and removed optional fields', () => {
    const store = createStore()
    const session = makeSession({ name: 'Title', messages: [msg('user')] })
    store.set(replaceLoadedSessionAtom, session)
    store.set(updateSessionAtom, session.id, previous => ({ ...previous!, messages: [...previous!.messages, msg('reply', 'assistant')] }))
    expect(store.get(sessionMetaMapAtom).get(session.id)).toMatchObject({ messageCount: 2, lastFinalMessageId: 'reply' })
    store.set(updateSessionAtom, session.id, previous => {
      const { name, ...remaining } = previous!
      return remaining as Session
    })
    expect(store.get(sessionMetaMapAtom).get(session.id)?.name).toBeUndefined()
    store.set(updateSessionAtom, session.id, previous => ({ ...previous!, labels: ['important'] }))
    expect(store.get(sessionMetaMapAtom).get(session.id)?.labels).toEqual(['important'])
  })
})

describe('refreshSessionsMetadataAtom', () => {
  it('preserves messages for already-loaded sessions', () => {
    const store = createStore()
    const existingMessages = [msg('m1'), msg('m2', 'assistant')]

    // Pre-populate: session has messages and is marked loaded
    store.set(sessionAtomFamily('s1'), makeSession({ id: 's1', messages: existingMessages }))
    store.set(loadedSessionsAtom, new Set(['s1']))

    // Refresh with metadata-only payload (empty messages, like getSessions returns)
    const freshSessions = [makeSession({ id: 's1', messages: [] })]
    store.set(refreshSessionsMetadataAtom, {
      sessions: freshSessions,
      loadedSessionIds: new Set(['s1']),
    })

    // Messages should be preserved from the existing atom
    const session = store.get(sessionAtomFamily('s1'))
    expect(session?.messages.map(m => m.id)).toEqual(['m1', 'm2'])
  })

  it('marks sessions as unloaded when atom was cleared but loadedSessionIds still tracked them', () => {
    const store = createStore()

    // Session was previously loaded, but its atom was cleared (e.g., by remove + re-add)
    // while loadedSessionsAtom still tracks it. The atom value is null.
    store.set(loadedSessionsAtom, new Set(['s1']))
    // sessionAtomFamily('s1') defaults to null — no store.set needed

    // Refresh — s1 is in loadedSessionIds but current atom is null,
    // so shouldPreserveMessages is false. Since it was in loadedSessionIds,
    // it should be removed so lazy-loading re-fetches messages.
    const freshSessions = [makeSession({ id: 's1', messages: [] })]
    store.set(refreshSessionsMetadataAtom, {
      sessions: freshSessions,
      loadedSessionIds: new Set(['s1']),
    })

    expect(store.get(loadedSessionsAtom).has('s1')).toBe(false)
  })

  it('removes stale sessions from all atoms', () => {
    const store = createStore()

    // Initialize with two sessions via initializeSessionsAtom
    store.set(initializeSessionsAtom, [
      makeSession({ id: 's1' }),
      makeSession({ id: 's2' }),
    ])
    expect(store.get(sessionMetaMapAtom).size).toBe(2)
    expect(store.get(sessionIdsAtom)).toContain('s2')

    // Refresh with only s1 — s2 should be removed
    store.set(refreshSessionsMetadataAtom, {
      sessions: [makeSession({ id: 's1' })],
      loadedSessionIds: new Set<string>(),
    })

    expect(store.get(sessionMetaMapAtom).has('s2')).toBe(false)
    expect(store.get(sessionIdsAtom)).not.toContain('s2')
    expect(store.get(sessionAtomFamily('s2'))).toBe(null)
  })

  it('preserves omitted sessions when removeMissing is false', () => {
    const store = createStore()

    store.set(initializeSessionsAtom, [
      makeSession({ id: 's1', name: 'First', lastMessageAt: 200 }),
      makeSession({ id: 's2', name: 'Second', lastMessageAt: 100 }),
    ])

    const result = store.set(refreshSessionsMetadataAtom, {
      sessions: [makeSession({ id: 's1', name: 'First refreshed', lastMessageAt: 300 })],
      loadedSessionIds: new Set<string>(),
      removeMissing: false,
    })

    expect(result.has('s1')).toBe(true)
    expect(result.has('s2')).toBe(true)
    expect(result.get('s1')?.name).toBe('First refreshed')
    expect(result.get('s2')?.name).toBe('Second')

    const storeMap = store.get(sessionMetaMapAtom)
    expect(storeMap.has('s2')).toBe(true)
    expect(store.get(sessionIdsAtom)).toEqual(['s1', 's2'])
    expect(store.get(sessionAtomFamily('s2'))?.name).toBe('Second')
  })

  it('non-destructive refresh still preserves loaded messages for returned sessions', () => {
    const store = createStore()
    const existingMessages = [msg('m1'), msg('m2', 'assistant')]

    store.set(initializeSessionsAtom, [
      makeSession({ id: 's1', name: 'First', messages: [] }),
      makeSession({ id: 's2', name: 'Second', messages: [] }),
    ])
    store.set(sessionAtomFamily('s1'), makeSession({ id: 's1', name: 'First', messages: existingMessages }))
    store.set(loadedSessionsAtom, new Set(['s1']))

    store.set(refreshSessionsMetadataAtom, {
      sessions: [makeSession({ id: 's1', name: 'First refreshed', messages: [] })],
      loadedSessionIds: new Set(['s1']),
      removeMissing: false,
    })

    expect(store.get(sessionAtomFamily('s1'))?.messages.map(m => m.id)).toEqual(['m1', 'm2'])
    expect(store.get(sessionMetaMapAtom).get('s1')?.name).toBe('First refreshed')
    expect(store.get(sessionMetaMapAtom).get('s2')?.name).toBe('Second')
  })

  it('updates metadata map and returns it', () => {
    const store = createStore()

    const sessions = [
      makeSession({ id: 's1', name: 'First' }),
      makeSession({ id: 's2', name: 'Second' }),
    ]

    const result = store.set(refreshSessionsMetadataAtom, {
      sessions,
      loadedSessionIds: new Set<string>(),
    })

    // Returned map matches store state
    expect(result.size).toBe(2)
    expect(result.get('s1')?.name).toBe('First')
    expect(result.get('s2')?.name).toBe('Second')

    // Store is consistent
    const storeMap = store.get(sessionMetaMapAtom)
    expect(storeMap.size).toBe(2)
    expect(storeMap.get('s1')?.name).toBe('First')

    // IDs are set
    expect(store.get(sessionIdsAtom)).toHaveLength(2)
  })
})

describe('idle session cache', () => {
  it('releases old unmounted histories while preserving active work, readers and metadata', () => {
    const store = createStore()
    const now = Date.now()
    for (let i = 0; i < 12; i++) store.set(replaceLoadedSessionAtom, makeSession({ id: `cache-${i}`, messages: [msg(`m-${i}`)] }))
    store.set(pinSessionCacheAtom, 'cache-0', true)
    store.set(updateSessionAtom, 'cache-1', previous => ({ ...previous!, isProcessing: true }))
    const metadata = store.get(sessionMetaMapAtom)
    store.set(pruneSessionCacheAtom, now + 16 * 60_000)
    expect(store.get(sessionAtomFamily('cache-0'))?.messages).toHaveLength(1)
    expect(store.get(sessionAtomFamily('cache-1'))?.messages).toHaveLength(1)
    expect(store.get(sessionAtomFamily('cache-2'))?.messages).toHaveLength(0)
    expect(store.get(loadedSessionsAtom).has('cache-2')).toBe(false)
    expect(store.get(sessionMetaMapAtom)).toBe(metadata)
    expect(store.get(sessionMetaMapAtom).get('cache-2')?.messageCount).toBe(1)
    store.set(pinSessionCacheAtom, 'cache-0', false)
    store.set(pruneSessionCacheAtom, now + 32 * 60_000)
    expect(store.get(loadedSessionsAtom).has('cache-0')).toBe(false)
  })
})
