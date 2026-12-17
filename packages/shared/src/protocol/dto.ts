/**
 * Server DTO types — data shapes used by RPC handlers and SessionManager.
 *
 * These were previously in apps/electron/src/shared/types.ts.
 * Extracted here so handler code in @phaneris/server-core can import
 * from @phaneris/shared/protocol without reaching into the app.
 */

import type {
  Message,
  TypedError,
  ContentBadge,
  ContextUsageSnapshot,
  ToolDisplayMeta,
  AnnotationV1,
  PermissionRequest as BasePermissionRequest,
  AskUserRequest,
  PiUsage,
  AssistantMetrics,
  TrajectorySourceBlock,
} from '@phaneris/core/types'
import type { PermissionMode } from '../agent/mode-types'
import type { ThinkingLevel } from '../agent/thinking-levels'
import type { SessionConfig, SessionPlanningFields } from '../sessions/types'
import type { CustomEndpointConfig, LlmProviderType } from '../config/llm-connections'
import type {
  AuthRequest as SharedAuthRequest,
  CredentialInputMode as SharedCredentialInputMode,
  CredentialAuthRequest as SharedCredentialAuthRequest,
} from '../agent/index'

// Re-export generateMessageId for handler convenience
export { generateMessageId } from '@phaneris/core/types'

// ---------------------------------------------------------------------------
// Session types
// ---------------------------------------------------------------------------

/**
 * Dynamic status ID referencing workspace status config.
 * Validated at runtime via validateSessionStatus().
 * Falls back to 'todo' if status doesn't exist.
 */
export type SessionStatus = string

export type BuiltInStatusId = 'backlog' | 'todo' | 'in-progress' | 'needs-review' | 'done' | 'cancelled'

/**
 * Electron-specific Session type (includes runtime state).
 * Extends core Session with messages array and processing state.
 */
export type ResidentAssistantMetadata = Omit<Session, 'messages'>

export interface Session extends SessionPlanningFields {
  id: string
  triggeredBy?: SessionConfig['triggeredBy']
  workerPermissionMode?: PermissionMode
  sessionKind?: 'resident_assistant'
  residentDelegationId?: string
  delegationIds?: string[]
  workspaceId: string
  workspaceName: string
  name?: string
  /** Preview of first user message (from JSONL header, for lazy-loaded sessions) */
  preview?: string
  lastMessageAt: number
  messages: Message[]
  isProcessing: boolean
  /** Live, user-visible Assistant turn. Null clears the renderer projection. */
  assistantTurn?: { inputId: string; startedAt: number } | null
  isFlagged?: boolean
  /** Permission mode for this session ('safe', 'ask', 'guarded', 'allow-all') */
  permissionMode?: PermissionMode
  sessionStatus?: SessionStatus
  /** Labels (additive tags, many-per-session — bare IDs or "id::value" entries) */
  labels?: string[]
  lastReadMessageId?: string
  /**
   * Explicit unread flag - single source of truth for NEW badge.
   * Set to true when assistant message completes while user is NOT viewing.
   * Set to false when user views the session (and not processing).
   */
  hasUnread?: boolean
  enabledSourceSlugs?: string[]
  /**
   * Name of the plugin bundle active for this session, if any (D12: single
   * slot). The renderer reads it to render the resident badge and to mark the
   * active entry in the `/` menu.
   */
  activePlugin?: string
  workingDirectory?: string
  sessionFolderPath?: string
  sharedUrl?: string
  sharedId?: string
  model?: string
  llmConnection?: string
  thinkingLevel?: ThinkingLevel
  lastMessageRole?: 'user' | 'assistant' | 'plan' | 'tool' | 'error'
  lastFinalMessageId?: string
  isAsyncOperationOngoing?: boolean
  /** @deprecated Use isAsyncOperationOngoing instead */
  isRegeneratingTitle?: boolean
  currentStatus?: {
    message: string
    statusType?: string
  }
  createdAt?: number
  messageCount?: number
  /** Source session id when this session is a conversation branch. */
  branchFromSessionId?: string
  /** Source message id that anchors this conversation branch. */
  branchFromMessageId?: string
  tokenUsage?: {
    inputTokens: number
    outputTokens: number
    totalTokens: number
    contextTokens: number
    costUsd: number
    cacheReadTokens?: number
    cacheCreationTokens?: number
    /** Cumulative provider usage from the request ledger. */
    full?: PiUsage
    /** Model's context window size in tokens (from SDK modelUsage) */
    contextWindow?: number
    /** Authoritative occupancy snapshot from the backend (compaction-aware). */
    contextUsage?: ContextUsageSnapshot
  }
  /** Full provider usage breakdown (Pi SDK) from the last turn — trajectory view. */
  lastFullUsage?: PiUsage
  /** When true, session is hidden from session list (e.g., mini edit sessions) */
  hidden?: boolean
  isArchived?: boolean
  archivedAt?: number
  supportsBranching?: boolean
  /** Workspace-scoped project id this session is bound to (undefined = unbound) */
  projectId?: string
  /** Parent session id — when set, this session is a subtask of the parent (undefined = top-level task) */
  parentSessionId?: string
  contextPolicy?: import('../agent/context-policy').ContextPolicy
  handoffRootSessionId?: string
  handoffFromSessionId?: string
  handoffSequence?: number
  contextHandoff?: import('../agent/context-policy').ContextHandoffState

  /** Kanban board column id ('todo' | 'in-progress' | 'done'); independent of sessionStatus */
  kanbanColumn?: string
  /** Tasks Conductor: slug of the task spec this session belongs to. */
  taskSlug?: string
  /** Tasks Conductor: id of the run that spawned this child session (child nodes only). */
  taskRunId?: string
  /** Tasks Conductor: id of the DAG node this child session executes (child nodes only). */
  taskNodeId?: string
  taskNodeDispatchId?: string
  /** Tasks Conductor: total DAG node count (orchestrator only) — stable board progress denominator. */
  taskNodeCount?: number
  /** Tasks Conductor: generate-time draft orchestrator, hidden from the board until adopted by createTask. */
  taskDraft?: boolean
}

export interface CreateSessionOptions extends SessionPlanningFields, Pick<import('@phaneris/core/types').SessionExecutionConfig,
  'llmConnection' | 'model' | 'thinkingLevel' | 'permissionMode' | 'enabledSourceSlugs' | 'projectId' | 'workingDirectory' | 'contextPolicy' | 'labels'> {
  name?: string
  systemPromptPreset?: 'default' | 'mini' | string
  hidden?: boolean
  /** Nobody answers prompts in this session (CLI runs): features that would add a prompt skip it. */
  unattended?: boolean
  sessionStatus?: SessionStatus
  isFlagged?: boolean
  /**
   * Message ID to branch from. This is a hard context cutoff:
   * the new session must not include model context from later parent messages.
   */
  branchFromMessageId?: string
  /** Parent session ID used together with branchFromMessageId. */
  branchFromSessionId?: string
  /** Mark the new session as a subtask of this parent session (undefined = top-level task). */
  parentSessionId?: string
  handoffRootSessionId?: string
  handoffFromSessionId?: string
  handoffSequence?: number
  contextHandoff?: import('../agent/context-policy').ContextHandoffState

  /** Tasks Conductor: slug of the task spec this session belongs to (orchestrator + child nodes). */
  taskSlug?: string
  /** Tasks Conductor: id of the run that spawned this child session (child nodes only). */
  taskRunId?: string
  /** Tasks Conductor: id of the DAG node this child session executes (child nodes only). */
  taskNodeId?: string
  taskNodeDispatchId?: string
  /** Tasks Conductor: mark the orchestrator as a generate-time draft (hidden until adopted by createTask). */
  taskDraft?: boolean
  /**
   * Apply the reserved "Task" label (valueType 'number') after creation. Top-level sessions
   * allocate the next task number; sessions with a `parentSessionId` inherit the parent's
   * number (labeling a plain-chat parent in the same pass). Task flows opt in; plain chats don't.
   */
  applyTaskLabel?: boolean
}

export interface RemoteSessionTransferPayload {
  sourceSessionId: string
  name?: string
  sessionStatus?: SessionStatus
  labels?: string[]
  permissionMode?: PermissionMode
  summary: string
}

export interface ImportRemoteSessionTransferResult {
  sessionId: string
}

// ---------------------------------------------------------------------------
// Tasks (Conductor) DTOs — wire contract for the tasks:* channels.
// ---------------------------------------------------------------------------

export interface TaskValidationIssueDto {
  /** Dotted path into the spec, e.g. "nodes.design.depends_on". */
  path: string
  message: string
  severity: 'error' | 'warning'
  suggestion?: string
}

export interface TaskValidationResultDto {
  valid: boolean
  errors: TaskValidationIssueDto[]
  warnings: TaskValidationIssueDto[]
  /** Pre-flight estimate: total nodes and how many sessions a run would spawn. */
  estimate?: { nodeCount: number; sessionNodeCount: number }
}

/**
 * Planning fields a task create carries onto its orchestrator session.
 *
 * A session IS the work item and IS the calendar entry — both projections read the
 * same rows — so the editor that creates one has to be able to say when the work is
 * planned for, not only what the work is. Without this the Task Definition editor
 * could create the task but not place it, and the calendar's "create here" gesture
 * would have nowhere to put the slot the user drew.
 *
 * Plan values use the store's existing grammar: `YYYY-MM-DD`, or
 * `YYYY-MM-DDTHH:mm` for a timed entry. Every field is optional; an explicit
 * `null` clears, and an absent field is left untouched.
 */
export interface TaskPlanningInput {
  startAt?: string | null
  dueAt?: string | null
  /** Workspace status id for the orchestrator session. */
  statusId?: string
  /** 0–100. */
  progress?: number | null
  isMilestone?: boolean
  /** Parent session id, for a task nested under another. */
  parentId?: string | null
  /** Sessions this one depends on; the timeline draws them as links. */
  dependencyIds?: string[]
}

export interface TaskCreateRequest {
  /** Stable per publication attempt; retries keep it, changed intent uses a new id. */
  operationId?: string
  /** task.yaml source text (authoritative). */
  yaml: string
  /**
   * When this YAML was authored by a `tasks:generate` orchestrator, the id of that hidden
   * draft session. tasks:create promotes it in place (clears taskDraft, binds taskSlug)
   * instead of minting a second top-level session — preventing duplicate board tiles (#bug1).
   * Only honored when the draft is still unadopted and its slug matches; otherwise ignored.
   */
  orchestratorSessionId?: string
  /**
   * Edit-mode bind: the id of an existing, board-visible session (e.g. a quick-add tile) that the
   * user is saving this spec onto. tasks:create calls `bindExistingSessionToTask` and HARD-ERRORS
   * if the bind fails — it must never fall through to minting a fresh orchestrator (that would
   * leave a duplicate tile). Distinct from `orchestratorSessionId`, which adopts a hidden draft.
   */
  attachToExistingSession?: string
  /** When the work is planned for. Applied to the orchestrator session on every create path. */
  planning?: TaskPlanningInput
}

export interface TaskCreateResult {
  /** Non-fatal label/source setup failures; creation has still completed. */
  warnings?: string[]
  /** Empty string when validation failed — inspect `validation`. */
  slug: string
  /** The persistent parent/orchestrator session (author + final verifier). */
  orchestratorSessionId: string
  validation: TaskValidationResultDto
  /**
   * Resolved id of the reserved "Task" label applied to the orchestrator. May differ from the
   * literal 'task' (a user-owned label with that name forces a fresh slug like 'task-2'), so
   * navigation/filtering MUST use this id. Undefined when label application failed (fail-soft).
   */
  taskLabelId?: string
}

export interface TaskGenerateRequest {
  /** Natural-language goal the orchestrator turns into a task.yaml DAG. */
  goal: string
  /** Optional working title for the task / orchestrator session. */
  title?: string
  /** Optional model for the orchestrator session (defaults to the session default). */
  model?: string
  /** Optional working directory for the orchestrator session (defaults to project/workspace cwd). */
  cwd?: string
  /** Project to bind the draft orchestrator to, so it authors against the project's `<project_context>`. */
  projectId?: string
  /**
   * LLM connection slug that serves `model`. Required for non-default (e.g. pi/*) models — without it
   * the authoring turn can't resolve a backend and completes instantly with no output (invalid spec).
   */
  llmConnection?: string
  /** Task-level source slugs the draft orchestrator may author against (omitted → workspace default). */
  enabledSourceSlugs?: string[]
  /** Permission mode for the draft orchestrator, so its authoring turn matches the task's chosen
   *  autonomy from the start instead of running at the workspace default until adoption. */
  permissionMode?: PermissionMode
}

/**
 * Synchronous ack for `tasks:generate`. The orchestrator session is created immediately
 * (cheap) and returned right away; the authored spec arrives later via the `tasks:generated`
 * push event. This keeps the RPC well under the uniform client timeout even when authoring
 * takes longer than the request budget.
 */
export interface TaskGenerateAck {
  /** The persistent orchestrator session, reachable immediately so its work is never lost. */
  orchestratorSessionId: string
}

export interface TaskGenerateResult {
  /** The persistent orchestrator session that authored the spec (also handles revisions). */
  orchestratorSessionId: string
  /** Slug of the authored spec; empty when generation produced an invalid spec. */
  slug: string
  /** Parsed TaskSpec when valid (consumers cast to TaskSpec from @phaneris/shared/tasks). */
  spec?: unknown
  /** The raw task.yaml the orchestrator produced — shown and editable in the editor. */
  yaml: string
  validation: TaskValidationResultDto
  /** Set when generation failed before producing a spec (e.g. orchestrator turn errored/timed out). */
  error?: string
}

export interface TaskRunRequest {
  slug: string
  runId?: string
  orchestratorSessionId?: string
  params?: Record<string, unknown>
}

export interface TaskNodeRunStateDto {
  id: string
  /** pending | running | done | failed | cancelled | skipped */
  state: string
  sessionId?: string
  attempt: number
}

export interface TaskRunSnapshotDto {
  slug: string
  runId: string
  taskId: string
  /** running | paused | verifying | stopped | completed | failed */
  status: string
  orchestratorSessionId?: string
  nodes: TaskNodeRunStateDto[]
  /** Sum of each child's (input + output) tokens observed at completion. */
  tokensUsed: number
}

export interface TaskGetResult {
  slug: string
  validation: TaskValidationResultDto
  /** The parsed TaskSpec (from @phaneris/shared/tasks) when valid; consumers cast. */
  spec?: unknown
  /** Active run snapshot when a runId was supplied and known; otherwise null. */
  run?: TaskRunSnapshotDto | null
}

/** One subtask's outcome in a completed/persisted run, for the editor's Results tab. */
export interface TaskResultNodeDto {
  id: string
  title: string
  /** pending | running | done | failed | cancelled | skipped */
  state: string
  /** The child session that ran this node, recovered from the run log (drill-in link). */
  sessionId?: string
  /** The node's recorded final output text (from nodes/<id>.json), when present. */
  output?: string
}

/** One verifier verdict as shown in the Results view. */
export interface TaskVerdictDto {
  result: 'pass' | 'fail' | 'unparsed'
  reason?: string
  nodes?: string[]
  /**
   * `decision` when the verdict was read out of a reply without a VERDICT line by the decision
   * model (opt-in layer); absent for a parsed VERDICT line. The UI marks inferred verdicts.
   */
  via?: 'parsed' | 'decision'
  /** Decision-model verdicts only: confidence of the winning option (0..1). */
  confidence?: number
}

/**
 * Storage-backed read of a task run's outcome — verdict + per-node final output, recovered from
 * the persisted run artifacts (run-log.jsonl, nodes/<id>.json, per-run spec.json snapshot). Unlike
 * `TaskRunSnapshotDto` this survives restart and does not require an active in-memory run.
 */
export interface TaskResultsDto {
  slug: string
  /** The run inspected; null when the task has never been run. */
  runId: string | null
  /** All run ids for this task (newest last), for a run picker. */
  runIds: string[]
  /** The most recent verdict (kept for back-compat with single-verdict consumers). */
  verdict?: TaskVerdictDto
  /** Every verdict in order (a FAIL→repair loop produces several), for the Results history view. */
  verdicts?: TaskVerdictDto[]
  /** Repair-loop accounting: attempts consumed (= count of FAIL verdicts) and the resolved cap. */
  repair?: { used: number; max: number }
  /** Terminal run status recovered from the run-log (completed | failed | stopped | …). */
  runStatus?: string
  /** The run's acceptance criteria (from the per-run spec snapshot), shown above the verdict. */
  acceptanceCriteria?: string
  nodes: TaskResultNodeDto[]
}

export interface PermissionModeState {
  permissionMode: PermissionMode
  previousPermissionMode?: PermissionMode
  transitionDisplay?: string
  modeVersion: number
  changedAt: string
  changedBy: 'user' | 'system' | 'restore' | 'automation' | 'unknown'
}

// ---------------------------------------------------------------------------
// Session events (main → renderer)
// ---------------------------------------------------------------------------

// turnId: Correlation ID from the API's message.id, groups all events in an assistant turn
export type SessionEvent =
  | { type: 'turn_settled'; sessionId: string; turnResult: import('@phaneris/core').AssistantTurnResult }
  | { type: 'input_started'; sessionId: string; inputMessageIds: string[] }
  | { type: 'input_settled'; sessionId: string; inputMessageIds: string[]; reason: 'complete' | 'interrupted' | 'error' | 'timeout'; finalText?: string; turnResult?: import('@phaneris/core').AssistantTurnResult }
  | { type: 'text_discard'; sessionId: string; turnId: string }
  | { type: 'retry'; sessionId: string; phase: 'backoff'; message: string }
  | { type: 'retry'; sessionId: string; phase: 'active' | 'end' }
  | { type: 'text_delta'; sessionId: string; delta: string; turnId?: string }
  | { type: 'thinking_delta'; sessionId: string; delta: string; turnId: string; blockIndex: number; complete?: boolean }
  | { type: 'text_complete'; sessionId: string; text: string; isIntermediate?: boolean; turnId?: string; parentToolUseId?: string; timestamp?: number; messageId?: string; usage?: PiUsage; requestSeq?: number; promptSnapshot?: string; contextSnapshot?: import('@phaneris/core/types').RequestContextSnapshot; assistantMetrics?: AssistantMetrics; outputBlocks?: TrajectorySourceBlock[]; durableOperationId?: string; durableSeq?: number; assistantTaskDispatches?: Message['assistantTaskDispatches'] }
  | { type: 'tool_start'; sessionId: string; toolName: string; toolUseId: string; toolInput: Record<string, unknown>; toolIntent?: string; toolDisplayName?: string; toolDisplayMeta?: ToolDisplayMeta; turnId?: string; parentToolUseId?: string; timestamp?: number; durableOperationId?: string; durableSeq?: number }
  | { type: 'tool_result'; sessionId: string; toolUseId: string; toolName: string; result: string; turnId?: string; parentToolUseId?: string; isError?: boolean; timestamp?: number; durationMs?: number; durableOperationId?: string; durableSeq?: number }
  | { type: 'error'; sessionId: string; error: string; timestamp?: number }
  | { type: 'typed_error'; sessionId: string; retryInputId?: string; deliveryOnly?: boolean; error: TypedError; timestamp?: number }
  | { type: 'complete'; sessionId: string; tokenUsage?: Session['tokenUsage']; hasUnread?: boolean; backgroundTasksAlive?: boolean; fullUsage?: PiUsage }
  | { type: 'interrupted'; sessionId: string; message?: Message; queuedMessages?: string[] }
  | { type: 'status'; sessionId: string; message: string; statusType?: 'compacting' }
  | { type: 'compaction_start'; sessionId: string; reason: 'manual' | 'threshold' | 'overflow' }
  | { type: 'compaction_end'; sessionId: string; reason: 'manual' | 'threshold' | 'overflow'; aborted: boolean; willRetry: boolean; errorMessage?: string }
  | { type: 'info'; sessionId: string; message: string; messageId?: string; commission?: Message['commission']; statusType?: 'compaction_complete'; level?: 'info' | 'warning' | 'error' | 'success'; timestamp?: number }
  | { type: 'title_generated'; sessionId: string; title: string }
  | { type: 'title_regenerating'; sessionId: string; isRegenerating: boolean }
  | { type: 'async_operation'; sessionId: string; isOngoing: boolean }
  | { type: 'working_directory_changed'; sessionId: string; workingDirectory: string }
  | { type: 'permission_request'; sessionId: string; request: PermissionRequest }
  | { type: 'credential_request'; sessionId: string; request: CredentialRequest }
  | { type: 'ask_user_request'; sessionId: string; request: AskUserRequest }
  | { type: 'input_request_resolved'; sessionId: string; requestId: string }
  | { type: 'permission_mode_changed'; sessionId: string; permissionMode: PermissionMode; previousPermissionMode?: PermissionMode; transitionDisplay?: string; modeVersion?: number; changedAt?: string; changedBy?: PermissionModeState['changedBy'] }
  | { type: 'plan_submitted'; sessionId: string; message: Message }
  | { type: 'sources_changed'; sessionId: string; enabledSourceSlugs: string[] }
  /**
   * The session's single active-plugin slot changed (D12). `pluginName` is null
   * when the slot was cleared. Sent alongside `sources_changed` — activation
   * pre-enables the plugin's sources, so the two always move together.
   */
  | { type: 'active_plugin_changed'; sessionId: string; pluginName: string | null; unusableSources: string[] }
  | { type: 'labels_changed'; sessionId: string; labels: string[] }
  | { type: 'project_id_changed'; sessionId: string; projectId: string | null }
  | { type: 'connection_changed'; sessionId: string; connectionSlug: string; supportsBranching?: boolean }
  | { type: 'task_backgrounded'; sessionId: string; toolUseId: string; taskId: string; intent?: string; turnId?: string; kind?: 'workflow' | 'task'; workflowId?: string }
  | { type: 'shell_backgrounded'; sessionId: string; toolUseId: string; shellId: string; intent?: string; command?: string; turnId?: string }
  | { type: 'task_progress'; sessionId: string; toolUseId: string; elapsedSeconds: number; turnId?: string }
  | { type: 'task_completed'; sessionId: string; taskId: string; status: 'completed' | 'failed' | 'stopped'; outputFile?: string; summary?: string; turnId?: string; toolUseId?: string; launchedHere?: boolean }
  | { type: 'workflow_agent_completed'; sessionId: string; workflowId: string; agentId: string; turnId?: string }
  | { type: 'shell_killed'; sessionId: string; shellId: string }
  | { type: 'user_message'; sessionId: string; message: Message; status: 'accepted' | 'queued' | 'processing'; optimisticMessageId?: string; receptionOnly?: boolean }
  | { type: 'session_flagged'; sessionId: string }
  | { type: 'session_unflagged'; sessionId: string }
  | { type: 'session_archived'; sessionId: string }
  | { type: 'session_unarchived'; sessionId: string }
  | { type: 'name_changed'; sessionId: string; name?: string }
  | { type: 'session_model_changed'; sessionId: string; model: string | null }
  | { type: 'session_status_changed'; sessionId: string; sessionStatus: SessionStatus }
  | { type: 'session_metadata_changed'; sessionId: string; changes: Partial<Pick<Session, 'hasUnread' | 'lastReadMessageId' | 'assistantTurn' | 'workerPermissionMode' | 'taskNodeCount' | 'kanbanColumn' | 'taskDraft' | 'taskSlug' | 'projectId' | 'thinkingLevel' | 'activePlugin' | 'contextPolicy' | 'contextHandoff' | 'handoffRootSessionId' | 'handoffFromSessionId' | 'handoffSequence' | 'description' | 'acceptanceCriteria' | 'startAt' | 'dueAt' | 'progress' | 'dependencySessionIds' | 'isMilestone' | 'parentSessionId'>> }
  | { type: 'session_deleted'; sessionId: string }
  | { type: 'session_created'; sessionId: string }
  | { type: 'session_shared'; sessionId: string; sharedUrl: string }
  | { type: 'session_unshared'; sessionId: string }
  | { type: 'auth_request'; sessionId: string; message: Message; request: SharedAuthRequest }
  | { type: 'auth_completed'; sessionId: string; requestId: string; success: boolean; cancelled?: boolean; error?: string }
  | { type: 'source_activated'; sessionId: string; sourceSlug: string; originalMessage: string }
  | { type: 'usage_update'; sessionId: string; tokenUsage: NonNullable<Session['tokenUsage']>; full?: PiUsage }
  /** Authoritative occupancy, sent before the terminal `complete` of a turn. */
  | { type: 'context_usage'; sessionId: string; contextUsage: ContextUsageSnapshot }
  | { type: 'message_annotations_updated'; sessionId: string; messageId: string; annotations: AnnotationV1[] }
  | { type: 'working_directory_error'; sessionId: string; error: string }

export type PendingInputRequest = Extract<SessionEvent, { type: 'permission_request' | 'ask_user_request' | 'credential_request' }>

export interface SendMessageReceipt {
  accepted: true
  messageId: string
  sessionId?: string
}

export interface SubmittedReferences {
  /** Removed only on a matching acceptance. The draft ids never replace the snapshot. */
  readerFollowUps?: import('./reader-follow-ups').SubmittedReaderFollowUps
  references?: import('@phaneris/core/types').MessageReferences
}

export interface SendMessageOptions extends SubmittedReferences {
  /** Explicit turn-level choice; does not rewrite the session's saved preference. */
  thinkingLevel?: ThinkingLevel
  /** Explicit input selection; omit to continue the task's selection, [] clears it. */
  skillSlugs?: string[]
  badges?: ContentBadge[]
  optimisticMessageId?: string
  /** Stable identity across transport retries of the same input. */
  clientInputId?: string
  /**
   * When true, the message drives a turn (reaches the model) but is marked
   * `hidden` on the persisted `Message` so it never renders as a transcript
   * bubble. Used for system-generated nudges (e.g. WS2 background-task-completion
   * surfacing) that should wake the agent without looking user-authored.
   */
  hidden?: boolean
}

// ---------------------------------------------------------------------------
// Session commands (consolidated operations)
// ---------------------------------------------------------------------------

export type SessionCommand =
  | { type: 'flag' }
  | { type: 'unflag' }
  | { type: 'archive' }
  | { type: 'unarchive' }
  | { type: 'rename'; name: string }
  | { type: 'setSessionStatus'; state: SessionStatus }
  | { type: 'markRead' }
  | { type: 'markUnread' }
  | { type: 'setActiveViewing'; workspaceId: string }
  | { type: 'setPermissionMode'; mode: PermissionMode }
  | { type: 'setContextPolicy'; policy: import('../agent/context-policy').ContextPolicy | null }
  | { type: 'retryContextHandoff' }
  | { type: 'retrySavedInput'; inputId: string }
  | { type: 'getPendingInputRequests' }
  | { type: 'recoverImageContext' }
  | { type: 'setThinkingLevel'; level: ThinkingLevel }
  | { type: 'updateWorkingDirectory'; dir: string }
  | { type: 'setSources'; sourceSlugs: string[] }
  | { type: 'setActivePlugin'; pluginName: string | null }
  | { type: 'setLabels'; labels: string[] }
  | { type: 'setProjectId'; projectId: string | null }
  | { type: 'setKanbanColumn'; column: string | null }
  | { type: 'updatePlanning'; patch: {
      description?: string | null
      acceptanceCriteria?: string | null
      startAt?: string | null
      dueAt?: string | null
      progress?: number | null
      dependencySessionIds?: string[]
      parentSessionId?: string | null
      isMilestone?: boolean
    } }
  | { type: 'showInFinder' }
  | { type: 'copyPath' }
  | { type: 'shareToViewer' }
  | { type: 'updateShare' }
  | { type: 'revokeShare' }
  | { type: 'refreshTitle' }
  | { type: 'setConnection'; connectionSlug: string }
  | { type: 'setPendingPlanExecution'; planPath: string; draftInputSnapshot?: string; planMessageId?: string }
  | { type: 'markCompactionComplete' }
  | { type: 'markPendingPlanExecutionDispatched' }
  | { type: 'clearPendingPlanExecution' }
  | { type: 'addAnnotation'; messageId: string; annotation: AnnotationV1 }
  | { type: 'removeAnnotation'; messageId: string; annotationId: string }
  | { type: 'updateAnnotation'; messageId: string; annotationId: string; patch: Partial<AnnotationV1> }

export type MessageAnnotationCommand = Extract<SessionCommand, {
  type: 'addAnnotation' | 'removeAnnotation' | 'updateAnnotation'
}>

export interface NewChatActionParams {
  input?: string
  name?: string
}

// ---------------------------------------------------------------------------
// Permission / credential types
// ---------------------------------------------------------------------------

export type { BasePermissionRequest }

/**
 * Permission request with session context (for multi-session Electron app)
 */
export interface PermissionRequest extends BasePermissionRequest {
  risks?: import('@phaneris/core/types').PermissionRisk[]
  sessionId: string
}

export interface PermissionResponseOptions {
  rememberForMinutes?: number
}

/**
 * Ask-user question request with session context.
 *
 * Re-exported from `@phaneris/core/types` (the runtime shape both the agent and
 * the renderer already share); the renderer receives it on the
 * `ask_user_request` session event and answers over
 * `sessions:respondToAskUser`.
 */
export type { AskUserRequest, AskUserResponse, AskUserQuestion, AskUserAnswerItem } from '@phaneris/core/types'

// Re-export for handler convenience
export type { SharedCredentialInputMode as CredentialInputMode }
export type CredentialRequest = SharedCredentialAuthRequest
export type { SharedAuthRequest as AuthRequest }

export interface CredentialResponse {
  type: 'credential'
  value?: string
  username?: string
  password?: string
  headers?: Record<string, string>
  cancelled: boolean
}

// ---------------------------------------------------------------------------
// Directory browsing types (remote mode)
// ---------------------------------------------------------------------------

/** Server-side directory listing result (for remote directory browsing). */
export interface DirectoryListingResult {
  /** Normalized absolute path of the listed directory (after resolve(), not symlink-resolved). */
  currentPath: string
  /** Parent directory path, or null if at root. */
  parentPath: string | null
  /** Pre-split breadcrumb segments for display (computed server-side). */
  breadcrumbs: Array<{ name: string; path: string }>
  /** Server platform info. */
  platform: 'win32' | 'darwin' | 'linux'
  /** Whether the server truncated the directory list for safety/performance. */
  truncated: boolean
  /** Total number of matching child directories before truncation. */
  totalEntries: number
  /** Child directory entries. */
  entries: Array<{ name: string; path: string; isSymlink: boolean }>
}

// ---------------------------------------------------------------------------
// File types
// ---------------------------------------------------------------------------

export interface FileAttachment {
  type: 'image' | 'text' | 'pdf' | 'office' | 'audio' | 'unknown'
  path: string
  name: string
  mimeType: string
  base64?: string
  text?: string
  size: number
  thumbnailBase64?: string
}

export interface SessionFile {
  name: string
  path: string
  type: 'file' | 'directory'
  size?: number
  children?: SessionFile[]
}

/** Files surfaced for a session: durable task assets or the active work folder. */
export type SessionFileScope = 'session' | 'working'

export interface FileSearchResult {
  name: string
  path: string
  type: 'file' | 'directory'
  relativePath: string
}

// ---------------------------------------------------------------------------
// LLM connection types
// ---------------------------------------------------------------------------

/**
 * Resolved Anthropic OAuth identity (issue #838), captured from the
 * token-exchange response. Shape mirrors `ClaudeOAuthIdentity` in
 * `auth/claude-oauth.ts`; kept in the protocol layer so DTOs stay decoupled
 * from the auth module. All fields optional and fail-soft.
 */
export interface ClaudeOAuthIdentityDto {
  account?: { uuid?: string; emailAddress?: string }
  organization?: { uuid?: string; name?: string }
}

export interface LlmConnectionSetup {
  slug: string
  /** Creation details for a client-generated slug outside the built-in templates. */
  create?: { name: string }
  /** Set the default in the same commit as a successful setup. */
  makeDefault?: boolean
  credential?: string
  baseUrl?: string | null
  brandId?: string
  defaultModel?: string | null
  utilityModel?: string | null
  models?: string[] | null
  piAuthProvider?: string
  modelSelectionMode?: 'automaticallySyncedFromProvider' | 'userDefined3Tier'
  /** When true, reject setup if the connection doesn't already exist (reauth guard). */
  updateOnly?: boolean
  /** Custom endpoint protocol for arbitrary OpenAI/Anthropic-compatible APIs */
  customEndpoint?: CustomEndpointConfig
  /** IAM credentials for Pi+Bedrock (piAuthProvider='amazon-bedrock') connections */
  iamCredentials?: {
    accessKeyId: string
    secretAccessKey: string
    sessionToken?: string
  }
  /** AWS region for Pi+Bedrock connections */
  awsRegion?: string
  /** Bedrock authentication method — determines auth type for Pi+Bedrock connections */
  bedrockAuthMethod?: 'iam_credentials' | 'environment'
  /**
   * Resolved Anthropic OAuth identity (issue #838), threaded through setup so it
   * persists for both new and re-auth connections. Optional and fail-soft.
   */
  oauthIdentity?: ClaudeOAuthIdentityDto
}

export interface TestLlmConnectionParams {
  provider: LlmProviderType
  apiKey: string
  /**
   * Slug of the connection being edited. Lets the server resolve the masked
   * GET_API_KEY placeholder back to the stored credential for the test
   * (craft-agents-oss#1048).
   */
  connectionSlug?: string
  baseUrl?: string
  model?: string
  piAuthProvider?: string
  /** Optional custom endpoint protocol hint so setup tests mirror runtime routing */
  customEndpoint?: CustomEndpointConfig
}

export interface TestLlmConnectionResult {
  success: boolean
  error?: string
  errorCode?: 'model_discovery_failed'
  notice?: 'no_models' | 'billing_required'
  /** Account or endpoint catalog. An empty list means discovery found no chat models. */
  models?: string[]
  defaultModel?: string
}

// ---------------------------------------------------------------------------
// Source / skill types
// ---------------------------------------------------------------------------

export interface SkillFile {
  name: string
  type: 'file' | 'directory'
  size?: number
  children?: SkillFile[]
}

export interface OAuthResult {
  success: boolean
  error?: string
}

export interface McpValidationResult {
  success: boolean
  error?: string
  tools?: string[]
}

export interface McpToolWithPermission {
  name: string
  description?: string
  allowed: boolean
}

export interface McpToolsResult {
  success: boolean
  error?: string
  tools?: McpToolWithPermission[]
}

// ---------------------------------------------------------------------------
// Search types
// ---------------------------------------------------------------------------

export interface SessionSearchMatch {
  sessionId: string
  lineNumber: number
  snippet: string
}

export interface SessionSearchResult {
  sessionId: string
  matchCount: number
  matches: SessionSearchMatch[]
}

// ---------------------------------------------------------------------------
// Session result types
// ---------------------------------------------------------------------------

export interface UnreadSummary {
  totalUnreadSessions: number
  byWorkspace: Record<string, number>
  hasUnreadByWorkspace: Record<string, boolean>
}

export interface MarkAllReadResult {
  changedIds: string[]
  failedIds: string[]
}

export interface ShareResult {
  success: boolean
  url?: string
  error?: string
}

export interface RefreshTitleResult {
  success: boolean
  title?: string
  error?: string
}

// ---------------------------------------------------------------------------
// Plan types
// ---------------------------------------------------------------------------

export interface PlanStep {
  id: string
  description: string
  tools?: string[]
  status?: 'pending' | 'in_progress' | 'completed' | 'failed' | 'skipped'
}

export interface Plan {
  id: string
  title: string
  summary?: string
  steps: PlanStep[]
  questions?: string[]
  state?: 'creating' | 'refining' | 'ready' | 'executing' | 'completed' | 'cancelled'
  createdAt?: number
  updatedAt?: number
}

// ---------------------------------------------------------------------------
// System types
// ---------------------------------------------------------------------------

export interface GitBashStatus {
  found: boolean
  path: string | null
  platform: 'win32' | 'darwin' | 'linux'
}

export interface UpdateInfo {
  available: boolean
  currentVersion: string
  latestVersion: string | null
  downloadState: 'idle' | 'downloading' | 'ready' | 'installing' | 'error'
  downloadProgress: number
  error?: string
  /**
   * Whether this build can receive updates at all.
   *
   * False when no update feed is configured — electron-updater reads its feed
   * from `app-update.yml`, which only exists when the packaging config declares
   * a `publish` target. Without this flag the renderer cannot distinguish "I
   * checked and you are current" from "I have nowhere to check", and reported
   * the second as the first.
   */
  selfUpdateEnabled: boolean
}

// ---------------------------------------------------------------------------
// Workspace types
// ---------------------------------------------------------------------------

export interface WorkspaceSettings {
  assistantMemory?: import('../workspaces/types').AssistantMemoryPolicy
  name?: string
  model?: string
  permissionMode?: PermissionMode
  cyclablePermissionModes?: PermissionMode[]
  thinkingLevel?: ThinkingLevel
  workingDirectory?: string
  localMcpEnabled?: boolean
  /** Missing means the scheduler's default is in effect. */
  assistantTaskConcurrency?: number
  readonly assistantTaskConcurrencyDefault?: number
  defaultLlmConnection?: string
  enabledSourceSlugs?: string[]
  /** Workspace-level prompt chips (max 3); validated by the settings RPC. */
  chatStarters?: Array<{ label: string; prompt: string }>
}

// ---------------------------------------------------------------------------
// Auth result types
// ---------------------------------------------------------------------------

export interface ClaudeOAuthResult {
  success: boolean
  token?: string
  error?: string
  /**
   * Resolved Anthropic identity (issue #838), forwarded to the renderer so it
   * can thread it into the SETUP payload (which is what persists it). Present
   * only when the token-exchange response carried identity.
   */
  identity?: ClaudeOAuthIdentityDto
}

// ---------------------------------------------------------------------------
// Automation types
// ---------------------------------------------------------------------------

export type TestAutomationAction =
  | import('../automations/types').MessageAction
  | { type: 'prompt'; prompt: string; llmConnection?: string; model?: string; thinkingLevel?: ThinkingLevel }
  | { type: 'webhook'; url: string; method?: string; headers?: Record<string, string>; bodyFormat?: 'json' | 'form' | 'raw'; body?: unknown; captureResponse?: boolean; auth?: { type: 'basic'; username: string; password: string } | { type: 'bearer'; token: string } }
  | { type: 'script'; script: string; args?: string[]; runtime?: 'bun' | 'node' | 'python3'; timeoutMs?: number; page?: string }

export interface TestAutomationPayload {
  workspaceId: string
  automationId?: string
  automationName?: string
  actions: TestAutomationAction[]
  permissionMode?: PermissionMode
  labels?: string[]
  /** Forwarded from the matcher; routes test-run sessions into a Telegram topic when paired. */
  telegramTopic?: string
}

export type TestAutomationActionResult =
  | { type: 'message'; success: boolean; preview: true; channelId: string; error?: string; duration: number }
  | { type: 'prompt'; success: boolean; stderr?: string; sessionId?: string; duration: number }
  | { type: 'webhook'; success: boolean; url: string; statusCode: number; error?: string; duration: number }
  | { type: 'script'; success: boolean; script: string; exitCode: number | null; stdout?: string; error?: string; duration: number }

export interface TestAutomationResult {
  actions: TestAutomationActionResult[]
}

// ---------------------------------------------------------------------------
// Window types
// ---------------------------------------------------------------------------

export type WindowCloseRequestSource = 'keyboard-shortcut' | 'window-button' | 'unknown'

export interface WindowCloseRequest {
  source: WindowCloseRequestSource
}

// ---------------------------------------------------------------------------
// Browser / navigation types (data shapes used by BroadcastEventMap)
// ---------------------------------------------------------------------------

export interface BrowserInstanceInfo {
  id: string
  url: string
  title: string
  favicon: string | null
  isLoading: boolean
  canGoBack: boolean
  canGoForward: boolean
  boundSessionId: string | null
  ownerType: 'session' | 'manual'
  ownerSessionId: string | null
  isVisible: boolean
  agentControlActive: boolean
  themeColor: string | null
  /**
   * Workspace that owns this browser instance, or `null` for unbound manual
   * windows. Renderers filter the tab strip / status badge by `activeWorkspaceId`
   * so a session in workspace A doesn't see windows opened by workspace B.
   * Missing/null entries always pass the filter — this keeps older renderers
   * and main processes that pre-date the field working unchanged.
   */
  workspaceId?: string | null
  /**
   * Last page-load failure, or `null` while the page loads normally. `code` is
   * the Chromium error code (`-1` for a renderer-process crash); `description`
   * is a hardcoded English string that includes the URL that triggered the
   * failure. Cleared on the next load start / finish / navigation.
   */
  loadError?: { code: number; description: string } | null
}

export interface DeepLinkNavigation {
  view?: string
  tabType?: string
  tabParams?: Record<string, string>
  action?: string
  actionParams?: Record<string, string>
  /** Legacy sidebar target, migrated by the desktop renderer to a Workbench item. */
  rightSidebar?: string
}

// ---------------------------------------------------------------------------
// Calendar entries (a projection of Session planning fields)
// ---------------------------------------------------------------------------

/**
 * A calendar entry — the time projection of one Session's planning fields.
 *
 * This is NOT a standalone store: there is no `calendar/entries.json` and no
 * separate persistence. `calendar:list` maps every visible Session carrying a
 * date, `calendar:create` creates a Session, and `calendar:delete` clears that
 * Session's dates. Entries are therefore a strict subset of `WorkItem` (they
 * lack `statusId`, `progress`, `isMilestone`, `parentId` and `columnId`), which
 * is why the calendar cannot render status or progress without reading the
 * work-item projection instead.
 */
export interface CalendarEntry {
  id: string
  /** Entry title (also used as the initial prompt when creating a conversation). */
  title: string
  /** Local calendar day (YYYY-MM-DD). */
  date: string
  /** Inclusive local end day for multi-day plans. */
  endDate?: string
  /** Optional start time (HH:MM). Absent = all-day entry. */
  time?: string
  /** Optional end time (HH:MM). Timed entries default to one hour when absent. */
  endTime?: string
  /** Explicit all-day state. Legacy entries infer this from the absence of `time`. */
  allDay?: boolean
  /** Optional note body. */
  note?: string
  /** Optional Project Management scope; absent entries appear only in workspace aggregate. */
  projectId?: string
  createdAt: number
  updatedAt: number
}

/** Payload for creating/updating a calendar entry. */
export interface CalendarEntryInput {
  title: string
  /** Local calendar day (YYYY-MM-DD). */
  date: string
  endDate?: string
  time?: string
  endTime?: string
  allDay?: boolean
  note?: string
  projectId?: string
}

export interface TerminalInfo {
  id: string
  workspaceId: string
  cwd: string
  shell: string
  running: boolean
  exitCode?: number
  output: string
}

export interface TerminalCreateOptions {
  workspaceId: string
  cwd: string
  cols?: number
  rows?: number
}

export interface TerminalDataEvent { id: string; data: string }
export interface TerminalExitEvent { id: string; exitCode: number; signal?: number }
export interface TerminalReadResult { terminalId: string; cwd: string; running: boolean; text: string; truncated: boolean }


/** Canonical, permission-checked target for every file-open entry point. */
export interface ResolvedFileTarget {
  modifiedAt?: number
  location?: { line?: number; column?: number; page?: number }
  artifact?: { artifactId: string; revision: string; sessionId: string }
  path: string
  type: 'file' | 'directory'
  size: number
  mimeType: string
}

export interface BrowserSecurityChallenge {
  /** A blocking challenge from a known provider: the user has to solve it. */
  detected: boolean
  /** Provider behind the evidence ('cloudflare', 'google', 'hcaptcha', …), or 'none'. */
  provider: string
  /** Evidence seen, including context that never decides a verdict. */
  signals: string[]
  /** Evidence too weak for a hand-off, e.g. a visible Turnstile widget: worth a note only. */
  suspected?: boolean
}
