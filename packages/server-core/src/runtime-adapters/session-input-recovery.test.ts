import { expect, test } from 'bun:test'
import type { Message } from '@phaneris/core/types'
import type { DurableRuntime } from '../durable-runtime/index.js'
import { recoverSessionQueue } from './session-input-recovery'

const scope = { workspaceRootPath: '/fixture', sessionId: 's' }
const input: Message = {
  id: 'u', role: 'user', content: 'question', timestamp: 1,
  inputSource: { kind: 'direct_user', channel: 'host' }, inputReception: { disposition: 'saved' },
}

test('restore shares only a current admission snapshot and always asks the host to recover', () => {
  const revision = {}
  const snapshot = {
    revision,
    events: [{ type: 'user_input_admitted', payload: { messageId: 'u' } }] as ReturnType<DurableRuntime['queries']['events']>,
  }
  let reads = 0
  const batches: string[][] = []
  const runtime = {
    queries: {
      readRevision: () => revision,
      events: () => {
        reads++
        return [...snapshot.events, { type: 'user_message_committed', payload: { messageId: 'u' } }]
      },
    },
    execution: {
      recoverQueued: (_: unknown, batch: Array<{ messageId: string }>) => {
        batches.push(batch.map(entry => entry.messageId))
        return { queued: batch.length, held: 0 }
      },
    },
  } as unknown as DurableRuntime
  recoverSessionQueue(runtime, scope, [input], snapshot)
  expect(reads).toBe(0)
  recoverSessionQueue(runtime, scope, [input], { ...snapshot, revision: {} })
  expect(reads).toBe(1)
  recoverSessionQueue(runtime, scope, [{ ...input, inputReception: { disposition: 'rejected' }, isQueued: true }])
  expect(reads).toBe(1)
  recoverSessionQueue(runtime, scope, [{ ...input, inputReception: { disposition: 'unknown' } }])
  expect(reads).toBe(2)
  expect(batches).toEqual([['u'], [], [], ['u']])
})
