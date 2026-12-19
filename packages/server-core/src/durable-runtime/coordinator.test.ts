import { createDurableRuntime } from './index.js'
import { TaskRuntimeFacts } from '../tasks/runtime-facts.js'
import { importHistoryContext } from '../runtime-adapters/imported-context.js'
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DurableRuntimeCoordinator } from './coordinator.js'
import { auditModelUsage } from '../../../../scripts/verification/model-usage-audit.js'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'craft-coordinator-'))
  roots.push(root)
  const coordinator = new DurableRuntimeCoordinator()
  coordinator.acceptRun({
    workspaceRootPath: root,
    sessionId: 'session-1',
    turnId: 'turn-1',
    operationId: 'run-1',
    userMessageId: 'message-1',
    userMessage: 'send it',
    acceptedAt: 1,
  })
  return { root, coordinator }
}

test('read revisions cover external commits and projection cursors only reuse unchanged facts', () => {
  const { root, coordinator } = setup()
  const other = new DurableRuntimeCoordinator()
  try {
    const store = coordinator.storeFor(root)
    const cursor = coordinator.getCanonicalModelContext(root, 'session-1').cursor
    expect(coordinator.getCanonicalSessionCursor(root, 'session-1')).toBe(cursor)
    const stable = store.readRevision()
    expect(store.readRevision()).toBe(stable)
    expect(coordinator.getCanonicalSessionCursor(root, 'session-1')).toBe(cursor)
    other.completeRun(root, 'run-1', 'complete')
    expect(store.readRevision()).not.toBe(stable)
    const next = coordinator.getCanonicalSessionCursor(root, 'session-1')
    expect(next).toBeGreaterThan(cursor)
    expect(next).toBe(coordinator.getCanonicalModelContext(root, 'session-1').cursor)
    expect(coordinator.getCanonicalSessionCursor(root, 'unrelated')).toBe(0)
    const live = store.readRevision()
    coordinator.closeAll()
    expect(coordinator.storeFor(root).readRevision()).not.toBe(live)
  } finally {
    coordinator.closeAll()
    other.closeAll()
  }
})

describe('DurableRuntimeCoordinator', () => {
  test('persists native observations without changing execution state, context or usage', () => {
    const { root, coordinator } = setup()
    const store = coordinator.storeFor(root)
    const before = store.getOperation('run-1')
    const observation = {
      observationId: 'epoch:1', sessionId: 'session-1', runOperationId: 'run-1', turnId: 'turn-1',
      sdkSessionId: 'pi-session', event: 'agent_settled', capturedAt: 2,
      data: { scope: 'all_sdk_session_entries', tokens: { total: 100 }, authorization: 'secret' },
    }
    const boundary = coordinator.modelBoundaryFor(root)
    const seq = boundary.recordObservation!(observation)
    expect(boundary.recordObservation!(observation)).toBe(seq)
    expect(store.getOperation('run-1')).toEqual(before)
    expect(store.listUsage()).toHaveLength(0)
    const record = store.listEvents({ operationId: 'run-1' }).at(-1)!
    expect(record.modelVisible).toBe(false)
    expect(record.payload).toMatchObject({
      sdkSessionId: 'pi-session', data: { authorization: '[REDACTED]' },
    })
    expect(record.payload).not.toHaveProperty('modelUsageAudit')
    expect(() => boundary.recordObservation!({ ...observation, sessionId: 'other' })).toThrow('owning active run')
    expect(store.listEvents({ operationId: 'unrelated' })).toHaveLength(0)
    coordinator.closeAll()
  })
  test('owns a complete cross-process T1/T2 boundary', async () => {
    const { root, coordinator } = setup()
    const boundary = coordinator.boundaryFor(root)
    const prepared = await boundary.prepare({
      sessionId: 'session-1',
      turnId: 'turn-1',
      runOperationId: 'run-1',
      providerToolCallId: 'call-1',
      toolName: 'send_email',
      args: { to: 'a@example.com' },
    })
    expect(prepared.created).toBe(true)
    expect(prepared.status).toBe('reconcile_required')

    await boundary.commitOutcome({
      sessionId: 'session-1',
      turnId: 'turn-1',
      runOperationId: 'run-1',
      operationId: prepared.operationId,
      providerToolCallId: 'call-1',
      toolName: 'send_email',
      canonicalArgsHash: prepared.canonicalArgsHash,
      result: { messageId: 'remote-1' },
      isError: false,
      externalReference: 'remote-1',
    })
    expect(coordinator.storeFor(root).resolveToolRecovery(prepared.operationId)?.kind)
      .toBe('completed')

    coordinator.completeRun(root, 'run-1', 'complete')
    expect(coordinator.storeFor(root).getOperation('run-1')).toBeUndefined()
    coordinator.closeAll()
  })

  test('aggregates a parallel tool batch and accepts out-of-order T2 commits', async () => {
    const { root, coordinator } = setup()
    const boundary = coordinator.boundaryFor(root)
    const calls = await Promise.all(['call-a', 'call-b', 'call-c'].map((providerToolCallId, toolBatchOrdinal) =>
      boundary.prepare({
        sessionId: 'session-1',
        turnId: 'turn-1',
        runOperationId: 'run-1',
        providerToolCallId,
        toolBatchId: 'modelop-batch-1',
        toolBatchOrdinal,
        toolName: 'read',
        args: { path: `${providerToolCallId}.txt` },
      })))

    expect(coordinator.storeFor(root).getOperation('run-1')).toMatchObject({
      phase: 'tool_effect_pending',
      data: { unsettledToolOperationIds: calls.map(call => call.operationId) },
    })
    expect(coordinator.storeFor(root).getToolRecoveryEvidence(calls[1]!.operationId)?.dispatch)
      .toMatchObject({ toolBatchId: 'modelop-batch-1', toolBatchOrdinal: 1 })

    const commit = (index: number) => boundary.commitOutcome({
      sessionId: 'session-1',
      turnId: 'turn-1',
      runOperationId: 'run-1',
      operationId: calls[index]!.operationId,
      providerToolCallId: `call-${String.fromCharCode(97 + index)}`,
      toolBatchId: 'modelop-batch-1',
      toolBatchOrdinal: index,
      toolName: 'read',
      canonicalArgsHash: calls[index]!.canonicalArgsHash,
      result: { index },
      isError: false,
    })

    await commit(1)
    expect(coordinator.storeFor(root).getOperation('run-1')?.phase).toBe('tool_effect_pending')
    await commit(0)
    expect(coordinator.storeFor(root).getOperation('run-1')).toMatchObject({
      phase: 'tool_effect_pending',
      data: { unsettledToolOperationIds: [calls[2]!.operationId] },
    })
    await commit(2)
    expect(coordinator.storeFor(root).getOperation('run-1')).toMatchObject({ phase: 'checkpoint' })
    expect(coordinator.storeFor(root).getOperation('run-1')?.data).not.toHaveProperty('currentTool')
    expect(coordinator.storeFor(root).getOperation('run-1')?.data).not.toHaveProperty('unsettledToolOperationIds')

    coordinator.completeRun(root, 'run-1', 'complete')
    expect(coordinator.storeFor(root).getOperation('run-1')).toBeUndefined()
    coordinator.closeAll()
  })

  // Historical unknown tools no longer gate inference; RC01/RC12 cover continuation and scoped replay restrictions end to end.

  test('commits final assistant output before it is projected', () => {
    const { root, coordinator } = setup()
    const seq = coordinator.commitAssistantMessage({
      workspaceRootPath: root,
      operationId: 'run-1',
      sessionId: 'session-1',
      turnId: 'turn-1',
      messageId: 'assistant-1',
      content: 'done',
      createdAt: 2,
    })
    expect(seq).toBeGreaterThan(0)
    expect(coordinator.storeFor(root).listEvents().at(-1)?.type).toBe('assistant_message_committed')
    coordinator.closeAll()
  })

  test('parks a run whose tool outcome is unknown', async () => {
    const { root, coordinator } = setup()
    await coordinator.boundaryFor(root).prepare({
      sessionId: 'session-1',
      turnId: 'turn-1',
      runOperationId: 'run-1',
      providerToolCallId: 'call-1',
      toolName: 'send_email',
      args: { to: 'a@example.com' },
    })
    coordinator.completeRun(root, 'run-1', 'interrupted')
    expect(coordinator.storeFor(root).getOperation('run-1')?.phase).toBe('recovery_parked')
    expect(coordinator.storeFor(root).listEvents().at(-1)?.type).toBe('tool_recovery_decided')
    coordinator.closeAll()
  })

  test('startup recovery parks an unknown effect without replaying it', async () => {
    const { root, coordinator } = setup()
    const prepared = await coordinator.boundaryFor(root).prepare({
      sessionId: 'session-1',
      turnId: 'turn-1',
      runOperationId: 'run-1',
      providerToolCallId: 'call-1',
      toolName: 'send_email',
      args: { to: 'a@example.com' },
    })
    const report = coordinator.recoverWorkspace(root, 10)
    expect(report.items).toEqual([{
      operationId: 'run-1',
      sessionId: 'session-1',
      action: 'parked_unknown_effect',
      unsettledToolOperationIds: [prepared.operationId],
    }])
    expect(coordinator.storeFor(root).getOperation('run-1')?.phase).toBe('recovery_parked')
    const snapshot = coordinator.getRecoveryEvidence(root, prepared.operationId)
    expect(snapshot?.sessionId).toBe('session-1')
    expect(snapshot?.runOperation.phase).toBe('recovery_parked')
    expect(snapshot?.evidence.dispatch?.operationId).toBe(prepared.operationId)
    expect(snapshot?.verdict.kind).toBe('reconcile_required')
    expect(coordinator.getRecoveryEvidence(root, 'missing-operation')).toBeUndefined()
    expect(coordinator.recoverWorkspace(root, 11).items[0]?.action).toBe('already_parked')
    coordinator.closeAll()
  })

  test('startup recovery terminalizes an interrupted run with no unknown effect', () => {
    const { root, coordinator } = setup()
    expect(coordinator.recoverWorkspace(root, 10).items[0]?.action).toBe('terminalized_interrupted')
    expect(coordinator.storeFor(root).getOperation('run-1')).toBeUndefined()
    coordinator.closeAll()
  })

  test('atomically commits an assistant model outcome and deduplicated usage', () => {
    const { root, coordinator } = setup()
    const commit = () => coordinator.commitAssistantMessage({
      workspaceRootPath: root,
      operationId: 'run-1',
      sessionId: 'session-1',
      turnId: 'turn-1',
      messageId: 'assistant-usage-1',
      content: 'paid response',
      usage: {
        usageId: 'model:run-1:1',
        provider: 'anthropic',
        model: 'claude-test',
        inputTokens: 100,
        outputTokens: 20,
        costUsd: 0.01,
        payload: { kind: 'model_attempt', requestSeq: 1 },
      },
      createdAt: 2,
    })

    expect(commit()).toBeGreaterThan(0)
    expect(commit()).toBeGreaterThan(0)
    const store = coordinator.storeFor(root)
    expect(store.listUsage({ sessionId: 'session-1' })).toEqual([expect.objectContaining({
      usageId: 'model:run-1:1',
      inputTokens: 100,
      outputTokens: 20,
      costUsd: 0.01,
    })])
    expect(store.listEvents().map(item => item.type)).toContain('usage_committed')
    coordinator.closeAll()
  })

  test('owns model T1/T2 and usage across the provider effect boundary', async () => {
    const { root, coordinator } = setup()
    const boundary = coordinator.modelBoundaryFor(root)
    const prepared = await boundary.prepare({
      sessionId: 'session-1',
      turnId: 'turn-1',
      runOperationId: 'run-1',
      providerRequestId: '1',
      provider: 'anthropic',
      model: 'claude-test',
      canonicalRequestHash: 'request-hash',
    })
    expect(prepared.created).toBe(true)
    expect(coordinator.storeFor(root).getOperation('run-1')?.phase).toBe('model_effect_pending')

    const duplicate = await boundary.prepare({
      sessionId: 'session-1',
      turnId: 'turn-1',
      runOperationId: 'run-1',
      providerRequestId: '1',
      provider: 'anthropic',
      model: 'claude-test',
      canonicalRequestHash: 'request-hash',
    })
    expect(duplicate).toEqual(expect.objectContaining({ created: false, status: 'effect_pending' }))

    await boundary.commitOutcome({
      sessionId: 'session-1',
      turnId: 'turn-1',
      runOperationId: 'run-1',
      operationId: prepared.operationId,
      providerRequestId: '1',
      provider: 'anthropic',
      model: 'claude-test',
      canonicalRequestHash: 'request-hash',
      stopReason: 'stop',
      responseId: 'response-1',
      requestObservation: {
        version: 1, source: 'pi_native_callbacks', payloadCallbackCount: 1, responseCallbackCount: 1,
        droppedObservations: 0, observationErrors: 0,
        payloads: [{ ordinal: 1, capturedAt: 2, hash: 'payload-hash', bytes: 100 }],
        responses: [{ ordinal: 1, capturedAt: 3, status: 200, headers: { 'x-request-id': 'remote-id' } }],
      },
      content: 'answer',
      text: 'answer',
      usage: { inputTokens: 10, outputTokens: 2, costUsd: 0.1, payload: { usage: { input: 10, output: 2 } } },
    })
    expect(coordinator.storeFor(root).getOperation('run-1')?.phase).toBe('checkpoint')
    expect(coordinator.storeFor(root).getEvent(`${prepared.operationId}:outcome`)?.payload)
      .toMatchObject({ requestObservation: { responses: [{ headers: { 'x-request-id': 'remote-id' } }] } })
    expect(coordinator.storeFor(root).listUsage({ operationId: 'run-1' })).toHaveLength(1)
    expect(coordinator.getCanonicalSessionProjection(root, 'session-1')?.items.at(-1))
      .toEqual(expect.objectContaining({ kind: 'assistant', content: 'answer' }))
    expect(coordinator.getCanonicalModelContext(root, 'session-1', 'run-1')).toMatchObject({ items: [] })
    coordinator.closeAll()
  })

  test('parks a provider request left between model T1 and T2', async () => {
    const { root, coordinator } = setup()
    const prepared = await coordinator.modelBoundaryFor(root).prepare({
      sessionId: 'session-1', turnId: 'turn-1', runOperationId: 'run-1',
      providerRequestId: '1', provider: 'openai', model: 'gpt-test', canonicalRequestHash: 'hash',
    })
    const report = coordinator.recoverWorkspace(root, 50)
    expect(report.items[0]).toEqual(expect.objectContaining({
      action: 'parked_unknown_effect',
      unsettledModelOperationId: prepared.operationId,
    }))
    expect(coordinator.storeFor(root).getOperation('run-1')?.phase).toBe('recovery_parked')
    expect(coordinator.storeFor(root).listUsage()).toHaveLength(0)
    coordinator.closeAll()
  })

  test('durably resolves an unknown provider attempt without retrying it', async () => {
    const { root, coordinator } = setup()
    const prepared = await coordinator.modelBoundaryFor(root).prepare({
      sessionId: 'session-1', turnId: 'turn-1', runOperationId: 'run-1',
      providerRequestId: '1', provider: 'openai', model: 'gpt-test', canonicalRequestHash: 'hash',
    })
    coordinator.recoverWorkspace(root, 50)

    const result = coordinator.reconcileModel(root, {
      sessionId: 'session-1', modelOperationId: prepared.operationId,
      decision: 'billed_response_unavailable',
      reason: 'Provider billing log confirms the request but no response can be retrieved',
      actor: { type: 'administrator', id: 'admin-1' },
      evidence: [{ source: 'provider_receipt', summary: 'Billing attempt recorded', observedAt: 51 }],
    }, 52)

    expect(result.operationState.phase).toBe('checkpoint')
    expect(coordinator.storeFor(root).listUsage()).toHaveLength(0)
    expect(coordinator.storeFor(root).getEvent(`${prepared.operationId}:reconciliation`)?.payload)
      .toMatchObject({ verdict: 'billed_response_unavailable', actor: { id: 'admin-1' } })
    coordinator.closeAll()
  })

  test('atomically commits a verified reconciliation and resumes the program counter', async () => {
    const { root, coordinator } = setup()
    const prepared = await coordinator.prepareTool(root, {
      sessionId: 'session-1',
      turnId: 'turn-1',
      runOperationId: 'run-1',
      providerToolCallId: 'call-1',
      toolName: 'send_email',
      args: { to: 'a@example.com' },
    })
    coordinator.recoverWorkspace(root, 10)

    const result = coordinator.reconcileTool(root, {
      sessionId: 'session-1',
      toolOperationId: prepared.operationId,
      decision: 'completed',
      reason: 'Provider receipt confirms delivery',
      actor: { type: 'administrator', id: 'admin-1' },
      evidence: [{
        source: 'provider_receipt',
        summary: 'Message remote-1 was accepted',
        observedAt: 11,
        externalReference: 'remote-1',
      }],
      result: { messageId: 'remote-1' },
    }, 12)

    expect(result.snapshot.verdict.kind).toBe('completed')
    expect(result.snapshot.runOperation.phase).toBe('checkpoint')
    expect(result.snapshot.evidence.outcome?.externalReference).toBe('remote-1')
    const events = coordinator.storeFor(root).listEvents({ sessionId: 'session-1' })
    expect(events.slice(-2).map(event => event.type)).toEqual([
      'tool_recovery_decided',
      'tool_outcome_committed',
    ])
    expect(events.at(-2)?.payload).toMatchObject({
      actor: { type: 'administrator', id: 'admin-1' },
      verdict: 'completed',
    })
    expect(() => coordinator.reconcileTool(root, {
      sessionId: 'session-1',
      toolOperationId: prepared.operationId,
      decision: 'manual_abandon',
      reason: 'duplicate',
      actor: { type: 'administrator', id: 'admin-1' },
      evidence: [],
    })).toThrow('does not require reconciliation')
    coordinator.closeAll()
  })

  test('queries a registered adapter using the durable idempotency identity', async () => {
    const { root, coordinator } = setup()
    const prepared = await coordinator.prepareTool(root, {
      sessionId: 'session-1',
      runOperationId: 'run-1',
      providerToolCallId: 'call-1',
      toolName: 'create_ticket',
      args: { title: 'broken' },
      recoveryMode: 'reconcilable',
    })
    coordinator.recoverWorkspace(root, 10)
    const queries: Array<{ operationId: string; idempotencyKey: string; toolName?: string; args?: Record<string, unknown> }> = []
    coordinator.registerReconciliationAdapter('create_ticket', {
      async queryExternal(input) {
        queries.push(input)
        return {
          decision: 'definitely_not_executed',
          reason: 'No ticket exists for this idempotency key',
          evidence: [{
            source: 'external_query',
            summary: 'Provider lookup returned no matching ticket',
            observedAt: 11,
          }],
        }
      },
    })

    const result = await coordinator.queryAndReconcileTool(root, {
      sessionId: 'session-1',
      toolOperationId: prepared.operationId,
      actor: { type: 'system', id: 'ticket-adapter' },
    })
    expect(queries).toEqual([{
      operationId: prepared.operationId,
      idempotencyKey: prepared.operationId,
      toolName: 'create_ticket',
      args: { title: 'broken' },
    }])
    expect(result.snapshot.evidence.outcome?.isError).toBe(true)
    expect(result.snapshot.runOperation.phase).toBe('checkpoint')
    coordinator.closeAll()
  })

  test('makes TaskRunner facts authoritative and replayable after terminal cleanup', () => {
    const { root, coordinator } = setup()
    const runtime = createDurableRuntime()
    const facts = new TaskRuntimeFacts(runtime)
    const base = {
      workspaceRootPath: root,
      sessionId: 'orchestrator-1',
      taskSlug: 'build',
      runId: 'run-1',
    }
    facts.commitTaskRunFact({
      ...base,
      ordinal: 0,
      entry: { t: '2026-08-26T00:00:00.000Z', kind: 'run-started', taskId: 'build', runId: 'run-1', orchestratorSessionId: 'orchestrator-1' },
    })
    facts.commitTaskRunFact({
      ...base,
      ordinal: 1,
      entry: { t: '2026-08-26T00:00:01.000Z', kind: 'node-finished', nodeId: 'write', sessionId: 'child-1', state: 'done', output: { text: 'done' } },
    })
    facts.commitTaskRunFact({
      ...base,
      ordinal: 2,
      entry: { t: '2026-08-26T00:00:02.000Z', kind: 'run-completed' },
    })

    expect(coordinator.storeFor(root).getOperation('taskrun:build:run-1')).toBeUndefined()
    expect(facts.listTaskRunFacts(root, 'build', 'run-1')).toEqual([
      expect.objectContaining({ kind: 'run-started' }),
      expect.objectContaining({ kind: 'node-finished', output: { text: 'done' } }),
      expect.objectContaining({ kind: 'run-completed' }),
    ])
    void runtime.close()
    coordinator.closeAll()
  })

  test('restores a verified backup atomically while retaining the previous live database', () => {
    const { root, coordinator } = setup()
    coordinator.acceptRun({
      workspaceRootPath: root, sessionId: 'session-1', turnId: 'turn-1', operationId: 'run-1',
      userMessageId: 'm1', userMessage: 'before backup',
    })
    const backupPath = join(root, 'backups', 'restore-source.db')
    coordinator.backupDatabase(root, backupPath)
    coordinator.commitAssistantMessage({
      workspaceRootPath: root, operationId: 'run-1', sessionId: 'session-1',
      messageId: 'a1', content: 'after backup',
    })

    const restored = coordinator.restoreDatabase(root, backupPath, 1234)

    expect(restored.integrity.ok).toBe(true)
    expect(existsSync(restored.previousDatabasePath)).toBe(true)
    expect(coordinator.storeFor(root).listEvents().map(item => item.eventId)).not.toContain('run-1:assistant:a1')
    expect(coordinator.storeFor(root).listEvents().map(item => item.eventId)).toContain('run-1:user')
    coordinator.closeAll()
  })

  test('imports branch history without fabricating tool dispatch evidence', () => {
    const { root, coordinator } = setup()
    const runtime = createDurableRuntime()
    importHistoryContext(runtime, root, 'branch-1', [
      { id: 'u1', role: 'user', content: 'question', timestamp: 1 },
      {
        id: 't1', role: 'assistant', content: '', timestamp: 2,
        toolUseId: 'call-legacy', toolName: 'Read', toolInput: { path: 'a', apiKey: 'secret' },
        toolStatus: 'completed', toolResult: 'answer',
      },
      { id: 'a1', role: 'assistant', content: 'done', timestamp: 3 },
    ])

    const context = coordinator.getCanonicalModelContext(root, 'branch-1')
    expect(context.items.map(item => item.kind)).toEqual(['user', 'tool_call', 'tool_outcome', 'assistant'])
    expect(context.items.find(item => item.kind === 'tool_call')).toMatchObject({ args: { path: 'a', apiKey: '[REDACTED]' } })
    expect(coordinator.storeFor(root).listUnsettledToolOperations()).toHaveLength(0)
    expect(coordinator.storeFor(root).listOperations().some(item => item.sessionId === 'branch-1')).toBe(false)
    void runtime.close()
    coordinator.closeAll()
  })
})

describe('background cache warming ledger', () => {
  const request = {
    sessionId: 'session-1', turnId: 'turn-1', runOperationId: 'run-1',
    providerRequestId: 'warm-1', provider: 'test', model: 'test', canonicalRequestHash: 'warm-hash',
    purpose: 'cache_warm' as const,
  }
  for (const overlapping of ['tool', 'model'] as const) test(`meters warming without disturbing pending ${overlapping} or adding context`, async () => {
    const { root, coordinator } = setup()
    const store = coordinator.storeFor(root)
    if (overlapping === 'tool') {
      await coordinator.prepareTool(root, {
        sessionId: 'session-1', turnId: 'turn-1', runOperationId: 'run-1',
        providerToolCallId: 'call-1', toolName: 'bash', args: { command: 'long task' },
      })
    } else {
      await coordinator.prepareModel(root, { ...request, purpose: undefined, providerRequestId: 'normal-1' })
    }
    const state = store.getOperation('run-1')
    const context = coordinator.getCanonicalModelContext(root, 'session-1')
    const prepared = await coordinator.prepareModel(root, request)
    expect(prepared.created).toBe(true)
    expect((await coordinator.prepareModel(root, request)).created).toBe(false)
    expect(store.getOperation('run-1')).toEqual(state)
    const outcome = {
      ...request, operationId: prepared.operationId, stopReason: 'stop',
      content: [{ type: 'text', text: 'must never enter chat' }], text: 'must never enter chat',
      usage: { inputTokens: 0, outputTokens: 1, costUsd: 0.100001,
        payload: { kind: 'cache_warm', usage: { input: 0, output: 1, cacheRead: 100000, cacheWrite: 0,
          totalTokens: 100001, cost: { input: 0, output: 0.000001, cacheRead: 0.1, cacheWrite: 0, total: 0.100001 } } } },
    }
    await coordinator.commitModelOutcome(root, outcome)
    await coordinator.commitModelOutcome(root, outcome)
    expect(store.getOperation('run-1')).toEqual(state)
    expect(store.listUsage({ sessionId: 'session-1' })).toHaveLength(1)
    expect(coordinator.getCanonicalModelContext(root, 'session-1').items).toEqual(context.items)
    expect(store.listEvents({ operationId: 'run-1' }).filter(event => event.type === 'assistant_message_committed')).toHaveLength(0)
    await expect(coordinator.commitModelOutcome(root, {
      ...outcome, operationId: 'missing', providerRequestId: 'missing',
    })).rejects.toThrow('matching dispatch')
    coordinator.closeAll()
  })

  test('accepts metered cancellation after the owning task settles, without reopening it', async () => {
    const { root, coordinator } = setup()
    const prepared = await coordinator.prepareModel(root, request)
    coordinator.completeRun(root, 'run-1', 'complete')
    const store = coordinator.storeFor(root)
    const state = store.getOperation('run-1')
    await coordinator.commitModelOutcome(root, {
      ...request, operationId: prepared.operationId, stopReason: 'aborted', content: [],
      usage: { inputTokens: 0, outputTokens: 0, costUsd: 0.05, payload: { kind: 'cache_warm' } },
    })
    expect(store.getOperation('run-1')).toEqual(state)
    expect(store.listUsage({ sessionId: 'session-1' })[0]?.costUsd).toBe(0.05)
    await expect(coordinator.prepareModel(root, { ...request, providerRequestId: 'warm-2' })).rejects.toThrow('not open')
    coordinator.closeAll()
  })

  test('retains an unknown refresh as pending audit evidence across restart without replay', async () => {
    const { root, coordinator } = setup()
    const prepared = await coordinator.prepareModel(root, request)
    coordinator.closeAll()
    const restarted = new DurableRuntimeCoordinator()
    restarted.recoverWorkspace(root)
    const store = restarted.storeFor(root)
    const events = store.listEvents({ operationId: 'run-1' })
    expect(store.getEvent(`${prepared.operationId}:dispatch`)).toBeDefined()
    expect(store.listUsage({ sessionId: 'session-1' })).toHaveLength(0)
    expect(auditModelUsage(events, []).issues).toContainEqual({
      identity: 'model:run-1:warm-1', kind: 'pending_outcome',
    })
    await expect(restarted.prepareModel(root, request)).rejects.toThrow('not open')
    restarted.closeAll()
  })
})
