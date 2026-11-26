import { isUtf8 } from 'node:buffer'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { z } from 'zod'

// Keep snapshots and the Changed response bounded. Other formats keep their activity history.
export const FILE_REVISION_BYTES = 16 * 1024
const revision = z.string().max(FILE_REVISION_BYTES).refine(value => Buffer.byteLength(value) <= FILE_REVISION_BYTES)
export const fileMutationSchema = z.object({
  path: z.string().min(1).max(4096),
  before: revision.nullable().optional(),
  after: revision.optional(),
})
export type FileMutationEvidence = z.infer<typeof fileMutationSchema>
export type FileNetChange = { path: string } & (
  | { status: 'changed'; before: string | null; after: string }
  | { status: 'unchanged' | 'unverified' }
)
export interface SessionFileNetChanges { files: FileNetChange[]; limited: boolean }

/** undefined is missing evidence; null is an observed absent file. */
export async function readFileRevision(path: string): Promise<string | null | undefined> {
  try {
    const entry = await lstat(path)
    if (!entry.isFile() || entry.nlink !== 1 || entry.size > FILE_REVISION_BYTES) return
    const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    try {
      const before = await file.stat()
      if (!before.isFile() || before.nlink !== 1 || before.ino !== entry.ino || before.dev !== entry.dev || before.size > FILE_REVISION_BYTES) return
      const buffer = Buffer.allocUnsafe(before.size + 1)
      let length = 0
      while (length < buffer.length) {
        const { bytesRead } = await file.read(buffer, length, buffer.length - length, length)
        if (!bytesRead) break
        length += bytesRead
      }
      const after = await file.stat()
      if (length !== before.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) return
      const bytes = buffer.subarray(0, length)
      if (!bytes.includes(0) && isUtf8(bytes)) return bytes.toString('utf8')
    } finally { await file.close() }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
  }
}

/** Canonicalize the existing parent so relative paths and junctions share one chain. */
export async function fileMutationPath(path: string): Promise<string> {
  try { return join(await realpath(dirname(path)), basename(path)) } catch { return path }
}
