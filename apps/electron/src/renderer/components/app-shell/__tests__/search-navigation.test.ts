import { expect, test } from 'bun:test'
import type { Turn } from '@phaneris/ui'
import { findTurnMatches, getTurnKey } from '../search-navigation'

const turns: Turn[] = [
  { type: 'user', timestamp: 1, message: {
    id: 'q', role: 'user', timestamp: 1, content: 'Find me',
    references: { version: 1, items: [
      { kind: 'message', id: 'note', messageId: 'previous', role: 'assistant', quote: 'FIND', note: '' },
    ] },
  } },
  { type: 'auth-request', timestamp: 2, message: { id: 'auth', role: 'auth-request', timestamp: 2, content: 'find' } },
  { type: 'assistant', timestamp: 3, turnId: 'a', activities: [], isComplete: true, isStreaming: false,
    response: { text: 'Find me too', isStreaming: false } },
  { type: 'system', timestamp: 4, message: { id: 's', role: 'info', timestamp: 4, content: 'find' } },
]

test('transcript search follows rendered rows and indexes each match within its own turn', () => {
  const matches = findTurnMatches(turns, 'FiNd')
  expect(matches.map(match => match.matchId)).toEqual([
    'user-q-match-0', 'user-q-match-1', 'turn-a-3-match-0', 'system-s-match-0',
  ])
  expect(matches.map(match => match.matchIndexInTurn)).toEqual([0, 1, 0, 0])
  for (const match of matches) expect(match.turnId).toBe(getTurnKey(turns[match.turnIndex]!))
})

test('transcript search ignores blank queries, non-text blocks and overlapping occurrences', () => {
  const legacy: Turn[] = JSON.parse(JSON.stringify([{
    type: 'user', timestamp: 1, message: { id: 'old', role: 'user', timestamp: 1, content: [
      { type: 'image', text: 'aa' }, { type: 'text', text: 'aaaaa' },
    ] },
  }]))
  expect(findTurnMatches(legacy, 'aa')).toHaveLength(2)
  expect(findTurnMatches(legacy, '   ')).toEqual([])
  expect(findTurnMatches(legacy, '')).toEqual([])
})
