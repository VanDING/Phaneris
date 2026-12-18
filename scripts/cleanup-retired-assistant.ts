/**
 * Offline, opt-in removal of the retired assistant's disposable indexes.
 * Mixed transcripts, work receipts, source restrictions, project receipts,
 * artifacts and the new foreground are deliberately outside the write set.
 */
import { Database } from 'bun:sqlite'
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { acquireAssistantWriter } from '../packages/server-core/src/resident-assistant/storage-lease'

const indexes = [
  'memory_fts', 'memory_search_dirty', 'memory_search_rows', 'memory_search_clock',
  'memory_request_members', 'requests', 'revisions', 'memories',
  'history_extraction_deferrals', 'history_extraction_unavailable', 'history_extraction_reads',
  'history_extraction', 'history_messages', 'history_sessions', 'history_clock', 'history_schema',
  'memory_scenario_requests', 'memory_scenarios', 'method_deliveries', 'method_uses', 'learned_methods',
  'maintenance_method_receipts', 'maintenance_run_ids', 'maintenance_admissions', 'maintenance_jobs',
]
const scoped = ['associations', 'checkpoints', 'branches', 'context_commands', 'pointers']

export function cleanRetiredAssistant(root: string, workspaceId: string, apply = false) {
  const base = realpathSync(resolve(root))
  function checked(...parts: string[]) {
    const path = join(base, ...parts)
    if (!existsSync(path)) return undefined
    const info = lstatSync(path)
    if (!info.isFile() || info.nlink !== 1 || realpathSync(path) !== path) throw new Error('Unexpected assistant storage location')
    return path
  }
  const old = checked('assistant', 'session-location.json')
  if (!old || !workspaceId) throw new Error('Identify the original assistant and its workspace before cleanup')
  const release = apply ? acquireAssistantWriter(base) : undefined
  const dbs: Database[] = []
  try {
    const { version, sessionId } = JSON.parse(readFileSync(old, 'utf8'))
    if (version !== 1 || typeof sessionId !== 'string' || !/^[\w-]+$/.test(sessionId)) throw new Error('Unknown assistant identity')
    const active = checked('assistant', 'foreground', 'session-location.json')
    if (active && JSON.parse(readFileSync(active, 'utf8')).sessionId === sessionId) throw new Error('Refusing to reset the active assistant')
    function open(path?: string) {
      if (!path) return
      const db = new Database(path, apply ? { readwrite: true } : { readonly: true })
      dbs.push(db)
      const owner = db.query('SELECT workspace_id FROM owner WHERE singleton=1').get() as { workspace_id: string } | null
      if (owner?.workspace_id !== workspaceId) throw new Error('Workspace owner mismatch')
      return db
    }
    const memory = open(checked('assistant', 'memory', 'memory.db'))
    const context = open(checked('context.db'))
    const exists = (db: Database, table: string) =>
      !!db.query("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table)
    const dropped = memory ? indexes.filter(name => exists(memory, name)) : []
    const removed: Record<string, number> = {}
    if (context) for (const name of scoped) {
      if (!exists(context, name)) continue
      const row = context.query('SELECT count(*) AS n FROM ' + name + ' WHERE session_id=?').get(sessionId) as { n: number }
      if (row.n) removed[name] = row.n
    }
    // Each store is independently resumable. Never derive a table name or
    // a filesystem path from the contents of a transcript.
    if (apply && memory && dropped.length) memory.transaction(() => {
      memory.exec('DROP TRIGGER IF EXISTS memory_search_suppression')
      for (const table of dropped) memory.exec('DROP TABLE ' + table)
    })()
    if (apply && context) context.transaction(() => {
      for (const table of Object.keys(removed)) context.query('DELETE FROM ' + table + ' WHERE session_id=?').run(sessionId)
    })()
    return { applied: apply, retiredTables: dropped, retiredContextRows: removed }
  } finally {
    try { for (const db of dbs) db.close() } finally { release?.() }
  }
}

if (import.meta.main) {
  const [root, id, flag, extra] = process.argv.slice(2)
  if (!root || !id || flag && flag !== '--apply' || extra) throw new Error('Usage: bun scripts/cleanup-retired-assistant.ts <workspace-root> <workspace-id> [--apply]')
  console.log(JSON.stringify(cleanRetiredAssistant(root, id, flag === '--apply'), null, 2))
}
