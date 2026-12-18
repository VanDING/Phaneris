import type { CompactionThreshold } from '@phaneris/shared/agent/compaction-threshold'
// =============================================================================
// Protocol re-exports (channels, DTOs, events, wire types)
// =============================================================================
export * from '@phaneris/shared/protocol'
import type { RtkStatus } from '@phaneris/shared/agent/core/rtk-detector'

// =============================================================================
// Package re-exports (convenience for renderer imports)
// =============================================================================

// Core types
import type {
  Message as CoreMessage,
  MessageRole as CoreMessageRole,
  TypedError,
  TokenUsage as CoreTokenUsage,
  WorkspaceInfo as CoreWorkspaceInfo,
  Workspace as CoreWorkspace,
  SessionMetadata as CoreSessionMetadata,
  StoredAttachment as CoreStoredAttachment,
  ContentBadge,
  ToolDisplayMeta,
  AnnotationV1,
  ContextUsageSnapshot,
} from '@phaneris/core/types';

// Mode types from dedicated subpath export (avoids pulling in SDK)
import type { PermissionMode } from '@phaneris/shared/agent/modes';
export type { PermissionMode };
export { PERMISSION_MODE_CONFIG } from '@phaneris/shared/agent/modes';

// Thinking level types
import type { ThinkingLevel } from '@phaneris/shared/agent/thinking-levels';
export type { ThinkingLevel };
export { THINKING_LEVELS, DEFAULT_THINKING_LEVEL } from '@phaneris/shared/agent/thinking-levels';

export type {
  CoreMessage as Message,
  CoreMessageRole as MessageRole,
  TypedError,
  CoreTokenUsage as TokenUsage,
  CoreWorkspaceInfo as WorkspaceInfo,
  CoreWorkspace as Workspace,
  CoreSessionMetadata as SessionMetadata,
  CoreStoredAttachment as StoredAttachment,
  ContentBadge,
  ToolDisplayMeta,
  AnnotationV1,
  ContextUsageSnapshot,
};

// Auth types for onboarding
import type { AuthState, SetupNeeds } from '@phaneris/shared/auth/types';
import type { AuthType } from '@phaneris/shared/config/types';
export type { AuthState, SetupNeeds, AuthType };

// Credential health types
import type { CredentialHealthStatus, CredentialHealthIssue, CredentialHealthIssueType } from '@phaneris/shared/credentials/types';
export type { CredentialHealthStatus, CredentialHealthIssue, CredentialHealthIssueType };

// Source types for session source selection
import type { LoadedSource, FolderSourceConfig, SourceConnectionStatus } from '@phaneris/shared/sources/types';
export type { LoadedSource, FolderSourceConfig, SourceConnectionStatus };

// Skill types
import type { LoadedSkill, SkillMetadata } from '@phaneris/shared/skills/types';
export type { LoadedSkill, SkillMetadata };

// Plugin bundle types (workspace-owned capability bundles)
import type { PluginLoadError, PluginLoadWarning } from '@phaneris/shared/plugins/types';
import type {
  PluginInstallConfirmation as PluginInstallPlan,
  PluginInstallResult,
  PluginOverwriteEntry,
  PluginStdioCommand,
  PluginUninstallConfirmation as PluginUninstallPlan,
  PluginUninstallResult,
} from '@phaneris/shared/plugins';
export type {
  PluginInstallPlan,
  PluginInstallResult,
  PluginLoadError,
  PluginLoadWarning,
  PluginOverwriteEntry,
  PluginStdioCommand,
  PluginUninstallPlan,
  PluginUninstallResult,
};

// Resource bundle types (cross-workspace export/import)
import type { ExportResourcesOptions, ExportResult, ResourceImportMode, ResourceBundle, ResourceImportResult } from '@phaneris/shared/resources';
export type { ExportResourcesOptions, ExportResult, ResourceImportMode, ResourceBundle, ResourceImportResult };

// LLM connection types
import type { LlmConnection, LlmConnectionWithStatus, LlmAuthType, LlmProviderType, NetworkProxySettings } from '@phaneris/shared/config';
import type { ImageGenerationSettings, ImageGenerationStatus } from '@phaneris/shared/config/image-generation';
import type { CallLlmSettings } from '@phaneris/shared/config/llm-connections';
export type { ImageGenerationSettings, ImageGenerationStatus };
export type { LlmConnection, LlmConnectionWithStatus, LlmAuthType, LlmProviderType, NetworkProxySettings };

// Decision layer types (Jev / TypeSafe System One)
// `import type` is load-bearing here: the `@phaneris/shared/decisions` barrel pulls node:crypto/node:fs,
// so only type positions may reference it (the browser-safe subpaths cover settings + provider ids).
import type { DecisionProviderId } from '@phaneris/shared/decisions/types';
import type { DecisionLayerSettings, DecisionLayerSettingsPatch } from '@phaneris/shared/decisions/settings';
import type { DecisionLayerStatus, DecisionServerProbe, DecisionTestResult } from '@phaneris/shared/decisions';
import type { DecisionUsageReport } from '@phaneris/shared/decisions';
export type { DecisionUsageReport };
export type { DecisionLayerSettings, DecisionLayerSettingsPatch, DecisionLayerStatus, DecisionProviderId, DecisionServerProbe, DecisionTestResult };

// =============================================================================
// GUI-only types (not used by server/handler code)
// =============================================================================

/**
 * Browser toolbar window IPC channels (preload <-> BrowserPaneManager).
 * Kept separate from RPC_CHANNELS because these are scoped to toolbar windows.
 */
export const BROWSER_TOOLBAR_CHANNELS = {
  NAVIGATE: 'browser-toolbar:navigate',
  GO_BACK: 'browser-toolbar:go-back',
  GO_FORWARD: 'browser-toolbar:go-forward',
  RELOAD: 'browser-toolbar:reload',
  STOP: 'browser-toolbar:stop',
  OPEN_MENU: 'browser-toolbar:open-menu',
  HIDE: 'browser-toolbar:hide',
  DESTROY: 'browser-toolbar:destroy',
  STATE_UPDATE: 'browser-toolbar:state-update',
  THEME_COLOR: 'browser-toolbar:theme-color',
} as const

/** Tool icon mapping entry from tool-icons.json (with icon resolved to data URL) */
export interface ToolIconMapping {
  id: string
  displayName: string
  /** Data URL of the icon (e.g., data:image/png;base64,...) */
  iconDataUrl: string
  commands: string[]
}

/**
 * Browser pane creation options
 */
export interface BrowserPaneCreateOptions {
  id?: string
  show?: boolean
  bindToSessionId?: string
}

/**
 * Empty-state launch request from the browser empty-state renderer.
 */
export interface BrowserEmptyStateLaunchPayload {
  route: string
  token?: string
}

/**
 * Result of browser empty-state launch handling.
 */
export interface BrowserEmptyStateLaunchResult {
  ok: boolean
  handled: boolean
  reason?: string
}

export type TransportMode = 'local' | 'remote'

export type TransportConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'failed'

export type TransportConnectionErrorKind =
  | 'auth'
  | 'protocol'
  | 'timeout'
  | 'network'
  | 'server'
  | 'unknown'

export interface TransportConnectionError {
  kind: TransportConnectionErrorKind
  message: string
  code?: string
}

export interface TransportCloseInfo {
  code?: number
  reason?: string
  wasClean?: boolean
}

export interface TransportConnectionState {
  mode: TransportMode
  status: TransportConnectionStatus
  url: string
  attempt: number
  nextRetryInMs?: number
  lastError?: TransportConnectionError
  lastClose?: TransportCloseInfo
  updatedAt: number
}

// =============================================================================
// ElectronAPI — type-safe IPC API exposed to renderer
// =============================================================================

// Re-import types for ElectronAPI
import type { WorkspaceInfo, Workspace, SessionMetadata, StoredAttachment as StoredAttachmentType } from '@phaneris/core/types';

// Import protocol types used by ElectronAPI (they come through the `export *` above,
// but we need them in scope for the interface definition)
import type {
  Session,
  UnreadSummary,
  MarkAllReadResult,
  CreateSessionOptions,
  TaskValidationResultDto,
  TaskCreateRequest,
  TaskCreateResult,
  TaskGenerateRequest,
  TaskGenerateAck,
  TaskGenerateResult,
  TaskRunRequest,
  TaskRunSnapshotDto,
  TaskGetResult,
  TaskResultsDto,
  FileAttachment,
  SendMessageOptions,
  SendMessageReceipt,
  SessionEvent,
  PermissionResponseOptions,
  CredentialResponse,
  AskUserResponse,
  AskUserRequest,
  AskUserQuestion,
  AskUserAnswerItem,
  SessionCommand,
  ShareResult,
  RefreshTitleResult,
  FileSearchResult,
  SessionSearchResult,
  LlmConnectionSetup,
  TestLlmConnectionParams,
  TestLlmConnectionResult,
  SkillFile,
  SessionFile,
  SessionFileScope,
  OAuthResult,
  McpToolsResult,
  GitBashStatus,
  ClaudeOAuthResult,
  UpdateInfo,
  WorkspaceSettings,
  PermissionModeState,
  BrowserInstanceInfo,
  DeepLinkNavigation,
  TestAutomationPayload,
  TestAutomationResult,
  WindowCloseRequest,
  DirectoryListingResult,
  RemoteSessionTransferPayload,
  ImportRemoteSessionTransferResult,
  TerminalInfo,
  TerminalCreateOptions,
  TerminalDataEvent,
  TerminalExitEvent,
} from '@phaneris/shared/protocol'

/**
 * A plugin bundle as projected by the `plugins:list` RPC.
 *
 * A subset of `LoadedPlugin` (`@phaneris/shared/plugins`): the renderer only ever
 * needs identity, display metadata and the contributed resource slugs, so the
 * manifest internals and `promptFragment` stay on the server side.
 */
export interface PluginSummary {
  /** Directory name; equals the manifest `name` (design P2-2). */
  name: string
  description?: string
  icon?: string
  version?: string
  author?: string
  license?: string
  homepage?: string
  /** Absolute path to the plugin root. */
  path: string
  /** Workspace-relative plugin root, e.g. `plugins/my-plugin`. */
  workspaceRelativePath: string
  skills: import('@phaneris/shared/plugins').PluginSummaryDto['skills']
  sources: import('@phaneris/shared/plugins').PluginSummaryDto['sources']
  hasPromptFragment: boolean
  promptFragment?: string
  warnings: PluginLoadWarning[]
}

/**
 * Both sides of a partial load: `plugins` for bundles that loaded, `errors` for
 * directories that did not. A broken bundle must stay visible in the UI rather
 * than silently disappearing from the list.
 */
export interface PluginsListResult {
  plugins: PluginSummary[]
  errors: PluginLoadError[]
}

export interface ElectronAPI {
  /** Native-only image sharing. Preview/Copy do not create session files. */
  shareImages?: {
    copy(base64: string): Promise<void>
    save(request: import('./share-image').ShareImageSaveRequest): Promise<import('./share-image').ShareImageSaveResult>
    readFont(url: string): Promise<string>
  }
  createTerminal(options: TerminalCreateOptions): Promise<TerminalInfo>
  getTerminalForWorkspace(workspaceId: string): Promise<TerminalInfo | null>
  writeTerminal(id: string, data: string): Promise<void>
  resizeTerminal(id: string, cols: number, rows: number): Promise<void>
  destroyTerminal(id: string): Promise<void>
  destroyTerminalForWorkspace(workspaceId: string): Promise<void>
  onTerminalData(callback: (event: TerminalDataEvent) => void): () => void
  onTerminalExit(callback: (event: TerminalExitEvent) => void): () => void
  // Session management
  getSessions(): Promise<Session[]>
  getUnreadSummary(): Promise<UnreadSummary>
  markAllSessionsRead(workspaceId: string): Promise<MarkAllReadResult>
  getSessionMessages(sessionId: string): Promise<Session | null>
  getSessionHistoryPage?(sessionId: string, before?: import('@phaneris/shared/protocol').SessionHistoryCursor):
    Promise<import('@phaneris/shared/protocol').SessionHistoryPage | null>
  cancelSessionHistoryPage?(sessionId: string): void
  getFileNetChanges(sessionId: string): Promise<import('@phaneris/shared/durable-runtime/file-change-evidence').SessionFileNetChanges>
  getRecoveryEvidence(sessionId: string, toolOperationId: string): Promise<import('@phaneris/shared/durable-runtime').DurableRecoveryEvidenceSnapshot | null>
  reconcileTool(
    sessionId: string,
    request: Omit<import('@phaneris/shared/durable-runtime').ToolReconciliationRequest, 'sessionId' | 'actor'>,
  ): Promise<import('@phaneris/shared/durable-runtime').ToolReconciliationResult>
  queryReconcileTool(sessionId: string, toolOperationId: string): Promise<import('@phaneris/shared/durable-runtime').ToolReconciliationResult>
  reconcileModel(
    sessionId: string,
    request: Omit<import('@phaneris/shared/durable-runtime').ModelReconciliationRequest, 'sessionId' | 'actor'>,
  ): Promise<import('@phaneris/shared/durable-runtime').ModelReconciliationResult>
  createSession(workspaceId: string, options?: CreateSessionOptions): Promise<Session>
  getResidentAssistant(workspaceId: string): Promise<Session>
  getResidentAssistantMetadata(workspaceId: string): Promise<import('@phaneris/shared/protocol').ResidentAssistantMetadata>
  changeResidentExecutionMode(workspaceId: string, mode: PermissionMode): Promise<void>
  dispatchAssistantWork(workspaceId: string, request: import('@phaneris/session-tools-core/delegation-contracts').AssistantDispatch): Promise<import('@phaneris/session-tools-core/delegation-contracts').AssistantWork>
  getAssistantWork(workspaceId: string, query: import('@phaneris/session-tools-core/delegation-contracts').AssistantWorkQuery): Promise<import('@phaneris/session-tools-core/delegation-contracts').AssistantWorkPage>
  cancelAssistantWork(workspaceId: string, id: string): Promise<import('@phaneris/session-tools-core/delegation-contracts').AssistantWork>
  controlAssistantWork(workspaceId: string, command: import('@phaneris/session-tools-core/worker-control-contracts').WorkerControl): Promise<import('@phaneris/session-tools-core/worker-control-contracts').WorkerControlResult>
  setAssistantExecutionMode(workspaceId: string, mode: PermissionMode): Promise<Session>
  readAssistantOriginals(workspaceId: string, sessionId: string, query: import('@phaneris/session-tools-core/session-history-contracts').SessionHistoryQuery): Promise<import('@phaneris/session-tools-core/session-history-contracts').SessionHistoryPage>
  setAssistantOutputVisibility(workspaceId: string, command: import('@phaneris/session-tools-core/task-result-contracts').TaskOutputVisibility): Promise<import('@phaneris/session-tools-core/task-result-contracts').TaskOutputManifest>
  getAssistantTasks(workspaceId: string, query: import('@phaneris/session-tools-core/task-delegation-contracts').DelegationTaskQuery): Promise<import('@phaneris/session-tools-core/task-delegation-contracts').TaskPageView>
  controlAssistantTasks(workspaceId: string, command: import('@phaneris/session-tools-core/task-delegation-contracts').DelegationTaskControl): Promise<import('@phaneris/session-tools-core/task-delegation-contracts').TaskControlResult>
  verifyAssistantTask(workspaceId: string, command: import('@phaneris/session-tools-core/task-delegation-contracts').DelegationTaskVerify): Promise<import('@phaneris/session-tools-core/task-delegation-contracts').TaskProjectionView>
  retryAssistantTaskDelivery(workspaceId: string, command: import('@phaneris/session-tools-core/task-delegation-contracts').DelegationTaskRetryDelivery): Promise<import('@phaneris/session-tools-core/task-delegation-contracts').TaskResultNotificationView>
  dispatchAssistantTask(workspaceId: string, taskId: string, request: import('@phaneris/session-tools-core/task-delegation-contracts').DelegationTaskDispatch): Promise<{ assignment: import('@phaneris/session-tools-core/task-delegation-contracts').AssignmentView; receipt: import('@phaneris/session-tools-core/delegation-contracts').AssistantDelegationReceipt }>
  onAssistantTasksChanged(callback: (workspaceId: string, taskId?: string) => void): () => void
  queryAssistantMemory(workspaceId: string, query: import('@phaneris/shared/protocol').MemoryQuery): Promise<import('@phaneris/shared/protocol').MemoryQueryResult>
  exportAssistantMemorySuppression(workspaceId: string, query: import('@phaneris/shared/protocol').MemorySuppressionQuery): Promise<import('@phaneris/shared/protocol').MemorySuppressionPage>
  mergeAssistantMemorySuppression(workspaceId: string, command: import('@phaneris/shared/protocol').MemorySuppressionMerge): Promise<import('@phaneris/shared/protocol').MemorySuppressionMergeResult>
  queryAssistantHistory(workspaceId: string, query: import('@phaneris/shared/protocol').HistoryQuery): Promise<import('@phaneris/shared/protocol').HistoryPage>
  residentAssistantContext(workspaceId: string, command: import('@phaneris/session-tools-core/resident-context-contracts').ResidentContextCommand): Promise<import('@phaneris/session-tools-core/resident-context-contracts').ResidentContextState>
  residentAssistantEvents(workspaceId: string, query: { after?: number; limit?: number }): Promise<import('@phaneris/session-tools-core/resident-context-contracts').ResidentEventsPage>
  mutateAssistantMemory(workspaceId: string, command: import('@phaneris/shared/protocol').MemoryMutation): Promise<import('@phaneris/shared/protocol').MemoryMutationResult>
  readAssistantMemorySource(workspaceId: string, source: import('@phaneris/shared/protocol').MemorySourceRead): Promise<import('@phaneris/shared/protocol').MemorySourcePage>
  onAssistantMemoryChanged(callback: (event: import('@phaneris/shared/protocol').MemoryChanged) => void): () => void
  deleteSession(sessionId: string): Promise<void>
  sendMessage(sessionId: string, message: string, attachments?: FileAttachment[], storedAttachments?: StoredAttachmentType[], options?: SendMessageOptions): Promise<SendMessageReceipt>
  cancelProcessing(sessionId: string, silent?: boolean): Promise<void>
  killShell(sessionId: string, shellId: string): Promise<{ success: boolean; error?: string }>
  getTaskOutput(taskId: string): Promise<string | null>

  // Tasks (Conductor)
  validateTask(workspaceId: string, yaml: string): Promise<TaskValidationResultDto>
  createTask(workspaceId: string, req: TaskCreateRequest): Promise<TaskCreateResult>
  generateTask(workspaceId: string, req: TaskGenerateRequest): Promise<TaskGenerateAck>
  /** Async generate result (or error), keyed by orchestratorSessionId. Subscribe before/after generateTask. */
  onTaskGenerated(callback: (workspaceId: string, result: TaskGenerateResult) => void): () => void
  runTask(workspaceId: string, req: TaskRunRequest): Promise<TaskRunSnapshotDto>
  pauseTask(workspaceId: string, slug: string, runId: string): Promise<void>
  resumeTask(workspaceId: string, slug: string, runId: string): Promise<void>
  stopTask(workspaceId: string, slug: string, runId: string): Promise<void>
  getTask(workspaceId: string, slug: string, runId?: string): Promise<TaskGetResult>
  listTasks(workspaceId: string): Promise<string[]>
  getTaskResults(workspaceId: string, slug: string, runId?: string): Promise<TaskResultsDto>

  respondToPermission(sessionId: string, requestId: string, allowed: boolean, alwaysAllow: boolean, options?: PermissionResponseOptions): Promise<boolean>
  respondToCredential(sessionId: string, requestId: string, response: CredentialResponse): Promise<boolean>
  respondToAskUser(sessionId: string, requestId: string, response: AskUserResponse): Promise<boolean>

  // Consolidated session command handler. The plan-dispatch claim is the one
  // command whose result the caller must read (it decides who sends the approval),
  // so it is typed separately from the fire-and-forget commands.
  sessionCommand(sessionId: string, command: Extract<SessionCommand, { type: 'markPendingPlanExecutionDispatched' }>): Promise<boolean>
  sessionCommand(sessionId: string, command: Extract<SessionCommand, { type: 'getPendingInputRequests' }>): Promise<import('@phaneris/shared/protocol').PendingInputRequest[]>
  sessionCommand(sessionId: string, command: Extract<SessionCommand, { type: 'recoverImageContext' }>): Promise<{ sessionId: string }>
  sessionCommand(sessionId: string, command: Exclude<SessionCommand, { type: 'markPendingPlanExecutionDispatched' }>): Promise<void | ShareResult | RefreshTitleResult | { count: number }>

  // Server info (REMOTE_ELIGIBLE — returns data from whichever server owns the workspace)
  getServerHomeDir(): Promise<string>

  // Server mode configuration
  getServerConfig(): Promise<import('@phaneris/shared/config/server-config').ServerConfig>
  setServerConfig(config: import('@phaneris/shared/config/server-config').ServerConfig): Promise<void>
  getServerStatus(): Promise<import('@phaneris/shared/config/server-config').ServerStatus>

  // App lifecycle
  relaunchApp(): Promise<void>
  removeWorkspace(workspaceId: string): Promise<boolean>
  invokeOnServer(url: string, token: string, channel: string, args?: any[], options?: { allowInsecureTls?: boolean }): Promise<any>
  /** Invoke a channel on the remote server of an existing remote workspace.
   *  The remote url/token/remoteWorkspaceId are resolved main-side from the
   *  workspace config — the remote token never reaches renderer memory (H-15). */
  sendResourcesToRemote(workspaceId: string, channel: string, ...args: any[]): Promise<any>

  // Remote session transfer (main-process orchestrated, supports chunked upload)
  transferSessionToWorkspace(sessionId: string, targetWorkspaceId: string, sessionIndex?: number, sessionCount?: number): Promise<{ sessionId: string }>
  onTransferProgress(callback: (progress: { sessionIndex: number; sessionCount: number; chunkSent: number; chunkTotal: number }) => void): () => void

  // Session export/import (cross-workspace transfer)
  exportSession(sessionId: string): Promise<unknown>
  importSession(targetWorkspaceId: string, bundle: unknown, mode: 'move' | 'fork'): Promise<{ sessionId: string; warnings?: string[] }>
  exportRemoteSessionTransfer(sessionId: string): Promise<RemoteSessionTransferPayload>
  importRemoteSessionTransfer(targetWorkspaceId: string, payload: RemoteSessionTransferPayload): Promise<ImportRemoteSessionTransferResult>

  // Pending plan execution (for reload recovery)
  getPendingPlanExecution(sessionId: string): Promise<{ planPath: string; draftInputSnapshot?: string; approvalMessageSnapshot?: string; awaitingCompaction: boolean; executionDispatched: boolean } | null>
  // Permission mode reconciliation
  getSessionPermissionModeState(sessionId: string): Promise<PermissionModeState | null>

  // Workspace management
  getWorkspaces(): Promise<Workspace[]>
  createWorkspace(folderPath: string, name: string, remoteServer?: { url: string; token?: string; remoteWorkspaceId: string; allowInsecureTls?: boolean }): Promise<Workspace>
  checkWorkspaceSlug(slug: string): Promise<{ exists: boolean; path: string }>
  updateWorkspaceRemoteServer(workspaceId: string, remoteServer: { url: string; token?: string; remoteWorkspaceId: string; allowInsecureTls?: boolean }): Promise<{ success: boolean }>

  // Server-level workspace operations (for thin client / remote workspace discovery)
  getServerWorkspaces(): Promise<WorkspaceInfo[]>
  createServerWorkspace(name: string): Promise<WorkspaceInfo>

  testRemoteConnection(url: string, token?: string, allowInsecureTls?: boolean, workspaceId?: string): Promise<{
    ok: boolean
    error?: string
    needsWorkspace?: boolean
    remoteWorkspaces?: Array<{ id: string; name: string }>
    remoteWorkspaceId?: string   // auto-set when exactly one workspace
    remoteWorkspaceName?: string // auto-set when exactly one workspace
    serverVersion?: string       // server app version from handshake
  }>

  // Window management
  /** Returns true when the early native surface owns the startup animation. */
  completeStartup?(): Promise<boolean>
  /** Initial renderer is covered by the sandboxed native presentation. */
  startupManaged?: boolean
  getWindowWorkspace(): Promise<string | null>
  getWindowMode(): Promise<string | null>
  openWorkspace(workspaceId: string): Promise<void>
  openSessionInNewWindow(workspaceId: string, sessionId: string): Promise<void>
  switchWorkspace(workspaceId: string): Promise<void>
  closeWindow(): Promise<void>
  confirmCloseWindow(): Promise<void>
  /** Cancel a pending close request (renderer handled it by closing a modal/panel). */
  cancelCloseWindow(): Promise<void>
  /** Listen for close requests and receive source metadata. Returns cleanup function. */
  onCloseRequested(callback: (request: WindowCloseRequest) => void): () => void
  /** Show/hide macOS traffic light buttons (for fullscreen overlays) */
  setTrafficLightsVisible(visible: boolean): Promise<void>

  // Event listeners
  onSessionEvent(callback: (event: SessionEvent) => void): () => void
  onUnreadSummaryChanged(callback: (summary: UnreadSummary) => void): () => void

  // File operations
  resolveFileTarget(path: string, sessionId?: string, relativeTo?: string): Promise<import('@phaneris/shared/protocol').ResolvedFileTarget>
  readFile(path: string): Promise<string>
  /** Read a file as binary data (Uint8Array) */
  readFileBinary(path: string): Promise<Uint8Array>
  /** Read a file as a data URL (data:{mime};base64,...) for binary preview (images, PDFs) */
  readFileDataUrl(path: string): Promise<string>
  /** Read an image file as a size-bounded preview data URL for lightweight thumbnail rendering. */
  readFilePreviewDataUrl(path: string, maxSize?: number): Promise<string>
  openFileDialog(): Promise<string[]>
  readFileAttachment(path: string): Promise<FileAttachment | null>
  /** Re-read a user-attached file by absolute path (bypasses workspace-dir validation).
   *  Used only by draft hydration for paths the user explicitly picked via OS dialog / drag. */
  readUserAttachment(path: string): Promise<FileAttachment | null>
  storeAttachment(sessionId: string, attachment: FileAttachment): Promise<import('../../../../packages/core/src/types/index.ts').StoredAttachment>
  generateThumbnail(base64: string, mimeType: string): Promise<string | null>
  /** Returns the absolute filesystem path for a File (only works for file-picker / OS-drag Files). */
  getFilePath(file: File): string | null

  // Filesystem search (for @ mention file selection)
  searchFiles(basePath: string, query: string): Promise<FileSearchResult[]>

  // Server filesystem browsing (remote mode)
  listServerDirectory(dirPath: string): Promise<DirectoryListingResult>
  // Debug: send renderer logs to main process log file
  debugLog(...args: unknown[]): void

  // Theme
  getSystemTheme(): Promise<boolean>
  onSystemThemeChange(callback: (isDark: boolean) => void): () => void

  // System
  getVersions(): { node: string; chrome: string; electron: string }
  /** Returns the renderer host environment without going through RPC. */
  getRuntimeEnvironment(): 'electron' | 'web'
  getHomeDir(): Promise<string>
  isDebugMode(): Promise<boolean>

  // Transport connection status (preload-local, not RPC channels)
  getTransportConnectionState(): Promise<TransportConnectionState>
  onTransportConnectionStateChanged(callback: (state: TransportConnectionState) => void): () => void
  reconnectTransport(): Promise<void>

  /** Fired after a WebSocket reconnect. isStale=true means buffer was evicted — full refresh needed. */
  onReconnected(callback: (isStale: boolean) => void): () => void

  /** Check whether the server registered a handler for a given RPC channel. */
  isChannelAvailable(channel: string): boolean

  // Auto-update
  checkForUpdates(): Promise<UpdateInfo>
  getUpdateInfo(): Promise<UpdateInfo>
  installUpdate(): Promise<void>
  dismissUpdate(version: string): Promise<void>
  getDismissedUpdateVersion(): Promise<string | null>
  onUpdateAvailable(callback: (info: UpdateInfo) => void): () => void
  onUpdateDownloadProgress(callback: (progress: number) => void): () => void

  // Release notes
  getReleaseNotes(): Promise<string>
  getLatestReleaseVersion(): Promise<string | undefined>

  // System warnings (startup checks)
  getSystemWarnings(): Promise<{ vcredistMissing: boolean; downloadUrl?: string }>

  // Shell operations
  openUrl(url: string): Promise<void>
  openFileCopy(name: string, bytes: Uint8Array): Promise<void>
  openFile(path: string): Promise<void>
  showInFolder(path: string): Promise<void>

  // Menu event listeners
  onMenuNewChat(callback: () => void): () => void
  onMenuOpenSettings(callback: () => void): () => void
  onMenuKeyboardShortcuts(callback: () => void): () => void
  onMenuToggleFocusMode(callback: () => void): () => void
  onMenuToggleSidebar(callback: () => void): () => void

  // Deep link navigation listener (for external phaneris:// URLs)
  onDeepLinkNavigate(callback: (nav: DeepLinkNavigation) => void): () => void

  // Auth
  showLogoutConfirmation(): Promise<boolean>
  showDeleteSessionConfirmation(name: string): Promise<boolean>
  logout(options?: { confirm?: boolean }): Promise<void>

  /**
   * Desktop-only bridge for server-requested confirmations
   * (`client:confirmDialog`). The main process relays the request here so it
   * renders as the app's own dialog instead of a native OS message box, and
   * awaits {@link respondConfirmDialog} for the answer.
   *
   * Optional because the web viewer and any older preload simply do not have
   * it — the main process then keeps its native fallback.
   */
  onConfirmDialogRequest?(callback: (payload: import('./confirm-dialog').ConfirmDialogRequestPayload) => void): () => void
  /** Answer a relayed confirmation with the index of the chosen button. */
  respondConfirmDialog?(id: string, response: number): Promise<{ ok: boolean }>

  // Credential health check (startup validation)
  getCredentialHealth(): Promise<CredentialHealthStatus>

  // Onboarding
  getAuthState(): Promise<AuthState>
  getSetupNeeds(): Promise<SetupNeeds>
  startWorkspaceMcpOAuth(mcpUrl: string): Promise<OAuthResult & { clientId?: string }>
  // Claude OAuth (two-step flow)
  startClaudeOAuth(): Promise<{ success: boolean; authUrl?: string; error?: string }>
  exchangeClaudeCode(code: string, connectionSlug: string): Promise<ClaudeOAuthResult>
  hasClaudeOAuthState(): Promise<boolean>
  clearClaudeOAuthState(): Promise<{ success: boolean }>
  /** Defer onboarding setup — user chose "Setup later" */
  deferSetup(): Promise<{ success: boolean }>

  // ChatGPT OAuth (for Codex chatgptAuthTokens mode)
  startChatGptOAuth(connectionSlug: string): Promise<{ success: boolean; error?: string }>
  cancelChatGptOAuth(): Promise<{ success: boolean }>
  getChatGptAuthStatus(connectionSlug: string): Promise<{ authenticated: boolean; expiresAt?: number; hasRefreshToken?: boolean }>
  chatGptLogout(connectionSlug: string): Promise<{ success: boolean }>

  // GitHub Copilot OAuth
  startCopilotOAuth(connectionSlug: string): Promise<{ success: boolean; error?: string }>
  cancelCopilotOAuth(): Promise<{ success: boolean }>
  getCopilotAuthStatus(connectionSlug: string): Promise<{ authenticated: boolean }>
  copilotLogout(connectionSlug: string): Promise<{ success: boolean }>
  onCopilotDeviceCode(callback: (data: {
    userCode: string
    verificationUri: string
    instructions?: string
    progressMessage?: string
    manualCodeRequested?: boolean
    placeholder?: string
  }) => void): () => void

  /** Unified LLM connection setup */
  setupLlmConnection(setup: LlmConnectionSetup): Promise<{ success: boolean; error?: string }>
  /** Unified connection test — spawns a lightweight agent subprocess to validate credentials */
  testLlmConnectionSetup(params: TestLlmConnectionParams): Promise<TestLlmConnectionResult>
  // Pi provider discovery (main process only — Pi SDK can't run in renderer)
  getPiApiKeyProviders(): Promise<Array<{ key: string; label: string; placeholder: string }>>
  getPiProviderBaseUrl(provider: string): Promise<string | undefined>
  getPiProviderModels(provider: string): Promise<{ models: Array<{ id: string; name: string; costInput: number; costOutput: number; contextWindow: number; reasoning: boolean }>; totalCount: number }>

  // Pi SDK unified OAuth (handles all Pi subscription providers)
  startPiOAuth(connectionSlug: string): Promise<{
    success: boolean
    error?: string
    deviceCode?: { userCode: string; verificationUri: string }
    authUrl?: string
  }>
  /** Headless OAuth: submit a pasted authorization code / redirect URL (OpenRouter). */
  submitPiOAuthCode(connectionSlug: string, code: string): Promise<{ success: boolean; error?: string }>
  cancelPiOAuth(connectionSlug: string): Promise<void>

  // Session-specific model (overrides global)
  getSessionModel(sessionId: string, workspaceId: string): Promise<string | null>
  setSessionModel(sessionId: string, workspaceId: string, model: string | null, connection?: string): Promise<void>

  // Workspace Settings (per-workspace configuration)
  getWorkspaceSettings(workspaceId: string): Promise<WorkspaceSettings | null>
  updateWorkspaceSetting<K extends keyof WorkspaceSettings>(workspaceId: string, key: K, value: WorkspaceSettings[K]): Promise<void>

  // Folder dialog
  openFolderDialog(): Promise<string | null>

  // User Preferences
  readPreferences(): Promise<{ content: string; exists: boolean; path: string }>
  // Trusted desktop window operations. A remote server cannot call these.
  getAllowRemoteEvaluate?(): Promise<boolean>
  setAllowRemoteEvaluate?(allowed: boolean): Promise<boolean>
  clearDismissedUpdateVersion?(version: string): Promise<void>
  getProfileActivity?(timeZone?: string): Promise<import('@phaneris/shared/protocol').ProfileActivity | null>
  getPersonalUsage?(refresh?: boolean): Promise<import('@phaneris/shared/protocol').PersonalUsageSnapshot | null>
  writePreferences(content: string, expectedContent?: string): Promise<{ success: boolean; error?: string; conflict?: boolean }>

  // Session Drafts (persisted composer state — text + attachment refs)
  getDraft(sessionId: string): Promise<import('@phaneris/shared/config').SessionDraft | null>
  setDraft(sessionId: string, draft: import('@phaneris/shared/config').SessionDraft): Promise<void>
  deleteDraft(sessionId: string): Promise<void>
  getAllDrafts(): Promise<Record<string, import('@phaneris/shared/config').SessionDraft>>
  accessReaderFollowUps(sessionId: string, change?: import('@phaneris/shared/protocol').ReaderFollowUpChange): Promise<import('@phaneris/shared/protocol').ReaderFollowUpState>
  onReaderFollowUpsChanged(callback: (sessionId: string, version: number) => void): () => void

  // Session Info Panel
  getSessionFiles(sessionId: string, scope?: SessionFileScope): Promise<SessionFile[]>
  getSessionNotes(sessionId: string): Promise<string>
  setSessionNotes(sessionId: string, content: string): Promise<void>
  watchSessionFiles(sessionId: string, scope?: SessionFileScope): Promise<void>
  unwatchSessionFiles(scope?: SessionFileScope): Promise<void>
  onSessionFilesChanged(callback: (sessionId: string, scope?: SessionFileScope) => void): () => void

  // Sources
  getSources(workspaceId: string): Promise<LoadedSource[]>
  createSource(workspaceId: string, config: Partial<FolderSourceConfig>): Promise<FolderSourceConfig>
  deleteSource(workspaceId: string, sourceSlug: string): Promise<void>
  startSourceOAuth(workspaceId: string, sourceSlug: string): Promise<{ success: boolean; error?: string }>
  saveSourceCredentials(workspaceId: string, sourceSlug: string, credential: string): Promise<void>
  getSourcePermissionsConfig(workspaceId: string, sourceSlug: string): Promise<import('@phaneris/shared/agent').PermissionsConfigFile | null>
  getWorkspacePermissionsConfig(workspaceId: string): Promise<import('@phaneris/shared/agent').PermissionsConfigFile | null>
  getDefaultPermissionsConfig(): Promise<{ config: import('@phaneris/shared/agent').PermissionsConfigFile | null; path: string }>
  getMcpTools(workspaceId: string, sourceSlug: string): Promise<McpToolsResult>

  // OAuth (server-owned credentials, client-orchestrated flow)
  performOAuth(args: { sourceSlug: string; sessionId?: string; authRequestId?: string; restart?: boolean }): Promise<{ success: boolean; error?: string; email?: string }>
  oauthRevoke(sourceSlug: string): Promise<{ success: boolean }>

  // Session content search (full-text search via ripgrep)
  searchSessionContent(workspaceId: string, query: string, searchId?: string): Promise<SessionSearchResult[]>

  // Sources change listener (live updates when sources are added/removed)
  onSourcesChanged(callback: (workspaceId: string, sources: LoadedSource[]) => void): () => void

  // Default permissions change listener (live updates when default.json changes)
  onDefaultPermissionsChanged(callback: () => void): () => void

  // Skills
  getSkills(workspaceId: string, workingDirectory?: string): Promise<LoadedSkill[]>
  getSkillFiles?(workspaceId: string, skillSlug: string): Promise<SkillFile[]>
  deleteSkill(workspaceId: string, skillSlug: string): Promise<void>
  openSkillInEditor(workspaceId: string, skillSlug: string): Promise<void>
  openSkillInFinder(workspaceId: string, skillSlug: string): Promise<void>

  // Skills change listener (live updates when skills are added/removed/modified)
  onSkillsChanged(callback: (workspaceId: string, skills: LoadedSkill[]) => void): () => void

  // Plugins (workspace-owned capability bundles, Agent Plugins 1.0.0 format)
  getPlugins(workspaceId: string): Promise<PluginsListResult>
  /**
   * D9 phase 1 — what an install would create and replace. Returns the overwrite
   * list and the stdio commands verbatim, so the confirmation prompt can show
   * the user exactly what a package will run before anything is written.
   */
  analyzePluginInstall(workspaceId: string, packageRoot: string): Promise<PluginInstallPlan>
  /** D9 phase 2 — perform the install the user approved. */
  installPlugin(workspaceId: string, planId: string): Promise<PluginInstallResult>
  /** D10 phase 1 — what an uninstall removes and what it must retain. */
  analyzePluginUninstall(workspaceId: string, pluginName: string): Promise<PluginUninstallPlan>
  /** D10 phase 2 — remove the plugin and the resources nobody else claims. */
  uninstallPlugin(workspaceId: string, planId: string): Promise<PluginUninstallResult>

  // Plugins change listener (live updates when bundles are installed/removed/edited)
  onPluginsChanged(callback: (workspaceId: string, payload: PluginsListResult) => void): () => void

  // Statuses (workspace-scoped)
  listStatuses(workspaceId: string): Promise<import('@phaneris/shared/statuses').StatusConfig[]>
  reorderStatuses(workspaceId: string, orderedIds: string[]): Promise<void>
  onStatusesChanged(callback: (workspaceId: string) => void): () => void

  // Labels (workspace-scoped)
  listLabels(workspaceId: string): Promise<import('@phaneris/shared/labels').LabelConfig[]>
  createLabel(workspaceId: string, input: import('@phaneris/shared/labels').CreateLabelInput): Promise<import('@phaneris/shared/labels').LabelConfig>
  deleteLabel(workspaceId: string, labelId: string): Promise<{ stripped: number }>
  onLabelsChanged(callback: (workspaceId: string) => void): () => void

  // Calendar (workspace-scoped standalone schedule entries)
  listCalendarEntries(workspaceId: string): Promise<import('@phaneris/shared/protocol').CalendarEntry[]>
  createCalendarEntry(workspaceId: string, input: import('@phaneris/shared/protocol').CalendarEntryInput): Promise<import('@phaneris/shared/protocol').CalendarEntry>
  updateCalendarEntry(workspaceId: string, entryId: string, input: import('@phaneris/shared/protocol').CalendarEntryInput): Promise<import('@phaneris/shared/protocol').CalendarEntry>
  deleteCalendarEntry(workspaceId: string, entryId: string): Promise<void>
  onCalendarEntriesChanged(callback: (workspaceId: string) => void): () => void

  // Work items (workspace-scoped canonical project-management tasks)
  listWorkItems(workspaceId: string): Promise<import('@phaneris/shared/work-items').WorkItem[]>
  createWorkItem(workspaceId: string, input: import('@phaneris/shared/work-items').CreateWorkItemInput): Promise<import('@phaneris/shared/work-items').WorkItem>
  updateWorkItem(workspaceId: string, itemId: string, patch: import('@phaneris/shared/work-items').UpdateWorkItemInput): Promise<import('@phaneris/shared/work-items').WorkItem>
  deleteWorkItem(workspaceId: string, itemId: string): Promise<void>
  onWorkItemsChanged(callback: (workspaceId: string) => void): () => void

  // Artifacts (workspace-scoped revisioned deliverables)
  listArtifacts(workspaceId: string, filter?: import('@phaneris/shared/artifacts').ArtifactListFilter): Promise<import('@phaneris/shared/artifacts').ResolvedArtifact[]>
  getArtifact(workspaceId: string, artifactId: string, revision?: string, sessionId?: string): Promise<import('@phaneris/shared/artifacts').ResolvedArtifact>
  createArtifact(workspaceId: string, input: import('@phaneris/shared/artifacts').CreateArtifactDraftInput): Promise<import('@phaneris/shared/artifacts').ResolvedArtifact>
  applyArtifact(workspaceId: string, artifactId: string, input: import('@phaneris/shared/artifacts').ApplyArtifactDraftInput): Promise<import('@phaneris/shared/artifacts').ResolvedArtifact>
  inspectArtifact(workspaceId: string, artifactId: string, leaseId?: string): Promise<import('@phaneris/shared/artifacts').ResolvedArtifact>
  submitArtifact(workspaceId: string, artifactId: string, expectedRevision?: string, leaseId?: string): Promise<import('@phaneris/shared/artifacts').ResolvedArtifact>
  reviseArtifact(workspaceId: string, artifactId: string): Promise<import('@phaneris/shared/artifacts').ResolvedArtifact>
  acceptArtifact(workspaceId: string, artifactId: string, expectedRevision: string): Promise<import('@phaneris/shared/artifacts').AcceptArtifactResult>
  saveArtifactCopy(workspaceId: string, artifactId: string, expectedRevision: string, name: string): Promise<string>
  discardArtifact(workspaceId: string, artifactId: string): Promise<import('@phaneris/shared/artifacts').ResolvedArtifact>
  acquireArtifactLease(workspaceId: string, artifactId: string, owner: 'agent' | 'user', durationMs?: number): Promise<import('@phaneris/shared/artifacts').ResolvedArtifact>
  accessArtifactDraftRecovery(workspaceId: string, sessionId: string, artifactId: string, leaseId: string, update?: import('@phaneris/shared/artifacts').ArtifactDraftRecovery | null): Promise<import('@phaneris/shared/artifacts').ArtifactDraftRecovery | null>
  releaseArtifactLease(workspaceId: string, artifactId: string, leaseId: string): Promise<import('@phaneris/shared/artifacts').ResolvedArtifact>
  onArtifactsChanged(callback: (workspaceId: string, sessionId?: string, artifactId?: string) => void): () => void

  // LLM connections change listener
  onLlmConnectionsChanged(callback: () => void): () => void

  // Views (workspace-scoped, stored in views.json)
  listViews(workspaceId: string): Promise<import('@phaneris/shared/views').ViewConfig[]>
  saveViews(workspaceId: string, views: import('@phaneris/shared/views').ViewConfig[]): Promise<void>

  // Generic workspace image loading/saving
  readWorkspaceImage(workspaceId: string, relativePath: string): Promise<string | null>
  writeWorkspaceImage(workspaceId: string, relativePath: string, base64: string, mimeType: string): Promise<void>

  // Tool icon mappings
  getToolIconMappings(): Promise<ToolIconMapping[]>

  // Theme (app-level default)
  getAppTheme(): Promise<import('@config/theme').ThemeOverrides | null>
  loadPresetThemes(): Promise<import('@config/theme').ThemeSummary[]>
  loadPresetTheme(themeId: string): Promise<import('@config/theme').PresetTheme | null>
  getThemePreferences(): Promise<import('@config/theme').ThemePreferences>
  setThemePreferences(preferences: import('@config/theme').ThemePreferences): Promise<import('@config/theme').ThemePreferences>
  getColorTheme(): Promise<string>
  setColorTheme(themeId: string): Promise<void>
  getWorkspaceColorTheme(workspaceId: string): Promise<string | null>
  setWorkspaceColorTheme(workspaceId: string, themeId: string | null): Promise<void>
  getAllWorkspaceThemes(): Promise<Record<string, string | undefined>>

  // Theme change listeners
  onAppThemeChange(callback: (theme: import('@config/theme').ThemeOverrides | null) => void): () => void
  onUserThemesChanged(callback: (data: { themeId: string }) => void): () => void

  // Logo URL resolution
  getLogoUrl(serviceUrl: string, provider?: string): Promise<string | null>

  // Notifications
  showNotification(title: string, body: string, workspaceId: string, sessionId: string): Promise<void>
  getNotificationsEnabled(): Promise<boolean>
  setNotificationsEnabled(enabled: boolean): Promise<void>

  // Input settings
  getAutoCapitalisation(): Promise<boolean>
  setAutoCapitalisation(enabled: boolean): Promise<void>
  getSendMessageKey(): Promise<'enter' | 'cmd-enter'>
  setSendMessageKey(key: 'enter' | 'cmd-enter'): Promise<void>
  getSpellCheck(): Promise<boolean>
  setSpellCheck(enabled: boolean): Promise<void>
  onInputPreferencesChange?(callback: (preferences: import('@phaneris/shared/protocol').InputPreferences) => void): () => void

  // Power settings
  getKeepAwakeWhileRunning(): Promise<boolean>
  setKeepAwakeWhileRunning(enabled: boolean): Promise<void>

  // Tools settings
  getBrowserToolEnabled(): Promise<boolean>
  setBrowserToolEnabled(enabled: boolean): Promise<void>

  // Appearance settings
  getRichToolDescriptions(): Promise<boolean>
  setRichToolDescriptions(enabled: boolean): Promise<void>

  // Prompt caching & context
  getExtendedPromptCache(): Promise<boolean>
  getContextPolicy(): Promise<import('@phaneris/shared/agent/context-policy').ContextPolicy>
  getCompactionThreshold(): Promise<CompactionThreshold>
  setCompactionThreshold(value: CompactionThreshold): Promise<void>
  setContextPolicy(policy: import('@phaneris/shared/agent/context-policy').ContextPolicy): Promise<void>
  getPromptCacheWarming(): Promise<boolean>
  setExtendedPromptCache(enabled: boolean): Promise<void>
  setPromptCacheWarming(enabled: boolean): Promise<void>

  // RTK token optimization
  getRtkEnabled(): Promise<boolean>
  setRtkEnabled(enabled: boolean): Promise<void>
  getRtkExcludeCommands(): Promise<string[]>
  setRtkExcludeCommands(commands: string[]): Promise<string[]>
  getRtkStatus(opts?: { forceRecheck?: boolean }): Promise<RtkStatus>
  getRtkGain(): Promise<{ totalCommands: number; totalInput: number; totalOutput: number; totalSaved: number; avgSavingsPct: number; totalTimeMs: number; avgTimeMs: number } | null>

  // Decision model (Jev / TypeSafe System One) — opt-in decision layer
  getDecisionLayerSettings(): Promise<DecisionLayerSettings>
  getDecisionUsage(): Promise<DecisionUsageReport>
  getSessionDecisions(sessionId: string, query?: import('@phaneris/shared/decisions/session').SessionDecisionQuery): Promise<import('@phaneris/shared/decisions/session').SessionDecisionReport>
  onSessionDecisionsChanged(callback: (sessionId: string, revision: number) => void): () => void
  setDecisionLayerSettings(patch: DecisionLayerSettingsPatch): Promise<DecisionLayerSettings>
  getDecisionLayerStatus(): Promise<DecisionLayerStatus>
  setDecisionApiKey(provider: DecisionProviderId, apiKey: string): Promise<void>
  deleteDecisionApiKey(provider: DecisionProviderId): Promise<boolean>
  testDecisionConnection(options?: { settings?: DecisionLayerSettingsPatch; apiKey?: string }): Promise<DecisionTestResult>
  /** GET {baseUrl}/health of the configured local decision server (Laya / custom). Never rejects for network errors. */
  probeDecisionServer(options?: { baseUrl?: string }): Promise<DecisionServerProbe>

  // Network proxy settings
  getNetworkProxySettings(): Promise<NetworkProxySettings | undefined>
  setNetworkProxySettings(settings: NetworkProxySettings): Promise<void>

  refreshBadge(): Promise<void>
  setDockIconWithBadge(dataUrl: string): Promise<void>
  onBadgeDraw(callback: (data: { count: number; iconDataUrl: string }) => void): () => void
  onBadgeDrawWindows(callback: (data: { count: number }) => void): () => void
  getWindowFocusState(): Promise<boolean>
  onWindowFocusChange(callback: (isFocused: boolean) => void): () => void
  setTitleBarOverlay(options: { color: string; symbolColor: string; height: number }): Promise<void>
  onNotificationNavigate(callback: (data: { workspaceId: string; sessionId: string }) => void): () => void

  // Theme preferences sync across windows
  broadcastThemePreferences(preferences: import('@config/theme').ThemePreferences): Promise<void>
  onThemePreferencesChange(callback: (preferences: import('@config/theme').ThemePreferences) => void): () => void

  // Workspace theme sync across windows
  broadcastWorkspaceThemeChange(workspaceId: string, themeId: string | null): Promise<void>
  onWorkspaceThemeChange(callback: (data: { workspaceId: string; themeId: string | null }) => void): () => void

  // Git operations
  getGitBranch(dirPath: string): Promise<string | null>

  // Git Bash (Windows)
  checkGitBash(): Promise<GitBashStatus>
  browseForGitBash(): Promise<string | null>
  setGitBashPath(path: string): Promise<{ success: boolean; error?: string }>

  // Menu actions (from renderer to main)
  menuQuit(): Promise<void>
  menuNewWindow(): Promise<void>
  menuMinimize(): Promise<void>
  menuMaximize(): Promise<void>
  menuZoomIn(): Promise<void>
  menuZoomOut(): Promise<void>
  menuZoomReset(): Promise<void>
  menuToggleDevTools(): Promise<void>
  menuUndo(): Promise<void>
  menuRedo(): Promise<void>
  menuCut(): Promise<void>
  menuCopy(): Promise<void>
  menuPaste(): Promise<void>
  menuSelectAll(): Promise<void>

  // Browser pane management
  browserPane: {
    create(input?: string | BrowserPaneCreateOptions): Promise<string>
    destroy(id: string): Promise<void>
    list(): Promise<BrowserInstanceInfo[]>
    navigate(id: string, url: string): Promise<{ url: string; title: string }>
    goBack(id: string): Promise<void>
    goForward(id: string): Promise<void>
    reload(id: string): Promise<void>
    stop(id: string): Promise<void>
    focus(id: string): Promise<void>
    emptyStateLaunch(payload: BrowserEmptyStateLaunchPayload): Promise<BrowserEmptyStateLaunchResult>
    onStateChanged(callback: (info: BrowserInstanceInfo) => void): () => void
    onRemoved(callback: (id: string) => void): () => void
    onInteracted(callback: (id: string) => void): () => void
  }

  // LLM Connections (provider configurations)
  listLlmConnections(): Promise<LlmConnection[]>
  listLlmConnectionsWithStatus(): Promise<LlmConnectionWithStatus[]>
  getLlmConnection(slug: string): Promise<LlmConnection | null>
  getLlmConnectionApiKey(slug: string): Promise<string | null>
  saveLlmConnection(connection: LlmConnection): Promise<{ success: boolean; error?: string }>
  deleteLlmConnection(slug: string): Promise<{ success: boolean; error?: string }>
  testLlmConnection(slug: string): Promise<{ success: boolean; error?: string }>
  setDefaultLlmConnection(slug: string): Promise<{ success: boolean; error?: string }>
  getDefaultThinkingLevel(): Promise<ThinkingLevel>
  getCallLlmSettings(): Promise<CallLlmSettings>
  setCallLlmSettings(settings: CallLlmSettings): Promise<CallLlmSettings>
  getImageGenerationSettings(): Promise<ImageGenerationStatus>
  discoverImageGenerationModels(connectionSlug: string): Promise<ImageGenerationStatus['connections'][number]['models']>
  setImageGenerationSettings(settings: ImageGenerationSettings): Promise<ImageGenerationStatus>
  setDefaultThinkingLevel(level: ThinkingLevel): Promise<{ success: boolean; error?: string }>
  setWorkspaceDefaultLlmConnection(workspaceId: string, slug: string | null): Promise<{ success: boolean; error?: string }>

  // Projects (workspace-scoped)
  getProjects(workspaceId: string): Promise<import('@phaneris/shared/projects/types').LoadedProject[]>
  getProject(workspaceId: string, projectIdOrSlug: string): Promise<unknown | null>
  createProject(workspaceId: string, input: import('@phaneris/shared/projects/types').CreateProjectInput): Promise<import('@phaneris/shared/projects/types').ProjectConfig>
  updateProject(workspaceId: string, projectSlug: string, patch: Partial<Omit<import('@phaneris/shared/projects/types').ProjectConfig, 'id' | 'slug' | 'createdAt'>>): Promise<import('@phaneris/shared/projects/types').ProjectConfig>
  deleteProject(workspaceId: string, projectSlug: string): Promise<void>
  listProjectAssets(workspaceId: string, projectSlug: string): Promise<unknown>
  uploadProjectAsset(workspaceId: string, projectSlug: string, input: { filename: string; base64?: string; text?: string; sourcePath?: string }): Promise<import('@phaneris/shared/projects/types').ProjectAsset>
  deleteProjectAsset(workspaceId: string, projectSlug: string, filename: string): Promise<void>
  onProjectsChanged(callback: (workspaceId: string, projects: import('@phaneris/shared/projects/types').LoadedProject[]) => void): () => void

  // Pages (workspace-scoped mini dashboards)
  getPages(workspaceId: string): Promise<import('@phaneris/shared/pages/types').LoadedPage[]>
  getPage(workspaceId: string, pageIdOrSlug: string): Promise<import('@phaneris/shared/pages/types').LoadedPage | null>
  createPage(workspaceId: string, input: import('@phaneris/shared/pages/types').CreatePageInput): Promise<import('@phaneris/shared/pages/types').PageConfig>
  /** Optional fields (projectId, description, refresh) accept explicit null = clear (undefined is dropped by the JSON transport). */
  updatePage(workspaceId: string, pageSlug: string, patch: Partial<Omit<import('@phaneris/shared/pages/types').PageConfig, 'id' | 'slug' | 'createdAt' | 'contentDigest' | 'lastRefresh' | 'grants' | 'share' | 'projectId' | 'description' | 'refresh'>> & { projectId?: string | null; description?: string | null; refresh?: import('@phaneris/shared/pages/types').PageRefreshSpec | null }): Promise<import('@phaneris/shared/pages/types').PageConfig>
  deletePage(workspaceId: string, pageSlug: string): Promise<{ publicCopyMayRemain: boolean }>
  getPageContent(workspaceId: string, pageSlug: string): Promise<{ content: string | null; contentDigest?: string }>
  setPageContent(workspaceId: string, pageSlug: string, content: string): Promise<import('@phaneris/shared/pages/types').PageConfig>
  getPageData(workspaceId: string, pageSlug: string): Promise<import('@phaneris/shared/pages/types').PageDataSnapshot | null>
  listPageGrants(workspaceId: string, pageSlug: string): Promise<import('@phaneris/shared/pages/types').PageActionGrant[]>
  issuePageGrant(workspaceId: string, pageSlug: string, input: { action: import('@phaneris/shared/pages/types').PageActionDescriptor; description?: string; ttlMs?: number }): Promise<import('@phaneris/shared/pages/types').PageActionGrant>
  revokePageGrant(workspaceId: string, pageSlug: string, grantId: string): Promise<boolean>
  createPageLease(workspaceId: string, pageSlug: string): Promise<{ lease: import('@phaneris/shared/pages/types').PageRenderLease; content: string }>
  /** Desktop-only document transport; the RPC lease still belongs to its source server. */
  registerPageDocument?(input: import('./page-document').PageDocumentInput): Promise<string>
  releasePageDocument?(url: string): Promise<void>
  releasePageLease(workspaceId: string, leaseId: string): Promise<void>
  executePageAction(workspaceId: string, request: import('@phaneris/shared/pages/types').PageActionRequest): Promise<import('@phaneris/shared/pages/types').PageActionResult>
  cancelPageAction(workspaceId: string, requestId: string): Promise<boolean>
  getPageShareCapabilities(): Promise<{ sharingEnabled: boolean }>
  /** What `includeData` would publish + key paths that look credential-bearing (warn-only). */
  getPageShareDataScan(workspaceId: string, pageSlug: string): Promise<{ snapshotBytes: number | null; secretCandidates: string[] }>
  publishPage(workspaceId: string, pageSlug: string, options: { includeData: boolean; password?: string; viewOnlyAcknowledged?: boolean }): Promise<import('@phaneris/shared/pages/types').PageConfig>
  setPagePublicationPassword(workspaceId: string, pageSlug: string, password: string | null): Promise<import('@phaneris/shared/pages/types').PageConfig>
  unpublishPage(workspaceId: string, pageSlug: string): Promise<{ config: import('@phaneris/shared/pages/types').PageConfig; warning?: 'remote-copy-may-remain' }>
  /** Read a page's cached poster as a data URL — only returns when fresh (digest matches current content). */
  getPageThumbnail(workspaceId: string, pageSlug: string): Promise<{ dataUrl: string; digest: string } | null>
  /** Request a (re)capture of a page's poster (no-op on hosts without a capturer). */
  regeneratePageThumbnail(workspaceId: string, pageSlug: string): Promise<boolean>
  onPagesChanged(callback: (workspaceId: string, pages: import('@phaneris/shared/pages/types').LoadedPage[]) => void): () => void

  // Automations
  getAutomations(workspaceId: string): Promise<import('@phaneris/shared/automations/types').AutomationRuleSnapshot>

  // Automation testing (manual trigger)
  testAutomation(payload: TestAutomationPayload): Promise<TestAutomationResult>

  // Automation state management
  changeAutomationRules(workspaceId: string, change: import('@phaneris/shared/automations/types').AutomationRuleChange): Promise<number>
  getAutomationHistory(workspaceId: string, automationId: string, limit?: number): Promise<Array<{ id: string; ts: number; ok: boolean; unsupported?: boolean; sessionId?: string; prompt?: string; error?: string; skipped?: string; webhook?: { method: string; url: string; statusCode: number; durationMs: number; attempts?: number; error?: string; responseBody?: string; deliveryId?: string; outcome?: 'unknown' | 'retry_pending' } }>>
  getAutomationLastExecuted(workspaceId: string): Promise<Record<string, number>>
  replayAutomation(workspaceId: string, automationId: string): Promise<{ results: Array<{ type: string; url: string; statusCode: number; success: boolean; error?: string; duration: number }> }>

  // Automations change listener
  onAutomationsChanged(callback: (workspaceId: string) => void): () => void

  // Language
  changeLanguage(lang: string): Promise<void>

  // Resources (cross-workspace export/import)
  exportResources(workspaceId: string, options: ExportResourcesOptions): Promise<ExportResult>
  importResources(workspaceId: string, bundle: ResourceBundle, mode: ResourceImportMode): Promise<ResourceImportResult>

  // Messaging gateway — workspaceId is taken from the client handshake (ctx.workspaceId)
  getMessagingConfig(): Promise<{
    enabled: boolean
    platforms: Record<string, { enabled: boolean; accessMode?: MessagingPlatformAccessMode; owners?: MessagingPlatformOwnerInfo[] } | undefined>
    runtime: Record<string, MessagingPlatformRuntimeInfo | undefined>
  } | null>
  updateMessagingConfig(config: Record<string, unknown>): Promise<void>
  testTelegramToken(token: string): Promise<{ success: boolean; botName?: string; botUsername?: string; error?: string }>
  saveTelegramToken(token: string): Promise<void>
  testLarkCredentials(creds: { appId: string; appSecret: string; domain: 'lark' | 'feishu' }): Promise<{ success: boolean; botName?: string; error?: string }>
  saveLarkCredentials(creds: { appId: string; appSecret: string; domain: 'lark' | 'feishu' }): Promise<void>
  saveWeComCredentials(creds: { botId: string; secret: string; wsUrl?: string }): Promise<void>
  disconnectMessagingPlatform(platform: string): Promise<void>
  forgetMessagingPlatform(platform: string): Promise<void>
  getMessagingBindings(): Promise<Array<{ id: string; workspaceId: string; sessionId: string; platform: string; channelId: string; threadId?: number; channelName?: string; enabled: boolean; createdAt: number; accessMode?: MessagingBindingAccessMode; allowedSenderIds?: string[] }>>
  generateMessagingPairingCode(sessionId: string, platform: string): Promise<{ code: string; expiresAt: number; botUsername?: string }>
  /** Telegram supergroup pairing — returns a code typed in the supergroup to capture its chatId. */
  generateMessagingSupergroupCode(platform: string): Promise<{ code: string; expiresAt: number; botUsername?: string }>
  /** Read the workspace's currently paired Telegram supergroup, if any. */
  getMessagingSupergroup(): Promise<{ chatId: string; title: string; capturedAt: number } | null>
  /** Forget the paired Telegram supergroup (existing topic bindings stay on disk but stop matching). */
  unbindMessagingSupergroup(): Promise<{ success: boolean }>
  unbindMessagingSession(sessionId: string, platform?: string): Promise<void>
  unbindMessagingBinding(bindingId: string): Promise<{ success: boolean }>
  onMessagingBindingChanged(callback: (workspaceId: string) => void): () => void
  onMessagingPlatformStatus(callback: (workspaceId: string, platform: string, status: MessagingPlatformRuntimeInfo) => void): () => void
  // WhatsApp (subprocess-based Baileys adapter)
  startWhatsAppConnect(): Promise<{ success: boolean }>
  submitWhatsAppPhone(phoneNumber: string): Promise<{ success: boolean }>
  onWhatsAppEvent(callback: (payload: { workspaceId: string; event: WhatsAppUiEvent }) => void): () => void
  // WeChat (微信 iLink ClawBot adapter)
  startWeChatConnect(): Promise<{ success: boolean }>
  submitWeChatVerifyCode(code: string): Promise<{ success: boolean }>
  cancelWeChatConnect(): Promise<void>
  onWeChatEvent(callback: (payload: { workspaceId: string; event: WeChatUiEvent }) => void): () => void
  // Messaging access control (Phase 3)
  getMessagingPlatformOwners(platform: string): Promise<MessagingPlatformOwnerInfo[]>
  setMessagingPlatformOwners(platform: string, owners: MessagingPlatformOwnerInfo[]): Promise<MessagingPlatformOwnerInfo[]>
  getMessagingPlatformAccessMode(platform: string): Promise<MessagingPlatformAccessMode>
  setMessagingPlatformAccessMode(platform: string, mode: MessagingPlatformAccessMode): Promise<{ success: boolean }>
  getMessagingPendingSenders(platform?: string): Promise<MessagingPendingSenderInfo[]>
  dismissMessagingPendingSender(platform: string, userId: string, opts?: { reason?: MessagingPendingRejectReason; bindingId?: string }): Promise<{ success: boolean }>
  allowMessagingPendingSender(
    platform: string,
    userId: string,
    entryKey?: { reason?: MessagingPendingRejectReason; bindingId?: string },
  ): Promise<{ owners: MessagingPlatformOwnerInfo[]; bindingId?: string }>
  setMessagingBindingAccess(bindingId: string, access: { mode: MessagingBindingAccessMode; allowedSenderIds?: string[] }): Promise<{ success: boolean }>
  onMessagingPendingChanged(callback: (workspaceId: string) => void): () => void
}

export interface MessagingPlatformRuntimeInfo {
  platform: string
  configured: boolean
  connected: boolean
  state: 'disconnected' | 'connecting' | 'connected' | 'reconnect_required' | 'error'
  identity?: string
  lastError?: string
  updatedAt: number
}

/**
 * Workspace-level access policy for a messaging platform.
 * Mirrors the canonical type in `@phaneris/messaging-gateway`.
 */
export type MessagingPlatformAccessMode = 'open' | 'owner-only'

/** Per-binding access policy. */
export type MessagingBindingAccessMode = 'inherit' | 'allow-list' | 'open'

export interface MessagingPlatformOwnerInfo {
  userId: string
  displayName?: string
  username?: string
  addedAt: number
}

export type MessagingPendingRejectReason = 'not-owner' | 'not-on-binding-allowlist'

export interface MessagingPendingSenderInfo {
  platform: string
  userId: string
  displayName?: string
  username?: string
  lastAttemptAt: number
  attemptCount: number
  reason?: MessagingPendingRejectReason
  bindingId?: string
  sessionId?: string
  channelId?: string
  threadId?: number
}

/** Event payloads broadcast from the WhatsApp subprocess to the UI. */
export type WhatsAppUiEvent =
  | { type: 'qr'; qr: string }
  | { type: 'pairing_code'; code: string }
  | { type: 'connected'; jid?: string; name?: string }
  | { type: 'disconnected'; loggedOut: boolean; reason?: string }
  | { type: 'unavailable'; reason: string; message: string }
  | { type: 'error'; message: string }

/** Event payloads broadcast from the WeChat login flow to the UI. */
export type WeChatUiEvent =
  | { type: 'qr'; qr: string }
  | { type: 'scanned' }
  | { type: 'need_verifycode' }
  | { type: 'connected' }
  | { type: 'error'; message: string }
// Navigation types (renderer-only)
// =============================================================================

/**
 * Legacy right-sidebar value shape.
 * @deprecated Only used to migrate legacy `?sidebar=` URLs into Workbench tabs.
 */
export type RightSidebarPanel =
  | { type: 'files'; path?: string }
  | { type: 'history' }
  | { type: 'none' }

/**
 * Session filter options
 */
export type SessionFilter =
  | { kind: 'allSessions' }
  | { kind: 'flagged' }
  | { kind: 'state'; stateId: string }
  | { kind: 'label'; labelId: string }
  | { kind: 'view'; viewId: string }
  | { kind: 'archived' }

/**
 * Settings subpage options - re-exported from settings-registry (single source of truth)
 */
export type { SettingsSubpage } from './settings-registry'
import { isValidSettingsSubpage, type SettingsSubpage } from './settings-registry'

/**
 * Sessions navigation state
 */
export interface SessionsNavigationState {
  navigator: 'sessions'
  filter: SessionFilter
  details: { type: 'session'; sessionId: string } | null
}

/**
 * Source type filter for sources navigation
 */
export interface SourceFilter {
  kind: 'type'
  sourceType: 'api' | 'mcp' | 'local'
}

/**
 * Automation type filter for automations navigation
 */
export interface AutomationFilter {
  kind: 'type'
  automationType: 'scheduled' | 'event' | 'agentic'
}

/**
 * Sources navigation state
 */
export interface SourcesNavigationState {
  navigator: 'sources'
  filter?: SourceFilter
  details: { type: 'source'; sourceSlug: string } | null
}

/**
 * Settings navigation state
 *
 * `subpage: null` means the bare `settings` route — navigator-only view in compact
 * mode. On desktop, the content panel falls back to the App page so it isn't empty.
 * Sources/Skills/Automations use `details: null` for the same purpose.
 */
export interface SettingsNavigationState {
  navigator: 'settings'
  subpage: SettingsSubpage | null
}

/**
 * Skills navigation state
 */
export interface SkillsNavigationState {
  navigator: 'skills'
  details: { type: 'skill'; skillSlug: string } | null
}

/**
 * Plugins navigation state
 *
 * Two levels, like Sources and Skills: the list at `plugins`, and a bundle's
 * own page at `plugins/plugin/<name>`. A bundle's contributed skills and
 * sources keep their own entries in the Skills / Sources sections — this page
 * summarizes and links, it does not re-own them (plugin-bundles design P7-2).
 */
export interface PluginsNavigationState {
  navigator: 'plugins'
  details: { type: 'plugin'; pluginName: string } | null
}

/**
 * Automations navigation state
 */
export interface AutomationsNavigationState {
  navigator: 'automations'
  filter?: AutomationFilter
  details: { type: 'automation'; automationId: string } | null
}

/**
 * Enabled projections inside the Project Management surface.
 *
 * Gantt/timeline deliberately stay out of this union until they have a real
 * renderer and WorkItem backing model. Adding a future view happens here and
 * in the project-view registry instead of creating another top-level surface.
 */
export const PROJECT_MANAGEMENT_VIEWS = ['overview', 'list', 'board', 'calendar', 'gantt'] as const
export type ProjectManagementView = (typeof PROJECT_MANAGEMENT_VIEWS)[number]

export function isProjectManagementView(value: string): value is ProjectManagementView {
  return (PROJECT_MANAGEMENT_VIEWS as readonly string[]).includes(value)
}

/**
 * Project Management navigation state.
 *
 * The navigator key remains `projects` for URL/backward compatibility, while
 * `view` identifies the active peer projection within the one surface.
 */
export interface ProjectsNavigationState {
  navigator: 'projects'
  view: ProjectManagementView
  /*
   * Only a project page is addressable inside the surface now. The board, the
   * calendar and the timeline each open their rows in the shared Task Definition
   * overlay, which is not a route — so `workItem` and `calendarEntry` details were
   * vocabulary for pages that no longer exist.
   */
  details: { type: 'project'; projectSlug: string } | null
}

/**
 * Bound content-workbench panel types.
 *
 * These panels (Files, Context, Preview, Run, Terminal, Artifact) follow the active
 * session and carry no session id in their route — the route is a single
 * segment constant. Legacy Context/Preview/Review entries resolve to Run/Files.
 */
export type BoundPanelType = 'files' | 'trajectory' | 'terminal' | 'computer'

/**
 * Content-workbench panel navigation state.
 *
 * Represents a bound panel that follows the active session. `panel` carries
 * the specific bound panel kind so routes round-trip through
 * `buildRouteFromNavigationState` without loss.
 */
export interface OtherNavigationState {
  navigator: 'other'
  panel: BoundPanelType | 'artifact'
  /** Required only for the artifact workbench route. */
  artifactId?: string
  artifactRevision?: string
  artifactSessionId?: string
}

/**
 * Pages navigation state
 *
 * Bare `pages` (details: null) shows the full-width library grid — it never
 * auto-selects a page. Like board mode, the middle navigator collapses to
 * zero width while a pages route is active.
 */
export interface PagesNavigationState {
  navigator: 'pages'
  details: { type: 'page'; pageSlug: string } | null
  rightSidebar?: RightSidebarPanel
}

/**
 * Unified navigation state
 */
export type NavigationState =
  | SessionsNavigationState
  | SourcesNavigationState
  | SettingsNavigationState
  | SkillsNavigationState
  | PluginsNavigationState
  | AutomationsNavigationState
  | ProjectsNavigationState
  | OtherNavigationState
  | PagesNavigationState

export const isSessionsNavigation = (
  state: NavigationState
): state is SessionsNavigationState => state.navigator === 'sessions'

export const isSourcesNavigation = (
  state: NavigationState
): state is SourcesNavigationState => state.navigator === 'sources'

export const isSettingsNavigation = (
  state: NavigationState
): state is SettingsNavigationState => state.navigator === 'settings'

export const isSkillsNavigation = (
  state: NavigationState
): state is SkillsNavigationState => state.navigator === 'skills'

export const isPluginsNavigation = (
  state: NavigationState
): state is PluginsNavigationState => state.navigator === 'plugins'

export const isAutomationsNavigation = (
  state: NavigationState
): state is AutomationsNavigationState => state.navigator === 'automations'

export const isProjectsNavigation = (
  state: NavigationState
): state is ProjectsNavigationState => state.navigator === 'projects'

export const isOtherNavigation = (
  state: NavigationState
): state is OtherNavigationState => state.navigator === 'other'

export const isPagesNavigation = (
  state: NavigationState
): state is PagesNavigationState => state.navigator === 'pages'

export const DEFAULT_NAVIGATION_STATE: NavigationState = {
  navigator: 'sessions',
  filter: { kind: 'allSessions' },
  details: null,
}

export const getNavigationStateKey = (state: NavigationState): string => {
  if (state.navigator === 'sources') {
    if (state.details) {
      return `sources/source/${state.details.sourceSlug}`
    }
    return 'sources'
  }
  if (state.navigator === 'skills') {
    if (state.details?.type === 'skill') {
      return `skills/skill/${state.details.skillSlug}`
    }
    return 'skills'
  }
  if (state.navigator === 'plugins') {
    return 'plugins'
  }
  if (state.navigator === 'automations') {
    if (state.details?.type === 'automation') {
      return `automations/automation/${state.details.automationId}`
    }
    return 'automations'
  }
  if (state.navigator === 'projects') {
    if (state.details?.type === 'project') {
      return `projects/project/${state.details.projectSlug}`
    }
    if (state.view === 'board') return 'kanban'
    if (state.view === 'calendar') return 'calendar'
    if (state.view === 'gantt') return 'gantt'
    return state.view === 'overview' ? 'projects' : 'projects/list'
  }
  if (state.navigator === 'pages') {
    if (state.details?.type === 'page') {
      return `pages/page/${state.details.pageSlug}`
    }
    return 'pages'
  }
  if (state.navigator === 'settings') {
    if (state.subpage === null) return 'settings'
    return `settings:${state.subpage}`
  }
  if (state.navigator === 'other') {
    if (state.panel === 'artifact' && state.artifactId && state.artifactRevision) {
      return `other:artifact-revision:${[state.artifactId, state.artifactRevision, state.artifactSessionId ?? ''].map(encodeURIComponent).join('/')}`
    }
    return state.panel === 'artifact' && state.artifactId
      ? `other:artifact:${state.artifactId}`
      : `other:${state.panel}`
  }
  // Chats
  const f = state.filter
  let base: string
  if (f.kind === 'state') base = `state:${f.stateId}`
  else if (f.kind === 'label') base = `label:${f.labelId}`
  else if (f.kind === 'view') base = `view:${f.viewId}`
  else base = f.kind
  if (state.details) {
    return `${base}/chat/${state.details.sessionId}`
  }
  return base
}

export const parseNavigationStateKey = (key: string): NavigationState | null => {
  // Handle sources
  if (key === 'sources') return { navigator: 'sources', details: null }
  if (key.startsWith('sources/source/')) {
    const sourceSlug = key.slice(15)
    if (sourceSlug) {
      return { navigator: 'sources', details: { type: 'source', sourceSlug } }
    }
    return { navigator: 'sources', details: null }
  }

  // Handle skills
  if (key === 'skills') return { navigator: 'skills', details: null }
  if (key.startsWith('skills/skill/')) {
    const skillSlug = key.slice(13)
    if (skillSlug) {
      return { navigator: 'skills', details: { type: 'skill', skillSlug } }
    }
    return { navigator: 'skills', details: null }
  }

  // Handle plugins
  if (key === 'plugins') return { navigator: 'plugins', details: null }

  // Handle automations
  if (key === 'automations') return { navigator: 'automations', details: null }
  if (key.startsWith('automations/automation/')) {
    const automationId = key.slice(23)
    if (automationId) {
      return { navigator: 'automations', details: { type: 'automation', automationId } }
    }
    return { navigator: 'automations', details: null }
  }

  // Handle direct Kanban and Calendar projections. Legacy project-prefixed
  // keys remain accepted below for persisted navigation compatibility.
  if (key === 'kanban' || key === 'board') {
    return { navigator: 'projects', view: 'board', details: null }
  }
  if (key === 'calendar') {
    return { navigator: 'projects', view: 'calendar', details: null }
  }
  if (key === 'gantt') {
    return { navigator: 'projects', view: 'gantt', details: null }
  }

  // Handle projects
  if (key === 'projects') return { navigator: 'projects', view: 'overview', details: null }
  if (key.startsWith('projects/project/')) {
    const projectSlug = key.slice(17)
    if (projectSlug) {
      return { navigator: 'projects', view: 'overview', details: { type: 'project', projectSlug } }
    }
    return { navigator: 'projects', view: 'overview', details: null }
  }
  if (key.startsWith('projects/')) {
    const view = key.slice(9)
    if (isProjectManagementView(view)) {
      return { navigator: 'projects', view, details: null }
    }
  }

  // Handle pages
  if (key === 'pages') return { navigator: 'pages', details: null }
  if (key.startsWith('pages/page/')) {
    const pageSlug = key.slice(11)
    if (pageSlug) {
      return { navigator: 'pages', details: { type: 'page', pageSlug } }
    }
    return { navigator: 'pages', details: null }
  }

  // Handle settings
  if (key === 'settings') return { navigator: 'settings', subpage: null }
  if (key.startsWith('settings:')) {
    const subpage = key.slice(9)
    if (isValidSettingsSubpage(subpage)) {
      return { navigator: 'settings', subpage }
    }
  }

  if (key.startsWith('other:')) {
    if (key.startsWith('other:artifact-revision:')) {
      const [artifactId, artifactRevision, artifactSessionId] = key.slice('other:artifact-revision:'.length).split('/').map(decodeURIComponent)
      return artifactId && artifactRevision
        ? { navigator: 'other', panel: 'artifact', artifactId, artifactRevision, ...(artifactSessionId && { artifactSessionId }) }
        : null
    }
    if (key.startsWith('other:artifact:')) {
      const artifactId = key.slice('other:artifact:'.length)
      return artifactId ? { navigator: 'other', panel: 'artifact', artifactId } : null
    }
    const [, panel] = key.split(':')
    if (panel === 'diff' || panel === 'preview') return { navigator: 'other', panel: 'files' }
    if (panel === 'context') return { navigator: 'other', panel: 'trajectory' }
    if (panel && ['files', 'trajectory', 'terminal', 'computer'].includes(panel)) {
      return { navigator: 'other', panel: panel as BoundPanelType }
    }
  }

  // Handle sessions
  const parseSessionsKey = (filterKey: string, sessionId?: string): NavigationState | null => {
    let filter: SessionFilter
    if (filterKey === 'allSessions') filter = { kind: 'allSessions' }
    else if (filterKey === 'flagged') filter = { kind: 'flagged' }
    else if (filterKey === 'archived') filter = { kind: 'archived' }
    else if (filterKey.startsWith('state:')) {
      const stateId = filterKey.slice(6)
      if (!stateId) return null
      filter = { kind: 'state', stateId }
    } else if (filterKey.startsWith('label:')) {
      const labelId = filterKey.slice(6)
      if (!labelId) return null
      filter = { kind: 'label', labelId }
    } else if (filterKey.startsWith('view:')) {
      const viewId = filterKey.slice(5)
      if (!viewId) return null
      filter = { kind: 'view', viewId }
    } else {
      return null
    }
    return {
      navigator: 'sessions',
      filter,
      details: sessionId ? { type: 'session', sessionId } : null,
    }
  }

  // Check for session details
  if (key.includes('/session/')) {
    const [filterPart, , sessionId] = key.split('/')
    return parseSessionsKey(filterPart, sessionId)
  }

  // Simple filter key
  return parseSessionsKey(key)
}

declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}
