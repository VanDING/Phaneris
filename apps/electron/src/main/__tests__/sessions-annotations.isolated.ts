import { describe, expect, it, mock } from 'bun:test'
import type { AnnotationV1 } from '@phaneris/core/types'

mock.module('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => process.cwd(),
  },
  nativeImage: {
    createFromPath: () => ({ isEmpty: () => true }),
  },
}))

mock.module('@sentry/electron/main', () => ({
  captureException: () => {},
}))

mock.module('../logger', () => ({
  sessionLog: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
  isDebugMode: false,
  getLogFilePath: () => '/tmp/main.log',
}))

mock.module('../notifications', () => ({
  updateBadgeCount: () => {},
}))

const { SessionManager } = await import('@phaneris/server-core/sessions')

function makeAnnotation(id: string, extraMeta?: Record<string, unknown>): AnnotationV1 {
  return {
    id,
    schemaVersion: 1,
    createdAt: Date.now(),
    intent: 'highlight',
    body: [{ type: 'highlight' }],
    target: {
      source: { sessionId: 'session-1', messageId: 'msg-1' },
      selectors: [
        { type: 'text-position', start: 0, end: 5 },
        { type: 'text-quote', exact: 'hello' },
      ],
    },
    ...(extraMeta ? { meta: extraMeta } : {}),
  }
}

function createHarness(initialAnnotations: AnnotationV1[] = []) {
  const managed = {
    workspace: { id: 'ws-1' },
    messages: [{ id: 'msg-1', content: 'hello world', annotations: initialAnnotations }],
  }

  let persistCalls = 0
  const events: Array<{ event: any; workspaceId: string }> = []

  const manager = Object.create(SessionManager.prototype) as any
  manager.sessions = new Map([['session-1', managed]])
  manager.annotationWrites = new Map()
  manager.ensureMessagesLoaded = async () => {}
  manager.flushSession = async () => {}
  manager.persistSession = () => { persistCalls += 1 }
  manager.sendEvent = (event: any, workspaceId: string) => {
    events.push({ event, workspaceId })
  }

  return {
    manager,
    managed,
    get persistCalls() {
      return persistCalls
    },
    events,
  }
}

describe('SessionManager annotation validation', () => {
  it('rejects add when per-message annotation limit is reached', async () => {
    const existing = Array.from({ length: 200 }, (_, i) => makeAnnotation(`ann-${i}`))
    const h = createHarness(existing)

    await expect(h.manager.applyMessageAnnotation('session-1', {
      type: 'addAnnotation', messageId: 'msg-1', annotation: makeAnnotation('ann-over-limit'),
    })).rejects.toThrow('annotation limit')

    expect(h.managed.messages[0].annotations).toHaveLength(200)
    expect(h.persistCalls).toBe(0)
    expect(h.events).toHaveLength(0)
  })

  it('rejects add for oversized annotation payload', async () => {
    const h = createHarness([])
    const oversizedMeta = { blob: 'x'.repeat(40 * 1024) }

    await expect(h.manager.applyMessageAnnotation('session-1', {
      type: 'addAnnotation', messageId: 'msg-1', annotation: makeAnnotation('ann-big', oversizedMeta),
    })).rejects.toThrow('size limit')

    expect(h.managed.messages[0].annotations).toHaveLength(0)
    expect(h.persistCalls).toBe(0)
    expect(h.events).toHaveLength(0)
  })

  it('rejects update patch with empty selectors array', async () => {
    const existing = [makeAnnotation('ann-1')]
    const h = createHarness(existing)

    await expect(h.manager.applyMessageAnnotation('session-1', {
      type: 'updateAnnotation', messageId: 'msg-1', annotationId: 'ann-1',
      patch: { target: { source: { sessionId: 'session-1', messageId: 'msg-1' }, selectors: [] } },
    })).rejects.toThrow('Invalid annotation target')

    expect(h.managed.messages[0].annotations).toHaveLength(1)
    expect(h.managed.messages[0].annotations[0]?.id).toBe('ann-1')
    expect(h.persistCalls).toBe(0)
    expect(h.events).toHaveLength(0)
  })

  it('does not publish a failed write and accepts a retry', async () => {
    const h = createHarness([])
    h.manager.flushSession = async () => { throw new Error('Disk write failed') }
    const command = { type: 'addAnnotation', messageId: 'msg-1', annotation: makeAnnotation('ann-1') }
    await expect(h.manager.applyMessageAnnotation('session-1', command)).rejects.toThrow('Disk write failed')
    expect(h.managed.messages[0].annotations).toEqual([])
    expect(h.events).toEqual([])

    h.manager.flushSession = async () => {}
    await h.manager.applyMessageAnnotation('session-1', command)
    expect(h.managed.messages[0].annotations.map(annotation => annotation.id)).toEqual(['ann-1'])
    expect(h.events).toHaveLength(1)
  })

  it('serializes saves from different viewers and rejects a duplicate range', async () => {
    const h = createHarness([])
    let announceWrite!: () => void
    let finishWrite!: () => void
    const started = new Promise<void>(resolve => { announceWrite = resolve })
    const gate = new Promise<void>(resolve => { finishWrite = resolve })
    h.manager.flushSession = () => {
      announceWrite()
      return gate
    }
    const add = (id: string) => h.manager.applyMessageAnnotation('session-1', {
      type: 'addAnnotation', messageId: 'msg-1', annotation: makeAnnotation(id),
    })
    const results = Promise.allSettled([add('ann-1'), add('ann-2')])
    await started
    expect(h.events).toEqual([])
    finishWrite()
    expect(await results).toEqual([
      { status: 'fulfilled', value: undefined },
      { status: 'rejected', reason: expect.objectContaining({ message: 'This passage already has an annotation' }) },
    ])
    expect(h.events).toHaveLength(1)
  })
})
