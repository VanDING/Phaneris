import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteFileSync } from '../utils/files.ts'
import { readerFollowUpChangeSchema, type ReaderFollowUpChange, type ReaderFollowUpState } from '../protocol/reader-follow-ups.ts'
import { MAX_MESSAGE_PAYLOAD_BYTES, MAX_MESSAGE_PAYLOAD_MARGIN_BYTES } from '../protocol/limits.ts'
import { getSessionPath, getSessionFilePath } from './paths.ts'
import { validateSessionId } from './validation.ts'

/** File quotations are session-owned drafts. Mutate individual items so a delayed
 * send acknowledgement cannot discard a new quotation or an edited question. */
export function accessReaderFollowUps(root: string, sessionId: string, change?: ReaderFollowUpChange): ReaderFollowUpState {
  validateSessionId(sessionId)
  if (!existsSync(getSessionFilePath(root, sessionId))) throw new Error('Session not found')
  const path = join(getSessionPath(root, sessionId), '.reader-follow-ups.json')
  const state: ReaderFollowUpState = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8')) : { version: 0, items: [] }
  if (!change) return state
  const mutation = readerFollowUpChangeSchema.parse(change)
  let items = state.items
  if (mutation.type === 'save') {
    const { item, previousNote } = mutation
    const current = items.find(entry => entry.id === item.id)
    if (current?.note === item.note) return state
    if (current?.note !== previousNote) throw new Error('This follow-up has changed. Reopen it to edit the latest version.')
    items = current ? items.map(entry => entry.id === item.id ? { ...entry, note: item.note } : entry) : [...items, item]
  } else {
    const removed = new Map(mutation.items.map(entry => [entry.id, entry.note]))
    items = items.filter(entry => removed.get(entry.id) !== entry.note)
    if (items.length === state.items.length) return state
  }
  const next = { version: state.version + 1, items }
  const serialized = JSON.stringify(next)
  if (Buffer.byteLength(serialized) > MAX_MESSAGE_PAYLOAD_BYTES - MAX_MESSAGE_PAYLOAD_MARGIN_BYTES) {
    throw new Error('These file quotations exceed the maximum draft size. Send or remove an existing quotation first.')
  }
  atomicWriteFileSync(path, serialized, { mode: 0o600 })
  return next
}
