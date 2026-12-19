import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { ResidentContextState, ResidentDependencies, ResidentSegment, ResidentSource } from '@phaneris/session-tools-core/resident-context-contracts'
import { isEmptyDatabase, openSqliteDatabase, type SqliteDatabase } from '../runtime/sqlite'
import type { AssistantMemoryStore } from '../resident-assistant/memory-store'

interface Pointer { activeSegmentId?: string; resetAfter?: string }
/** workspace/context.db owns only references, selections and recovery metadata.
 * No message text, task state or execution attempt is stored here. */
export class ContextMetadataStore {
  protected readonly db: SqliteDatabase
  constructor(protected readonly workspace: { id: string; rootPath: string }, protected readonly sessionId: string, protected readonly memory: AssistantMemoryStore) {
    mkdirSync(workspace.rootPath, { recursive: true })
    this.db = openSqliteDatabase(join(workspace.rootPath, 'context.db'))
    try {
      this.db.exec('PRAGMA busy_timeout=5000')
      if (isEmptyDatabase(this.db)) this.db.transaction(() => {
        this.db.exec(`
          CREATE TABLE owner(singleton INTEGER PRIMARY KEY CHECK(singleton=1), workspace_id TEXT NOT NULL);
          CREATE TABLE pointers(session_id TEXT PRIMARY KEY, body TEXT NOT NULL);
          CREATE TABLE views(id TEXT PRIMARY KEY,run_id TEXT NOT NULL UNIQUE,body TEXT NOT NULL);
          CREATE TABLE work_admissions(operation_id TEXT PRIMARY KEY,run_id TEXT NOT NULL,provider_request_id TEXT NOT NULL);
          CREATE TABLE context_model_views(session_id TEXT NOT NULL,provider_request_id TEXT NOT NULL,view_id TEXT NOT NULL,PRIMARY KEY(session_id,provider_request_id));
          CREATE TABLE material_refresh(session_id TEXT NOT NULL,original_input TEXT NOT NULL,state TEXT NOT NULL,input_id TEXT,attempts INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL,PRIMARY KEY(session_id,original_input));`)
        this.db.prepare('INSERT INTO owner VALUES(1,?)').run(workspace.id)
      })()
      const owner = this.db.prepare('SELECT workspace_id AS id FROM owner WHERE singleton=1').get() as { id: string } | undefined
      if (owner?.id !== workspace.id) throw new Error('Context records belong to another workspace')
      this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL')
    } catch (error) {
      this.db.close()
      throw error
    }
    this.db.prepare("UPDATE material_refresh SET state='pending' WHERE session_id=? AND state='running'").run(sessionId)
  }
  close() { this.db.close() }
  protected pointer(): Pointer {
    const row = this.db.prepare('SELECT body FROM pointers WHERE session_id=?').get(this.sessionId) as { body: string } | undefined
    return row ? JSON.parse(row.body) : {}
  }
  protected savePointer(state: Pointer) { this.db.prepare('INSERT INTO pointers VALUES(?,?) ON CONFLICT(session_id) DO UPDATE SET body=excluded.body').run(this.sessionId, JSON.stringify(state)) }
  protected saveSegment(segment: ResidentSegment) { this.db.prepare('INSERT INTO views VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body').run(segment.id, segment.runOperationId, JSON.stringify(segment)) }
  get(includeActive = true): ResidentContextState {
    const { activeSegmentId, resetAfter } = this.pointer()
    const activeSegment = includeActive ? this.segmentForView(activeSegmentId) : undefined
    if (includeActive && activeSegmentId && !activeSegment) throw new Error('Committed conversation view unavailable')
    return { resetAfter, activeSegment }
  }
  reset(after?: string): ResidentContextState {
    this.savePointer({ resetAfter: after })
    this.cancelPendingRefresh()
    return this.get()
  }
  protected cancelPendingRefresh() {
    this.db.prepare("UPDATE material_refresh SET state='cancelled' WHERE session_id=? AND state IN ('pending','running')").run(this.sessionId)
  }
  protected resolveRange(ref: ResidentSource, content: string) {
    if (ref.quote) {
      const offset = content.indexOf(ref.quote)
      if (offset < 0 || content.indexOf(ref.quote, offset + 1) >= 0) throw new Error('context_quote_ambiguous: Quote must match exactly once in the original; read it again or provide an exact range')
      return { offset, end: offset + ref.quote.length }
    }
    if (ref.range && ref.range.end > content.length) throw new Error('context_range_conflict: Source range exceeds original')
    return ref.range
  }
  segmentForRun(runOperationId: string): ResidentSegment | undefined {
    const row = this.db.prepare('SELECT body FROM views WHERE run_id=?').get(runOperationId) as { body: string } | undefined
    return row ? JSON.parse(row.body) : undefined
  }
  protected segmentForView(id?: string): ResidentSegment | undefined {
    const row = id ? this.db.prepare('SELECT body FROM views WHERE id=?').get(id) as { body: string } | undefined : undefined
    return row ? JSON.parse(row.body) as ResidentSegment : undefined
  }
  taskMaterials(refs: ResidentSource[] = [], originScope?: { sessionId: string; messageId: string; quote: string }): ResidentDependencies {
    const resolved = refs.map(ref => {
      const source = this.memory.readSource({ ...ref, expectedContentHash: ref.expectedContentHash })
      let range = this.resolveRange(ref, source.content)
      if (originScope && ref.sessionId === originScope.sessionId && ref.messageId === originScope.messageId) {
        const authorized = this.resolveRange(originScope, source.content)!
        range = range ? { offset: Math.max(range.offset, authorized.offset), end: Math.min(range.end, authorized.end) } : authorized
        if (range.offset >= range.end) throw new Error('context_task_scope_conflict: The selected original requirement is outside this task goalQuote; select its exact task sources')
      }
      return { sessionId: ref.sessionId, messageId: ref.messageId, contentHash: source.contentHash, projectId: source.projectId ?? null, ...(range ? { ranges: [range] } : {}) }
    })
    return { sources: [...new Map(resolved.map(source => [JSON.stringify(source), source])).values()] }
  }
}
