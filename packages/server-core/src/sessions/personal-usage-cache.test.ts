import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Workspace } from '@phaneris/core/types'
import { createPersonalUsageReader } from './personal-usage'

describe('personal usage snapshot', () => {
  let root: string
  let file: string
  let workspace: Workspace
  let scans: number
  const ledger = () => { scans++; return [] }
  const decisions = () => []

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'phaneris-usage-'))
    mkdirSync(join(root, 'sessions'))
    file = join(root, 'personal-usage.json')
    workspace = { id: 'test', name: 'Test', rootPath: root, slug: 'test', createdAt: Date.now() }
    scans = 0
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('reuses reports after restart, and shares a single manual refresh between windows', async () => {
    await createPersonalUsageReader(file)([workspace], ledger, decisions)
    const open = createPersonalUsageReader(file)
    await open([workspace], ledger, decisions)
    expect(scans).toBe(1)
    const refresh = open([workspace], ledger, decisions, true)
    const concurrent = open([workspace], ledger, decisions, true)
    expect(await refresh).toEqual(await concurrent)
    await open([workspace], ledger, decisions)
    expect(scans).toBe(2)
  })

  it('serves a previous date-keyed snapshot before refreshing and never mixes workspaces', async () => {
    await createPersonalUsageReader(file)([workspace], ledger, decisions)
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    const date = '2025-12-31'
    saved.snapshot.report.today = date
    saved.snapshot.computedAt = Date.parse(date)
    saved.scope = createHash('sha256').update(JSON.stringify([
      Intl.DateTimeFormat().resolvedOptions().timeZone, date, [[workspace.id, workspace.name, root]],
    ])).digest('hex')
    writeFileSync(file, JSON.stringify(saved))

    const open = createPersonalUsageReader(file)
    expect((await open([workspace], ledger, decisions)).report.today).toBe(date)
    expect(scans).toBe(1)
    await open([{ ...workspace, id: 'different' }], ledger, decisions)
    expect(scans).toBe(2)
  })
})
