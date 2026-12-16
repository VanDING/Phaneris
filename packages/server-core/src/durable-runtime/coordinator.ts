import {
  DURABLE_TOOL_BOUNDARY_PROTOCOL,
  type DurableOperationState,
  type DurableModelBoundary,
  type DurableSdkObservation,
  type DurableModelOutcomeRequest,
  type DurableModelOutcomeResponse,
  type DurableModelPrepareRequest,
  type DurableModelPrepareResponse,
  type ModelReconciliationRequest,
  type ModelReconciliationResult,
  type DurableRecoveryEvidenceSnapshot,
  type ToolReconciliationAdapter,
  type ToolReconciliationRequest,
  type ToolReconciliationResult,
  type DurableToolBoundary,
  type DurableToolOutcomeRequest,
  type DurableToolOutcomeResponse,
  type DurableToolPrepareRequest,
  type DurableToolPrepareResponse,
  type RuntimeEvent,
  type ToolDispatchIntent,
  type ToolOutcome,
  type ToolRecoveryMode,
} from '@phaneris/shared/durable-runtime'
import { canonicalToolArgsHash, durableToolOperationId } from './tool-identity.js'
import { canonicalJson as canonicalJsonForOutcome } from './canonical-json.js'
import { redactDurablePayload } from './sensitive-payload.js'
import { redactBrowserToolArguments } from '@phaneris/shared/utils/browser-input-privacy'
import { fileMutationSchema } from '@phaneris/shared/durable-runtime/file-change-evidence'
import { SOURCE_RESOURCE_READ_TOOL, sourceResourceReadSchema } from '@phaneris/shared/durable-runtime/source-resource-read'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { DurableRuntimeStore, type RuntimeDatabaseIntegrity, type RuntimeUsageRow } from './store.js'
import { RUNTIME_RECOVERY_MARKER_PATH, readRuntimeRecoveryDatabase } from './storage-location.js'
import { DurableProjectionRunner, ProjectionSchemaMismatchError } from './projection-runner.js'
import {
  projectDurableSession,
  type DurableSessionProjection,
} from './projection.js'

const SAFE_REPLAY_TOOLS = new Set([
  'read', 'grep', 'find', 'ls', 'websearch', 'web_search', 'webfetch', 'web_fetch', 'tool_search', 'get_session_info', 'artifact_status',
])

export function defaultToolRecoveryMode(toolName: string): ToolRecoveryMode {
  const normalized = toolName.replace(/^mcp__[^_]+__/, '').toLowerCase()
  return SAFE_REPLAY_TOOLS.has(normalized) ? 'safe_replay' : 'never_auto_retry'
}
function assertRunOpenForDispatch(state: DurableOperationState): void {
  if (state.phase === 'terminal' || state.phase === 'recovery_parked' || (state.data as { stopReason?: string } | undefined)?.stopReason !== undefined) {
    throw new Error('run_closed: The stopped run cannot authorize another model or tool dispatch; inspect its receipts from a new run')
  }
}

export function durableModelOperationId(runOperationId: string, providerRequestId: string): string {
  const digest = createHash('sha256')
    .update(JSON.stringify([runOperationId, providerRequestId]))
    .digest('hex')
    .slice(0, 32)
  return `modelop_${digest}`
}

function nextState(
  state: DurableOperationState,
  phase: DurableOperationState['phase'],
  data: Record<string, unknown>,
  now: number,
): DurableOperationState {
  return {
    ...state,
    phase,
    stateVersion: state.stateVersion + 1,
    data,
    updatedAt: now,
  }
}

function toolAggregateData(
  state: DurableOperationState,
  unsettledToolOperationIds: string[],
): Record<string, unknown> {
  const previous = state.data && typeof state.data === 'object'
    ? state.data as Record<string, unknown>
    : {}
  const { currentTool: _legacyCurrentTool, unsettledToolOperationIds: _previousIds, ...rest } = previous
  return unsettledToolOperationIds.length > 0
    ? { ...rest, unsettledToolOperationIds }
    : rest
}

export interface AcceptDurableRunInput {
  workspaceRootPath: string
  sessionId: string
  turnId: string
  operationId: string
  userMessageId: string
  userMessage: string
  kind?: DurableOperationState['kind']
  modelVisible?: boolean
  acceptedAt?: number
}

export interface DurableRecoveryItem {
  operationId: string
  sessionId: string
  action: 'parked_unknown_effect' | 'terminalized_interrupted' | 'already_parked'
  unsettledToolOperationIds: string[]
  unsettledModelOperationId?: string
}

export interface DurableRecoveryReport {
  workspaceRootPath: string
  recoveredAt: number
  items: DurableRecoveryItem[]
}

export type DurableRunStopReason = 'complete' | 'interrupted' | 'error' | 'timeout'
export type DurableRunSettlement =
  | { kind: 'terminal'; operationId: string; reason: DurableRunStopReason; committedSeq: number }
  | { kind: 'parked'; operationId: string; reason: DurableRunStopReason }
  | { kind: 'absent'; operationId: string }

export class DurableRuntimeCoordinator {
  private readonly projectionCursors = new WeakMap<object, Map<string, number>>()
  private readonly stores = new Map<string, DurableRuntimeStore>()
  private readonly reconciliationAdapters = new Map<string, ToolReconciliationAdapter>()
  private readonly recoveredStorage = new Map<string, { databasePath: string; reason: string }>()

  storeFor(workspaceRootPath: string): DurableRuntimeStore {
    let store = this.stores.get(workspaceRootPath)
    if (!store) {
      const recoveryPath = readRuntimeRecoveryDatabase(workspaceRootPath)
      const databasePath = recoveryPath && join(workspaceRootPath, recoveryPath)
      if (databasePath) this.recoveredStorage.set(workspaceRootPath, { databasePath, reason: 'Continuing the preserved recovery store' })
      try {
        store = new DurableRuntimeStore(workspaceRootPath, { databasePath })
      } catch (error) {
        try { store?.close() } catch { /* Preserve the original failure. */ }
        store = this.openRecoveryStorage(workspaceRootPath, error)
      }
      this.stores.set(workspaceRootPath, store)
    }
    return store
  }

  storageStatus(workspaceRootPath: string) {
    const store = this.storeFor(workspaceRootPath)
    return { persistent: store.databasePath !== ':memory:', recovery: this.recoveredStorage.get(workspaceRootPath) }
  }

  private openRecoveryStorage(workspaceRootPath: string, error: unknown): DurableRuntimeStore {
    const directory = join(workspaceRootPath, 'runtime'), reason = String(error)
    let databasePath = join(directory, 'runtime.recovery.db')
    if (existsSync(databasePath)) databasePath = join(directory, `runtime.recovery-${Date.now()}.db`)
    const backupDirectory = join(directory, 'backups')
    const backups = existsSync(backupDirectory) ? readdirSync(backupDirectory).filter(name => /^runtime-.*\.db$/.test(name)).sort().reverse() : []
    let recovered: DurableRuntimeStore | undefined
    for (const backup of backups) {
      const staged = `${databasePath}.${backup}.tmp`
      try {
        copyFileSync(join(backupDirectory, backup), staged)
        const candidate = new DurableRuntimeStore(workspaceRootPath, { databasePath: staged })
        let valid: boolean
        try { valid = candidate.checkIntegrity().ok } finally { candidate.close() }
        if (!valid) continue
        renameSync(staged, databasePath)
        recovered = new DurableRuntimeStore(workspaceRootPath, { databasePath })
        break
      } catch { /* Originals and rejected copies remain available for diagnostics. */ }
    }
    try {
      recovered ??= new DurableRuntimeStore(workspaceRootPath, { databasePath })
      writeFileSync(join(workspaceRootPath, RUNTIME_RECOVERY_MARKER_PATH), JSON.stringify({ file: basename(databasePath), reason, recoveredAt: Date.now() }), { mode: 0o600, flush: true })
    } catch {
      // A workspace whose runtime directory is unwritable must not prevent
      // ordinary conversation or other workspaces from initializing. Native
      // session journals retain conversation content; effectful dispatch below
      // still requires persistent intent storage.
      recovered ??= new DurableRuntimeStore(workspaceRootPath, { databasePath: ':memory:' })
    }
    this.recoveredStorage.set(workspaceRootPath, { databasePath: recovered.databasePath, reason })
    return recovered
  }

  closeAll(): void {
    for (const store of this.stores.values()) store.close()
    this.stores.clear()
  }

  checkDatabaseIntegrity(workspaceRootPath: string): RuntimeDatabaseIntegrity {
    return this.storeFor(workspaceRootPath).checkIntegrity()
  }

  backupDatabase(workspaceRootPath: string, destinationPath: string): string {
    return this.storeFor(workspaceRootPath).backupTo(destinationPath)
  }

  maintainDatabase(
    workspaceRootPath: string,
    options?: { projectionRetentionMs?: number; vacuum?: boolean },
  ): import('./store.js').RuntimeDatabaseMaintenanceResult {
    return this.storeFor(workspaceRootPath).maintain(options)
  }

  /**
   * Restore from a verified SQLite backup using same-directory atomic renames.
   * The prior live DB is retained as a pre-restore backup; rollback restores it
   * if the replacement cannot be opened or passes no integrity check.
   */
  restoreDatabase(workspaceRootPath: string, backupPath: string, restoredAt = Date.now()): {
    databasePath: string
    previousDatabasePath: string
    integrity: RuntimeDatabaseIntegrity
  } {
    const active = this.storeFor(workspaceRootPath)
    const databasePath = active.databasePath
    if (!existsSync(backupPath)) throw new Error(`Runtime database backup does not exist: ${backupPath}`)
    if (resolve(backupPath) === resolve(databasePath)) throw new Error('Restore source must differ from the live runtime database')
    const suffix = `${restoredAt}-${process.pid}`
    const stagedPath = join(dirname(databasePath), `runtime.restore-${suffix}.tmp.db`)
    const previousDatabasePath = join(dirname(databasePath), `runtime.pre-restore-${suffix}.db`)
    copyFileSync(backupPath, stagedPath)
    const staged = new DurableRuntimeStore(workspaceRootPath, { databasePath: stagedPath })
    const stagedIntegrity = staged.checkIntegrity()
    staged.close()
    if (!stagedIntegrity.ok) throw new Error(`Runtime database backup failed integrity check: ${stagedIntegrity.messages.join('; ')}`)

    // Flush WAL and retain a standalone safety copy before replacing authority.
    active.backupTo(previousDatabasePath)
    active.close()
    this.stores.delete(workspaceRootPath)
    renameSync(databasePath, `${previousDatabasePath}.original`)
    renameSync(stagedPath, databasePath)
    try {
      const restored = new DurableRuntimeStore(workspaceRootPath, { databasePath })
      const integrity = restored.checkIntegrity()
      if (!integrity.ok) throw new Error(`Restored runtime database failed integrity check: ${integrity.messages.join('; ')}`)
      this.stores.set(workspaceRootPath, restored)
      return { databasePath, previousDatabasePath, integrity }
    } catch (error) {
      if (existsSync(databasePath)) renameSync(databasePath, `${databasePath}.rejected-${suffix}`)
      renameSync(`${previousDatabasePath}.original`, databasePath)
      this.stores.set(workspaceRootPath, new DurableRuntimeStore(workspaceRootPath, { databasePath }))
      throw error
    }
  }

  /** Incrementally refresh the canonical shadow read model and return one session. */
  getCanonicalSessionProjection(
    workspaceRootPath: string,
    sessionId: string,
  ): DurableSessionProjection | undefined {
    const store = this.storeFor(workspaceRootPath)
    const revision = store.readRevision()
    const runner = new DurableProjectionRunner<DurableSessionProjection>(
      store,
      {
        name: `canonical/session/${encodeURIComponent(sessionId)}`,
        schemaVersion: 1,
        sessionId,
        initial: () => ({ cursor: 0, items: [] }),
        reduce: (previous, events) => {
          const delta = projectDurableSession(events)
          return { cursor: Math.max(previous.cursor, delta.cursor), items: [...previous.items, ...delta.items] }
        },
      },
    )
    try {
      const projection = runner.runToEnd().snapshot
      // Use the revision *before* the read. If the projection advanced or a
      // concurrent writer committed, the next lookup must refresh its proof.
      const cursors = this.projectionCursors.get(revision) ?? new Map<string, number>()
      cursors.set(sessionId, projection.cursor)
      this.projectionCursors.set(revision, cursors)
      return projection.cursor === 0 ? undefined : projection
    } catch (error) {
      // Materialized projections are disposable. A reducer/schema upgrade must
      // rebuild from immutable runtime facts instead of permanently forcing the
      // online path back to the legacy cache.
      if (error instanceof ProjectionSchemaMismatchError) {
        return runner.rebuild().snapshot
      }
      throw error
    }
  }

  getCanonicalSessionCursor(workspaceRootPath: string, sessionId: string): number {
    const revision = this.storeFor(workspaceRootPath).readRevision()
    return this.projectionCursors.get(revision)?.get(sessionId)
      ?? this.getCanonicalSessionProjection(workspaceRootPath, sessionId)?.cursor ?? 0
  }

  getCanonicalModelContext(
    workspaceRootPath: string,
    sessionId: string,
    excludeOperationId?: string,
  ): import('@phaneris/shared/durable-runtime').DurableCanonicalModelContext {
    const projection = this.getCanonicalSessionProjection(workspaceRootPath, sessionId)
    return {
      cursor: projection?.cursor ?? 0,
      items: (projection?.items ?? []).filter(item => item.operationId !== excludeOperationId),
    }
  }

  registerReconciliationAdapter(toolName: string, adapter: ToolReconciliationAdapter, workspaceRootPath?: string): void {
    this.reconciliationAdapters.set(workspaceRootPath ? `${resolve(workspaceRootPath)}:${toolName}` : toolName, adapter)
  }

  /** A new input may abandon a stopped model attempt, never an unknown tool effect. */
  recoverInterruptedModel(workspaceRootPath: string, operationId: string): boolean {
    const store = this.storeFor(workspaceRootPath)
    const state = store.getOperation(operationId)
    const current = (state?.data as { currentModel?: { operationId?: string } } | undefined)?.currentModel
    if (!state || state.kind !== 'agent_turn' || state.phase !== 'recovery_parked' || !current?.operationId
      || store.listUnsettledToolOperations(operationId).length > 0) return false
    this.reconcileModel(workspaceRootPath, {
      sessionId: state.sessionId, modelOperationId: current.operationId,
      decision: 'interrupted_response_unavailable',
      reason: 'The stopped model attempt has no available response and no unsettled tool effects; a new input may proceed without replaying it. Provider billing remains unknown.',
      actor: { type: 'system', id: 'runtime-input-recovery' },
      evidence: [{ source: 'other', observedAt: Date.now(), summary: 'Runtime foreground has stopped; the ledger has no unsettled tool operations for this run.' }],
    })
    return this.completeRun(workspaceRootPath, operationId, 'interrupted').kind === 'terminal'
  }

  reconcileModel(
    workspaceRootPath: string,
    request: ModelReconciliationRequest,
    decidedAt = Date.now(),
  ): ModelReconciliationResult {
    if (!request.reason.trim()) throw new Error('Model reconciliation reason is required')
    if (!request.actor.id.trim()) throw new Error('Model reconciliation actor is required')
    const store = this.storeFor(workspaceRootPath)
    const state = store.listOperations().find(candidate => {
      const current = (candidate.data as { currentModel?: { operationId?: string } }).currentModel
      return candidate.sessionId === request.sessionId && current?.operationId === request.modelOperationId
    })
    if (!state) throw new Error(`Model operation ${request.modelOperationId} was not found`)
    if (state.phase !== 'recovery_parked') throw new Error(`Model operation ${request.modelOperationId} does not require reconciliation`)
    const checkpoint = nextState(state, 'checkpoint', {
      ...(typeof state.data === 'object' && state.data !== null ? state.data : {}),
      currentModel: null,
      unsettledModelOperationId: null,
      lastModelReconciliationDecision: request.decision,
    }, decidedAt)
    const committed = store.commitOperationTransition({
      events: [{
        eventId: `${request.modelOperationId}:reconciliation`,
        sessionId: request.sessionId,
        turnId: state.turnId,
        operationId: state.operationId,
        type: 'model_recovery_decided',
        schemaVersion: 1,
        modelVisible: false,
        partial: false,
        payload: redactDurablePayload({
          verdict: request.decision,
          reason: request.reason,
          actor: request.actor,
          evidence: request.evidence,
          decidedAt,
        }),
        createdAt: decidedAt,
      }],
      usage: [],
      operationState: checkpoint,
      expectedStateVersion: state.stateVersion,
    })
    return { committedSeq: committed.eventSeqs.at(-1) ?? 0, operationState: checkpoint }
  }

  /** Return canonical recovery evidence without mutating operation state. */
  getRecoveryEvidence(
    workspaceRootPath: string,
    toolOperationId: string,
  ): DurableRecoveryEvidenceSnapshot | undefined {
    const store = this.storeFor(workspaceRootPath)
    const evidence = store.getToolRecoveryEvidence(toolOperationId)
    const verdict = store.resolveToolRecovery(toolOperationId)
    const runOperationId = evidence?.dispatch?.runOperationId ?? evidence?.call?.runOperationId
    if (!evidence || !verdict || !runOperationId) return undefined
    const runOperation = store.getOperation(runOperationId)
    if (!runOperation) return undefined
    return {
      sessionId: runOperation.sessionId,
      runOperation,
      evidence,
      verdict,
    }
  }

  reconcileTool(
    workspaceRootPath: string,
    request: ToolReconciliationRequest,
    decidedAt = Date.now(),
  ): ToolReconciliationResult {
    const store = this.storeFor(workspaceRootPath)
    const snapshot = this.getRecoveryEvidence(workspaceRootPath, request.toolOperationId)
    if (!snapshot) throw new Error(`Tool operation ${request.toolOperationId} was not found`)
    if (snapshot.sessionId !== request.sessionId) throw new Error('Tool operation belongs to another session')
    if (snapshot.verdict.kind !== 'reconcile_required') {
      throw new Error(`Tool operation ${request.toolOperationId} does not require reconciliation`)
    }
    if (!request.reason.trim()) throw new Error('Reconciliation reason is required')
    if (!request.actor.id.trim()) throw new Error('Reconciliation actor is required')
    if (request.evidence.length === 0 && request.decision !== 'manual_abandon') {
      throw new Error('Verified evidence is required for this reconciliation decision')
    }

    const dispatch = snapshot.verdict.dispatch
    const isError = request.decision !== 'completed'
    const result = redactDurablePayload(request.result ?? {
      reconciliationDecision: request.decision,
      reason: request.reason,
    })
    const outcome: ToolOutcome = {
      runOperationId: dispatch.runOperationId,
      operationId: dispatch.operationId,
      providerToolCallId: dispatch.providerToolCallId,
      toolBatchId: dispatch.toolBatchId,
      toolBatchOrdinal: dispatch.toolBatchOrdinal,
      toolName: dispatch.toolName,
      canonicalArgsHash: dispatch.canonicalArgsHash,
      result,
      isError,
      externalReference: request.externalReference
        ?? request.evidence.find(item => item.externalReference)?.externalReference,
    }
    const remaining = store.listUnsettledToolOperations(dispatch.runOperationId)
      .map(item => item.dispatch?.operationId)
      .filter((id): id is string => Boolean(id) && id !== dispatch.operationId)
    const operationState = nextState(
      snapshot.runOperation,
      remaining.length > 0 ? 'recovery_parked' : 'checkpoint',
      {
        ...toolAggregateData(snapshot.runOperation, remaining),
        lastReconciliationDecision: request.decision,
      },
      decidedAt,
    )
    const auditPayload = {
      verdict: request.decision,
      reason: request.reason,
      actor: request.actor,
      evidence: redactDurablePayload(request.evidence),
      decidedAt,
    }
    const committed = store.commitToolReconciliation({
      events: [
        {
          eventId: `${dispatch.operationId}:reconciliation`,
          sessionId: request.sessionId,
          turnId: snapshot.runOperation.turnId,
          operationId: dispatch.runOperationId,
          type: 'tool_recovery_decided',
          schemaVersion: 1,
          modelVisible: false,
          partial: false,
          payload: auditPayload,
          createdAt: decidedAt,
        },
        {
          eventId: `${dispatch.operationId}:reconciled-outcome`,
          sessionId: request.sessionId,
          turnId: snapshot.runOperation.turnId,
          operationId: dispatch.runOperationId,
          type: 'tool_outcome_committed',
          schemaVersion: 1,
          modelVisible: true,
          partial: false,
          payload: outcome,
          createdAt: decidedAt,
        },
      ],
      outcome,
      operationState,
      expectedStateVersion: snapshot.runOperation.stateVersion,
      settledAt: decidedAt,
    })
    const resolved = this.getRecoveryEvidence(workspaceRootPath, request.toolOperationId)
    if (!resolved) throw new Error('Reconciled tool evidence disappeared')
    return {
      committedSeq: committed.eventSeqs.at(-1) ?? 0,
      snapshot: resolved,
    }
  }

  async queryAndReconcileTool(
    workspaceRootPath: string,
    request: Pick<ToolReconciliationRequest, 'sessionId' | 'toolOperationId' | 'actor'>,
  ): Promise<ToolReconciliationResult> {
    const snapshot = this.getRecoveryEvidence(workspaceRootPath, request.toolOperationId)
    if (!snapshot || snapshot.verdict.kind !== 'reconcile_required') {
      throw new Error(`Tool operation ${request.toolOperationId} does not require reconciliation`)
    }
    if (snapshot.sessionId !== request.sessionId) throw new Error('Tool operation belongs to another session')
    const adapter = this.reconciliationAdapters.get(`${resolve(workspaceRootPath)}:${snapshot.verdict.dispatch.toolName}`)
      ?? this.reconciliationAdapters.get(snapshot.verdict.dispatch.toolName)
    if (!adapter) throw new Error(`No reconciliation adapter is registered for ${snapshot.verdict.dispatch.toolName}`)
    const callEvent = this.storeFor(workspaceRootPath).getEvent(`${snapshot.verdict.dispatch.operationId}:call`)
    const callPayload = callEvent?.payload as { args?: Record<string, unknown> } | undefined
    const queried = await adapter.queryExternal({
      operationId: snapshot.verdict.dispatch.operationId,
      idempotencyKey: snapshot.verdict.dispatch.idempotencyKey,
      toolName: snapshot.verdict.dispatch.toolName,
      args: callPayload?.args,
      externalReference: snapshot.evidence.outcome?.externalReference,
    })
    return this.reconcileTool(workspaceRootPath, {
      ...request,
      ...queried,
    })
  }

  /**
   * Reduce every non-terminal program counter after process restart. An
   * unsettled T1 tail is always parked as unknown; startup never repeats its
   * side effect. Operations with no unsettled effect are safely terminated as
   * interrupted and may be started again under a new operation identity.
   */
  recoverWorkspace(workspaceRootPath: string, recoveredAt = Date.now()): DurableRecoveryReport {
    const store = this.storeFor(workspaceRootPath)
    const items: DurableRecoveryItem[] = []
    for (const state of store.listOperations()) {
      const unsettled = store.listUnsettledToolOperations(state.operationId)
      const toolOperationIds = unsettled
        .map(item => item.dispatch?.operationId)
        .filter((id): id is string => Boolean(id))

      if (state.phase === 'recovery_parked') {
        items.push({
          operationId: state.operationId,
          sessionId: state.sessionId,
          action: 'already_parked',
          unsettledToolOperationIds: toolOperationIds,
        })
        continue
      }

      const currentModel = (state.data as { currentModel?: { operationId?: string } }).currentModel
      if (state.phase === 'model_effect_pending' && currentModel?.operationId) {
        const parked = nextState(state, 'recovery_parked', {
          ...(typeof state.data === 'object' && state.data !== null ? state.data : {}),
          unsettledModelOperationId: currentModel.operationId,
          stopReason: 'process_restart',
        }, recoveredAt)
        store.commitOperationAccepted([{
          eventId: `${currentModel.operationId}:restart-recovery`,
          sessionId: state.sessionId,
          turnId: state.turnId,
          operationId: state.operationId,
          type: 'model_recovery_decided',
          schemaVersion: 1,
          modelVisible: false,
          partial: false,
          payload: {
            verdict: 'indeterminate',
            reason: 'Process restarted after model T1 without a durable T2 outcome',
            decidedAt: recoveredAt,
          },
          createdAt: recoveredAt,
        }], parked)
        items.push({
          operationId: state.operationId,
          sessionId: state.sessionId,
          action: 'parked_unknown_effect',
          unsettledToolOperationIds: toolOperationIds,
          unsettledModelOperationId: currentModel.operationId,
        })
        continue
      }

      if (toolOperationIds.length > 0) {
        const parked = nextState(state, 'recovery_parked', {
          ...(typeof state.data === 'object' && state.data !== null ? state.data : {}),
          unsettledToolOperationIds: toolOperationIds,
          stopReason: 'process_restart',
        }, recoveredAt)
        store.commitOperationAccepted([{
          eventId: `${state.operationId}:restart-recovery`,
          sessionId: state.sessionId,
          turnId: state.turnId,
          operationId: state.operationId,
          type: 'tool_recovery_decided',
          schemaVersion: 1,
          modelVisible: false,
          partial: false,
          payload: {
            verdict: 'reconcile_required',
            reason: 'Process restarted after T1 without a durable T2 outcome',
            decidedAt: recoveredAt,
          },
          createdAt: recoveredAt,
        }], parked)
        items.push({
          operationId: state.operationId,
          sessionId: state.sessionId,
          action: 'parked_unknown_effect',
          unsettledToolOperationIds: toolOperationIds,
        })
        continue
      }

      store.deleteOperation(state.operationId, {
        eventId: `${state.operationId}:restart-terminal`,
        sessionId: state.sessionId,
        turnId: state.turnId,
        operationId: state.operationId,
        type: 'operation_terminal',
        schemaVersion: 1,
        modelVisible: false,
        partial: false,
        payload: { reason: 'interrupted', recoveredAt },
        createdAt: recoveredAt,
      })
      items.push({
        operationId: state.operationId,
        sessionId: state.sessionId,
        action: 'terminalized_interrupted',
        unsettledToolOperationIds: [],
      })
    }
    return { workspaceRootPath, recoveredAt, items }
  }

  acceptRun(input: AcceptDurableRunInput): DurableOperationState {
    const store = this.storeFor(input.workspaceRootPath)
    const existing = store.getOperation(input.operationId)
    if (existing) return existing
    const acceptedAt = input.acceptedAt ?? Date.now()
    const state: DurableOperationState = {
      operationId: input.operationId,
      sessionId: input.sessionId,
      turnId: input.turnId,
      kind: input.kind ?? 'agent_turn',
      phase: 'accepted',
      stateVersion: 1,
      data: { userMessageId: input.userMessageId, modelVisible: input.modelVisible ?? true },
      createdAt: acceptedAt,
      updatedAt: acceptedAt,
    }
    const events: RuntimeEvent[] = [
      {
        eventId: `${input.operationId}:accepted`,
        sessionId: input.sessionId,
        turnId: input.turnId,
        operationId: input.operationId,
        type: 'operation_accepted',
        schemaVersion: 1,
        modelVisible: false,
        partial: false,
        payload: { kind: state.kind, userMessageId: input.userMessageId },
        createdAt: acceptedAt,
      },
      {
        eventId: `${input.operationId}:user`,
        sessionId: input.sessionId,
        turnId: input.turnId,
        operationId: input.operationId,
        type: 'user_message_committed',
        schemaVersion: 1,
        modelVisible: input.kind !== 'system' && (input.modelVisible ?? true),
        partial: false,
        payload: { messageId: input.userMessageId, content: input.userMessage },
        createdAt: acceptedAt,
      },
    ]
    store.commitOperationAccepted(events, state)
    return state
  }

  /** Acknowledged host inputs retain separate identities even when model delivery is merged. */
  recordUserInputAdmission(input: {
    workspaceRootPath: string; sessionId: string; messageId: string; content: string;
    // Actor policy belongs to Host; the kernel retains its opaque product metadata.
    createdAt: number; attachments?: unknown; options?: unknown; inputSource?: unknown; fingerprint?: string;
  }): number {
    return this.storeFor(input.workspaceRootPath).appendEvents([{
      eventId: `input:${input.messageId}:admitted`, operationId: `input:${input.messageId}`,
      sessionId: input.sessionId, turnId: input.messageId, type: 'user_input_admitted',
      schemaVersion: 1, modelVisible: false, partial: false,
      payload: { messageId: input.messageId, content: input.content,
        attachments: input.attachments ?? [], options: input.options ?? {}, deliveryTrackingVersion: 1,
        ...(input.fingerprint ? { fingerprint: input.fingerprint } : {}),
        ...(input.inputSource ? { inputSource: input.inputSource } : {}) }, createdAt: input.createdAt,
    }])[0]!
  }

  getInputAdmission(workspaceRootPath: string, sessionId: string, messageId: string): { messageId: string; content: string; attachments?: unknown; options?: unknown; fingerprint?: string; deliveryObserved: boolean } | undefined {
    const store = this.storeFor(workspaceRootPath)
    const event = store.getEvent(`input:${messageId}:admitted`)
    if (event?.type !== 'user_input_admitted' || event.sessionId !== sessionId) return undefined
    return { ...(event.payload as { messageId: string; content: string }), deliveryObserved: store.hasInputDelivery(sessionId, messageId) }
  }

  /** Additional original inputs in a merged/steered turn share its exclusion boundary. */
  commitAdditionalUserMessage(input: {
    workspaceRootPath: string; sessionId: string; turnId: string; operationId: string;
    messageId: string; content: string; createdAt: number;
  }): number {
    const store = this.storeFor(input.workspaceRootPath)
    const run = store.getOperation(input.operationId)
    if (!run || run.sessionId !== input.sessionId) throw new Error('User message requires its owning run')
    return store.appendEvents([{
      eventId: `${input.operationId}:user:${input.messageId}`, operationId: input.operationId,
      sessionId: input.sessionId, turnId: input.turnId, type: 'user_message_committed',
      schemaVersion: 1, modelVisible: true, partial: false,
      payload: { messageId: input.messageId, content: input.content }, createdAt: input.createdAt,
    }])[0]!
  }

  commitAssistantMessage(input: {
    workspaceRootPath: string
    operationId: string
    sessionId: string
    turnId?: string
    messageId: string
    content: string
    isIntermediate?: boolean
    usage?: Omit<RuntimeUsageRow, 'operationId' | 'sessionId' | 'createdAt'>
    createdAt?: number
  }): number {
    const store = this.storeFor(input.workspaceRootPath)
    const state = store.getOperation(input.operationId)
    if (!state) throw new Error(`Durable run ${input.operationId} is not open`)
    if (state.sessionId !== input.sessionId) throw new Error('Durable run belongs to another session')
    const createdAt = input.createdAt ?? Date.now()
    const assistantEvent: RuntimeEvent = {
      eventId: `${input.operationId}:assistant:${input.messageId}`,
      sessionId: input.sessionId,
      turnId: input.turnId,
      operationId: input.operationId,
      type: 'assistant_message_committed',
      schemaVersion: 1,
      modelVisible: true,
      partial: false,
      payload: { messageId: input.messageId, content: input.content, isIntermediate: input.isIntermediate ?? false },
      createdAt,
    }
    const usage: RuntimeUsageRow[] = input.usage ? [{
      ...input.usage,
      operationId: input.operationId,
      sessionId: input.sessionId,
      createdAt,
    }] : []
    const events = usage.length > 0
      ? [assistantEvent, {
          eventId: `${usage[0]!.usageId}:committed`,
          sessionId: input.sessionId,
          turnId: input.turnId,
          operationId: input.operationId,
          type: 'usage_committed' as const,
          schemaVersion: 1 as const,
          modelVisible: false,
          partial: false,
          payload: usage[0],
          createdAt,
        }]
      : [assistantEvent]
    const committed = store.commitFactsAndUsage({ events, usage })
    return committed.eventSeqs.at(-1) ?? 0
  }

  boundaryFor(workspaceRootPath: string): DurableToolBoundary {
    return {
      prepare: request => this.prepareTool(workspaceRootPath, request),
      commitOutcome: request => this.commitToolOutcome(workspaceRootPath, request),
    }
  }

  modelBoundaryFor(workspaceRootPath: string): DurableModelBoundary {
    return {
      prepare: request => this.prepareModel(workspaceRootPath, request),
      commitOutcome: request => this.commitModelOutcome(workspaceRootPath, request),
      recordObservation: request => this.recordSdkObservation(workspaceRootPath, request),
    }
  }

  recordSdkObservation(workspaceRootPath: string, request: DurableSdkObservation): number {
    const store = this.storeFor(workspaceRootPath)
    const run = store.getOperation(request.runOperationId)
    if (!run || run.sessionId !== request.sessionId) throw new Error('SDK observation requires its owning active run')
    return store.appendEvents([{
      eventId: `${request.runOperationId}:sdk:${request.observationId}`,
      sessionId: request.sessionId,
      turnId: request.turnId,
      operationId: request.runOperationId,
      type: 'sdk_observation', schemaVersion: 1, modelVisible: false, partial: false,
      payload: redactDurablePayload(request), createdAt: request.capturedAt,
    }])[0]!
  }

  async prepareModel(
    workspaceRootPath: string,
    request: DurableModelPrepareRequest,
  ): Promise<DurableModelPrepareResponse> {
    if (request.deadlineAt !== undefined && Date.now() >= request.deadlineAt) throw new Error('model_prepare_expired: Admission deadline elapsed; provider was not authorized')
    const store = this.storeFor(workspaceRootPath)
    const runState = store.getOperation(request.runOperationId)
    if (!runState) throw new Error(`Durable run ${request.runOperationId} is not open`)
    if (runState.sessionId !== request.sessionId) throw new Error('Durable run belongs to another session')
    assertRunOpenForDispatch(runState)
    if (request.purpose) {
      const operationId = durableModelOperationId(request.runOperationId, request.providerRequestId)
      const outcome = store.getEvent(`${operationId}:outcome`)
      const dispatch = store.getEvent(`${operationId}:dispatch`)
      if (outcome || dispatch) return {
        operationId, idempotencyKey: operationId, created: false,
        status: outcome ? 'outcome_committed' : 'effect_pending',
        committedSeq: (outcome ?? dispatch)!.seq ?? 0,
      }
      // A refresh can overlap tools and normal model requests. Its dispatch is
      // durable evidence, but must not replace the run's execution checkpoint.
      if (request.deadlineAt !== undefined && Date.now() >= request.deadlineAt) throw new Error('model_prepare_expired: Validation exceeded the admission deadline')
      const committedSeq = store.appendEvents([{
        eventId: `${operationId}:dispatch`, sessionId: request.sessionId,
        turnId: request.turnId, operationId: request.runOperationId,
        type: 'model_dispatch_committed', schemaVersion: 1,
        modelVisible: false, partial: false,
        payload: { ...request, operationId, idempotencyKey: operationId }, createdAt: Date.now(),
      }])[0]!
      return { operationId, idempotencyKey: operationId, created: true, status: 'effect_pending', committedSeq }
    }
    // SDK execution owns tool/model sequencing. An older missing receipt cannot
    // prevent a model from inspecting state or continuing independent work.
    const operationId = durableModelOperationId(request.runOperationId, request.providerRequestId)
    const outcomeEvent = store.getEvent(`${operationId}:outcome`)
    if (outcomeEvent) {
      return {
        operationId,
        idempotencyKey: operationId,
        created: false,
        status: 'outcome_committed',
        committedSeq: outcomeEvent.seq ?? 0,
      }
    }
    const currentModel = (runState.data as { currentModel?: { operationId?: string } }).currentModel
    if (runState.phase === 'model_effect_pending') {
      if (currentModel?.operationId !== operationId) {
        throw new Error(`Durable run ${request.runOperationId} already has a pending model attempt`)
      }
      const dispatch = store.getEvent(`${operationId}:dispatch`)
      return {
        operationId,
        idempotencyKey: operationId,
        created: false,
        status: 'effect_pending',
        committedSeq: dispatch?.seq ?? 0,
      }
    }
    const now = Date.now()
    if (request.deadlineAt !== undefined && now >= request.deadlineAt) throw new Error('model_prepare_expired: Validation exceeded the admission deadline')
    const pending = nextState(runState, 'model_effect_pending', {
      ...(typeof runState.data === 'object' && runState.data !== null ? runState.data : {}),
      currentModel: {
        operationId,
        providerRequestId: request.providerRequestId,
        provider: request.provider,
        model: request.model,
        canonicalRequestHash: request.canonicalRequestHash,
      },
    }, now)
    const event: RuntimeEvent = {
      eventId: `${operationId}:dispatch`,
      sessionId: request.sessionId,
      turnId: request.turnId,
      operationId: request.runOperationId,
      type: 'model_dispatch_committed',
      schemaVersion: 1,
      modelVisible: false,
      partial: false,
      payload: { ...request, operationId, idempotencyKey: operationId },
      createdAt: now,
    }
    const committed = store.commitOperationTransition({
      events: [event],
      usage: [],
      operationState: pending,
      expectedStateVersion: runState.stateVersion,
    })
    return {
      operationId,
      idempotencyKey: operationId,
      created: true,
      status: 'effect_pending',
      committedSeq: committed.eventSeqs.at(-1) ?? 0,
    }
  }

  async commitModelOutcome(
    workspaceRootPath: string,
    request: DurableModelOutcomeRequest,
  ): Promise<DurableModelOutcomeResponse> {
    // Transport correlation can change after a lost ACK. It is not outcome identity.
    const fact = (value: unknown): DurableModelOutcomeRequest => {
      const payload = { ...value as Record<string, unknown> }
      delete payload.type; delete payload.requestId
      return payload as unknown as DurableModelOutcomeRequest
    }
    request = fact(request)
    const store = this.storeFor(workspaceRootPath)
    const existing = store.getEvent(`${request.operationId}:outcome`)
    if (existing) {
      if (existing.sessionId !== request.sessionId || canonicalJsonForOutcome(fact(existing.payload)) !== canonicalJsonForOutcome(redactDurablePayload(request))) {
        throw new Error('A different model outcome already exists for this operation')
      }
      return { committedSeq: existing.seq ?? 0 }
    }
    const warming = Boolean(request.purpose)
    const runState = store.getOperation(request.runOperationId)
    if (runState && runState.sessionId !== request.sessionId) throw new Error('Durable run belongs to another session')
    const dispatch = store.getEvent(`${request.operationId}:dispatch`)
    const currentModel = dispatch?.payload as {
      operationId?: string
      providerRequestId?: string
      provider?: string
      model?: string
      canonicalRequestHash?: string
      purpose?: string
      runOperationId?: string
      sessionId?: string
    } | undefined
    if (dispatch?.sessionId !== request.sessionId || currentModel?.purpose !== request.purpose
      || currentModel?.runOperationId !== request.runOperationId
      || currentModel?.sessionId !== request.sessionId) {
      throw new Error('Model outcome requires its matching dispatch')
    }
    if (currentModel?.operationId !== request.operationId
      || currentModel.providerRequestId !== request.providerRequestId
      || currentModel.provider !== request.provider
      || currentModel.model !== request.model
      || currentModel.canonicalRequestHash !== request.canonicalRequestHash) {
      throw new Error(`Durable run ${request.runOperationId} is not awaiting model attempt ${request.operationId}`)
    }
    const now = Date.now()
    const ownsCheckpoint = !warming && runState && (runState.data as { currentModel?: { operationId?: string } }).currentModel?.operationId === request.operationId
    const checkpoint = !ownsCheckpoint ? undefined : nextState(runState, 'checkpoint', {
      ...(typeof runState!.data === 'object' && runState!.data !== null ? runState!.data : {}),
      currentModel: null,
    }, now)
    const modelVisible = !warming && request.contextDisposition !== 'stale' && (!runState || (runState.data as { modelVisible?: boolean }).modelVisible !== false)
    const usage: RuntimeUsageRow[] = request.usage ? [{
      usageId: `model:${request.runOperationId}:${request.providerRequestId}`,
      operationId: request.runOperationId,
      sessionId: request.sessionId,
      provider: request.provider,
      model: request.model,
      inputTokens: request.usage.inputTokens,
      outputTokens: request.usage.outputTokens,
      costUsd: request.usage.costUsd,
      payload: request.usage.payload,
      createdAt: now,
    }] : []
    const events: RuntimeEvent[] = [{
      eventId: `${request.operationId}:outcome`,
      sessionId: request.sessionId,
      turnId: request.turnId,
      operationId: request.runOperationId,
      type: 'model_outcome_committed',
      schemaVersion: 1,
      modelVisible: false,
      partial: false,
      payload: redactDurablePayload(request),
      createdAt: now,
    }, ...(!warming && request.text ? [{
      eventId: `${request.operationId}:assistant`,
      sessionId: request.sessionId,
      turnId: request.turnId,
      operationId: request.runOperationId,
      type: 'assistant_message_committed' as const,
      schemaVersion: 1 as const,
      modelVisible,
      partial: false,
      payload: {
        messageId: `model:${request.operationId}`,
        content: request.text,
        isIntermediate: request.stopReason === 'toolUse',
        modelOperationId: request.operationId,
      },
      createdAt: now,
    }] : []), ...usage.map(item => ({
      eventId: `${item.usageId}:committed`,
      sessionId: request.sessionId,
      turnId: request.turnId,
      operationId: request.runOperationId,
      type: 'usage_committed' as const,
      schemaVersion: 1 as const,
      modelVisible: false,
      partial: false,
      payload: item,
      createdAt: now,
    }))]
    const committed = !checkpoint ? store.commitFactsAndUsage({ events, usage }) : store.commitOperationTransition({
      events,
      usage,
      operationState: checkpoint!,
      expectedStateVersion: runState!.stateVersion,
    })
    return { committedSeq: committed.eventSeqs.at(-1) ?? 0 }
  }

  async prepareTool(
    workspaceRootPath: string,
    request: DurableToolPrepareRequest,
  ): Promise<DurableToolPrepareResponse> {
    if (request.deadlineAt !== undefined && Date.now() >= request.deadlineAt) throw new Error('tool_prepare_expired: Admission deadline elapsed; tool was not dispatched')
    const store = this.storeFor(workspaceRootPath)
    let runState = store.getOperation(request.runOperationId)
    if (!runState) throw new Error(`Durable run ${request.runOperationId} is not open`)
    if (runState.sessionId !== request.sessionId) throw new Error('Durable run belongs to another session')
    assertRunOpenForDispatch(runState)

    const operationId = durableToolOperationId(request.runOperationId, request.providerToolCallId)
    const localContext = ['assistant_context', 'mcp__session__assistant_context'].includes(request.toolName)
    const action = localContext ? String((request.args.command as { action?: string } | undefined)?.action ?? '') : ''
    const recoveryMode = localContext ? ['get', 'branches', 'topics', 'preparation', 'receipt'].includes(action) ? 'safe_replay' : 'reconcilable'
      : request.recoveryMode ?? defaultToolRecoveryMode(request.toolName)
    if (store.databasePath === ':memory:' && recoveryMode !== 'safe_replay') {
      throw new Error('Persistent intent storage is unavailable; this action was not dispatched. Inspection and independent work may continue.')
    }
    const canonicalArgsHash = canonicalToolArgsHash(request.toolName, request.args)
    const contextEffectHash = (args: Record<string, unknown>) => {
      const command = args.command as Record<string, unknown> | undefined
      return canonicalToolArgsHash(request.toolName, command && ['prepare', 'create', 'checkpoint'].includes(String(command.action))
        ? { ...args, command: { ...command, requestId: undefined } } : args)
    }
    if (recoveryMode !== 'safe_replay') {
      const unresolved = [...new Set([request.sessionId, ...request.recoverySessionIds ?? []])]
        .flatMap(sessionId => store.listUnsettledToolOperations(undefined, sessionId)).find(item => item.dispatch
        && item.dispatch.operationId !== operationId && item.dispatch.toolName === request.toolName
        && (item.dispatch.canonicalArgsHash === canonicalArgsHash || localContext && item.dispatch.contextCommandHash === contextEffectHash(request.args))
        && (!localContext || item.dispatch.contextInputId === request.contextInputId))
      if (unresolved?.dispatch) {
        if (localContext && action !== 'reconcile') {
          await this.queryAndReconcileTool(workspaceRootPath, { sessionId: request.sessionId, toolOperationId: unresolved.dispatch.operationId,
            actor: { type: 'system', id: 'context-command-recovery' } })
          runState = store.getOperation(request.runOperationId)!
          assertRunOpenForDispatch(runState)
        } else throw new Error(`effect_outcome_unknown: An earlier invocation has an unconfirmed outcome (${unresolved.dispatch.operationId}). Inspect its receipt; do not repeat this effect. Independent work may continue.`)
      }
    }
    const intent: ToolDispatchIntent = {
      protocol: DURABLE_TOOL_BOUNDARY_PROTOCOL,
      runOperationId: request.runOperationId,
      operationId,
      providerToolCallId: request.providerToolCallId,
      toolBatchId: request.toolBatchId,
      toolBatchOrdinal: request.toolBatchOrdinal,
      toolName: request.toolName,
      canonicalArgsHash,
      recoveryMode,
      idempotencyKey: operationId,
      ...(localContext ? { contextInputId: request.contextInputId, contextCommandHash: contextEffectHash(request.args) } : {}),
    }
    const now = Date.now()
    if (request.deadlineAt !== undefined && now >= request.deadlineAt) throw new Error('tool_prepare_expired: Validation exceeded the admission deadline')
    const pendingIds = store.listUnsettledToolOperations(request.runOperationId)
      .map(item => item.dispatch?.operationId)
      .filter((item): item is string => Boolean(item))
    if (!pendingIds.includes(operationId)) pendingIds.push(operationId)
    const pendingState = nextState(
      runState,
      'tool_effect_pending',
      toolAggregateData(runState, pendingIds),
      now,
    )
    const result = store.commitToolPrepared({
      events: [
        {
          eventId: `${operationId}:call`,
          sessionId: request.sessionId,
          turnId: request.turnId,
          operationId: request.runOperationId,
          type: 'tool_call_observed',
          schemaVersion: 1,
          modelVisible: true,
          partial: false,
          payload: {
            toolOperationId: operationId,
            providerToolCallId: request.providerToolCallId,
            toolBatchId: request.toolBatchId,
            toolBatchOrdinal: request.toolBatchOrdinal,
            toolName: request.toolName,
            args: redactDurablePayload(redactBrowserToolArguments(request.toolName, request.args)),
          },
          createdAt: now,
        },
        {
          eventId: `${operationId}:dispatch`,
          sessionId: request.sessionId,
          turnId: request.turnId,
          operationId: request.runOperationId,
          type: 'tool_dispatch_committed',
          schemaVersion: 1,
          modelVisible: false,
          partial: false,
          payload: intent,
          createdAt: now,
        },
      ],
      intent,
      operationState: pendingState,
      expectedStateVersion: runState.stateVersion,
      preparedAt: now,
    })
    const verdict = store.resolveToolRecovery(operationId)
    if (!verdict) throw new Error(`Tool operation ${operationId} did not become durable`)
    return {
      operationId,
      idempotencyKey: operationId,
      canonicalArgsHash,
      recoveryMode,
      toolBatchId: request.toolBatchId,
      toolBatchOrdinal: request.toolBatchOrdinal,
      created: result.created,
      status: verdict.kind,
      committedSeq: result.eventSeqs.at(-1) ?? 0,
    }
  }

  async commitToolOutcome(
    workspaceRootPath: string,
    request: DurableToolOutcomeRequest,
  ): Promise<DurableToolOutcomeResponse> {
    const store = this.storeFor(workspaceRootPath)
    const toolName = request.toolName.toLowerCase()
    const mutation = !request.isError && (toolName === 'write' || toolName === 'edit')
      ? fileMutationSchema.safeParse(request.fileMutation) : undefined
    const resourceRead = !request.isError && toolName === SOURCE_RESOURCE_READ_TOOL
      ? sourceResourceReadSchema.safeParse(request.sourceResourceRead) : undefined
    const outcome: ToolOutcome = {
      runOperationId: request.runOperationId,
      operationId: request.operationId,
      providerToolCallId: request.providerToolCallId,
      toolBatchId: request.toolBatchId,
      toolBatchOrdinal: request.toolBatchOrdinal,
      toolName: request.toolName,
      canonicalArgsHash: request.canonicalArgsHash,
      result: redactDurablePayload(request.result),
      isError: request.isError,
      externalReference: request.externalReference,
      ...(mutation?.success ? { fileMutation: mutation.data } : {}),
      ...(resourceRead?.success ? { sourceResourceRead: resourceRead.data } : {}),
    }
    const existing = store.getEvent(`${request.operationId}:outcome`)
    if (existing) {
      if (existing.sessionId !== request.sessionId || canonicalJsonForOutcome(existing.payload) !== canonicalJsonForOutcome(outcome)) throw new Error('A different outcome already exists for this operation')
      return { committedSeq: existing.seq ?? 0 }
    }
    const runState = store.getOperation(request.runOperationId)
    if (!runState) throw new Error(`Durable run ${request.runOperationId} is not open`)
    if (runState.sessionId !== request.sessionId) throw new Error('Durable run belongs to another session')
    const now = Date.now()
    const remainingIds = store.listUnsettledToolOperations(request.runOperationId)
      .map(item => item.dispatch?.operationId)
      .filter((item): item is string => Boolean(item) && item !== request.operationId)
    const aggregateState = nextState(
      runState,
      remainingIds.length > 0 ? 'tool_effect_pending' : 'checkpoint',
      toolAggregateData(runState, remainingIds),
      now,
    )
    const result = store.commitToolOutcome({
      events: [{
        eventId: `${request.operationId}:outcome`,
        sessionId: request.sessionId,
        turnId: request.turnId,
        operationId: request.runOperationId,
        type: 'tool_outcome_committed',
        schemaVersion: 1,
        modelVisible: true,
        partial: false,
        payload: outcome,
        createdAt: now,
      }],
      outcome,
      operationState: aggregateState,
      expectedStateVersion: runState.stateVersion,
      settledAt: now,
    })
    return { committedSeq: result.eventSeqs.at(-1) ?? 0 }
  }

  completeRun(
    workspaceRootPath: string,
    operationId: string,
    reason: DurableRunStopReason,
  ): DurableRunSettlement {
    const store = this.storeFor(workspaceRootPath)
    const state = store.getOperation(operationId)
    if (!state) {
      const terminal = store.getEvent(`${operationId}:terminal`)
      return terminal?.type === 'operation_terminal'
        ? { kind: 'terminal', operationId, reason: (terminal.payload as { reason: DurableRunStopReason }).reason, committedSeq: terminal.seq ?? 0 }
        : { kind: 'absent', operationId }
    }
    if (state.phase === 'recovery_parked') return { kind: 'parked', operationId, reason }
    const now = Date.now()
    const unsettled = store.listUnsettledToolOperations(operationId)
    if (unsettled.length > 0) {
      const parked = nextState(state, 'recovery_parked', {
        unsettledToolOperationIds: unsettled.map(item => item.dispatch?.operationId).filter(Boolean),
        stopReason: reason,
      }, now)
      store.commitOperationAccepted([{
        eventId: `${operationId}:recovery-parked`,
        sessionId: state.sessionId,
        turnId: state.turnId,
        operationId,
        type: 'tool_recovery_decided',
        schemaVersion: 1,
        modelVisible: false,
        partial: false,
        payload: { verdict: 'reconcile_required', reason: 'Run stopped with an unsettled tool effect' },
        createdAt: now,
      }], parked)
      return { kind: 'parked', operationId, reason }
    }
    const currentModel = (state.data as { currentModel?: { operationId?: string } }).currentModel
    if (state.phase === 'model_effect_pending' && currentModel?.operationId) {
      const parked = nextState(state, 'recovery_parked', {
        ...(typeof state.data === 'object' && state.data !== null ? state.data : {}),
        unsettledModelOperationId: currentModel.operationId,
        stopReason: reason,
      }, now)
      store.commitOperationAccepted([{
        eventId: `${currentModel.operationId}:recovery-parked`,
        sessionId: state.sessionId,
        turnId: state.turnId,
        operationId,
        type: 'model_recovery_decided',
        schemaVersion: 1,
        modelVisible: false,
        partial: false,
        payload: { verdict: 'indeterminate', reason: 'Run stopped with an unsettled provider request' },
        createdAt: now,
      }], parked)
      return { kind: 'parked', operationId, reason }
    }
    const committedSeq = store.deleteOperation(operationId, {
      eventId: `${operationId}:terminal`,
      sessionId: state.sessionId,
      turnId: state.turnId,
      operationId,
      type: 'operation_terminal',
      schemaVersion: 1,
      modelVisible: false,
      partial: false,
      payload: { reason },
      createdAt: now,
    })
    return { kind: 'terminal', operationId, reason, committedSeq }
  }
}
