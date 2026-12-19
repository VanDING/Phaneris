/** Session-owned composer data. Only explicit mutations write to disk. */
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { access } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { DraftAttachmentContent, DraftAttachmentRef, SessionDraft } from '../config/persisted-types.ts'
import { atomicWriteFileSync } from '../utils/files.ts'
import { getSessionPath, sessionPathResolver } from './paths.ts'
import { isValidSessionId, validateSessionId } from './validation.ts'
import { listSessions } from './storage.ts'
import { makeSessionPathPortable, expandSessionPath, readSessionHeader } from './jsonl.ts'

function draftPath(workspaceRootPath: string, sessionId: string): string {
  validateSessionId(sessionId)
  const directory = getSessionPath(workspaceRootPath, sessionId)
  if (readSessionHeader(join(directory, 'session.jsonl'))?.id !== sessionId) throw new Error(`Session ${sessionId} not found`)
  return join(directory, 'draft.json')
}

export function getSessionDraft(workspaceRootPath: string, sessionId: string): SessionDraft | null {
  const path = draftPath(workspaceRootPath, sessionId)
  return readDraft(path, sessionId)
}

function readDraft(path: string, sessionId: string): SessionDraft | null {
  if (!existsSync(path)) return null
  const draft: unknown = JSON.parse(expandSessionPath(readFileSync(path, 'utf8'), dirname(path)))
  if (!isSessionDraft(draft)) throw new Error('Invalid session draft: ' + sessionId)
  return isEmptyDraft(draft) ? null : draft
}

function listDraft(path: string, sessionId: string): SessionDraft | null {
  try {
    return readDraft(path, sessionId)
  } catch (error) {
    console.warn('Unreadable session draft, leaving file untouched', sessionId, error)
    return null
  }
}

export function setSessionDraft(workspaceRootPath: string, sessionId: string, draft: SessionDraft): void {
  const path = draftPath(workspaceRootPath, sessionId)
  if (!isSessionDraft(draft)) throw new Error('Invalid Session draft')
  if (isEmptyDraft(draft)) {
    rmSync(path, { force: true })
    return
  }
  const normalized: SessionDraft = { text: draft.text,
    ...(draft.attachments?.length ? { attachments: draft.attachments.map(normalizeDraftAttachment) } : {}) }
  atomicWriteFileSync(path, makeSessionPathPortable(JSON.stringify(normalized, null, 2), dirname(path)), { mode: 0o600 })
}

export function deleteSessionDraft(workspaceRootPath: string, sessionId: string): void {
  setSessionDraft(workspaceRootPath, sessionId, { text: '' })
}

export function getAllSessionDrafts(workspaceRootPath: string): Record<string, SessionDraft> {
  const result: Record<string, SessionDraft> = {}
  const hasDraft = (_id: string, path: string) => existsSync(join(path, 'draft.json'))
  for (const session of listSessions(workspaceRootPath, undefined, hasDraft)) {
    const draft = listDraft(join(getSessionPath(workspaceRootPath, session.id), 'draft.json'), session.id)
    if (draft) result[session.id] = draft
  }
  return result
}

/** The RPC already has an initialized catalog. Probe only draft files, without
 * parsing every transcript header or scanning plan directories a second time. */
export async function getCatalogDrafts(root: string, ids: readonly string[], stillOwned: (id: string) => boolean) {
  const folderFor = sessionPathResolver(root)
  const candidates: string[] = []
  for (let i = 0; i < ids.length; i += 32) {
    const batch = ids.slice(i, i + 32)
    const present = await Promise.all(batch.map(async id => {
      if (!isValidSessionId(id)) return false
      try { await access(join(folderFor(id), 'draft.json')); return true }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Cannot access draft', id, error)
        return false
      }
    }))
    candidates.push(...batch.filter((_, index) => present[index]))
  }
  // Probes are hints. Recheck ownership after the asynchronous batch.
  const result: Record<string, SessionDraft> = {}
  const currentFolder = sessionPathResolver(root)
  for (const id of candidates) {
    if (!stillOwned(id)) continue
    const directory = currentFolder(id)
    const file = join(directory, 'session.jsonl')
    if (readSessionHeader(file)?.id !== id) continue
    const draft = listDraft(join(directory, 'draft.json'), id)
    if (draft) result[id] = draft
  }
  return result
}

const ATTACHMENT_CONTENT_TYPES = new Set(['image', 'pdf', 'text', 'office', 'audio', 'unknown']);

function isAbsoluteDraftPath(p: string): boolean {
  if (!p) return false;
  if (p.startsWith('/')) return true;
  if (/^[A-Za-z]:[\\/]/.test(p)) return true;
  return false;
}

function isDraftAttachmentContent(value: unknown): value is DraftAttachmentContent {
  if (!value || typeof value !== 'object') return false;
  const c = value as DraftAttachmentContent;
  if (!ATTACHMENT_CONTENT_TYPES.has(c.type as string)) return false;
  if (typeof c.mimeType !== 'string') return false;
  if (typeof c.size !== 'number') return false;
  if (c.base64 !== undefined && typeof c.base64 !== 'string') return false;
  if (c.text !== undefined && typeof c.text !== 'string') return false;
  if (c.thumbnailBase64 !== undefined && typeof c.thumbnailBase64 !== 'string') return false;
  return true;
}

function isDraftAttachmentRef(value: unknown): value is DraftAttachmentRef {
  if (!value || typeof value !== 'object') return false;
  const ref = value as DraftAttachmentRef;
  if (typeof ref.path !== 'string' || typeof ref.name !== 'string') return false;
  if (ref.content !== undefined && !isDraftAttachmentContent(ref.content)) return false;
  if (ref.content === undefined && !isAbsoluteDraftPath(ref.path)) return false;
  return true;
}

export function isSessionDraft(value: unknown): value is SessionDraft {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as SessionDraft;
  if (typeof candidate.text !== 'string') return false;
  if (candidate.attachments !== undefined) {
    if (!Array.isArray(candidate.attachments)) return false;
    if (!candidate.attachments.every(isDraftAttachmentRef)) return false;
  }
  return true;
}

export function isEmptyDraft(draft: SessionDraft): boolean {
  return !draft.text && (!draft.attachments || draft.attachments.length === 0);
}

export function normalizeDraftAttachment(ref: DraftAttachmentRef): DraftAttachmentRef {
  const base: DraftAttachmentRef = { path: ref.path, name: ref.name };
  if (ref.content && isDraftAttachmentContent(ref.content)) {
    const c = ref.content;
    base.content = {
      type: c.type,
      mimeType: c.mimeType,
      size: c.size,
      ...(c.base64 !== undefined ? { base64: c.base64 } : {}),
      ...(c.text !== undefined ? { text: c.text } : {}),
      ...(c.thumbnailBase64 !== undefined ? { thumbnailBase64: c.thumbnailBase64 } : {}),
    };
  }
  return base;
}
