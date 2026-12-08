/**
 * Event Processor Types
 *
 * Defines the state and event types for the centralized event processor.
 * All agent events flow through a single pure function for consistent state transitions.
 */

import type { Session, SessionEvent, Message, PermissionRequest, CredentialRequest, AskUserRequest, TypedError, PermissionMode, SessionStatus, AuthRequest, ToolDisplayMeta } from '../../shared/types'
import type { PiUsage, AssistantMetrics, TrajectorySourceBlock, ContextUsageSnapshot } from '@phaneris/core/types'

/** Explicit SDK retry boundaries; keep their transport shape authoritative. */
export type TextDiscardEvent = Extract<SessionEvent, { type: 'text_discard' }>
export type ThinkingDeltaEvent = Extract<SessionEvent, { type: 'thinking_delta' }>
export type RetryEvent = Extract<SessionEvent, { type: 'retry' }>

/**
 * Streaming state for a session - replaces streamingTextRef
 */
export interface StreamingState {
  /** Validated against the current array before use; other events may insert messages. */
  messageIndex?: number
  messageId?: string
  content: string
  turnId?: string
  parentToolUseId?: string
}

/**
 * Complete state for a session - combines session + streaming
 */
export interface SessionState {
  session: Session
  streaming: StreamingState | null
  /** Highest canonical runtime fact consumed by this projection. */
  durableCursor?: number
}

/**
 * Text delta event - streaming text content
 */
export interface TextDeltaEvent {
  type: 'text_delta'
  sessionId: string
  delta: string
  turnId?: string
}

/**
 * Text complete event - finalizes streaming text
 */
export interface TextCompleteEvent {
  type: 'text_complete'
  sessionId: string
  text: string
  turnId?: string
  isIntermediate?: boolean
  parentToolUseId?: string
  /** Timestamp from main process for consistent ordering with session.jsonl */
  timestamp?: number
  /** Authoritative message ID from main process for persistence/branching parity */
  messageId?: string
  /** Full provider usage breakdown (Pi SDK) for per-request trajectory buckets. */
  usage?: PiUsage
  /** Per-session request ordinal for request-header grouping in the trajectory view. */
  requestSeq?: number
  /** Effective system prompt at this request (trajectory prompt diff). */
  promptSnapshot?: string
  /** Compact request-time manifest of actual model context composition. */
  contextSnapshot?: import('@phaneris/core/types').RequestContextSnapshot
  /** Wall-clock step metrics (TTFT / decoding) for trajectory timing. */
  assistantMetrics?: AssistantMetrics
  /** Structured content blocks in model order (trajectory details panel). */
  outputBlocks?: TrajectorySourceBlock[]
  assistantTaskDispatches?: Message['assistantTaskDispatches']
  durableOperationId?: string
  durableSeq?: number
}

/**
 * Tool start event - begins tool execution
 * Field names match SessionEvent from shared/types.ts
 */
export interface ToolStartEvent {
  type: 'tool_start'
  sessionId: string
  toolUseId: string
  toolName: string
  toolInput?: Record<string, unknown>
  /** Timestamp from main process for consistent ordering */
  timestamp?: number
  turnId?: string
  parentToolUseId?: string
  toolIntent?: string
  toolDisplayName?: string
  /** Tool display metadata with base64-encoded icon for viewer compatibility */
  toolDisplayMeta?: ToolDisplayMeta
  durableOperationId?: string
  durableSeq?: number
}

/**
 * Tool result event - completes tool execution
 */
export interface ToolResultEvent {
  type: 'tool_result'
  sessionId: string
  toolUseId: string
  toolName?: string
  result: string
  isError?: boolean
  turnId?: string
  parentToolUseId?: string
  /** Timestamp from main process for consistent ordering */
  timestamp?: number
  /** Wall-clock execution duration in ms (server-measured start→end). */
  durationMs?: number
  durableOperationId?: string
  durableSeq?: number
}

/**
 * Complete event - agent loop finished
 */
export interface CompleteEvent {
  type: 'complete'
  sessionId: string
  tokenUsage?: Session['tokenUsage']
  /** Explicit unread flag - set by main process based on viewing state */
  hasUnread?: boolean
  /**
   * WS2 keep-alive: true when the session's persistent query stays open across
   * turns (`PHANERIS_KEEP_BG_AGENTS_ALIVE`). When set, the turn ending does NOT tear
   * down background sub-agents — so the chip orphan-backstop must NOT fire on this
   * `complete`; a real `task_completed` will arrive when the agent actually finishes.
   */
  backgroundTasksAlive?: boolean
  /** Full provider usage breakdown (Pi SDK) for trajectory usage aggregation. */
  fullUsage?: PiUsage
}

/**
 * Error event - agent error occurred
 */
export interface ErrorEvent {
  type: 'error'
  sessionId: string
  error: string
  code?: string
  title?: string
  details?: string
  original?: string
  /** Timestamp from main process for consistent ordering */
  timestamp?: number
}

/**
 * Permission request event
 * Matches SessionEvent shape from shared/types.ts
 */
export interface PermissionRequestEvent {
  type: 'permission_request'
  sessionId: string
  request: PermissionRequest
}

/**
 * Sources changed event
 */
export interface SourcesChangedEvent {
  type: 'sources_changed'
  sessionId: string
  enabledSourceSlugs: string[]
}

/**
 * Active plugin changed event (D12 single slot)
 */
export interface ActivePluginChangedEvent {
  type: 'active_plugin_changed'
  sessionId: string
  /** null when the slot was cleared. */
  pluginName: string | null
  /**
   * Contributed sources that could not be enabled because they are missing or
   * unauthenticated. Reported rather than swallowed: the plugin is active but
   * part of it is inert, and the user is the only one who can fix that.
   */
  unusableSources: string[]
}

/**
 * Labels changed event
 */
export interface LabelsChangedEvent {
  type: 'labels_changed'
  sessionId: string
  labels: string[]
}

/**
 * Project id changed event (session bound/unbound to a workspace project)
 */
export interface ProjectIdChangedEvent {
  type: 'project_id_changed'
  sessionId: string
  projectId: string | null
}

/**
 * Todo state changed event (external metadata change or agent tool)
 */
export interface SessionStatusChangedEvent {
  type: 'session_status_changed'
  sessionId: string
  sessionStatus?: string
}

/**
 * Session metadata changed event — generic live push for programmatic metadata writes
 * (taskNodeCount, kanbanColumn) that don't ride the header-signature file-watch path.
 */
export interface SessionMetadataChangedEvent {
  type: 'session_metadata_changed'
  sessionId: string
  changes: Partial<Pick<Session, 'assistantTurn' | 'workerPermissionMode' | 'taskNodeCount' | 'kanbanColumn' | 'taskDraft' | 'taskSlug' | 'projectId' | 'thinkingLevel' | 'contextPolicy' | 'contextHandoff'>>
}

/**
 * Session flagged/unflagged events (external metadata change)
 */
export interface SessionFlaggedEvent {
  type: 'session_flagged'
  sessionId: string
}

export interface SessionUnflaggedEvent {
  type: 'session_unflagged'
  sessionId: string
}

/**
 * Session archived/unarchived events (external metadata change)
 */
export interface SessionArchivedEvent {
  type: 'session_archived'
  sessionId: string
}

export interface SessionUnarchivedEvent {
  type: 'session_unarchived'
  sessionId: string
}

/**
 * Session name changed event (external metadata change)
 */
export interface NameChangedEvent {
  type: 'name_changed'
  sessionId: string
  name?: string
}

/**
 * Plan submitted event
 */
export interface PlanSubmittedEvent {
  type: 'plan_submitted'
  sessionId: string
  message: Message
}

/**
 * Typed error event
 */
export interface TypedErrorEvent {
  type: 'typed_error'
  retryInputId?: string
  deliveryOnly?: boolean
  sessionId: string
  error: TypedError
  /** Timestamp from main process for consistent ordering */
  timestamp?: number
}

/**
 * Status event
 */
export interface StatusEvent {
  type: 'status'
  sessionId: string
  message: string
  statusType?: 'compacting'
  /** Timestamp from main process for consistent ordering */
  timestamp?: number
}

/**
 * Info event
 */
export interface InfoEvent {
  commission?: Message['commission']
  type: 'info'
  sessionId: string
  message: string
  messageId?: string
  statusType?: 'compaction_complete'
  level?: 'info' | 'warning' | 'error' | 'success'
  /** Timestamp from main process for consistent ordering */
  timestamp?: number
}

/**
 * Interrupted event
 */
export interface InterruptedEvent {
  type: 'interrupted'
  sessionId: string
  message?: Message
  /** Messages that were queued but not processed — should be restored to input field */
  queuedMessages?: string[]
}

/**
 * Title generated event
 */
export interface TitleGeneratedEvent {
  type: 'title_generated'
  sessionId: string
  title: string
  preview?: string  // First user message preview for sidebar fallback
}

/**
 * Title regenerating event - indicates title regeneration has started/finished
 * Used to show shimmer effect on title during regeneration
 * @deprecated Use AsyncOperationEvent instead
 */
export interface TitleRegeneratingEvent {
  type: 'title_regenerating'
  sessionId: string
  isRegenerating: boolean
}

/**
 * Generic async operation state event
 * Used to show shimmer effect during any async operation (sharing, updating, revoking, title regeneration)
 */
export interface AsyncOperationEvent {
  type: 'async_operation'
  sessionId: string
  isOngoing: boolean
}

/**
 * Working directory changed event (user-initiated via UI)
 */
export interface WorkingDirectoryChangedEvent {
  type: 'working_directory_changed'
  sessionId: string
  workingDirectory: string
}

/**
 * Working directory error event - server rejected the path (cross-platform, not found, etc.)
 */
export interface WorkingDirectoryErrorEvent {
  type: 'working_directory_error'
  sessionId: string
  error: string
}

/**
 * Permission mode changed event
 */
export interface PermissionModeChangedEvent {
  type: 'permission_mode_changed'
  sessionId: string
  permissionMode: PermissionMode
  previousPermissionMode?: PermissionMode
  transitionDisplay?: string
  modeVersion?: number
  changedAt?: string
  changedBy?: 'user' | 'system' | 'restore' | 'automation' | 'unknown'
}

/**
 * Session model changed event
 */
export interface SessionModelChangedEvent {
  type: 'session_model_changed'
  sessionId: string
  model: string | null
}

/**
 * LLM connection changed event - syncs session.llmConnection to renderer
 */
export interface LLMConnectionChangedEvent {
  type: 'connection_changed'
  sessionId: string
  connectionSlug: string
  supportsBranching?: boolean
}

/**
 * Credential request event - prompts user for credentials
 */
export interface CredentialRequestEvent {
  type: 'credential_request'
  sessionId: string
  request: CredentialRequest
}

/**
 * Ask-user request event - the agent asked the user a question and is waiting.
 *
 * Unlike permission/credential requests, the agent's tool call stays open: the
 * answer is delivered back through `sessions:respondToAskUser` and reaches the
 * model as the tool's result, so the turn continues.
 */
export interface AskUserRequestEvent {
  type: 'ask_user_request'
  sessionId: string
  request: AskUserRequest
}

/**
 * Task backgrounded event - background agent started
 */
export interface TaskBackgroundedEvent {
  type: 'task_backgrounded'
  sessionId: string
  toolUseId: string
  taskId: string
  intent?: string
  turnId?: string
  /** 'workflow' marks a fan-out Workflow launch (many sub-agents); undefined = a single Agent/Task. */
  kind?: 'workflow'
  /** Workflow run id (wf_...) — correlates workflow_agent_completed events to this chip. */
  workflowId?: string
}

/**
 * Workflow agent completed - one sub-agent of a running Workflow finished.
 * Increments the owning workflow chip's completed-agent count.
 */
export interface WorkflowAgentCompletedEvent {
  type: 'workflow_agent_completed'
  sessionId: string
  workflowId: string
  agentId: string
  turnId?: string
}

/**
 * Shell backgrounded event - background bash shell started
 */
export interface ShellBackgroundedEvent {
  type: 'shell_backgrounded'
  sessionId: string
  toolUseId: string
  shellId: string
  intent?: string
  turnId?: string
}

/**
 * Task progress event - live progress updates for background tasks
 */
export interface TaskProgressEvent {
  type: 'task_progress'
  sessionId: string
  toolUseId: string
  elapsedSeconds: number
  turnId?: string
}

/**
 * Task completed event - background task finished execution
 * Updates the tool message status and result when a background task completes.
 */
export interface TaskCompletedEvent {
  type: 'task_completed'
  sessionId: string
  taskId: string
  status: 'completed' | 'failed' | 'stopped'
  outputFile?: string
  summary?: string
  turnId?: string
}

/**
 * User message event - backend confirmation of optimistic user message
 * Used for optimistic UI: frontend shows message immediately,
 * backend confirms/updates status via this event
 */
export interface UserMessageEvent {
  type: 'user_message'
  sessionId: string
  message: Message
  status: 'accepted' | 'queued' | 'processing'
  /** Frontend's optimistic message ID for reliable matching */
  optimisticMessageId?: string
  /** A correlated SDK receipt changes message metadata only, never session execution state. */
  receptionOnly?: boolean
}

/**
 * Message annotation update event
 */
export interface MessageAnnotationsUpdatedEvent {
  type: 'message_annotations_updated'
  sessionId: string
  messageId: string
  annotations: NonNullable<Message['annotations']>
}

/**
 * Session shared event - session was shared to viewer
 */
export interface SessionSharedEvent {
  type: 'session_shared'
  sessionId: string
  sharedUrl: string
}

/**
 * Session unshared event - session share was revoked
 */
export interface SessionUnsharedEvent {
  type: 'session_unshared'
  sessionId: string
}

/**
 * Auth request event - unified auth flow (credential or OAuth)
 * Adds auth-request message to session and displays inline auth UI
 */
export interface AuthRequestEvent {
  type: 'auth_request'
  sessionId: string
  message: Message
  request: AuthRequest
}

/**
 * Auth completed event - auth request was completed (success, failure, or cancelled)
 * Updates the auth-request message status
 */
export interface AuthCompletedEvent {
  type: 'auth_completed'
  sessionId: string
  requestId: string
  success: boolean
  cancelled?: boolean
  error?: string
}

/**
 * Source activated event - a source was auto-activated mid-turn.
 * The server owns the auto-retry; renderers should treat this as UI feedback only.
 */
export interface SourceActivatedEvent {
  type: 'source_activated'
  sessionId: string
  sourceSlug: string
  originalMessage: string
}

/**
 * Usage update event - real-time context usage during processing
 * Allows UI to show growing context as agent processes, not just on complete
 */
export interface UsageUpdateEvent {
  type: 'usage_update'
  sessionId: string
  tokenUsage: NonNullable<Session['tokenUsage']>
  /** Full provider usage breakdown (Pi SDK) when the backend exposes it. */
  full?: PiUsage
}

/**
 * Context usage event - authoritative context occupancy from the backend.
 *
 * Occupancy is a separate axis from `usage_update`'s cumulative ledger counters:
 * the SDK reports how full the context is right now, and a compaction replaces
 * that number instead of growing it. `usedTokens: null` means the context changed
 * and no fresh count is available yet — the UI must show its unknown state rather
 * than the pre-compaction number.
 */
export interface ContextUsageEvent {
  type: 'context_usage'
  sessionId: string
  contextUsage: ContextUsageSnapshot
}

/**
 * Compaction start event - SDK began context compaction.
 * Kept as a first-class event so the trajectory view can render it as a
 * standalone "Between turns" section with its trigger reason.
 */
export interface CompactionStartEvent {
  type: 'compaction_start'
  sessionId: string
  reason: 'manual' | 'threshold' | 'overflow'
}

/**
 * Compaction end event - SDK finished (or aborted) context compaction.
 * Carries the outcome so the trajectory view can show success/error states.
 */
export interface CompactionEndEvent {
  type: 'compaction_end'
  sessionId: string
  reason: 'manual' | 'threshold' | 'overflow'
  aborted: boolean
  willRetry: boolean
  errorMessage?: string
}

/**
 * Union of all agent events
 */
export type AgentEvent =
  | TextDiscardEvent
  | RetryEvent
  | TextDeltaEvent
  | ThinkingDeltaEvent
  | TextCompleteEvent
  | ToolStartEvent
  | ToolResultEvent
  | CompleteEvent
  | ErrorEvent
  | TypedErrorEvent
  | PermissionRequestEvent
  | CredentialRequestEvent
  | AskUserRequestEvent
  | SourcesChangedEvent
  | ActivePluginChangedEvent
  | LabelsChangedEvent
  | ProjectIdChangedEvent
  | SessionStatusChangedEvent
  | SessionMetadataChangedEvent
  | SessionFlaggedEvent
  | SessionUnflaggedEvent
  | SessionArchivedEvent
  | SessionUnarchivedEvent
  | NameChangedEvent
  | PlanSubmittedEvent
  | StatusEvent
  | InfoEvent
  | InterruptedEvent
  | TitleGeneratedEvent
  | TitleRegeneratingEvent
  | AsyncOperationEvent
  | WorkingDirectoryChangedEvent
  | WorkingDirectoryErrorEvent
  | PermissionModeChangedEvent
  | SessionModelChangedEvent
  | LLMConnectionChangedEvent
  | TaskBackgroundedEvent
  | ShellBackgroundedEvent
  | TaskProgressEvent
  | TaskCompletedEvent
  | WorkflowAgentCompletedEvent
  | UserMessageEvent
  | MessageAnnotationsUpdatedEvent
  | SessionSharedEvent
  | SessionUnsharedEvent
  | AuthRequestEvent
  | AuthCompletedEvent
  | SourceActivatedEvent
  | UsageUpdateEvent
  | ContextUsageEvent
  | CompactionStartEvent
  | CompactionEndEvent

/**
 * Side effects that need to be handled outside the pure processor
 */
export type Effect =
  | { type: 'permission_request'; request: PermissionRequest }
  | { type: 'credential_request'; request: CredentialRequest }
  | { type: 'ask_user_request'; request: AskUserRequest }
  | { type: 'generate_title'; sessionId: string; userMessage: string }
  | { type: 'permission_mode_changed'; sessionId: string; permissionMode: PermissionMode; previousPermissionMode?: PermissionMode; transitionDisplay?: string; modeVersion?: number; changedAt?: string; changedBy?: 'user' | 'system' | 'restore' | 'automation' | 'unknown' }
  | { type: 'restore_input'; text: string }
  | { type: 'toast_error'; message: string }

/**
 * Result of processing an event
 */
export interface ProcessResult {
  state: SessionState
  /** Side effects to execute (permissions, etc.) */
  effects: Effect[]
}
