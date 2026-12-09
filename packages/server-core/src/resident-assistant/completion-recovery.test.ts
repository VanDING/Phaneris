import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerCurrentArtifact } from '@phaneris/shared/artifacts'
import type { AssistantDelegationReceipt } from '@phaneris/session-tools-core/delegation-contracts'
import { openSqliteDatabase } from '../runtime/sqlite'
import { AssistantDelegation, type DelegationHost } from './delegation'

test('startup reuses indexed results and retries only unfinished reconciliation for the current receipt', async () => {
  const rootPath = mkdtempSync(join(tmpdir(), 'resident-completion-recovery-'))
  const workspace = { id: 'recovery', rootPath }
  const unexpected = async () => { throw new Error('No Worker should execute in this test') }
  const recoveredOutputs: string[] = []
  const recoveredStatuses: string[] = []
  const errors: unknown[] = []
  const host: DelegationHost = {
    plan: unexpected, prepare: unexpected, snapshot: unexpected, start: unexpected, recover: unexpected,
    importLegacy: unexpected, rejectStaged: unexpected, cancel: unexpected, reportError: error => errors.push(error),
    restoreDeliverables: async receipt => {
      recoveredOutputs.push(receipt.id)
      if (receipt.id === 'retry' && recoveredOutputs.filter(id => id === 'retry').length === 1) throw new Error('Interrupted output recovery')
      return true
    },
    settled: async (receipt, reconciled) => {
      if (reconciled) return true
      recoveredStatuses.push(receipt.id)
      return receipt.id !== 'retry' || recoveredStatuses.filter(id => id === 'retry').length > 1
    },
  }
  const makeReceipt = (id: string, seq: number): AssistantDelegationReceipt => ({
    id, seq, state: 'result_ready', formatVersion: 2, workspaceId: workspace.id, assistantSessionId: 'resident',
    originMessageId: 'origin', requestId: id, fingerprint: id, sessionId: id, inputMessageId: 'input',
    createdAt: 1, updatedAt: seq, result: { sessionId: id, messageId: 'result' },
  })
  const indexed = makeReceipt('indexed', 1), legacy = makeReceipt('legacy', 2), retry = makeReceipt('retry', 3)
  const receipts = [indexed, legacy, retry]
  const worker = join(rootPath, 'sessions', indexed.id)
  mkdirSync(worker, { recursive: true })
  const sourcePath = join(worker, 'report.md')
  writeFileSync(sourcePath, '# Indexed output')
  const scope = { workspaceRootPath: rootPath, workspaceId: workspace.id, contentRootPath: worker, allowedRoots: [worker] }
  const artifact = registerCurrentArtifact(scope, { sessionId: indexed.id, sourcePath })
  expect(artifact.activePath).toBeTruthy()

  const databasePath = join(rootPath, 'assistant', 'delegations.db')
  let coordinator: AssistantDelegation | undefined
  const restart = async () => {
    if (coordinator) await coordinator.close()
    coordinator = new AssistantDelegation(workspace, host)
    await coordinator.ready
  }
  try {
    await restart()
    coordinator!.results.declare({ ...indexed, state: 'submitted' }, {
      inputMessageId: indexed.inputMessageId!, sessionId: indexed.sessionId!, ownerSessionId: indexed.sessionId!,
      runOperationId: 'run', workingDirectory: worker,
    }, { requestId: 'index-result', summary: 'Indexed output', outputs: [{ key: 'report', role: 'final', artifactId: artifact.artifact.id }] })
    coordinator!.results.seal(indexed, indexed.result!)
    const database = openSqliteDatabase(databasePath)
    try {
      for (const receipt of receipts) {
        database.prepare('INSERT INTO work VALUES(?,?,?,?,?)').run(receipt.id, receipt.requestId, receipt.fingerprint, receipt.seq, JSON.stringify(receipt))
        database.prepare('INSERT INTO work_index VALUES(?,?,NULL)').run(receipt.id, receipt.id)
      }
    } finally { database.close() }

    await restart()
    expect(recoveredOutputs).toEqual(['retry', 'legacy'])
    expect(recoveredStatuses).toEqual(['retry', 'legacy', 'indexed'])
    expect(errors).toEqual([new Error('Interrupted output recovery')])

    await restart()
    expect(recoveredOutputs).toEqual(['retry', 'legacy', 'retry'])
    expect(recoveredStatuses).toEqual(['retry', 'legacy', 'indexed', 'retry'])

    await restart()
    expect(recoveredOutputs).toHaveLength(3)
    expect(recoveredStatuses).toHaveLength(4)

    const revision = { ...legacy, seq: 4, result: { sessionId: legacy.id, messageId: 'revised-result' } }
    const revisedDb = openSqliteDatabase(databasePath)
    try { revisedDb.prepare('UPDATE work SET seq=?,body=? WHERE id=?').run(revision.seq, JSON.stringify(revision), revision.id) }
    finally { revisedDb.close() }
    unlinkSync(artifact.activePath!)
    await restart()
    expect(recoveredOutputs).toEqual(['retry', 'legacy', 'retry', 'legacy', 'indexed'])
    expect(recoveredStatuses).toEqual(['retry', 'legacy', 'indexed', 'retry', 'legacy'])
  } finally {
    await coordinator?.close()
    rmSync(rootPath, { recursive: true, force: true })
  }
})
