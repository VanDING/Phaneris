import { createHash } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { sessionDirectoryEntries } from '@phaneris/shared/sessions'
import { getSessionFilePath, readSessionJsonl } from '@phaneris/shared/sessions'
import { canonicalJson } from '@phaneris/shared/durable-runtime/identity'
import type { HistoryMatch, HistoryPage, HistoryQuery } from '@phaneris/session-tools-core/history-contracts'
import type { SqliteDatabase } from '../runtime/sqlite'
import { isDirectUserMessage, historySourceContent, sourceContentHash } from './source-provenance'
import { historyExtractionCoverage } from './history-extraction'

type SourceState = 'pending' | 'indexed' | 'unreadable' | 'assistant'
interface SourceRow { id: string; signature: string; state: SourceState; project_id: string | null; scanned_at: number }
const digest = (value: string) => createHash('sha256').update(value).digest('hex')

export function initializeHistoryIndex(db: SqliteDatabase): void {
  db.exec(`CREATE TABLE IF NOT EXISTS history_clock(singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL);
    INSERT OR IGNORE INTO history_clock VALUES(1,0);
    CREATE TABLE IF NOT EXISTS history_sessions(id TEXT PRIMARY KEY, signature TEXT NOT NULL, state TEXT NOT NULL, project_id TEXT, scanned_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS history_messages(session_id TEXT NOT NULL, message_id TEXT NOT NULL, content TEXT NOT NULL, body TEXT NOT NULL,
      PRIMARY KEY(session_id,message_id));
    CREATE TABLE IF NOT EXISTS history_schema(singleton INTEGER PRIMARY KEY CHECK(singleton=1),version INTEGER NOT NULL);`)
  const schema = db.prepare('SELECT version FROM history_schema WHERE singleton=1').get() as { version: number } | undefined
  if (!schema || schema.version < 3) db.transaction(() => {
    // v2 left old messages behind while marking their Sessions pending. Rebuild
    // both older and already-broken v2 catalogues, retaining authority checkpoints.
    db.exec("UPDATE history_sessions SET state='pending'; INSERT OR REPLACE INTO history_schema VALUES(1,3); UPDATE history_clock SET version=version+1 WHERE singleton=1")
  })()
}

function fileSignature(file: string): string | undefined {
  const stat = lstatSync(file, { bigint: true, throwIfNoEntry: false })
  return stat && (stat.isFile() ? [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':') : 'unreadable')
}

/** Reconcile the disposable catalogue on explicit reads. Decode originals and
 * compare messages outside the write transaction so normal chat can keep committing. */
export function refreshHistoryIndex(db: SqliteDatabase, workspaceRootPath: string, preferredId?: string) {
  const inventory = new Map<string, string>()
  for (const entry of sessionDirectoryEntries(workspaceRootPath)) {
    const signature = fileSignature(getSessionFilePath(workspaceRootPath, entry.id))
    if (signature) inventory.set(entry.id, signature)
  }
  const pending = db.transaction(() => {
    const rows = db.prepare('SELECT id, signature FROM history_sessions').all() as SourceRow[]
    const previous = new Map(rows.map(row => [row.id, row.signature]))
    let changed = false
    for (const row of rows) if (!inventory.has(row.id)) {
      db.prepare('DELETE FROM history_messages WHERE session_id=?').run(row.id)
      db.prepare('DELETE FROM history_sessions WHERE id=?').run(row.id)
      changed = true
    }
    for (const [id, signature] of inventory) if (previous.get(id) !== signature) {
      db.prepare(`INSERT INTO history_sessions VALUES(?,?,'pending',NULL,0)
        ON CONFLICT(id) DO UPDATE SET signature=excluded.signature,state='pending',project_id=NULL`).run(id, signature)
      changed = true
    }
    if (changed) db.prepare('UPDATE history_clock SET version=version+1 WHERE singleton=1').run()
    return db.prepare("SELECT * FROM history_sessions WHERE state='pending' ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END,scanned_at ASC,id ASC LIMIT 8").all(preferredId ?? null) as SourceRow[]
  })()
  let refreshedSessions = 0
  const suppressed = db.prepare('SELECT 1 FROM suppression WHERE source_key=? LIMIT 1')
  const same = db.prepare('SELECT 1 FROM history_messages WHERE session_id=? AND message_id=? AND content=? AND body=?')
  const write = db.prepare(`INSERT INTO history_messages SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM suppression WHERE source_key=?)
    ON CONFLICT(session_id,message_id) DO UPDATE SET content=excluded.content,body=excluded.body`)
  const remove = db.prepare('DELETE FROM history_messages WHERE session_id=? AND message_id=?')
  for (const row of pending) {
    const file = getSessionFilePath(workspaceRootPath, row.id)
    const session = row.signature === 'unreadable' ? null : readSessionJsonl(file, { strict: true })
    const valid = session?.id === row.id && session.messages.every(message => message && typeof message.id === 'string'
      && message.id.length > 0 && typeof message.content === 'string'
      && ['user', 'assistant', 'tool', 'error', 'info', 'warning', 'status', 'plan', 'auth-request'].includes(message.type))
      && new Set(session.messages.map(message => message.id)).size === session.messages.length
    const obsolete = new Set((db.prepare('SELECT message_id FROM history_messages WHERE session_id=?').all(row.id) as Array<{ message_id: string }>).map(item => item.message_id))
    const changes: Array<{ id: string; content: string; body: string; key: string }> = []
    if (valid) for (const message of session.messages) {
      const key = JSON.stringify([row.id, message.id])
      if (session.sessionKind === 'resident_assistant' && !isDirectUserMessage(message) || suppressed.get(key)) continue
      const content = historySourceContent(message)
      const metadata: Omit<HistoryMatch, 'snippet' | 'range' | 'projectId'> & { projectId: string | null } = { sessionId: row.id, messageId: message.id, role: message.type,
        projectId: message.projectScope ? message.projectScope.projectId : session.projectId ?? null,
        timestamp: message.timestamp, directUser: isDirectUserMessage(message), inputSource: message.inputSource,
        contentHash: sourceContentHash(workspaceRootPath, row.id, content), attachmentCount: message.attachments?.length ?? 0, attachmentContentIndexed: false }
      const body = JSON.stringify(metadata)
      if (!obsolete.delete(message.id) || !same.get(row.id, message.id, content, body)) changes.push({ id: message.id, content, body, key })
    }
    db.transaction(() => {
      if (fileSignature(file) !== row.signature) return
      const result = db.prepare("UPDATE history_sessions SET state=?,project_id=?,scanned_at=? WHERE id=? AND signature=? AND state='pending'")
        .run(valid ? 'indexed' : 'unreadable', valid ? session.projectId ?? null : null, Date.now(), row.id, row.signature)
      if (!result.changes) return
      for (const item of changes) write.run(row.id, item.id, item.content, item.body, item.key)
      for (const id of obsolete) remove.run(row.id, id)
      db.prepare('UPDATE history_clock SET version=version+1 WHERE singleton=1').run()
      refreshedSessions++
    })()
  }
  return { discoveredSessions: inventory.size, refreshedSessions }
}

export function queryHistory(db: SqliteDatabase, workspaceRootPath: string, input: HistoryQuery): HistoryPage {
  const refreshed = refreshHistoryIndex(db, workspaceRootPath, input.sessionId)
  db.exec('BEGIN')
  try {
    const memoryVersion = (db.prepare('SELECT version FROM meta WHERE singleton=1').get() as { version: number }).version
    const version = (db.prepare('SELECT version FROM history_clock WHERE singleton=1').get() as { version: number }).version
    const query = input.query ?? '', limit = input.limit ?? 20
    const fingerprint = digest(canonicalJson({ query, limit, sessionId: input.sessionId ?? null, projectId: input.projectId ?? null, includeWorkspace: !!input.projectId && !!input.includeWorkspace }))
    if (input.cursor && (input.cursor.version !== version || input.cursor.memoryVersion !== memoryVersion || input.cursor.fingerprint !== fingerprint)) {
      throw new Error('History cursor version or query changed; restart query')
    }
    const offset = input.cursor?.offset ?? 0
    const matches = db.prepare(`SELECT m.content,m.body,json_extract(m.body,'$.projectId') AS project_id FROM history_messages m JOIN history_sessions s ON s.id=m.session_id
      WHERE s.state='indexed' AND (? IS NULL OR json_extract(m.body,'$.projectId')=? OR (? AND json_extract(m.body,'$.projectId') IS NULL)) AND (? IS NULL OR m.session_id=?)
      AND instr(lower(m.content),lower(?))>0
      AND NOT EXISTS(SELECT 1 FROM suppression WHERE source_key=json_array(m.session_id,m.message_id))
      ORDER BY COALESCE(json_extract(m.body,'$.timestamp'),0) DESC,m.session_id ASC,m.message_id ASC LIMIT ? OFFSET ?`)
      .all(input.projectId ?? null, input.projectId ?? null, input.includeWorkspace ? 1 : 0, input.sessionId ?? null, input.sessionId ?? null, query, limit + 1, offset) as Array<{ content: string; body: string; project_id: string | null }>
    const counts = db.prepare('SELECT state,COUNT(*) AS count FROM history_sessions GROUP BY state').all() as Array<{ state: SourceState; count: number }>
    const count = (state: SourceState) => counts.find(row => row.state === state)?.count ?? 0
    return { version, memoryVersion, scope: { projectId: input.projectId, includesWorkspace: !input.projectId || !!input.includeWorkspace, workspaceWide: !input.projectId }, extraction: historyExtractionCoverage(db), items: matches.slice(0, limit).map(row => {
      const start = Math.max(0, row.content.toLowerCase().indexOf(query.toLowerCase()) - 120)
      const end = Math.min(row.content.length, start + 500)
      return { ...JSON.parse(row.body) as Omit<HistoryMatch, 'snippet' | 'range'>,
        projectId: row.project_id ?? undefined, snippet: row.content.slice(start, end), range: { offset: start, end, fullChars: row.content.length } }
    }), nextCursor: matches.length > limit ? { version, memoryVersion, fingerprint, offset: offset + limit } : null,
    coverage: { ...refreshed, indexedSessions: count('indexed'), pendingSessions: count('pending'),
      unreadableSessions: count('unreadable'), excludedAssistantSessions: count('assistant'),
      indexedMessages: (db.prepare('SELECT COUNT(*) AS count FROM history_messages m JOIN history_sessions s ON s.id=m.session_id WHERE s.state=\'indexed\'').get() as { count: number }).count } }
  } finally { db.exec('ROLLBACK') }
}
