import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { listSessions, readAssistantSessionId, scanOrdinarySessionHeaders } from '@phaneris/shared/sessions'
import { openSqliteDatabase } from '../runtime/sqlite'
import { acquireAssistantWriter } from './storage-lease'
import { migrateAssistantStorage } from './storage-migration'

function seedSession(root: string, id: string, assistant = false) {
  const file = join(root, 'sessions', id, 'session.jsonl')
  mkdirSync(dirname(file), { recursive: true })
  const transcript = [
    { id, workspaceRootPath: root, ...(assistant ? { sessionKind: 'resident_assistant', hidden: true } : {}), createdAt: 1, lastUsedAt: 1 },
    { id: 'input', type: 'user', content: 'Preserved conversation', timestamp: 2 },
  ].map(value => JSON.stringify(value)).join('\n') + '\n'
  writeFileSync(file, transcript)
  return { file, transcript }
}

test('catalog revalidates changed files independently of directory changes and caller mutations', async () => {
  const root = mkdtempSync(join(tmpdir(), 'session-header-refresh-'))
  try {
    const { file, transcript } = seedSession(root, 'first')
    const scan = await scanOrdinarySessionHeaders(root)
    const update = transcript.replace('"createdAt":1', '"createdAt":1,"name":"After scan","labels":["original"]')
    writeFileSync(file, update)
    const initial = listSessions(root, scan)
    expect(initial[0]?.name).toBe('After scan')
    initial[0]!.labels!.push('local-only')
    seedSession(root, 'added')
    const refreshed = listSessions(root, scan)
    expect(refreshed.map(item => item.id).sort()).toEqual(['added', 'first'])
    expect(refreshed.find(item => item.id === 'first')?.labels).toEqual(['original'])
    writeFileSync(file, 'invalid')
    expect(listSessions(root, scan).map(item => item.id)).toEqual(['added'])
    writeFileSync(file, transcript)
    expect(listSessions(root, scan).map(item => item.id).sort()).toEqual(['added', 'first'])
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('startup reuses ordinary session headers and rechecks changed legacy storage under the writer lease', async () => {
  const rootPath = mkdtempSync(join(tmpdir(), 'assistant-layout-conflict-'))
  const workspace = { id: 'restored', rootPath }
  const release = acquireAssistantWriter(rootPath)
  try {
    const original = seedSession(rootPath, 'assistant', true)
    seedSession(rootPath, 'ordinary')
    migrateAssistantStorage(workspace)
    const scan = await scanOrdinarySessionHeaders(rootPath)
    expect(scan.legacyAssistantIds).toEqual([])
    expect(listSessions(rootPath, scan).map(session => session.id).sort()).toEqual(['assistant', 'ordinary'])
    migrateAssistantStorage(workspace, undefined, scan)

    const competing = seedSession(rootPath, 'other-assistant', true)
    expect(() => migrateAssistantStorage(workspace, undefined, scan)).toThrow(/Conflicting assistant Session identities/)
    const freshScan = await scanOrdinarySessionHeaders(rootPath)
    expect(freshScan.legacyAssistantIds).toEqual(['other-assistant'])
    expect(() => migrateAssistantStorage(workspace, undefined, freshScan)).toThrow(/Conflicting assistant Session identities/)
    expect(readAssistantSessionId(rootPath)).toBe('assistant')
    expect(readFileSync(competing.file, 'utf8')).toBe(competing.transcript)
    expect(existsSync(original.file)).toBe(false)
  } finally {
    release()
    rmSync(rootPath, { recursive: true, force: true })
  }
})

test.each(['prepared', 'session_moved', 'memory_published'] as const)('startup resumes assistant migration after %s', async phase => {
  const rootPath = mkdtempSync(join(tmpdir(), 'assistant-layout-interrupted-'))
  const workspace = { id: 'interrupted', rootPath }
  try {
    const original = seedSession(rootPath, 'assistant', true)
    const oldMemory = join(rootPath, 'memory', 'memory.db')
    mkdirSync(dirname(oldMemory), { recursive: true })
    const database = openSqliteDatabase(oldMemory)
    try {
      database.exec("CREATE TABLE owner(singleton INTEGER PRIMARY KEY, workspace_id TEXT); INSERT INTO owner VALUES (1,'interrupted')")
    } finally { database.close() }
    const release = acquireAssistantWriter(rootPath)
    try {
      expect(() => migrateAssistantStorage(workspace, step => {
        if (step === phase) throw new Error('Interrupted migration')
      })).toThrow('Interrupted migration')
    } finally { release() }
    const scan = await scanOrdinarySessionHeaders(rootPath)
    const releaseRecovery = acquireAssistantWriter(rootPath)
    try { migrateAssistantStorage(workspace, undefined, scan) }
    finally { releaseRecovery() }

    expect(existsSync(original.file)).toBe(false)
    expect(existsSync(oldMemory)).toBe(false)
    expect(readAssistantSessionId(rootPath)).toBe('assistant')
    expect(readFileSync(join(rootPath, 'assistant', 'sessions', 'assistant', 'session.jsonl'), 'utf8')).toBe(original.transcript)
    const restored = openSqliteDatabase(join(rootPath, 'assistant', 'memory', 'memory.db'))
    try { expect(restored.prepare('SELECT workspace_id FROM owner').get()).toEqual({ workspace_id: 'interrupted' }) }
    finally { restored.close() }
  } finally { rmSync(rootPath, { recursive: true, force: true }) }
})
