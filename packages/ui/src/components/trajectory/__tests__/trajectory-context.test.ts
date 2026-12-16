import { describe, expect, it } from 'bun:test'
import type { Message } from '@phaneris/core/types'
import { buildTrajectorySnapshot } from '../trajectory-snapshot'
import {
  bucketRequestContexts,
  deriveRequestContexts,
  readRequestContexts,
  requestContextDelta,
  type TrajectoryRequestContext,
} from '../trajectory-context'

function message(overrides: Partial<Message> & Pick<Message, 'id' | 'role'>): Message {
  return { content: '', timestamp: 1, ...overrides }
}

it('keeps request prefixes immutable across later turns and shares only the same Run snapshot', () => {
  const messages = Array.from({ length: 400 }, (_, i) => i % 2
    ? message({ id: 'a' + i, role: 'assistant', content: 'answer', requestSeq: (i + 1) / 2 })
    : message({ id: 'u' + i, role: 'user', content: 'query ' + i }))
  const snapshot = buildTrajectorySnapshot({ messages })
  const contexts = readRequestContexts(snapshot)
  expect(readRequestContexts(snapshot)).toBe(contexts)
  const users = (index: number) => contexts[index]!.groups.find(group => group.category === 'user')!.items
  expect(users(199)).toHaveLength(200)
  expect(users(0).map(item => item.content)).toEqual(['query 0'])
  expect(users(99)).toHaveLength(100)
  expect(JSON.parse(JSON.stringify(contexts[0])).groups.find((g: { category: string }) => g.category === 'user').items).toHaveLength(1)
  expect(readRequestContexts(buildTrajectorySnapshot({ messages: messages.slice(0, 6) }))).toHaveLength(3)
})

describe('deriveRequestContexts', () => {
  it('deduplicates prompt versions and accumulates observable request evidence', () => {
    const snapshot = buildTrajectorySnapshot({ messages: [
      message({ id: 'u1', role: 'user', content: 'first' }),
      message({ id: 'a1', role: 'assistant', content: 'answer', requestSeq: 1, promptSnapshot: 'system' }),
      message({ id: 't1', role: 'tool', toolName: 'Read', toolUseId: 'call-1', toolInput: { path: 'a.ts' }, toolResult: 'body' }),
      message({ id: 'a2', role: 'assistant', content: 'done', requestSeq: 2, promptSnapshot: 'system' }),
    ] })
    const contexts = deriveRequestContexts(snapshot)
    expect(contexts).toHaveLength(2)
    expect(contexts[0]?.promptVersion).toBe(1)
    expect(contexts[1]?.promptVersion).toBe(1)
    expect(contexts[0]?.groups.find(group => group.category === 'user')?.items).toHaveLength(1)
    expect(contexts[1]?.groups.find(group => group.category === 'tool')?.items[0]?.callId).toBe('call-1')
    expect(requestContextDelta(contexts[1]!, contexts[0]!)).toBeGreaterThan(0)
  })

  it('creates a new prompt version only when prompt content changes', () => {
    const snapshot = buildTrajectorySnapshot({ messages: [
      message({ id: 'a1', role: 'assistant', requestSeq: 1, promptSnapshot: 'one' }),
      message({ id: 'a2', role: 'assistant', requestSeq: 2, promptSnapshot: 'two' }),
    ] })
    expect(deriveRequestContexts(snapshot).map(context => context.promptVersion)).toEqual([1, 2])
  })

  it('keeps chronological display order when provider request sequences repeat', () => {
    const snapshot = buildTrajectorySnapshot({ messages: [
      message({ id: 'a1', role: 'assistant', requestSeq: 12, promptSnapshot: 'one' }),
      message({ id: 'a2', role: 'assistant', requestSeq: 1, promptSnapshot: 'two' }),
      message({ id: 'a3', role: 'assistant', requestSeq: 1, promptSnapshot: 'three' }),
    ] })
    const contexts = deriveRequestContexts(snapshot)
    expect(contexts.map(context => context.requestSeq)).toEqual([1, 2, 3])
    expect(contexts.map(context => context.sourceRequestSeq)).toEqual([12, 1, 1])
    expect(contexts.map(context => context.id)).toEqual(['a1', 'a2', 'a3'])
  })

  it('uses a request-time manifest when available', () => {
    const snapshot = buildTrajectorySnapshot({ messages: [
      message({
        id: 'a1',
        role: 'assistant',
        requestSeq: 1,
        promptSnapshot: 'system',
        contextSnapshot: {
          version: 1,
          capturedAt: 1,
          provider: 'anthropic',
          model: 'test',
          system: { hash: 'system', chars: 8, removedModules: ['retired'],
            modules: [{ id: 'identity', source: 'product-contract', chars: 8, hash: 'sample', change: 'same' }] },
          messages: [{ role: 'user', hash: 'user', chars: 120 }],
          tools: [{ name: 'Read', description: 'Read files', hash: 'read', schemaChars: 80 }],
        },
      }),
    ] })
    const context = deriveRequestContexts(snapshot)[0]!
    expect(context.captured).toBe(true)
    expect(context.provider).toBe('anthropic')
    const prompt = context.groups.find(group => group.category === 'system')?.items[0]?.promptDetails
    expect(prompt?.modules?.[0]?.id).toBe('identity')
    expect(prompt?.removedModules).toEqual(['retired'])
    // Legacy JSON sizes cannot stand in for unavailable user text.
    expect(context.groups.find(group => group.category === 'user')).toBeUndefined()
    expect(context.groups.find(group => group.category === 'schemas')?.items[0]?.label).toContain('Read')
  })
})

describe('bucketRequestContexts', () => {
  it('bounds long runs while preserving endpoints and context peaks', () => {
    const contexts: TrajectoryRequestContext[] = Array.from({ length: 420 }, (_, index) => ({
      id: `request-${index + 1}`,
      requestSeq: index + 1,
      sourceRequestSeq: index + 1,
      promptVersion: 1,
      groups: [],
      totalChars: 0,
      estimatedTokens: index === 211 ? 99_999 : index + 1,
      captured: false,
    }))

    const buckets = bucketRequestContexts(contexts, 72)

    expect(buckets).toHaveLength(72)
    expect(buckets[0]?.startSeq).toBe(1)
    expect(buckets.at(-1)?.endSeq).toBe(420)
    expect(buckets.some(bucket => bucket.requestSeq === 212 && bucket.value === 99_999)).toBe(true)
  })
})
