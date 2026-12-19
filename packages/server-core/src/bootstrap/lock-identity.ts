/**
 * Pure helpers for deciding whether the live process holding a server-lock PID
 * is the same server that wrote the lock. Extracted from headless-start.ts so
 * the decision logic is unit-testable without real process inspection (#978).
 */

export interface LockIdentity {
  pid: number
  startedAt: number
  execName: string
}

/**
 * Parse `tasklist /FO CSV /NH` output into the image name of the first row.
 * Row format: "Image Name","PID","Session Name","Session#","Mem Usage".
 * Returns null for the "INFO: No tasks are running..." message or anything
 * that isn't a CSV data row (image names cannot contain `"` on Windows).
 */
export function parseTasklistImageName(output: string): string | null {
  const line = output.trim().split(/\r?\n/)[0] ?? ''
  if (!line.startsWith('"')) return null
  const end = line.indexOf('"', 1)
  if (end <= 1) return null
  return line.slice(1, end)
}

export function parseLockContent(raw: string): LockIdentity | null {
  try {
    const lock = JSON.parse(raw) as LockIdentity
    if (!Number.isSafeInteger(lock?.pid) || lock.pid <= 0 || lock.pid > 0x7fffffff
      || !Number.isSafeInteger(lock.startedAt) || lock.startedAt <= 0
      || typeof lock.execName !== 'string' || !lock.execName.trim()) return null
    return lock
  } catch {
    return null
  }
}

/** A live PID whose name cannot be inspected is not evidence of a stale lock. */
export function lockHolderMatchesLock(lock: LockIdentity, liveExecName: string | null): boolean {
  return liveExecName === null || liveExecName.toLowerCase() === lock.execName.toLowerCase()
}
