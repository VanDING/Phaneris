/**
 * ISessionManager — abstract interface for the session lifecycle engine.
 *
 * Handler code in server-core programs against this interface;
 * concrete implementations (Electron SessionManager, headless, etc.)
 * satisfy it at runtime.
 */

import type { Workspace, WorkspaceInfo, ActiveSessionInfo, AutomationRunTrigger } from '@phaneris/core/types'
import type { StoredAttachment, AnnotationV1 } from '@phaneris/core/types'
import type { PermissionMode } from '@phaneris/shared/agent/mode-types'
import type { ThinkingLevel } from '@phaneris/shared/agent/thinking-levels'
import type { AuthResult } from '@phaneris/shared/agent'
import type {
  Session,
  SessionStatus,
  CreateSessionOptions,
  FileAttachment,
  SendMessageOptions,
  PermissionResponseOptions,
  CredentialResponse,
  AskUserResponse,
  PermissionModeState,
  UnreadSummary,
  MarkAllReadResult,
  ShareResult,
} from '@phaneris/shared/protocol'
import type { SessionBundle, DispatchMode } from '@phaneris/shared/sessions'
import type { SessionPlanningFields } from '@phaneris/shared/sessions'
import type { EventSink } from '../transport'

export interface ISessionManager {
  completeAuthRequestsForSource(workspaceId: string, sourceSlug: string, result: { email?: string; workspace?: string }, boundRequests?: Array<{ sessionId: string; authRequestId: string }>): string[];
  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  waitForInit(): Promise<void>
  initialize(): Promise<void>
  cleanup(): void
  setEventSink(sink: EventSink): void
  flushAllSessions(): Promise<void>

  // ---------------------------------------------------------------------------
  // Session CRUD
  // ---------------------------------------------------------------------------

  getSessions(workspaceId?: string): Session[]
  getSessionWorkspaceId(sessionId: string): string | null
  getSession(sessionId: string): Promise<Session | null>
  getSessionHistoryPage?(sessionId: string, before?: import('@phaneris/shared/protocol').SessionHistoryCursor):
    Promise<import('@phaneris/shared/protocol').SessionHistoryPage | null>
  getOrCreateResidentAssistant(workspaceId: string): Promise<Session>
  getResidentAssistantMetadata(workspaceId: string): Promise<import('@phaneris/shared/protocol').ResidentAssistantMetadata>
  changeResidentExecutionMode(workspaceId: string, mode: import('@phaneris/shared/agent/mode-types').PermissionMode): Promise<import('@phaneris/shared/protocol').ResidentAssistantMetadata>
  getAssistantMemoryStore(workspaceId: string): import('../resident-assistant/memory-store').AssistantMemoryStore
  notifyAssistantMaterialChanged?(workspaceId: string, sessionId: string): void
  scheduleAssistantMemory?(workspaceId: string): void
  assistantContext(workspaceId: string, command: import('@phaneris/session-tools-core/resident-context-contracts').ResidentContextCommand): Promise<import('@phaneris/session-tools-core/resident-context-contracts').ResidentContextState>
  assistantEvents(workspaceId: string, query: { after?: number; limit?: number }): Promise<import('@phaneris/session-tools-core/resident-context-contracts').ResidentEventsPage>
  dispatchAssistantWork(workspaceId: string, request: import('@phaneris/session-tools-core/delegation-contracts').AssistantDispatch): Promise<import('@phaneris/session-tools-core/delegation-contracts').AssistantWork>
  getAssistantWork(workspaceId: string, query: import('@phaneris/session-tools-core/delegation-contracts').AssistantWorkQuery): Promise<import('@phaneris/session-tools-core/delegation-contracts').AssistantWorkPage>
  cancelAssistantWork(workspaceId: string, id: string): Promise<import('@phaneris/session-tools-core/delegation-contracts').AssistantWork>
  controlAssistantWork(workspaceId: string, command: import('@phaneris/session-tools-core/worker-control-contracts').WorkerControl): Promise<import('@phaneris/session-tools-core/worker-control-contracts').WorkerControlResult>
  readAssistantOriginals(workspaceId: string, sessionId: string, query: import('@phaneris/session-tools-core/session-history-contracts').SessionHistoryQuery): Promise<import('@phaneris/session-tools-core/session-history-contracts').SessionHistoryPage>
  setAssistantExecutionMode(workspaceId: string, mode: import('@phaneris/shared/agent/mode-types').PermissionMode): Promise<Session>
  setAssistantOutputVisibility(workspaceId: string, command: import('@phaneris/session-tools-core/task-result-contracts').TaskOutputVisibility): Promise<import('@phaneris/session-tools-core/task-result-contracts').TaskOutputManifest>
  getAssistantTasks(workspaceId: string, query: import('@phaneris/session-tools-core/task-delegation-contracts').DelegationTaskQuery): Promise<import('@phaneris/session-tools-core/task-delegation-contracts').TaskPageView>
  controlAssistantTasks(workspaceId: string, command: import('@phaneris/session-tools-core/task-delegation-contracts').DelegationTaskControl): Promise<import('@phaneris/session-tools-core/task-delegation-contracts').TaskControlResult>
  verifyAssistantTask(workspaceId: string, command: import('@phaneris/session-tools-core/task-delegation-contracts').DelegationTaskVerify): Promise<import('@phaneris/session-tools-core/task-delegation-contracts').TaskProjectionView>
  retryAssistantTaskDelivery(workspaceId: string, command: import('@phaneris/session-tools-core/task-delegation-contracts').DelegationTaskRetryDelivery): Promise<import('@phaneris/session-tools-core/task-delegation-contracts').TaskResultNotificationView>
  dispatchAssistantTask(workspaceId: string, taskId: string, request: import('@phaneris/session-tools-core/task-delegation-contracts').DelegationTaskDispatch): Promise<{ assignment: import('@phaneris/session-tools-core/task-delegation-contracts').AssignmentView; receipt: import('@phaneris/session-tools-core/delegation-contracts').AssistantDelegationReceipt }>
  getSessionDecisions(sessionId: string, query?: import('@phaneris/shared/decisions/session').SessionDecisionQuery): Promise<import('@phaneris/shared/decisions/session').SessionDecisionReport>
  getFileNetChanges(sessionId: string): Promise<import('@phaneris/shared/durable-runtime/file-change-evidence').SessionFileNetChanges>
  getRecoveryEvidence(
    sessionId: string,
    toolOperationId: string,
  ): import('@phaneris/shared/durable-runtime').DurableRecoveryEvidenceSnapshot | null
  reconcileTool(
    request: import('@phaneris/shared/durable-runtime').ToolReconciliationRequest,
  ): import('@phaneris/shared/durable-runtime').ToolReconciliationResult
  queryAndReconcileTool(
    sessionId: string,
    toolOperationId: string,
    actor: import('@phaneris/shared/durable-runtime').ToolReconciliationRequest['actor'],
  ): Promise<import('@phaneris/shared/durable-runtime').ToolReconciliationResult>
  reconcileModel(
    request: import('@phaneris/shared/durable-runtime').ModelReconciliationRequest,
  ): import('@phaneris/shared/durable-runtime').ModelReconciliationResult
  commitTaskRunFact(input: {
    workspaceRoot: string
    sessionId: string
    taskSlug: string
    runId: string
    ordinal: number
    entry: import('@phaneris/shared/tasks').RunLogEntry
  }): void
  listTaskRunFacts(workspaceRoot: string, taskSlug: string, runId: string): import('@phaneris/shared/tasks').RunLogEntry[]
  /** Creates a session and (unless `internal.emitCreatedEvent === false`) announces it to the
   *  renderer so it hydrates full metadata instead of fabricating a "New Chat" placeholder. */
  createSession(
    workspaceId: string,
    options?: CreateSessionOptions,
    internal?: { emitCreatedEvent?: boolean },
  ): Promise<Session>
  /** Resolved working directory of a live session (Tasks Conductor uses it so children inherit
   *  the orchestrator's cwd). */
  getSessionWorkingDirectory(sessionId: string): string | undefined
  deleteSession(sessionId: string): Promise<void>

  // ---------------------------------------------------------------------------
  // Session state
  // ---------------------------------------------------------------------------

  flagSession(sessionId: string): Promise<void>
  unflagSession(sessionId: string): Promise<void>
  archiveSession(sessionId: string): Promise<void>
  unarchiveSession(sessionId: string): Promise<void>
  renameSession(sessionId: string, name: string): Promise<void>
  setSessionStatus(sessionId: string, status: SessionStatus): Promise<void>
  markSessionRead(sessionId: string): Promise<void>
  markSessionUnread(sessionId: string): Promise<void>
  markAllSessionsRead(workspaceId: string): Promise<MarkAllReadResult>
  setActiveViewingSession(sessionId: string | null, workspaceId: string, clientId?: string): void
  clearActiveViewingSession(workspaceId: string): void

  // ---------------------------------------------------------------------------
  // Session configuration
  // ---------------------------------------------------------------------------

  setSessionPermissionMode(sessionId: string, mode: PermissionMode): void
  setSessionThinkingLevel(sessionId: string, level: ThinkingLevel): void
  updateWorkingDirectory(sessionId: string, path: string): void
  setSessionSources(sessionId: string, sourceSlugs: string[]): Promise<void>
  /**
   * Set (or clear, with null) the session's single active-plugin slot (D12) and
   * pre-enable the sources that plugin contributes. Throws when the named plugin
   * is not installed — activation is an explicit user act, not a best-effort one.
   */
  setSessionActivePlugin(
    sessionId: string,
    pluginName: string | null,
  ): Promise<{ pluginName: string | null; enabledSources: string[]; unusableSources: string[] }>
  setSessionLabels(sessionId: string, labels: string[]): void
  /** Apply the reserved Task labeling (mint / inherit the per-task item label under the Task
   *  root). Returns the resolved ITEM label id, or undefined if the session is unknown.
   *  See SessionManager.applyTaskLabel. */
  applyTaskLabel(
    sessionId: string,
    opts?: { parentSessionId?: string },
  ): Promise<{ labelId: string } | undefined>
  setSessionProjectId(sessionId: string, projectId: string | null): Promise<void>
  setKanbanColumn(sessionId: string, column: string | null): Promise<void>
  updateSessionPlanning(
    sessionId: string,
    patch: { [K in keyof SessionPlanningFields]?: SessionPlanningFields[K] | null } & { parentSessionId?: string | null },
  ): Promise<void>
  setTaskNodeCount(sessionId: string, count: number): Promise<void>
  adoptGeneratedTaskOrchestrator(
    sessionId: string,
    taskSlug: string,
    reconcile?: { name?: string; projectId?: string; workingDirectory?: string; model?: string; llmConnection?: string; permissionMode?: PermissionMode },
  ): Promise<boolean>
  bindExistingSessionToTask(
    sessionId: string,
    taskSlug: string,
    reconcile?: { name?: string; projectId?: string; workingDirectory?: string; model?: string; llmConnection?: string; permissionMode?: PermissionMode },
  ): Promise<boolean>
  setSessionConnection(sessionId: string, connectionSlug: string): Promise<void>
  updateSessionModel(sessionId: string, workspaceId: string, model: string | null, connection?: string): Promise<void>
  refreshBrowserToolAvailability(enabled: boolean): void
  /** Push the extended-prompt-cache setting to live sessions when supported. */
  refreshExtendedPromptCache?(enabled: boolean): void
  refreshContextPolicy?(): Promise<void>
  refreshCompactionThreshold?(): Promise<void>
  setSessionContextPolicy(sessionId: string, policy: import('@phaneris/shared/agent/context-policy').ContextPolicy | null): Promise<void>
  retryContextHandoff(sessionId: string): Promise<void>
  recoverImageContext(sessionId: string): Promise<{ sessionId: string }>
  refreshPromptCacheWarming?(enabled: boolean): void

  // ---------------------------------------------------------------------------
  // Messaging
  // ---------------------------------------------------------------------------

  submitInput(sessionId: string, input: import('../sessions/input-contracts').SessionInputIntent,
    origin: import('../sessions/input-contracts').InputOrigin): import('../sessions/input-contracts').InputTurn
  sendMessage(
    sessionId: string,
    message: string,
    attachments?: FileAttachment[],
    storedAttachments?: StoredAttachment[],
    options?: SendMessageOptions,
    existingMessageId?: string,
    _isAuthRetry?: boolean,
    onAck?: (messageId: string) => void,
    rpcContext?: { callerClientId?: string },
  ): Promise<void>
  cancelProcessing(sessionId: string, silent?: boolean): Promise<void>
  killShell(sessionId: string, shellId: string): Promise<{ success: boolean; error?: string }>
  getTaskOutput(taskId: string, expectedWorkspaceId?: string): Promise<string | null>

  // --- Tasks Conductor seams (in-process; not renderer events, not agent-facing) ---
  /**
   * Subscribe to the in-process session-completion signal. Fires once per turn
   * when the session's message queue drains (true completion), carrying the stop
   * reason. Returns an unsubscribe function.
   */
  onSessionComplete(
    listener: (evt: import('../sessions/SessionManager').SessionCompletionEvent) => void,
  ): () => void
  onSessionActivity(sessionId: string, listener: () => void): () => void
  /** Read a session's final assistant message text (Conductor output reader). */
  getSessionFinalText(sessionId: string): string | undefined
  addMessageAnnotation(sessionId: string, messageId: string, annotation: AnnotationV1): void
  removeMessageAnnotation(sessionId: string, messageId: string, annotationId: string): void
  updateMessageAnnotation(
    sessionId: string,
    messageId: string,
    annotationId: string,
    patch: Partial<AnnotationV1>,
  ): void

  // ---------------------------------------------------------------------------
  // Permissions & credentials
  // ---------------------------------------------------------------------------

  respondToPermission(
    sessionId: string,
    requestId: string,
    allowed: boolean,
    alwaysAllow: boolean,
    options?: PermissionResponseOptions,
  ): boolean
  respondToCredential(sessionId: string, requestId: string, response: CredentialResponse): Promise<boolean>
  getPendingInputRequests(sessionId: string): import('@phaneris/shared/protocol').PendingInputRequest[]
  retrySavedInput(sessionId: string, inputId: string): Promise<void>
  respondToAskUser(sessionId: string, requestId: string, response: AskUserResponse): boolean
  getSessionPermissionModeState(sessionId: string): PermissionModeState | null

  // ---------------------------------------------------------------------------
  // Plans
  // ---------------------------------------------------------------------------

  setPendingPlanExecution(sessionId: string, planPath: string, draftInputSnapshot?: string, planMessageId?: string): Promise<void>
  /** Atomic claim: resolves true only for the caller that owns the dispatch. */
  markPendingPlanExecutionDispatched(sessionId: string): Promise<boolean>
  clearPendingPlanExecution(sessionId: string): Promise<void>
  getPendingPlanExecution(sessionId: string): { planPath: string; draftInputSnapshot?: string; approvalMessageSnapshot?: string; awaitingCompaction: boolean; executionDispatched: boolean } | null
  markCompactionComplete(sessionId: string): Promise<void>

  /**
   * Send the plan-approval "I approve this plan, please execute it" message
   * to the session as if the user had clicked "Accept plan" in the desktop UI.
   * If the session is in Explore (safe) mode, also switches it to allow-all
   * so the plan can actually run without per-tool prompts.
   *
   * Used by the messaging gateway so Telegram/WhatsApp accept buttons produce
   * the same server-side effect as the desktop accept button.
   */
  acceptPlan(sessionId: string, planPath?: string): Promise<void>

  // ---------------------------------------------------------------------------
  // Sharing
  // ---------------------------------------------------------------------------

  shareToViewer(sessionId: string): Promise<ShareResult>
  updateShare(sessionId: string): Promise<ShareResult>
  revokeShare(sessionId: string): Promise<ShareResult>

  // ---------------------------------------------------------------------------
  // Export / Import
  // ---------------------------------------------------------------------------

  /**
   * Export a session as a portable bundle.
   * Flushes pending writes, serializes session data + files.
   * Session must be stopped before export.
   */
  exportSession(sessionId: string, workspaceId: string): Promise<SessionBundle | null>

  /**
   * Export a session as a summary-based payload for cross-server transfer.
   * Generates a mini-model summary instead of shipping the full transcript.
   */
  exportRemoteSessionTransfer(
    sessionId: string,
    workspaceId: string,
  ): Promise<import('@phaneris/shared/protocol').RemoteSessionTransferPayload | null>

  /**
   * Import a session bundle into a target workspace.
   * Creates session directory, writes JSONL + files, registers in memory.
   * Returns the new session ID and any compatibility warnings.
   */
  importSession(
    workspaceId: string,
    bundle: SessionBundle,
    mode: DispatchMode,
  ): Promise<{ sessionId: string; warnings?: string[] }>

  /**
   * Import a summary-based remote transfer payload into a target workspace.
   */
  importRemoteSessionTransfer(
    workspaceId: string,
    payload: import('@phaneris/shared/protocol').RemoteSessionTransferPayload,
  ): Promise<import('@phaneris/shared/protocol').ImportRemoteSessionTransferResult>

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------

  getSessionPath(sessionId: string): string | null
  refreshTitle(sessionId: string): Promise<{ success: boolean; title?: string; error?: string }>
  refreshBadge(): void
  getUnreadSummary(): UnreadSummary

  // ---------------------------------------------------------------------------
  // Workspace
  // ---------------------------------------------------------------------------

  getWorkspaces(): Workspace[]
  /** Return client-safe workspace list (no rootPath) for remote clients. */
  getWorkspacesInfo(): WorkspaceInfo[]
  setupConfigWatcher(workspaceRootPath: string, workspaceId: string): void
  /**
   * Manually notify the ConfigWatcher of a file change.
   * Workaround for Bun's fs.watch on Linux not detecting atomic renames.
   */
  notifyConfigFileChange(workspaceRootPath: string, relativePath: string): void
  getWorkspacePages(workspaceId: string): import('../pages/workspace-pages').WorkspacePages
  getWorkspaceProjects(workspaceId: string): import('../projects/workspace-projects').WorkspaceProjects
  getWorkspaceTaskPublisher(workspaceId: string): import('../tasks/workspace-task-publisher').WorkspaceTaskPublisher
  getWorkspacePlanning(workspaceId: string): import('../planning/workspace-planning').WorkspacePlanning

  /**
   * Request a (re)capture of a page's preview poster. No-op unless a capturer
   * was injected (Electron main only); headless/WebUI hosts fall back to the
   * placeholder tile.
   */
  enqueuePageThumbnail(workspaceId: string, workspaceRootPath: string, slug: string): void

  // ---------------------------------------------------------------------------
  // Server-level observability
  // ---------------------------------------------------------------------------

  /** Count of sessions with active backend processes. Pass workspaceId to scope. */
  getActiveSessionCount(workspaceId?: string): number
  /** Automation summary for a workspace (count of configured automations + scheduler state). */
  getWorkspaceAutomationSummary(workspaceId: string): { automationCount: number; schedulerRunning: boolean }
  /** Active sessions across all workspaces (sessions with running backend processes). */
  getActiveSessionsInfo(): ActiveSessionInfo[]

  // ---------------------------------------------------------------------------
  // Auth
  // ---------------------------------------------------------------------------

  reinitializeAuth(connectionSlug?: string): Promise<void>
  /**
   * Push runtime updates (e.g. capability toggles) to every active session
   * that uses the given connection. Backstopped by the lazy refresh path in
   * `getOrCreateAgent`.
   */
  refreshConnectionRuntime(connectionSlug: string): Promise<void>
  completeAuthRequest(sessionId: string, result: AuthResult): Promise<void>
  executePromptAutomation(input: ExecutePromptAutomationInput): Promise<{ sessionId: string }>

  /**
   * Install a callback invoked from `executePromptAutomation` after a session
   * is created when the matcher declared `telegramTopic`. Wired by the
   * messaging-gateway bootstrap so the SessionManager doesn't need to import
   * the messaging package (avoids a circular package-level import).
   *
   * The callback should be best-effort: failures must not block the session.
   */
  setAutomationDelivery?(deliver: import('@phaneris/shared/automations').AutomationDelivery): void
  setAutomationBinder?(
    fn: (input: { workspaceId: string; sessionId: string; topicName: string }) => Promise<void>,
  ): void
}

/**
 * Input for executePromptAutomation. Options-object form replaces the
 * previous positional-args signature once the param list grew past
 * readability — new optional fields (thinkingLevel, future cwd/permissions
 * overrides) can be added without churn at every call site.
 */
export interface ExecutePromptAutomationInput {
  workspaceId: string
  workspaceRootPath: string
  prompt: string
  labels?: string[]
  permissionMode?: PermissionMode
  mentions?: string[]
  llmConnection?: string
  model?: string
  /** Override the workspace default thinking level for the spawned session. */
  thinkingLevel?: ThinkingLevel
  automationName?: string
  nameIsDerived?: boolean
  trigger?: AutomationRunTrigger
  /** Matcher id of the automation (stored on the session for the loop guard). */
  automationId?: string
  /** Event that fired the automation. */
  triggerEvent?: string
  /** Chain depth of the new session (see `automationLoopGuard`); 1 when omitted. */
  chainDepth?: number
  /**
   * Optional Telegram forum-topic name. When set and the workspace has a
   * paired supergroup, the new session is bound to a topic of this name
   * (created on first use). Silently ignored when prerequisites aren't met.
   */
  telegramTopic?: string
  /**
   * When `false`, `executePromptAutomation` returns as soon as the session is
   * created and the prompt is dispatched, instead of awaiting the whole turn.
   * Used by the automation **Test** action so a long run (tools / >30s output)
   * doesn't trip the RPC client timeout (craft-agents-oss#943). The session
   * still streams live and run errors are logged. Defaults to awaiting completion.
   */
  waitForCompletion?: boolean
}
