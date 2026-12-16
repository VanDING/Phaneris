import { open, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { storedToMessage, type Message } from '@phaneris/core/types'
import type { SessionHistoryCursor } from '@phaneris/shared/protocol'
import { expandSessionPath, readSessionHeaderAsync, sessionSourceSignature, type SessionHeader, type StoredMessage } from '@phaneris/shared/sessions'

const TURN_LIMIT = 20
const RECORD_LIMIT = 256
const BLOCK_BYTES = 64 * 1024
const SCAN_LIMIT = 8 * 1024 * 1024

type Positions = { first: Map<string, number>; length: number; tail?: Message }
const historyPositions = new WeakMap<readonly Message[], Positions>()

/** Product history is append-only between replacements. Index only when the
 * first older page is requested. Preserve findIndex semantics for legacy IDs. */
export function historyPageEnd(messages: readonly Message[], before: string): number {
  let positions = historyPositions.get(messages)
  if (!positions || messages.length < positions.length || messages[positions.length - 1] !== positions.tail) {
    positions = { first: new Map(), length: 0 }
    historyPositions.set(messages, positions)
  }
  for (; positions.length < messages.length; positions.length++) {
    const id = messages[positions.length]!.id
    if (!positions.first.has(id)) positions.first.set(id, positions.length)
  }
  positions.tail = messages.at(-1)
  const index = positions.first.get(before)
  if (index !== undefined && messages[index]?.id === before) return index
  return messages.findIndex(message => message.id === before)
}

export function liveHistoryStart(messages: readonly Message[], end: number): number {
  let turns = 0
  for (let index = end; index > Math.max(0, end - RECORD_LIMIT); index--) {
    const message = messages[index - 1]!
    if (message.role === 'user' && !message.hidden && ++turns === TURN_LIMIT) return index - 1
  }
  return Math.max(0, end - RECORD_LIMIT)
}

type FileCursor = Extract<SessionHistoryCursor, { source: 'file' }>
type FilePage = { header: SessionHeader; messages: Message[]; older?: FileCursor }

/** Read exact UTF-8 records backwards, joining an oversized row once. */
export async function readFileHistoryPage(file: string, cursor?: FileCursor): Promise<FilePage | null> {
  try {
    const handle = await open(file, 'r')
    try {
      const initial = await handle.stat({ bigint: true })
      const generation = sessionSourceSignature(initial)
      const size = Number(initial.size)
      let offset = cursor?.before ?? size
      if (offset > size || (cursor && cursor.generation !== generation)) return null
      const limit = Math.max(0, offset - SCAN_LIMIT)
      const messages: Message[] = []
      const fragments: Buffer[] = []
      let turns = 0
      let start = offset
      let finished = false
      const readLine = (part: Buffer, position: number) => {
        if (position === 0) return // Session header
        if (!part.length && !fragments.length) return
        const bytes = fragments.length ? Buffer.concat([part, ...fragments.reverse()]) : part
        fragments.length = 0
        const stored = JSON.parse(expandSessionPath(bytes.toString('utf8').trim(), dirname(file))) as StoredMessage
          & { __craftSnapshotRefs?: unknown }
        if (typeof stored.id !== 'string' || typeof stored.type !== 'string' || typeof stored.content !== 'string') {
          throw new Error('Malformed session history record')
        }
        // These diagnostics can reference definitions outside the page. Run and
        // export use the complete snapshot, where the definitions are available.
        const { promptSnapshot: _prompt, contextSnapshot: _context, __craftSnapshotRefs: _refs, ...message } = stored
        messages.push(storedToMessage(message))
        start = position
        finished = messages.length >= RECORD_LIMIT || (message.type === 'user' && !message.hidden && ++turns === TURN_LIMIT)
      }
      while (offset > limit && !finished) {
        const length = Math.min(BLOCK_BYTES, offset - limit)
        offset -= length
        const block = Buffer.allocUnsafe(length)
        let bytes = 0
        while (bytes < length) {
          const next = await handle.read(block, bytes, length - bytes, offset + bytes)
          if (!next.bytesRead) return null
          bytes += next.bytesRead
        }
        let end = block.length
        for (let i = block.lastIndexOf(10); i >= 0 && !finished; i = i > 0 ? block.lastIndexOf(10, i - 1) : -1) {
          readLine(block.subarray(i + 1, end), offset + i + 1)
          end = i
        }
        if (end > 0 && !finished) fragments.push(block.subarray(0, end))
      }
      if (!finished && offset > 0) return null
      const header = await readSessionHeaderAsync(file)
      if (!header || sessionSourceSignature(await stat(file, { bigint: true })) !== generation) return null
      const older = finished
        ? { source: 'file' as const, before: start, generation }
        : undefined
      return { header, messages: messages.reverse(), older }
    } finally {
      await handle.close()
    }
  } catch {
    // A large, damaged or replaced file goes through normal authoritative loading.
    return null
  }
}
