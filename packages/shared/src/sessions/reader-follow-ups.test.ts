import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getSessionFilePath, getSessionPath } from './paths'
import { accessReaderFollowUps } from './reader-follow-ups'
import type { ReaderFollowUp } from '../protocol/reader-follow-ups'
import { MAX_MESSAGE_PAYLOAD_BYTES } from '../protocol/limits'

describe('session-owned reader follow-ups', () => {
  let root: string
  const item: ReaderFollowUp = {
    id: 'q1', createdAt: 1, quote: 'original figure', note: 'What changed?',
    source: { title: 'report.md', path: 'files/report.md', sourceSessionId: 'worker', revision: 'r1' },
  }
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'phaneris-reader-drafts-'))
    for (const id of ['assistant', 'worker']) {
      mkdirSync(getSessionPath(root, id), { recursive: true })
      writeFileSync(getSessionFilePath(root, id), '')
    }
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  test('reloads the exact source in the asking session and keeps independent additions', () => {
    accessReaderFollowUps(root, 'assistant', { type: 'save', item })
    const other = { ...item, id: 'q2', quote: 'second selection' }
    accessReaderFollowUps(root, 'assistant', { type: 'save', item: other })
    expect(accessReaderFollowUps(root, 'assistant')).toEqual({ version: 2, items: [item, other] })
    expect(accessReaderFollowUps(root, 'worker')).toEqual({ version: 0, items: [] })
    expect(accessReaderFollowUps(root, 'assistant', { type: 'save', item }).version).toBe(2)
  })

  test('preserves a concurrent edit across stale edits, deletes and send acknowledgements', () => {
    accessReaderFollowUps(root, 'assistant', { type: 'save', item })
    const updated = { ...item, note: 'Compare the totals' }
    const change = { type: 'save' as const, previousNote: item.note, item: updated }
    expect(accessReaderFollowUps(root, 'assistant', change).version).toBe(2)
    expect(accessReaderFollowUps(root, 'assistant', change).version).toBe(2)
    expect(() => accessReaderFollowUps(root, 'assistant', { ...change, item: { ...item, note: 'Stale' } })).toThrow()
    expect(accessReaderFollowUps(root, 'assistant', { type: 'remove', items: [item] }).items).toEqual([updated])
    const remove = { type: 'remove' as const, items: [updated] }
    expect(accessReaderFollowUps(root, 'assistant', remove)).toEqual({ version: 3, items: [] })
    expect(accessReaderFollowUps(root, 'assistant', remove).version).toBe(3)
    expect(() => accessReaderFollowUps(root, 'assistant', change)).toThrow()
  })

  test('requires an existing session and a valid source before writing', () => {
    expect(() => accessReaderFollowUps(root, '../outside')).toThrow()
    expect(() => accessReaderFollowUps(root, 'missing', { type: 'save', item })).toThrow()
    expect(() => accessReaderFollowUps(root, 'assistant', { type: 'save', item: { ...item, note: ' ' } })).toThrow()
    expect(accessReaderFollowUps(root, 'assistant').version).toBe(0)
  })

  test('keeps the previous draft readable if an addition would exceed the transport limit', () => {
    accessReaderFollowUps(root, 'assistant', { type: 'save', item })
    expect(() => accessReaderFollowUps(root, 'assistant', {
      type: 'save', item: { ...item, id: 'large', quote: 'x'.repeat(MAX_MESSAGE_PAYLOAD_BYTES) },
    })).toThrow(/maximum draft size/)
    expect(accessReaderFollowUps(root, 'assistant')).toEqual({ version: 1, items: [item] })
  })
})
