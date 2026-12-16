/** Session-owned composer data. The config draft store is a migration/rollback adapter only. */
import { existsSync, readFileSync } from 'node:fs'
import { access } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { SessionDraft } from '../config/persisted-types.ts'
import { getSessionDraft as getLegacyDraft, getAllSessionDrafts as getLegacyDrafts, archiveLegacySessionDraft,
  isSessionDraft, isEmptyDraft, normalizeDraftAttachment } from '../config/drafts.ts'
import { atomicWriteFileSync } from '../utils/files.ts'
import { getSessionPath, sessionPathResolver } from './paths.ts'
import { isValidSessionId, validateSessionId } from './validation.ts'
import { listSessions } from './storage.ts'
import { makeSessionPathPortable, expandSessionPath, readSessionHeader } from './jsonl.ts'

function draftPath(workspaceRootPath: string, sessionId: string): string {
  validateSessionId(sessionId)
  const directory = getSessionPath(workspaceRootPath, sessionId)
  if (!existsSync(join(directory, 'session.jsonl'))) throw new Error(`Session ${sessionId} not found`)
  return join(directory, 'draft.json')
}

export function getSessionDraft(workspaceRootPath: string, sessionId: string): SessionDraft | null {
  return readDraft(workspaceRootPath, sessionId, true)
}

function readDraft(workspaceRootPath: string, sessionId: string, checkLegacy: boolean,
  path = draftPath(workspaceRootPath, sessionId)): SessionDraft | null {
  if (existsSync(path)) {
    const draft: unknown = JSON.parse(expandSessionPath(readFileSync(path, 'utf8'), dirname(path)))
    if (!isSessionDraft(draft)) throw new Error(`Invalid Session draft: ${sessionId}`)
    if (checkLegacy) archiveLegacySessionDraft(sessionId)
    return isEmptyDraft(draft) ? null : draft
  }
  const legacy = checkLegacy ? getLegacyDraft(sessionId) : null
  if (legacy) setSessionDraft(workspaceRootPath, sessionId, legacy)
  return legacy
}

export function setSessionDraft(workspaceRootPath: string, sessionId: string, draft: SessionDraft): void {
  const path = draftPath(workspaceRootPath, sessionId)
  if (!isSessionDraft(draft)) throw new Error('Invalid Session draft')
  const normalized: SessionDraft = { text: draft.text,
    ...(draft.attachments?.length ? { attachments: draft.attachments.map(normalizeDraftAttachment) } : {}) }
  atomicWriteFileSync(path, makeSessionPathPortable(JSON.stringify(normalized, null, 2), dirname(path)), { mode: 0o600 })
  // Only retire the old entry after the Session-owned copy is durable.
  archiveLegacySessionDraft(sessionId)
}

export function deleteSessionDraft(workspaceRootPath: string, sessionId: string): void {
  setSessionDraft(workspaceRootPath, sessionId, { text: '' })
}

export function getAllSessionDrafts(workspaceRootPath: string): Record<string, SessionDraft> {
  const result: Record<string, SessionDraft> = {}
  // Use one index for negative lookups. Re-read each positive entry immediately
  // before migration so each backup still captures the exact previous file.
  const legacy = getLegacyDrafts()
  const hasDraft = (id: string, path: string) => Object.hasOwn(legacy, id) || existsSync(join(path, 'draft.json'))
  for (const session of listSessions(workspaceRootPath, undefined, hasDraft)) {
    const draft = readDraft(workspaceRootPath, session.id, Object.hasOwn(legacy, session.id))
    if (draft) result[session.id] = draft
  }
  return result
}

/** The RPC already has an initialized catalog. Probe only draft files, without
 * parsing every transcript header or scanning plan directories a second time. */
export async function getCatalogDrafts(root: string, ids: readonly string[], stillOwned: (id: string) => boolean) {
  const legacy = getLegacyDrafts()
  const folderFor = sessionPathResolver(root)
  const candidates: string[] = []
  for (let i = 0; i < ids.length; i += 32) {
    const batch = ids.slice(i, i + 32)
    const present = await Promise.all(batch.map(async id => {
      if (!isValidSessionId(id)) return false
      if (Object.hasOwn(legacy, id)) return true
      try { await access(join(folderFor(id), 'draft.json')); return true }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
        throw error
      }
    }))
    candidates.push(...batch.filter((_, index) => present[index]))
  }
  // Probes are hints only. Recheck identity, location and authoritative bytes
  // synchronously before any legacy migration. No write crosses an await.
  const result: Record<string, SessionDraft> = {}
  const currentFolder = sessionPathResolver(root)
  for (const id of candidates) {
    if (!stillOwned(id)) continue
    const directory = currentFolder(id)
    const file = join(directory, 'session.jsonl')
    const migrate = Object.hasOwn(legacy, id)
    if (migrate ? readSessionHeader(file)?.id !== id : !existsSync(file)) continue
    const draft = readDraft(root, id, migrate, join(directory, 'draft.json'))
    if (draft) result[id] = draft
  }
  return result
}
