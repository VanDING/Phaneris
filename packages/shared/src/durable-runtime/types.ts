import type { WorkPreparationBinding } from '@phaneris/core/types'
export type { WorkPreparationBinding } from '@phaneris/core/types'

export const DURABLE_TOOL_BOUNDARY_PROTOCOL = 't1_after_preflight_v1' as const

export type DurableToolBoundaryProtocol = typeof DURABLE_TOOL_BOUNDARY_PROTOCOL

export type ToolRecoveryMode =
  | 'safe_replay'
  | 'idempotent_keyed'
  | 'reconcilable'
  | 'never_auto_retry'

export type RuntimeEventType =
  | 'decision_observed'
  | 'operation_accepted'
  | 'model_dispatch_committed'
  | 'model_outcome_committed'
  | 'sdk_observation'
  | 'model_recovery_decided'
  | 'user_message_committed'
  | 'user_input_admitted'
  | 'assistant_message_committed'
  | 'tool_call_observed'
  | 'tool_dispatch_committed'
  | 'tool_outcome_committed'
  | 'tool_recovery_decided'
  | 'usage_committed'
  | 'task_fact_committed'
  | 'legacy_context_imported'
  | 'operation_terminal'

export interface RuntimeEvent<TPayload = unknown> {
  eventId: string
  seq?: number
  sessionId: string
  turnId?: string
  operationId: string
  type: RuntimeEventType
  schemaVersion: 1
  modelVisible: boolean
  partial: boolean
  payload: TPayload
  createdAt: number
}

export interface ToolDispatchIntent {
  contextInputId?: string
  contextCommandHash?: string
  protocol: DurableToolBoundaryProtocol
  /** Parent agent-turn/task operation whose program counter advances with this call. */
  runOperationId: string
  /** Stable identity of this individual external effect. */
  operationId: string
  providerToolCallId: string
  /** Model response that emitted this group of tool calls. */
  toolBatchId?: string
  /** Zero-based source order within the model-emitted tool batch. */
  toolBatchOrdinal?: number
  toolName: string
  canonicalArgsHash: string
  recoveryMode: ToolRecoveryMode
  idempotencyKey: string
}

export interface ToolOutcome {
  runOperationId: string
  operationId: string
  providerToolCallId: string
  toolBatchId?: string
  toolBatchOrdinal?: number
  toolName: string
  canonicalArgsHash: string
  isError: boolean
  result: unknown
  externalReference?: string
  fileMutation?: import('./file-change-evidence.ts').FileMutationEvidence
  sourceResourceRead?: import('./source-resource-read.ts').SourceResourceRead
}

export type OperationPhase =
  | 'accepted'
  | 'model_effect_pending'
  | 'tool_planned'
  | 'tool_effect_pending'
  | 'checkpoint'
  | 'recovery_parked'
  | 'terminal'

export interface DurableOperationState<TData = unknown> {
  operationId: string
  sessionId: string
  turnId?: string
  kind: 'agent_turn' | 'task_run' | 'task_node' | 'automation' | 'system'
  phase: OperationPhase
  stateVersion: number
  data: TData
  createdAt: number
  updatedAt: number
}

export interface ToolRecoveryEvidence {
  call?: {
    runOperationId: string
    operationId: string
    providerToolCallId: string
    toolName: string
    canonicalArgsHash: string
  }
  dispatch?: ToolDispatchIntent
  outcome?: ToolOutcome
  boundaryProtocol?: DurableToolBoundaryProtocol | 'legacy' | 'unknown'
}

export type ToolRecoveryVerdict =
  | { kind: 'completed'; outcome: ToolOutcome }
  | { kind: 'definitely_not_dispatched' }
  | { kind: 'reconcile_required'; dispatch: ToolDispatchIntent }
  | { kind: 'indeterminate'; reason: string }
  | { kind: 'corruption'; reason: string }

/** Read-only recovery state exposed to trusted runtime clients for diagnosis. */
export interface DurableRecoveryEvidenceSnapshot {
  sessionId: string
  runOperation: DurableOperationState
  evidence: ToolRecoveryEvidence
  verdict: ToolRecoveryVerdict
}

export interface ToolRecoveryDecisionPayload {
  verdict: ToolRecoveryVerdict['kind']
  reason?: string
  decidedAt: number
}

export type ToolReconciliationDecision =
  | 'completed'
  | 'definitely_not_executed'
  | 'failed'
  | 'manual_abandon'

export interface ToolReconciliationEvidenceRecord {
  source: 'external_query' | 'operator_observation' | 'provider_receipt' | 'other'
  summary: string
  observedAt: number
  externalReference?: string
  payload?: unknown
}

export interface ToolReconciliationRequest {
  sessionId: string
  toolOperationId: string
  decision: ToolReconciliationDecision
  reason: string
  actor: {
    type: 'user' | 'administrator' | 'system'
    id: string
  }
  evidence: ToolReconciliationEvidenceRecord[]
  result?: unknown
  externalReference?: string
}

export interface ToolReconciliationResult {
  committedSeq: number
  snapshot: DurableRecoveryEvidenceSnapshot
}

export interface ToolReconciliationAdapter {
  queryExternal(input: {
    operationId: string
    idempotencyKey: string
    toolName?: string
    args?: Record<string, unknown>
    externalReference?: string
  }): Promise<{
    decision: Exclude<ToolReconciliationDecision, 'manual_abandon'>
    reason: string
    evidence: ToolReconciliationEvidenceRecord[]
    result?: unknown
    externalReference?: string
  }>
}

export interface DurableToolPrepareRequest {
  /** Host admission expires independently of execution/outcome collection. */
  deadlineAt?: number
  contextInputId?: string
  /** Host-owned continuation/fork lineage within the same workspace. */
  recoverySessionIds?: readonly string[]
  sessionId: string
  turnId?: string
  runOperationId: string
  providerToolCallId: string
  toolBatchId?: string
  toolBatchOrdinal?: number
  toolName: string
  args: Record<string, unknown>
  recoveryMode?: ToolRecoveryMode
}

export interface DurableToolPrepareResponse {
  operationId: string
  idempotencyKey: string
  canonicalArgsHash: string
  recoveryMode: ToolRecoveryMode
  toolBatchId?: string
  toolBatchOrdinal?: number
  created: boolean
  status: ToolRecoveryVerdict['kind']
  /** Sequence of the last fact atomically committed at T1. */
  committedSeq: number
}

/** Stable identity injected into native/MCP/API tool execution contexts. */
export interface DurableToolExecutionIdentity {
  operationId: string
  runOperationId: string
  idempotencyKey: string
  canonicalArgsHash: string
  recoveryMode: ToolRecoveryMode
  toolBatchId?: string
  toolBatchOrdinal?: number
}

export interface DurableToolOutcomeResponse {
  /** Sequence of the last fact atomically committed at T2. */
  committedSeq?: number
  /** Known result retained locally for automatic ledger backfill. */
  deferred?: true
}

export interface DurableToolOutcomeRequest {
  sessionId: string
  turnId?: string
  runOperationId: string
  operationId: string
  providerToolCallId: string
  toolBatchId?: string
  toolBatchOrdinal?: number
  toolName: string
  canonicalArgsHash: string
  result: unknown
  isError: boolean
  fileMutation?: import('./file-change-evidence.ts').FileMutationEvidence
  sourceResourceRead?: import('./source-resource-read.ts').SourceResourceRead
  externalReference?: string
}

export interface DurableToolBoundary {
  prepare(request: DurableToolPrepareRequest): Promise<DurableToolPrepareResponse>
  commitOutcome(request: DurableToolOutcomeRequest): Promise<DurableToolOutcomeResponse>
}

export interface DurableModelPrepareRequest {
  deadlineAt?: number
  contextSnapshot?: import('@phaneris/core/types').RequestContextSnapshot
  residentContext?: { segmentId: string; preparation?: WorkPreparationBinding; snapshot?: import('@phaneris/core/types').RequestContextSnapshot }
  /** Auxiliary requests are independently metered and never model-visible. */
  purpose?: 'cache_warm' | 'decision' | 'image_generation' | 'compaction'
  sessionId: string
  turnId?: string
  runOperationId: string
  providerRequestId: string
  provider: string
  model: string
  canonicalRequestHash: string
}

export interface DurableModelPrepareResponse {
  operationId: string
  idempotencyKey: string
  created: boolean
  status: 'effect_pending' | 'outcome_committed'
  committedSeq: number
}

/** Bounded, content-free observations of Pi callbacks; never network attempt counts. */
export interface NativeRequestObservation {
  version: 1
  source: 'pi_native_callbacks'
  sdkSessionId?: string
  requestedOptions?: Record<string, string | number | boolean>
  payloadCallbackCount: number
  responseCallbackCount: number
  droppedObservations: number
  observationErrors: number
  /** Presence of provider-native count fields, including explicit zeros. No bodies. */
  providerUsage?: { input: boolean; output: boolean }
  payloads: Array<{ ordinal: number; capturedAt: number; hash: string; bytes: number; methods?: Array<{ slug: string; hash: string; coverage: 'full' | 'partial'; prefixHash: string; chars: number }> }>
  responses: Array<{ ordinal: number; capturedAt: number; status: number; headers: Record<string, string> }>
}

export interface DurableModelOutcomeRequest {
  contextDisposition?: 'stale'
  /** Input IDs actually delivered to the native request, not queue receipts. */
  consumedInputIds?: string[]
  /** Background refresh: independently metered, never model-visible. */
  purpose?: 'cache_warm' | 'decision' | 'image_generation' | 'compaction'
  sessionId: string
  turnId?: string
  runOperationId: string
  operationId: string
  providerRequestId: string
  provider: string
  model: string
  canonicalRequestHash: string
  stopReason: string
  responseId?: string
  requestObservation?: NativeRequestObservation
  content: unknown
  text?: string
  usage?: {
    inputTokens?: number
    outputTokens?: number
    costUsd?: number
    payload?: unknown
  }
}

export interface DurableModelOutcomeResponse {
  discard?: true
  reason?: string
  committedSeq?: number
  deferred?: true
}

export interface DurableModelBoundary {
  prepare(request: DurableModelPrepareRequest): Promise<DurableModelPrepareResponse>
  commitOutcome(request: DurableModelOutcomeRequest): Promise<DurableModelOutcomeResponse>
  /** Synchronous append: observations preceding a terminal event are persisted first. */
  recordObservation?(request: DurableSdkObservation): number
}

export interface DurableSdkObservation {
  observationId: string
  sessionId: string
  turnId?: string
  runOperationId: string
  sdkSessionId?: string
  event: string
  capturedAt: number
  data: Record<string, unknown>
}

export type ModelReconciliationDecision =
  | 'provider_not_billed'
  | 'billed_response_unavailable'
  | 'manual_abandon'
  | 'interrupted_response_unavailable'

export interface ModelReconciliationRequest {
  sessionId: string
  modelOperationId: string
  decision: ModelReconciliationDecision
  reason: string
  actor: ToolReconciliationRequest['actor']
  evidence: ToolReconciliationEvidenceRecord[]
}

export interface ModelReconciliationResult {
  committedSeq: number
  operationState: DurableOperationState
}

/** JSON-compatible values, matching what the ledger persists and providers accept. */
export type DurableJsonValue =
  | null | boolean | number | string
  | DurableJsonValue[]
  | { [key: string]: DurableJsonValue }

export type DurableJsonObject = { [key: string]: DurableJsonValue }

export type DurableCanonicalContextItem =
  | { kind: 'user'; eventId: string; seq: number; operationId: string; content: string }
  | { kind: 'assistant'; eventId: string; seq: number; operationId: string; content: string }
  | { kind: 'tool_call'; eventId: string; seq: number; operationId: string; toolOperationId: string; toolCallId: string; toolName: string; args: DurableJsonObject }
  | { kind: 'tool_outcome'; eventId: string; seq: number; operationId: string; toolOperationId: string; toolCallId: string; toolName: string; result: unknown; isError: boolean }

export interface DurableCanonicalModelContext {
  cursor: number
  items: DurableCanonicalContextItem[]
  resident?: { segmentId: string; contextText: string; preparation?: WorkPreparationBinding; reviewScope?: 'goal' | 'task' }
  fenced?: boolean
  blocked?: string
}
