import type { Message } from '@phaneris/core/types'
import { SnapshotDecoder } from '@phaneris/core/utils'
import { CodedError, RPC_CHANNELS, SESSION_GZIP_MAX_BYTES, SESSION_READ_CHUNK_BYTES, SESSION_READ_MAX_BYTES, type Session, type SessionHistoryCursor, type SessionHistoryPage, type SessionReadChunk } from '@phaneris/shared/protocol'
import type { RpcClient } from './types'

// One complete snapshot per connection owns its read lease until close is
// acknowledged. Rapid navigation queues at this boundary instead of making
// each renderer caller know the server's concurrent-read budget.
const snapshotTurns = new WeakMap<object, Promise<void>>()

/** Limit actual output as well as the declared size. Keep the JSONL parser
 * streaming and release the result only after gzip and record validation. */
async function inflateSnapshot(bytes: Uint8Array, expected: number, consume: (data: Uint8Array) => void, signal?: AbortSignal) {
  const reader = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  let received = 0
  try {
    while (true) {
      const next = await reader.read()
      signal?.throwIfAborted()
      if (next.done) break
      received += next.value.byteLength
      if (received > expected) throw new Error('Snapshot length exceeded')
      consume(next.value)
    }
    if (received !== expected) throw new Error('Incomplete snapshot')
  } catch {
    await reader.cancel().catch(() => {})
    signal?.throwIfAborted()
    throw new CodedError('TRANSFER_VERIFICATION_FAILED', 'Invalid compressed session snapshot')
  } finally {
    reader.releaseLock()
  }
}

/** Pull bounded chunks, then publish one complete session to existing Chat/Run consumers. */
export async function readSessionSnapshot(
  client: Pick<RpcClient, 'invoke'>, sessionId: string, available?: (channel: string) => boolean,
  page?: { before?: SessionHistoryCursor; signal: AbortSignal },
): Promise<SessionHistoryPage | null> {
  const channel = page ? RPC_CHANNELS.sessions.READ_HISTORY : RPC_CHANNELS.sessions.READ_MESSAGES
  if (available && !available(channel)) return page ? null : client.invoke(RPC_CHANNELS.sessions.GET_MESSAGES, sessionId)
  let readId: string | undefined
  let leaseReleased = false
  let offset = 0
  let total: number | undefined
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const snapshots = new SnapshotDecoder()
  const fragments: string[] = []
  const messages: Message[] = []
  let session: Omit<Session, 'messages'> | undefined
  let expectedCount = 0
  const invalid = () => new CodedError('TRANSFER_VERIFICATION_FAILED', 'Incomplete or invalid session snapshot')
  const line = (text: string) => {
    const record = JSON.parse(text)
    if (!session) {
      if (record?.format !== 'session-jsonl-v1' || record.session?.id !== sessionId || !Number.isSafeInteger(record.messageCount) || record.messageCount < 0) throw invalid()
      session = record.session
      expectedCount = record.messageCount
    } else {
      const message = snapshots.decode<Message>(record)
      if (typeof message.id !== 'string' || typeof message.role !== 'string' || typeof message.content !== 'string') throw invalid()
      messages.push(message)
      if (messages.length > expectedCount) throw invalid()
    }
  }
  const consume = (text: string) => {
    let start = 0
    for (let end = text.indexOf('\n'); end >= 0; end = text.indexOf('\n', start)) {
      const segment = text.slice(start, end)
      if (fragments.length) {
        fragments.push(segment)
        line(fragments.join(''))
        fragments.length = 0
      } else line(segment)
      start = end + 1
    }
    if (start < text.length) fragments.push(text.slice(start))
  }
  const previous = snapshotTurns.get(client)
  const finished = Promise.withResolvers<void>()
  snapshotTurns.set(client, finished.promise)
  await previous
  try {
    while (true) {
      page?.signal.throwIfAborted()
      let chunk: SessionReadChunk | null
      try {
        chunk = page && !readId
          ? await client.invoke(RPC_CHANNELS.sessions.READ_HISTORY, sessionId, page.before)
          : await client.invoke(RPC_CHANNELS.sessions.READ_MESSAGES, sessionId, readId ? { readId, offset } : undefined)
      } catch (error) {
        // Older servers remain usable; never retry an interrupted new-format read as legacy.
        if (!readId && (error as { code?: string })?.code === 'CHANNEL_NOT_FOUND') return page ? null : client.invoke(RPC_CHANNELS.sessions.GET_MESSAGES, sessionId)
        throw error
      }
      if (!chunk && !readId) return null
      if (!chunk || chunk.format !== 'session-jsonl-v1' || typeof chunk.readId !== 'string') throw invalid()
      if (readId && chunk.readId !== readId) throw invalid()
      readId = chunk.readId
      page?.signal.throwIfAborted()
      if (!(chunk.data instanceof Uint8Array) || chunk.data.byteLength < 1 || chunk.data.byteLength > SESSION_READ_CHUNK_BYTES
        || !Number.isSafeInteger(chunk.totalBytes) || chunk.totalBytes < 1 || chunk.totalBytes > SESSION_READ_MAX_BYTES
        || total !== undefined && chunk.totalBytes !== total
        || chunk.offset !== offset || chunk.nextOffset > chunk.totalBytes
        || chunk.done !== (chunk.nextOffset === chunk.totalBytes)) throw invalid()
      if (chunk.encoding !== undefined) {
        if (chunk.encoding !== 'gzip' || offset !== 0 || !chunk.done || chunk.leaseReleased !== true
          || chunk.totalBytes > SESSION_GZIP_MAX_BYTES || typeof DecompressionStream !== 'function') throw invalid()
        leaseReleased = true
        await inflateSnapshot(chunk.data, chunk.totalBytes, bytes => consume(decoder.decode(bytes, { stream: true })), page?.signal)
        break
      }
      if (chunk.nextOffset !== offset + chunk.data.byteLength) throw invalid()
      total = chunk.totalBytes
      if (chunk.leaseReleased) {
        if (offset !== 0 || !chunk.done) throw invalid()
        leaseReleased = true
      }
      offset = chunk.nextOffset
      consume(decoder.decode(chunk.data, { stream: true }))
      if (chunk.done) break
    }
    consume(decoder.decode())
    if (fragments.length || !session || messages.length !== expectedCount) throw invalid()
    return { ...session, messages } as Session
  } finally {
    try {
      if (readId && !leaseReleased) await client.invoke(RPC_CHANNELS.sessions.CLOSE_MESSAGES_READ, sessionId, readId).catch(() => {})
    } finally {
      finished.resolve()
      if (snapshotTurns.get(client) === finished.promise) snapshotTurns.delete(client)
    }
  }
}
