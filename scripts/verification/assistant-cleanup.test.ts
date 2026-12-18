import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acquireAssistantWriter } from '../../packages/server-core/src/resident-assistant/storage-lease'
import { cleanRetiredAssistant } from '../cleanup-retired-assistant'

test('offline cleanup preserves assets and evidence, refuses active writers and is repeatable', () => {
  const root = mkdtempSync(join(tmpdir(), 'retired-assistant-'))
  const base = join(root, 'assistant')
  const mapping = (id: string) => JSON.stringify({ version: 1, sessionId: id })
  try {
    for (const folder of ['memory', 'foreground', 'sessions/old']) mkdirSync(join(base, folder), { recursive: true })
    writeFileSync(join(base, 'session-location.json'), mapping('old'))
    const active = join(base, 'foreground/session-location.json')
    writeFileSync(active, mapping('current'))
    const assets = ['sessions/old/notes.md', 'sessions/old/session.jsonl', 'tasks.db', 'delegations.db', 'manual-automations.db']
    for (const path of assets) writeFileSync(join(base, path), 'untouched')
    const memory = new Database(join(base, 'memory/memory.db'))
    const context = new Database(join(root, 'context.db'))
    try {
      for (const db of [memory, context]) db.exec("CREATE TABLE owner(singleton INTEGER,workspace_id TEXT); INSERT INTO owner VALUES(1,'workspace')")
      memory.exec("CREATE TABLE memories(body TEXT); CREATE TABLE suppression(id TEXT); INSERT INTO suppression VALUES('a'); CREATE TABLE project_requests(id TEXT); INSERT INTO project_requests VALUES('b')")
      context.exec("CREATE TABLE branches(session_id TEXT); INSERT INTO branches VALUES ('old'),('ordinary'); CREATE TABLE pointers(session_id TEXT); INSERT INTO pointers VALUES('current')")
      const preview = cleanRetiredAssistant(root, 'workspace')
      expect(preview.retiredContextRows).toEqual({ branches: 1 })
      expect(preview.retiredTables).toEqual(['memories'])
      expect(() => cleanRetiredAssistant(root, 'wrong', true)).toThrow(/mismatch/)
      const release = acquireAssistantWriter(root)
      try { expect(() => cleanRetiredAssistant(root, 'workspace', true)).toThrow() } finally { release() }
      writeFileSync(active, mapping('old'))
      expect(() => cleanRetiredAssistant(root, 'workspace', true)).toThrow(/active assistant/)
      writeFileSync(active, mapping('current'))
      expect(cleanRetiredAssistant(root, 'workspace', true)).toEqual({ ...preview, applied: true })
      expect(cleanRetiredAssistant(root, 'workspace', true)).toEqual({ applied: true, retiredContextRows: {}, retiredTables: [] })
      expect(context.query('SELECT * FROM branches').all()).toEqual([{ session_id: 'ordinary' }])
      expect(context.query('SELECT * FROM pointers').all()).toEqual([{ session_id: 'current' }])
      expect(memory.query('SELECT * FROM suppression').get()).toEqual({ id: 'a' })
      expect(memory.query('SELECT * FROM project_requests').get()).toEqual({ id: 'b' })
      for (const path of assets) expect(readFileSync(join(base, path), 'utf8')).toBe('untouched')
    } finally { context.close(); memory.close() }
  } finally { rmSync(root, { recursive: true, force: true }) }
})
