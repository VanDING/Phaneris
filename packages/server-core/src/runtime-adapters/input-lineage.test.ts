import { expect, test } from 'bun:test'
import type { Message } from '@phaneris/core/types'
import { activeTurnInputs, attributedRuntimeInputIds, originalDelegationInput } from './input-lineage'

const message = (id: string, inherited?: string[], grant = false): Message => ({
  id, role: 'user', timestamp: 1, content: '',
  inputSource: inherited ? { kind: 'runtime_continuation', reason: 'worker_control', inputMessageIds: inherited }
    : grant ? { kind: 'delegation', delegationId: id, assistantSessionId: 'parent', originMessageId: id }
      : { kind: 'direct_user', channel: 'host' },
  delegationInput: grant ? { originGrant: { messageId: id } } as Message['delegationInput'] : undefined,
})

test('delegation lookup follows only runtime continuations and preserves transcript order', () => {
  const messages = [message('a', undefined, true), message('b', undefined, true), message('c', ['b', 'a']),
    message('d', ['c', 'e']), message('e', ['d']), message('user'), message('alias', ['b'], true)]
  for (const ids of [[], ['missing'], ['user'], ['a'], ['b', 'a'], ['c'], ['d'], ['e', 'b'], ['alias']]) {
    const expected = messages.find(m => attributedRuntimeInputIds(messages, ids).includes(m.id) && m.delegationInput)
    expect(originalDelegationInput(messages, ids)).toBe(expected)
  }
  expect(originalDelegationInput(messages, ['e'])).toBe(messages[0])
  expect(originalDelegationInput(messages, ['user'])).toBeUndefined()
  messages[0]!.delegationInput = undefined
  expect(originalDelegationInput(messages, ['d'])).toBe(messages[1])
  expect(originalDelegationInput(messages.slice(-1), ['alias'], true)).toBeUndefined()
})

test('late grant in a large history builds at most one source index', () => {
  let reads = 0
  const messages = Array.from({ length: 2400 }, (_, i) => {
    const entry = message(String(i), undefined, i === 2399)
    return { ...entry, get id() { reads++; return entry.id } }
  })
  expect(originalDelegationInput(messages, ['2399'])).toBe(messages.at(-1))
  expect(reads).toBeLessThanOrEqual(messages.length * 2)
})

test('streaming keeps only the active turn in transcript order and follows live sources', () => {
  let reads = 0
  const messages: Message[] = Array.from({ length: 2000 }, (_, i) =>
    ({ ...message(String(i)), get id() { reads++; return String(i) } }))
  const ids = ['next', '1999']
  for (let i = 0; i < 200; i++) expect(activeTurnInputs(messages, ids)[0]).toBe(messages[1999])
  expect(reads).toBeLessThan(2500)
  messages.push(message('next'))
  expect(activeTurnInputs(messages, ids)).toEqual(messages.slice(-2))
  messages[1999]!.inputSource = message('review', ['1']).inputSource
  expect(activeTurnInputs(messages, ids)[0]?.inputSource?.kind).toBe('runtime_continuation')
  messages[1999] = message('replaced')
  expect(activeTurnInputs(messages, ids)).toEqual([messages.at(-1)!])
  ids[0] = 'replaced'
  expect(activeTurnInputs(messages, ids)).toEqual([messages[1999]!])
  expect(activeTurnInputs(messages, ['1'])).toEqual([messages[1]!])
  expect(activeTurnInputs(messages.slice(0, 25), ids)).toEqual([])
  expect(activeTurnInputs(messages)).toEqual([])
})
