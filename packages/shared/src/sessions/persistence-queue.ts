import { mkdir, open, rename, stat } from 'fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import { SnapshotEncoder } from '@phaneris/core/utils'
import { dirname, join } from 'path'
import type { StoredSession, SessionHeader } from './types.js'
import { getSessionFilePath, ensureSessionsDir, ensureSessionDir } from './paths.js'
import { toPortablePath } from '../utils/paths.js'
import { createSessionHeader, expandSessionPath, makeSessionPathPortable, readSessionHeader } from './jsonl.js'
import { debug } from '../utils/debug.js'
import { stripBom } from '../utils/json'
import { getSessionSourceIndex, hasSessionSourceIndex, registerSessionSourceIndex, sessionSourceSignature, type SessionSourceEntry } from './source-index'

/** Each writer owns an exclusive file; tmp/ is already excluded from exports.
 * Failed writes retain private evidence without touching another writer's file. */
async function openProductTemporary(filePath: string) {
  const directory = join(dirname(filePath), 'tmp')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const path = join(directory, `session-${randomUUID()}.jsonl`)
  return { path, handle: await open(path, 'wx', 0o600) }
}

async function publishWrittenIndex(file: string, written: BigIntStats, headerLine: string, entries: SessionSourceEntry[]) {
  if (!hasSessionSourceIndex(file)) return
  // Rename may change ctime. Associate the locators only with the exact
  // generation observed at the destination, never a subsequent replacement.
  const published = await stat(file, { bigint: true }).catch(() => undefined)
  if (published && written.dev === published.dev && written.ino === published.ino &&
    written.size === published.size && written.mtimeNs === published.mtimeNs) {
    const header = JSON.parse(expandSessionPath(headerLine, dirname(file))) as SessionHeader
    registerSessionSourceIndex(file, header, entries, sessionSourceSignature(published))
  }
}

async function syncParentDirectory(filePath: string): Promise<void> {
  let handle: Awaited<ReturnType<typeof open>> | undefined
  try { handle = await open(dirname(filePath), 'r'); await handle.sync() }
  catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (process.platform !== 'win32' || !['EPERM', 'EINVAL', 'ENOTSUP'].includes(code ?? '')) throw error
  } finally { await handle?.close() }
}

/**
 * Replace one file with another, tolerating Windows' transient sharing errors.
 *
 * On POSIX `rename` over an existing file is atomic and cannot fail because the
 * target is open. Windows is different: a reader or an antivirus/indexer holding
 * the destination for a few milliseconds makes `rename` fail with `EPERM` or
 * `EBUSY`. Failing the whole snapshot there loses a completed write for a
 * condition that clears by itself, so retry a bounded number of times with a
 * short backoff before treating it as a real error.
 */
async function replaceFile(temporary: string, filePath: string): Promise<void> {
  const transient = new Set(['EPERM', 'EBUSY', 'EACCES'])
  const attempts = process.platform === 'win32' ? 10 : 1
  for (let attempt = 1; ; attempt++) {
    try { return await rename(temporary, filePath) }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (attempt >= attempts || !transient.has(code ?? '')) throw error
      await new Promise(resolve => setTimeout(resolve, 10 * attempt))
    }
  }
}

interface PendingWrite {
  data: StoredSession | (() => StoredSession)
  timer: ReturnType<typeof setTimeout>
}

type HeaderPatch = Partial<Omit<SessionHeader, 'id' | 'workspaceRootPath' | 'messageCount' | 'tokenUsage'>>

/** Fields protected when an external editor changes a Session header. */
const EXTERNAL_METADATA_FIELDS = ['name', 'labels', 'isFlagged', 'sessionStatus', 'permissionMode',
  'hasUnread', 'lastReadMessageId', 'projectId', 'kanbanColumn'] as const satisfies readonly (keyof SessionHeader)[]

function getHeaderMetadataSignature(header: SessionHeader): string {
  return JSON.stringify(Object.fromEntries(EXTERNAL_METADATA_FIELDS.map(field => [field, header[field]])))
}

function mergeHeaderWithExternalMetadata(localHeader: SessionHeader, diskHeader: SessionHeader): SessionHeader {
  return {
    ...localHeader,
    ...Object.fromEntries(EXTERNAL_METADATA_FIELDS.map(field => [field, diskHeader[field]])),
  }
}

/**
 * Debounced async session persistence queue.
 * Prevents main thread blocking by using async writes and coalescing
 * rapid successive persist calls into a single write.
 *
 * Writes are serialized per-session to preserve accepted product order. Each
 * write owns its temp file even when independent queue owners share a Session.
 */
class SessionPersistenceQueue {
  private readonly io = { snapshotCommits: 0, snapshotBytes: 0, metadataCommits: 0, metadataBytes: 0, skippedMetadata: 0 }
  private pending = new Map<string, PendingWrite>()
  private writeInProgress = new Map<string, Promise<void>>()
  private metadataFailures = new WeakSet<Promise<void>>()
  private lastWrittenHeaderSignature = new Map<string, string>()
  private debounceMs: number

  constructor(debounceMs = 500) {
    this.debounceMs = debounceMs
  }

  /**
   * Queue a session for persistence. If a write is already pending for this
   * session, it will be replaced with the new data and the timer reset.
   */
  enqueue(session: StoredSession): void {
    this.enqueueLazy(session.id, () => session)
  }

  /** Build a snapshot only after coalescing, or at an explicit durability barrier. */
  enqueueLazy(sessionId: string, snapshot: () => StoredSession): void {
    const existing = this.pending.get(sessionId)
    if (existing) {
      clearTimeout(existing.timer)
    }

    const timer = setTimeout(() => {
      // performWrite logs the failure; retain it for an explicit flush to observe.
      void this.write(sessionId).catch(() => {})
    }, this.debounceMs)

    this.pending.set(sessionId, { data: snapshot, timer })
  }

  /**
   * Write a session to disk immediately in JSONL format.
   * Uses atomic write (write-to-temp-then-rename) to prevent corruption on crash.
   *
   * M-17: The returned promise is registered in writeInProgress so flush()/
   * flushAll() can await writes already started by the debounce timer — not just
   * writes that are still pending in the queue. Writes are serialized per-session
   * by chaining on any prior in-flight write.
   */
  private write(sessionId: string): Promise<void> {
    const entry = this.pending.get(sessionId)
    if (!entry) return Promise.resolve()

    this.pending.delete(sessionId)
    clearTimeout(entry.timer)

    return this.serializeWrite(sessionId, () => this.performWrite(sessionId, entry), true)
  }

  /** Metadata utilities are external product editors: retain the owner signature for watcher reconciliation. */
  updateMetadata(sessionId: string, readUpdated: () => StoredSession | null): Promise<void> {
    // Drain accepted product content without replacing its pending snapshot.
    if (this.pending.has(sessionId)) void this.write(sessionId)
    const writePromise = this.serializeWrite(sessionId, async () => {
      try {
        const snapshot = readUpdated()
        if (snapshot) await this.performWrite(sessionId, { data: snapshot }, 'metadata')
      } catch (error) {
        this.metadataFailures.add(writePromise)
        throw error
      }
    })
    return writePromise
  }

  /** Header-only owner edit: serialize with product writes and preserve encoded rows verbatim. */
  patchHeader(workspaceRootPath: string, sessionId: string, patch: HeaderPatch | ((current: Readonly<SessionHeader>) => HeaderPatch), publish: (committed: SessionHeader) => void): Promise<void> {
    if (this.pending.has(sessionId)) void this.write(sessionId)
    const writePromise = this.serializeWrite(sessionId, async () => {
      try {
        const filePath = getSessionFilePath(workspaceRootPath, sessionId)
        const source = await open(filePath, 'r')
        let header!: SessionHeader, initial!: BigIntStats, temporary!: string, headerLine!: string
        let metadataBytes = 0
        let locators: SessionSourceEntry[] | undefined, written: BigIntStats | undefined
        try {
          initial = await source.stat({ bigint: true })
          const parts: Buffer[] = []
          let offset = 0
          for (;;) {
            const buffer = Buffer.alloc(64 * 1024)
            const { bytesRead } = await source.read(buffer, 0, buffer.length, offset)
            if (!bytesRead) break
            const newline = buffer.subarray(0, bytesRead).indexOf(10)
            if (newline >= 0) { parts.push(buffer.subarray(0, newline)); offset += newline + 1; break }
            parts.push(buffer.subarray(0, bytesRead)); offset += bytesRead
          }
          const current = JSON.parse(stripBom(Buffer.concat(parts).toString('utf8'))) as SessionHeader
          const changes = typeof patch === 'function' ? patch(current) : patch
          header = { ...current, ...changes }
          if (header.id !== sessionId) throw new Error('Product metadata session identity mismatch')
          if ((Object.keys(changes) as Array<keyof HeaderPatch>).every(key => Object.is(current[key], changes[key]))) {
            this.io.skippedMetadata++
            publish(current)
            return
          }
          const opened = await openProductTemporary(filePath)
          temporary = opened.path
          const target = opened.handle
          try {
            headerLine = makeSessionPathPortable(JSON.stringify(header), dirname(filePath)) + '\n'
            await target.writeFile(headerLine)
            metadataBytes += Buffer.byteLength(headerLine)
            const indexed = getSessionSourceIndex(filePath, sessionSourceSignature(initial))
            if (indexed) {
              const shift = Buffer.byteLength(headerLine) - offset
              locators = indexed.entries.map(entry => ({ ...entry, offset: entry.offset + shift }))
            }
            const buffer = Buffer.alloc(256 * 1024)
            for (;;) {
              const { bytesRead } = await source.read(buffer, 0, buffer.length, offset)
              if (!bytesRead) break
              await target.writeFile(buffer.subarray(0, bytesRead)); offset += bytesRead
              metadataBytes += bytesRead
            }
            await target.sync()
            if (locators) written = await target.stat({ bigint: true })
          } finally { await target.close() }
        } finally { await source.close() }
        const current = await stat(filePath, { bigint: true })
        if (sessionSourceSignature(current) !== sessionSourceSignature(initial)) {
          throw new Error('Session changed externally during metadata commit; retry the edit')
        }
        const previous = this.lastWrittenHeaderSignature.get(sessionId)
        this.lastWrittenHeaderSignature.set(sessionId, getHeaderMetadataSignature(header))
        try { await replaceFile(temporary, filePath) }
        catch (error) {
          if (previous === undefined) this.lastWrittenHeaderSignature.delete(sessionId)
          else this.lastWrittenHeaderSignature.set(sessionId, previous)
          throw error
        }
        publish(header)
        await syncParentDirectory(filePath)
        this.io.metadataCommits++
        this.io.metadataBytes += metadataBytes
        if (written && locators) await publishWrittenIndex(filePath, written, headerLine, locators)
      } catch (error) { this.metadataFailures.add(writePromise); throw error }
    })
    return writePromise
  }

  private serializeWrite(sessionId: string, perform: () => void | Promise<void>, recoverFailure = false): Promise<void> {
    const prev = this.writeInProgress.get(sessionId) ?? Promise.resolve()
    // A failed snapshot must not prevent a newer snapshot from being saved.
    const writePromise = prev.then(perform, error => {
      // Metadata may retry its own failed edit, but cannot bypass an unsaved product snapshot.
      if (recoverFailure || this.metadataFailures.has(prev)) return perform()
      throw error
    })
    this.writeInProgress.set(sessionId, writePromise)
    void writePromise.then(() => {
      // Only clear the slot if this is still the latest write for the session —
      // flush() may have started a newer write while this one was in flight.
      if (this.writeInProgress.get(sessionId) === writePromise) {
        this.writeInProgress.delete(sessionId)
      }
    }, () => { /* Keep the failed write visible to flush()/flushAll(). */ })
    return writePromise
  }

  private async performWrite(sessionId: string, entry: Pick<PendingWrite, 'data'>, writeOrigin: 'product' | 'metadata' = 'product'): Promise<void> {
    try {
      const data = typeof entry.data === 'function' ? entry.data() : entry.data
      ensureSessionsDir(data.workspaceRootPath)
      ensureSessionDir(data.workspaceRootPath, sessionId, data.sessionKind)

      const filePath = getSessionFilePath(data.workspaceRootPath, sessionId)

      // Prepare session with portable paths for cross-machine compatibility
      const storageSession: StoredSession = {
        ...data,
        workspaceRootPath: toPortablePath(data.workspaceRootPath),
        workingDirectory: data.workingDirectory ? toPortablePath(data.workingDirectory) : undefined,
        sdkCwd: data.sdkCwd ? toPortablePath(data.sdkCwd) : undefined,
        lastUsedAt: Date.now(),
      }

      // Create JSONL content: header + messages (one per line)
      // Filter out intermediate messages - they're transient streaming status updates
      const localHeader = createSessionHeader(storageSession)
      const localSig = getHeaderMetadataSignature(localHeader)
      const diskHeader = readSessionHeader(filePath)
      const previousSig = this.lastWrittenHeaderSignature.get(sessionId)
      const diskSig = diskHeader ? getHeaderMetadataSignature(diskHeader) : undefined

      // Queue writes should never clobber session metadata changed externally
      // (watcher edits, direct header edits, other instances), but they must
      // still persist local metadata updates (e.g. generated title).
      //
      // Preserve disk metadata only when disk diverged from our last written
      // signature, which indicates an external mutation.
      const hasMetadataMismatch = !!diskHeader && !!diskSig && diskSig !== localSig
      const hasExternalMetadataChange = !!diskHeader && !!diskSig && !!previousSig && diskSig !== previousSig
      const header = writeOrigin === 'product' && hasExternalMetadataChange && diskHeader
        ? mergeHeaderWithExternalMetadata(localHeader, diskHeader)
        : localHeader

      if (hasMetadataMismatch) {
        const baseline = previousSig ? `, previousSig=${previousSig.slice(0, 12)}` : ', previousSig=<none>'
        const mode = writeOrigin === 'product' && hasExternalMetadataChange ? 'disk preserved' : 'local preserved'
        debug(`[PersistenceQueue] Session ${sessionId} metadata mismatch detected (${mode}${baseline})`)
      }

      const persistableMessages = storageSession.messages
      // Use original absolute sessionDir (before toPortablePath) for path replacement
      const sessionDir = dirname(filePath)
      const headerLine = makeSessionPathPortable(JSON.stringify(header), sessionDir) + '\n'
      const locators: SessionSourceEntry[] | undefined = hasSessionSourceIndex(filePath) ? [] : undefined
      // Stream bounded batches instead of retaining all encoded lines plus a
      // second transcript-sized joined string. The original file remains valid
      // until every batch and fsync completes.
      async function* chunks(): AsyncGenerator<string> {
        const encoder = new SnapshotEncoder(value => createHash('sha256').update(value).digest('hex'))
        let chunk = headerLine
        let offset = locators ? Buffer.byteLength(chunk) : 0
        for (const message of persistableMessages) {
          const encoded = makeSessionPathPortable(JSON.stringify(encoder.encode(message)), sessionDir)
          if (locators) {
            const length = Buffer.byteLength(encoded)
            locators.push({ id: message.id, offset, length, version: createHash('sha256').update(encoded).digest('hex') })
            offset += length + 1
          }
          const line = encoded + '\n'
          if (chunk.length + line.length > 256 * 1024) {
            if (chunk) yield chunk
            chunk = ''
          }
          chunk += line
        }
        if (chunk) yield chunk
      }

      // Atomic write: write an owned temporary, then rename over the real file.
      // If the process crashes mid-write, only that private file is incomplete —
      // the original session.jsonl remains intact.
      // M-23: session transcripts are private — owner read/write only.
      const { path: tmpFile, handle: tempHandle } = await openProductTemporary(filePath)
      let written: BigIntStats | undefined
      let snapshotBytes = 0
      try {
        // FileHandle.writeFile accepts an async iterable at runtime, but the
        // Node.js type definitions used by server packages do not. Write each
        // bounded batch explicitly so the same source typechecks for Bun and Node.
        for await (const chunk of chunks()) {
          // write() may complete only part of a buffer. writeFile() handles
          // short writes while preserving the current file position.
          const bytes = Buffer.from(chunk, 'utf-8')
          await tempHandle.writeFile(bytes)
          snapshotBytes += bytes.length
        }
        await tempHandle.sync()
        if (locators) written = await tempHandle.stat({ bigint: true })
      } finally {
        await tempHandle.close()
      }
      // Atomic replacement: never unlink the last good snapshot first. If a
      // platform cannot replace the target atomically, fail closed and leave
      // the fsynced private temporary available for recovery.
      // Publish the signature just before replacement so watcher events recognize
      // self-writes. A failed replacement must not become the next merge baseline.
      if (writeOrigin === 'product') this.lastWrittenHeaderSignature.set(sessionId, getHeaderMetadataSignature(header))
      try {
        await replaceFile(tmpFile, filePath)
      } catch (error) {
        if (writeOrigin === 'product') {
          if (previousSig === undefined) this.lastWrittenHeaderSignature.delete(sessionId)
          else this.lastWrittenHeaderSignature.set(sessionId, previousSig)
        }
        throw error
      }
      // Windows does not support fsync on directory handles (EPERM). The file
      // itself was fsynced and rename is atomic on the same volume, so only
      // suppress that documented platform limitation; every other failure is
      // still fatal and leaves the caller aware persistence was incomplete.
      await syncParentDirectory(filePath)
      this.io.snapshotCommits++
      this.io.snapshotBytes += snapshotBytes
      if (locators && written) await publishWrittenIndex(filePath, written, headerLine, locators)
      debug(`[PersistenceQueue] Wrote session ${sessionId}`)
    } catch (error) {
      console.error(`[PersistenceQueue] Failed to write session ${sessionId}:`, error)
      throw error
    }
  }

  /**
   * Immediately flush a specific session if pending.
   * M-17: always awaits any in-flight write for the session — including writes
   * already started by the debounce timer — so flushAll() on quit does not drop
   * writes that have begun but are not yet in the pending queue.
   */
  async flush(sessionId: string): Promise<void> {
    const entry = this.pending.get(sessionId)
    if (entry) {
      clearTimeout(entry.timer)
    }

    // write() serializes a newer snapshot even if the preceding write failed.
    if (this.pending.has(sessionId)) {
      await this.write(sessionId)
    } else {
      await this.writeInProgress.get(sessionId)
    }
  }

  /**
   * Cancel a pending write for a session (e.g., when deleting the session).
   */
  cancel(sessionId: string): void {
    const entry = this.pending.get(sessionId)
    if (entry) {
      clearTimeout(entry.timer)
      this.pending.delete(sessionId)
      debug(`[PersistenceQueue] Cancelled pending write for session ${sessionId}`)
    }
    const inProgress = this.writeInProgress.get(sessionId)
    // Forget a cancelled failure, while still tracking any write that is running.
    void inProgress?.catch(() => {
      if (this.writeInProgress.get(sessionId) === inProgress) this.writeInProgress.delete(sessionId)
    })
    this.lastWrittenHeaderSignature.delete(sessionId)
  }

  /**
   * Flush all pending sessions. Call this on app quit.
   * M-17: also awaits in-flight (already-started) writes so quit never drops data.
   */
  async flushAll(): Promise<void> {
    const sessionIds = new Set<string>([
      ...this.pending.keys(),
      ...this.writeInProgress.keys(),
    ])
    await Promise.all([...sessionIds].map(id => this.flush(id)))
  }

  hasPending(sessionId: string): boolean {
    return this.pending.has(sessionId)
  }

  /** An active commit also owns the file until its durability barrier settles. */
  hasUncommittedWrites(sessionId: string): boolean {
    return this.hasPending(sessionId) || this.writeInProgress.has(sessionId)
  }

  ioMetrics() { return { ...this.io } }

  /**
   * Get the metadata signature of the last header we wrote for a session.
   * Used by ConfigWatcher to suppress self-triggered metadata change events.
   */
  getLastWrittenSignature(sessionId: string): string | undefined {
    return this.lastWrittenHeaderSignature.get(sessionId)
  }

  /**
   * Get count of pending writes.
   */
  get pendingCount(): number {
    return this.pending.size
  }
}

// Singleton instance
export const sessionPersistenceQueue = new SessionPersistenceQueue()

// Named exports for testing/customization
export { SessionPersistenceQueue, getHeaderMetadataSignature, mergeHeaderWithExternalMetadata }
