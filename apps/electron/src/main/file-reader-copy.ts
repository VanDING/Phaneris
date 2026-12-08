import { app, shell } from 'electron'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { canOpenFileWithDefaultApplication } from '../shared/file-reader-policy'

const MAX_COPY_BYTES = 50 * 1024 * 1024
let directory: Promise<string> | undefined

export async function openFileCopy(name: string, bytes: Uint8Array): Promise<void> {
  if (typeof name !== 'string' || !canOpenFileWithDefaultApplication(name) || !(bytes instanceof Uint8Array)
    || bytes.byteLength > MAX_COPY_BYTES) throw new Error('This file cannot be opened as a local copy')
  if (!directory) {
    directory = mkdtemp(join(app.getPath('temp'), 'phaneris-files-')).catch(error => {
      directory = undefined
      throw error
    })
  }
  const container = await mkdtemp(join(await directory, 'copy-'))
  try {
    const path = join(container, name)
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600 })
    const error = await shell.openPath(path)
    if (error) throw new Error(error)
  } catch (error) {
    await rm(container, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

export function disposeFileCopies(): void {
  void directory?.then(path => rm(path, { recursive: true, force: true })).catch(() => {})
}
