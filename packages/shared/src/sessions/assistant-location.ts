import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { atomicWriteFileSync } from '../utils/files'
import { sanitizeSessionId } from './validation'
import { readSessionHeader, readSessionHeaderAsync } from './jsonl'
import { sessionSourceSignature } from './source-index'
import type { SessionHeader } from './types'

/** Host-owned identity mapping. Session names and caller-selected paths confer no role. */
export function readAssistantSessionId(workspaceRootPath: string): string | undefined {
  const file = join(workspaceRootPath, 'assistant', 'session-location.json')
  if (!existsSync(file)) return undefined
  const value = JSON.parse(readFileSync(file, 'utf8')) as { version?: unknown; sessionId?: unknown }
  if (value.version !== 1 || typeof value.sessionId !== 'string' || !value.sessionId || sanitizeSessionId(value.sessionId) !== value.sessionId)
    throw new Error('Invalid assistant Session location manifest')
  return value.sessionId
}

export function registerAssistantSessionLocation(workspaceRootPath: string, sessionId: string): void {
  if (!sessionId || sanitizeSessionId(sessionId) !== sessionId) throw new Error('Invalid assistant Session identity')
  const existing = readAssistantSessionId(workspaceRootPath)
  if (existing && existing !== sessionId) throw new Error('Workspace already owns another assistant Session identity')
  if (existsSync(join(workspaceRootPath, 'sessions', sessionId))) throw new Error('Migrate the legacy assistant Session before changing its writable location')
  if (existing) return
  mkdirSync(join(workspaceRootPath, 'assistant'), { recursive: true, mode: 0o700 })
  atomicWriteFileSync(join(workspaceRootPath, 'assistant', 'session-location.json'), JSON.stringify({ version: 1, sessionId }) + '\n', { mode: 0o600 })
}

export function ordinarySessionDirectoryEntries(workspaceRootPath: string): Array<{ id: string; path: string }> {
  const ordinary = join(workspaceRootPath, 'sessions')
  return existsSync(ordinary) ? readdirSync(ordinary, { withFileTypes: true }).filter(entry => entry.isDirectory())
    .map(entry => ({ id: entry.name, path: join(ordinary, entry.name) })) : []
}

export interface OrdinarySessionHeaderScan {
  readonly workspaceRootPath: string
  readonly directoryVersion: string | undefined
  readonly index: SessionHeaderIndex
  readonly legacyAssistantIds: readonly string[]
}

/** In-process only. Never persist a second copy of titles, previews or permission
 * settings. Directory membership and the version of each file are independent:
 * moving the assistant must not force a synchronous re-read of every sibling. */
class SessionHeaderIndex {
  private readonly files = new Map<string, { version: string; header: SessionHeader }>()

  async seed(file: string) {
    const version = await stat(file, { bigint: true }).then(sessionSourceSignature, () => undefined)
    const header = await readSessionHeaderAsync(file)
    if (version && header) this.files.set(file, { version, header })
    return header
  }

  read(file: string): SessionHeader | null {
    let version: string
    try { version = sessionSourceSignature(file) }
    catch { this.files.delete(file); return null }
    const prior = this.files.get(file)
    // Callers can mutate nested Session fields after registration.
    if (prior?.version === version) return structuredClone(prior.header)
    const header = readSessionHeader(file)
    if (header) this.files.set(file, { version, header: structuredClone(header) })
    else this.files.delete(file)
    return header
  }

  retain(files: Set<string>) {
    for (const file of this.files.keys()) if (!files.has(file)) this.files.delete(file)
  }

  forget(directory: string) {
    this.files.delete(join(directory, 'session.jsonl'))
  }
}

function ordinaryDirectoryVersion(workspaceRootPath: string): string | undefined {
  const stat = statSync(join(workspaceRootPath, 'sessions'), { bigint: true, throwIfNoEntry: false })
  return stat && [stat.dev, stat.ino, stat.birthtimeNs, stat.mtimeNs, stat.ctimeNs].join('/')
}

export function isOrdinarySessionHeaderScanCurrent(workspaceRootPath: string, scan: OrdinarySessionHeaderScan): boolean {
  return scan.workspaceRootPath === workspaceRootPath && scan.directoryVersion === ordinaryDirectoryVersion(workspaceRootPath)
}

/** Read the same headers for the desktop session list and the assistant layout check. */
export async function scanOrdinarySessionHeaders(workspaceRootPath: string): Promise<OrdinarySessionHeaderScan> {
  const directoryVersion = ordinaryDirectoryVersion(workspaceRootPath)
  const entries = ordinarySessionDirectoryEntries(workspaceRootPath)
  const index = new SessionHeaderIndex()
  const legacyAssistantIds: string[] = []
  // Limit concurrent handles and let the Electron event loop run during I/O.
  const batchSize = 32
  for (let offset = 0; offset < entries.length; offset += batchSize) {
    const batch = entries.slice(offset, offset + batchSize)
    const results = await Promise.all(batch.map(entry => index.seed(join(entry.path, 'session.jsonl'))))
    for (const [position, entry] of batch.entries()) {
      if (results[position]?.sessionKind === 'resident_assistant') legacyAssistantIds.push(entry.id)
    }
  }
  return { workspaceRootPath, directoryVersion, index, legacyAssistantIds }
}

export function sessionDirectoryEntries(workspaceRootPath: string): Array<{ id: string; path: string }> {
  const entries = ordinarySessionDirectoryEntries(workspaceRootPath).filter(entry => !entry.id.startsWith('.'))
  const assistantId = readAssistantSessionId(workspaceRootPath)
  if (assistantId) {
    if (entries.some(entry => entry.id === assistantId)) throw new Error('Assistant Session has conflicting writable locations')
    const path = join(workspaceRootPath, 'assistant', 'sessions', assistantId)
    if (existsSync(path)) entries.push({ id: assistantId, path })
  }
  return entries
}
