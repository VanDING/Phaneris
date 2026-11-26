import { constants } from 'node:fs'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileMutationPath, FILE_REVISION_BYTES, readFileRevision } from '@phaneris/shared/durable-runtime/file-change-evidence'
import { readCapture } from './tool-result-view.ts'

// Pi invokes this inside its native per-file mutation queue and after permission checks.
async function writeWithEvidence(path: string, content: string): Promise<void> {
  const capture = readCapture.getStore()
  if (!capture) return writeFile(path, content, 'utf8')
  const file = await fileMutationPath(path)
  const before = Buffer.byteLength(content) <= FILE_REVISION_BYTES ? await readFileRevision(file) : undefined
  await writeFile(path, content, 'utf8')
  const after = before === undefined ? undefined : await readFileRevision(file)
  capture.fileMutation = after === content ? { path: file, before, after } : { path: file }
}

export const editOperations = { readFile, writeFile: writeWithEvidence, access: (path: string) => access(path, constants.R_OK | constants.W_OK) }
export const writeOperations = { writeFile: writeWithEvidence, mkdir: async (path: string) => { await mkdir(path, { recursive: true }) } }
