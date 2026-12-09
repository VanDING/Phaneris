import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const RUNTIME_DATABASE_PATH = 'runtime/runtime.db'
export const RUNTIME_RECOVERY_MARKER_PATH = 'runtime/recovery-storage.json'

export function isRuntimeRecoveryDatabase(path: string): boolean {
  return /^runtime\/runtime\.recovery(?:-\d+)?\.db$/.test(path)
}

/** Resolve the same workspace-relative recovery store for startup and backup. */
export function readRuntimeRecoveryDatabase(workspaceRootPath: string): string | undefined {
  try {
    const { file } = JSON.parse(readFileSync(join(workspaceRootPath, RUNTIME_RECOVERY_MARKER_PATH), 'utf8')) as { file?: unknown }
    if (typeof file === 'string' && isRuntimeRecoveryDatabase('runtime/' + file)) return 'runtime/' + file
  } catch { /* A missing or unreadable marker leaves the original store in place. */ }
}
