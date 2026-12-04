/**
 * Session Tools Core - Context Interface
 *
 * Defines the abstract context interface that both Claude (in-process)
 * and Codex (subprocess) implementations must provide.
 *
 * This enables writing tool handlers once and running them in both environments.
 */

import type { ProjectMemoryAppendInput, ProjectMemoryAppendResult, ProjectMemoryRead, ProjectMemoryReadResult, ProjectMemorySearch, ProjectMemorySearchResult } from './project-memory-contracts'
export type { ProjectMemoryAppendInput, ProjectMemoryAppendResult } from './project-memory-contracts'
import type {
  AuthRequest,
  ToolResult,
  SourceConfig,
  GoogleService,
  SlackService,
  MicrosoftService,
  McpSourceConfig,
  AskUserQuestion,
  AskUserResponse,
} from './types.ts';

// ============================================================
// Source Credential Types
// ============================================================

/**
 * Loaded source with context for credential operations.
 * Note: guide field omitted as credential manager doesn't use it.
 */
export interface LoadedSource {
  config: SourceConfig;
  folderPath: string;
  workspaceRootPath: string;
  workspaceId: string;
}

// ============================================================
// Callback Interface
// ============================================================

/**
 * Callbacks for session tool operations.
 * Both Claude and Codex implement this interface differently:
 * - Claude: Direct function calls via registry
 * - Codex: JSON messages over stderr
 */
export interface SessionToolCallbacks {
  /**
   * Called when a plan is submitted.
   * Claude: calls onPlanSubmitted callback
   * Codex: sends __CALLBACK__ message to stderr
   */
  onPlanSubmitted(planPath: string): void | Promise<void>;

  /**
   * Called when authentication is requested.
   * Claude: calls onAuthRequest callback + forceAbort
   * Codex: sends __CALLBACK__ message to stderr
   */
  onAuthRequest(request: AuthRequest): void | Promise<void>;

  /**
   * Called when the agent asks the user a question.
   *
   * The returned promise resolves with the human's answer, which the handler
   * returns as the tool's result — unlike `onPlanSubmitted` / `onAuthRequest`,
   * this does NOT end the turn. Undefined when no interactive client is
   * attached; the handler then reports the question as unanswerable instead of
   * blocking forever.
   */
  onAskUser?(requestId: string, questions: AskUserQuestion[]): Promise<AskUserResponse>;
  onAskUserSettled?(requestId: string): void;
}

// ============================================================
// File System Interface
// ============================================================

/**
 * File system abstraction for portability.
 * Allows mocking in tests and different implementations in different environments.
 */
export interface FileSystemInterface {
  /** Check if file/directory exists */
  exists(path: string): boolean;

  /** Read file as UTF-8 string */
  readFile(path: string): string;

  /** Read file as Buffer (for binary/images) */
  readFileBuffer(path: string): Buffer;

  /** Write file */
  writeFile(path: string, content: string): void;

  /** Check if path is a directory */
  isDirectory(path: string): boolean;

  /** List directory contents */
  readdir(path: string): string[];

  /** Get file stats */
  stat(path: string): { size: number; isDirectory(): boolean };
}

// ============================================================
// Credential Manager Interface
// ============================================================

/**
 * Credential manager abstraction.
 * Claude has full access to credential stores.
 * Codex may have limited or no access (relies on main process).
 */
export interface CredentialManagerInterface {
  /**
   * Check if a source has valid, non-expired credentials
   */
  hasValidCredentials(source: LoadedSource): Promise<boolean>;

  /**
   * Get the current access token for a source (null if expired/missing)
   */
  getToken(source: LoadedSource): Promise<string | null>;

  /**
   * Refresh the access token for a source
   */
  refresh(source: LoadedSource): Promise<string | null>;
}

// ============================================================
// Validator Interface
// ============================================================

/**
 * Config validation interface.
 * Claude uses full Zod validators from packages/shared.
 * Codex uses simplified validators from session-tools-core.
 */
export interface ValidatorInterface {
  validateConfig(): import('./types.js').ValidationResult;
  validateSource(workspaceRootPath: string, sourceSlug: string): import('./types.js').ValidationResult;
  validateAllSources(workspaceRootPath: string): import('./types.js').ValidationResult;
  validateStatuses(workspaceRootPath: string): import('./types.js').ValidationResult;
  validatePreferences(): import('./types.js').ValidationResult;
  validatePermissions(workspaceRootPath: string, sourceSlug?: string): import('./types.js').ValidationResult;
  validateAutomations(workspaceRootPath: string): import('./types.js').ValidationResult;
  validateToolIcons(): import('./types.js').ValidationResult;
  validateAll(workspaceRootPath: string): import('./types.js').ValidationResult;
  validateSkill(workspaceRootPath: string, skillSlug: string): import('./types.js').ValidationResult;
  /** Validate every installed plugin bundle in the workspace. */
  validatePlugins(workspaceRootPath: string): import('./types.js').ValidationResult;
}

// ============================================================
// Session Tool Context
// ============================================================

/**
 * Main context interface for session tools.
 *
 * Both session tools and others create their own implementation of this interface:
 * - Session: createSessionContext() with direct access to Electron internals
 * - Codex: createCodexContext() with callback IPC and limited capabilities
 */
export interface SessionToolContext {
  /** Host-bound workspace assistant reads; absent in ordinary sessions. */
  assistantMemorySearch?: (input: import('./memory-lookup-contracts').MemoryLookupQuery) => Promise<import('./memory-lookup-contracts').MemoryLookupResult>;
  assistantMemoryInspect?: (input: import('./memory-lookup-contracts').MemoryInspectQuery) => Promise<import('./memory-lookup-contracts').MemoryInspectResult>;
  assistantMethod?: (input: import('./method-contracts').MethodCommand) => Promise<unknown>;
  assistantScenarioCapture?: (input: import('./memory-derived-contracts').ScenarioCapture) => Promise<{ id: string; revision: number }>;
  assistantScenarioSearch?: (input: import('./memory-derived-contracts').ScenarioQuery) => Promise<import('./memory-derived-contracts').ScenarioPage>;
  assistantHistorySearch?: (input: import('./history-contracts').HistoryQuery) => Promise<import('./history-contracts').HistoryPage>;
  assistantMemoryUpdate?: (input: import('./memory-contracts').MemoryMutation) => Promise<unknown>;
  assistantMemoryMaintenance?: (input: import('./memory-maintenance-contracts').MemoryMaintenanceCommand) => Promise<import('./memory-maintenance-contracts').MemoryMaintenanceResult>;
  assistantContextHistory?: (input: { query?: string; offset?: number; limit?: number }) => Promise<unknown>;
  assistantContext?: (input: import('./resident-context-contracts').ResidentContextCommand, toolExecutionId?: string, signal?: AbortSignal) => Promise<import('./resident-context-contracts').ResidentContextState>;
  assistantDeliveryAck?: (input: import('./task-result-contracts').AssistantDeliveryAck) => Promise<unknown>;
  reportTaskResult?: (input: import('./task-result-contracts').ReportTaskResult, toolOperationId?: string) => Promise<import('./task-result-contracts').TaskOutputManifest & { finishAssignmentTurn?: boolean }>;
  assistantDelegate?: (input: import('./delegation-contracts').AssistantDispatch, toolExecutionId?: string) => Promise<import('./delegation-contracts').AssistantWork>;
  assistantWorkerOptions?: (input: import('./delegation-contracts').WorkerOptionsQuery) => Promise<import('./delegation-contracts').WorkerOptionsPage>;
  assistantWork?: (input: import('./delegation-contracts').AssistantWorkQuery) => Promise<import('./delegation-contracts').AssistantWorkPage>;
  assistantCancelWork?: (id: string) => Promise<import('./delegation-contracts').AssistantWork>;
  /** Delegation definition: the Host owns identity, versions, authority and receipts. */
  assistantCoordinate?: (input: import('./task-delegation-contracts').AssistantCoordinate, toolExecutionId?: string) => Promise<unknown>;
  delegationCreate?: (input: import('./task-delegation-contracts').DelegationTaskCreate, toolExecutionId?: string) => Promise<import('./task-delegation-contracts').TaskProjectionView>;
  delegationAmend?: (input: import('./task-delegation-contracts').DelegationTaskAmend, toolExecutionId?: string) => Promise<import('./task-delegation-contracts').TaskProjectionView>;
  delegationQuery?: (input: import('./task-delegation-contracts').DelegationTaskQuery) => Promise<import('./task-delegation-contracts').TaskPageView>;
  delegationControl?: (input: import('./task-delegation-contracts').DelegationTaskControl, toolExecutionId?: string) => Promise<import('./task-delegation-contracts').TaskControlResult>;
  delegationVerify?: (input: import('./task-delegation-contracts').DelegationTaskVerify) => Promise<import('./task-delegation-contracts').TaskProjectionView>;
  assistantMemoryRead?: (input: { sessionId: string; messageId: string; expectedContentHash?: string; offset?: number; maxChars?: number }) => Promise<unknown>;
  /** Scoped to one tool call; never shared between concurrent executions. */
  signal?: AbortSignal;
  /** Stable host-owned tool identity, used to deduplicate durable deliveries. */
  toolExecutionId?: string;
  // ============================================================
  // Session Info
  // ============================================================

  /** Unique session identifier */
  sessionId: string;

  /** Absolute path to workspace folder (~/.phaneris/workspaces/{id}) */
  workspacePath: string;

  /** Path to sources folder within workspace */
  get sourcesPath(): string;

  /** Path to skills folder within workspace */
  get skillsPath(): string;

  /** Path to session's plans folder */
  plansFolderPath: string;

  /** Working directory (project root) for the session, if set */
  workingDirectory?: string;

  /**
   * Absolute application config/state root — where app-level files such as
   * `config.json`, `preferences.json` and `tool-icons/` live. Optional because
   * it is injected by the host: this package stays dependency-free of
   * `@phaneris/shared`, which owns the single path resolver.
   */
  appConfigDir?: string;

  // ============================================================
  // Callbacks (transport-agnostic)
  // ============================================================

  callbacks: SessionToolCallbacks;

  // ============================================================
  // File System
  // ============================================================

  fs: FileSystemInterface;

  // ============================================================
  // Validators (optional - may use basic or full)
  // ============================================================

  validators?: ValidatorInterface;

  // ============================================================
  // Optional Capabilities
  // ============================================================

  /**
   * Get credential manager for source authentication checks.
   * Only available in Claude (has keychain access).
   */
  credentialManager?: CredentialManagerInterface;

  /**
   * Load a source config from the workspace.
   */
  loadSourceConfig(sourceSlug: string): SourceConfig | null;

  /**
   * Save a source config to the workspace.
   */
  saveSourceConfig?(source: SourceConfig): void;

  /**
   * Infer Google service from URL.
   */
  inferGoogleService?(url?: string): GoogleService | undefined;

  /**
   * Infer Slack service from URL.
   */
  inferSlackService?(url?: string): SlackService | undefined;

  /**
   * Infer Microsoft service from URL.
   */
  inferMicrosoftService?(url?: string): MicrosoftService | undefined;

  /**
   * Check if Google OAuth is configured.
   */
  isGoogleOAuthConfigured?(clientId?: string, clientSecret?: string): boolean;

  // ============================================================
  // Icon Management (for source_test)
  // ============================================================

  /**
   * Check if a value is a URL that can be used as an icon.
   */
  isIconUrl?(value: string): boolean;

  /**
   * Download an icon from URL to the source folder.
   * Returns the path to the cached icon, or null if download failed.
   */
  downloadSourceIcon?(sourceSlug: string, iconUrl: string): Promise<string | null>;

  /**
   * Derive a service URL from a source config (for favicon fetching).
   */
  deriveServiceUrl?(source: SourceConfig): string | null;

  /**
   * Get a high-quality logo URL from a service URL.
   */
  getHighQualityLogoUrl?(serviceUrl: string, slug: string): Promise<string | null>;

  /**
   * Download an icon to a specific destination path.
   */
  downloadIcon?(destPath: string, url: string, tag: string): Promise<string | null>;

  // ============================================================
  // MCP Connection Validation (for source_test)
  // ============================================================

  /**
   * Validate a stdio MCP connection by spawning the command.
   */
  validateStdioMcpConnection?(config: StdioMcpConfig): Promise<StdioValidationResult>;

  /**
   * Validate an HTTP/SSE MCP connection.
   */
  validateMcpConnection?(config: HttpMcpConfig): Promise<McpValidationResult>;

  // ============================================================
  // API Testing (for source_test)
  // ============================================================

  /**
   * Test an API source connection with full credential handling.
   */
  testApiSource?(source: SourceConfig): Promise<ApiTestResult>;

  /**
   * Test a Google source (OAuth token validation).
   */
  testGoogleSource?(source: SourceConfig): Promise<ApiTestResult>;

  // ============================================================
  // Preferences (for update_user_preferences)
  // ============================================================

  /**
   * Submit developer feedback through the host runtime.
   */
  submitFeedback?(feedback: import('./types.ts').DeveloperFeedback): void;

  /**
   * Update user preferences through the host runtime.
   */
  updatePreferences?(updates: Record<string, unknown>): void;

  // ============================================================
  // Session Self-Management (for set_session_labels, etc.)
  // ============================================================

  /** Set labels on a session. Defaults to current session if no ID given. Injected by backend. */
  setSessionLabels?(sessionId: string | undefined, labels: string[]): void | Promise<void>;

  /** Set status on a session. Defaults to current session if no ID given. Injected by backend. */
  setSessionStatus?(sessionId: string | undefined, status: string): void | Promise<void>;

  /** Update task/schedule metadata on a session. Defaults to current session. */
  updateSessionPlanning?(input: UpdateSessionPlanningInput): void | Promise<void>;

  /** Archive (archived=true) or unarchive (archived=false) another session by ID. Injected by backend. */
  archiveSession?(sessionId: string, archived: boolean): void | Promise<void>;

  /** Get detailed info about a session. Defaults to current session if no ID given. Injected by backend. */
  getSessionInfo?(sessionId?: string): SessionInfo | null;
  readSessionMessages?(sessionId: string | undefined, query: SessionHistoryQuery): Promise<unknown>;
  assistantWorkerControl?(command: import('./worker-control-contracts').WorkerControl, toolExecutionId?: string): Promise<import('./worker-control-contracts').WorkerControlResult>;

  /** List sessions in the workspace with pagination. Injected by backend. */
  listSessions?(options?: ListSessionsOptions): ListSessionsResult;

  /**
   * List background tasks (running + recently-terminal) for a session from the
   * main-process registry. Defaults to the current session if no ID given.
   * Injected by backend (SessionManager). Returns [] in backends that don't
   * track background tasks.
   */
  listBackgroundTasks?(sessionId?: string): BackgroundTaskInfo[];

  /** Resolve label display names to IDs against configured labels. Injected by backend. */
  resolveLabels?(labels: string[]): ResolvedLabelsResult;

  /** Resolve a status display name to its ID against configured statuses. Injected by backend. */
  resolveStatus?(status: string): ResolvedStatusResult;

  /**
   * Create a Phaneris Task (board card + task.yaml + orchestrator session)
   * WITHOUT running it. Slug derivation, node synthesis, and spec validation
   * happen behind this callback where the task primitives live. Injected by
   * backend (SessionManager); undefined in backends that don't run alongside
   * it (e.g. the Codex MCP subprocess) — the handler degrades gracefully.
   */
  createTask?(input: CreateTaskInput, context?: { operationId?: string }): Promise<CreateTaskResult>;
  appendProjectMemory?(input: ProjectMemoryAppendInput): Promise<ProjectMemoryAppendResult>;
  readProjectMemory?(input: ProjectMemoryRead): Promise<ProjectMemoryReadResult>;
  searchProjectMemory?(input: ProjectMemorySearch): Promise<ProjectMemorySearchResult>;
  mcpSources?: McpSourceToolCallbacks;
  productCapabilities?(query?: string, target?: string): Promise<unknown>;
  inspectProduct?(id: string, target?: string): Promise<unknown>;
  configureProduct?(id: string, value: unknown): Promise<unknown>;

  // ============================================================
  // Artifact Drafts
  // ============================================================

  /** List this session's artifacts or inspect one by id. */
  artifactStatus?(artifactId?: string): Promise<ArtifactToolResult>;

  /** Create a typed draft without touching its final source path. */
  artifactCreate?(input: ArtifactCreateInput): Promise<ArtifactToolResult>;

  /** Apply one schema-checked text/JSON operation to a draft. */
  artifactApply?(artifactId: string, input: ArtifactApplyInput): Promise<ArtifactToolResult>;

  /** Validate the active draft/current revision. */
  artifactInspect?(artifactId: string): Promise<ArtifactToolResult>;

  /** Refresh the engine-independent preview metadata for an artifact. */

  /** Validate and move a draft to ready-for-user-review. */
  artifactSubmit?(artifactId: string, expectedRevision?: string): Promise<ArtifactToolResult>;

  /** Generate one image and return it as a ready-for-review Artifact. */
  imageGenerate?(input: ImageGenerateInput): Promise<ArtifactToolResult>;

  // ============================================================
  // Pages (list_pages / get_page / create_page / update_page /
  //        write_page_data / delete_page)
  // ============================================================

  /**
   * Pages tool callbacks — workspace-scoped mini dashboards. Grouped in one
   * object (unlike the flat session-management callbacks) because the six
   * operations always ship together. Injected by the backend (SessionManager);
   * undefined in backends that don't run alongside it — handlers degrade
   * gracefully.
   */
  pages?: PagesToolCallbacks;

  // ============================================================
  // Decision model (decide)
  // ============================================================

  /**
   * Decision-layer callback for the `decide` tool (Jev / System One typed
   * judgments over text or JSON). Injected by the backend (SessionManager)
   * from @phaneris/shared/decisions; undefined in backends that don't run
   * alongside it — the handler tells the agent how the user can enable it.
   * Answers are hints for the agent and never grant authority.
   */
  decide?: DecisionToolCallbacks;

  // ============================================================
  // Inter-Session Messaging
  // ============================================================

  /**
   * Send a message to another session. Injected by backend (SessionManager).
   * Resolves with how the message was received so the sender can give the model
   * a truthful ack (delivered immediately vs. queued behind a busy turn) instead
   * of an unconditional "message sent".
   */
  sendAgentMessage?(sessionId: string, message: string, attachments?: Array<{ path: string; name?: string }>, deliveryId?: string): Promise<SendAgentMessageResult>;

  /**
   * Activate a source in the running session: add to enabledSourceSlugs,
   * build its MCP/API servers, apply to the agent.
   *
   * A source already applied and connected is usable immediately. A newly
   * applied source may require the Host to continue on the next run so Pi
   * can reload its proxy tools.
   */
  activateSourceInSession?(sourceSlug: string): Promise<{
    ok: boolean;
    reason?: string;
    availability?: 'immediate' | 'next-turn';
  }>;

  // ============================================================
  // Messaging Gateway (for list/unbind messaging channels)
  // ============================================================

  /** Get messaging bindings for a session. Injected by backend when messaging is configured. */
  getMessagingBindings?(sessionId: string): Array<{
    platform: string;
    channelId: string;
    /** Telegram supergroup forum topic id; undefined for DMs / non-Telegram. */
    threadId?: number;
    channelName?: string;
    enabled: boolean;
  }>;

  /** Unbind messaging channels from a session. Returns count of removed bindings. */
  unbindMessagingChannel?(sessionId: string, platform?: string): number;

  // ============================================================
  // Session Paths (for transform_data / render_template)
  // ============================================================

  /**
   * Absolute path to the session directory.
   * Used by transform_data for resolving input files.
   */
  sessionPath?: string;

  /**
   * Absolute path to the session's data directory.
   * Used by transform_data and render_template for output files.
   */
  dataPath?: string;
}

// ============================================================
// Session Self-Management Types — Resolution
// ============================================================

/** Result of resolving label names/IDs against configured labels. */
export interface ResolvedLabelsResult {
  /** Resolved label IDs (ready to store) */
  resolved: string[];
  /** Labels that couldn't be matched to any configured label */
  unknown: string[];
  /** All valid label IDs (for error messages) */
  available: string[];
  /**
   * Optional per-input rejection reason, keyed by the original input string.
   * Populated by `resolveSessionLabels()` from `@phaneris/shared/labels`.
   * Handlers use this to build clearer errors (e.g. "label X doesn't accept a value").
   */
  reasons?: Record<string, string>;
}

/** Result of resolving a status name/ID against configured statuses. */
export interface ResolvedStatusResult {
  /** Matched status ID, or null if unknown */
  resolved: string | null;
  /** All valid status IDs (for error messages) */
  available: string[];
  /**
   * Category of the matched status ('open' | 'closed'), when resolved. Lets the
   * status tool reject agent-driven *closed* transitions (the human owns closure)
   * while still allowing open ones like `needs-review`.
   */
  category?: 'open' | 'closed';
}

// ============================================================
// Session Self-Management Types
// ============================================================

/** Full metadata for a single session (returned by get_session_info). */
/** Input for create_task — structured fields, mapped onto a TaskSpec by the backend. */
export interface CreateTaskInput {
  /** Short task title shown on the board (also drives the slug). */
  title: string;
  /** What the task should accomplish — becomes the task goal and the initial node prompt. */
  description: string;
  /** Freeform rubric the final result is verified against. */
  acceptanceCriteria?: string;
  /** Source slugs enabled on the task's sessions. */
  sources?: string[];
  /** Skill slugs applied to dispatched task prompts. */
  skills?: string[];
  /** LLM connection slug serving `model`. */
  llmConnection?: string;
  /** Model id for the task's sessions (workspace default when omitted). */
  model?: string;
  /** Working directory for the task's sessions. */
  workingDirectory?: string;
  /** Project to bind the task to. Defaults to the invoking session's project. */
  projectId?: string;
  /** Inclusive local/ISO start. If omitted with dueAt, creation day is used. */
  startAt?: string;
  /** Inclusive local/ISO end or deadline. */
  dueAt?: string;
  /** Parent task session for one-level decomposition. */
  parentSessionId?: string;
  /** Sessions that must finish before this task can start. */
  dependencySessionIds?: string[];
  progress?: number;
  isMilestone?: boolean;
}

/** Conversation-facing patch for the Session planning projection. */
export interface UpdateSessionPlanningInput {
  sessionId?: string;
  title?: string;
  description?: string | null;
  acceptanceCriteria?: string | null;
  startAt?: string | null;
  dueAt?: string | null;
  progress?: number | null;
  dependencySessionIds?: string[];
  parentSessionId?: string | null;
  isMilestone?: boolean;
  projectId?: string | null;
}

/** Result of create_task. */
export interface CreateTaskResult {
  slug: string;
  orchestratorSessionId: string;
  taskLabelId?: string;
  /** Fail-soft problems (unknown source/skill slugs, label failure, …). */
  warnings: string[];
}

// ============================================================
// Artifact Tool Types
// ============================================================

export type ArtifactToolKind =
  | 'spreadsheet'
  | 'document'
  | 'presentation'
  | 'data'
  | 'diagram'
  | 'pdf'
  | 'image'
  | 'audio'
  | 'video'
  | 'archive'
  | 'file'
  | 'html'
  | 'text';

export interface ArtifactCreateInput {
  kind: ArtifactToolKind;
  sourcePath: string;
  title?: string;
  engineId?: string;
  mimeType?: string;
  initialPath?: string;
  initialText?: string;
  initialBase64?: string;
}

export type ArtifactApplyOperation =
  | { type: 'set_text'; text: string }
  | { type: 'set_json'; value: unknown }
  | { type: 'replace_text'; search: string; replacement: string; replaceAll?: boolean };

export interface ArtifactApplyInput {
  expectedRevision: string;
  operation: ArtifactApplyOperation;
}

/** Transport-neutral handler result. `text` includes the replayable event line. */
export interface ArtifactToolResult {
  text: string;
  structuredContent: Record<string, unknown>;
}

export const OPENROUTER_IMAGE_RESOLUTIONS = ['512', '768', '1K', '1.5K', '2K', '4K'] as const;

export interface ImageGenerateInput {
  referenceArtifactId?: string;
  referenceRevision?: string;
  aspectRatio?: string;
  prompt: string;
  outputPath?: string;
  title?: string;
  connectionSlug?: string;
  model?: string;
  size?: string;
  quality?: 'auto' | 'low' | 'medium' | 'high';
  background?: 'auto' | 'opaque' | 'transparent';
  outputFormat?: 'png' | 'jpeg' | 'webp';
}

// Pages Types
// ============================================================
// Plain JSON shapes mirroring @phaneris/core page types — duplicated here
// on purpose so this package stays dependency-free (same rule as
// DelegationTaskCreate). The backend maps real PageConfig/LoadedPage onto these.

/** Scheduled refresh spec for a page (5-field cron → workspace-relative script). */
export interface PageToolRefreshSpec {
  /** 5-field cron expression evaluated once per minute */
  cron: string;
  /** Script path relative to the workspace root (must stay within it) */
  script: string;
  /** Extra argv appended after the script path */
  args?: string[];
  /** IANA timezone for cron evaluation (system local when omitted) */
  timezone?: string;
  /** Per-run timeout in ms (default 60_000, clamped to [1_000, 900_000]) */
  timeoutMs?: number;
  /** false pauses scheduling without deleting the spec */
  enabled?: boolean;
}

/** Compact page entry (returned by list_pages). */
export interface PageToolSummary {
  slug: string;
  name: string;
  description?: string;
  /** 'static' | 'interactive' | 'live' */
  kind: string;
  projectId?: string;
  createdAt: number;
  updatedAt: number;
  /** Whether index.html exists yet */
  hasContent: boolean;
  refresh?: PageToolRefreshSpec;
  /** Outcome of the most recent data refresh (scheduled or agent write) */
  lastRefresh?: { at: number; ok: boolean; durationMs: number; error?: string };
  /** Whether the page is currently published (share link exists) */
  shared: boolean;
  /** Absolute path to the page folder (pages/{slug}/) */
  folderPath: string;
}

/** Summary of a page's data snapshot (kv keys + per-series stats, not full points). */
export interface PageToolDataSummary {
  generatedAt: number;
  kvKeys: string[];
  series: Array<{ name: string; points: number; latest?: { t: number; v: number } }>;
  /** Absolute path to data/snapshot.json — Read it for the full contents */
  snapshotPath: string;
}

/** Full page details (returned by get_page / create_page / update_page). */
export interface PageToolDetails extends PageToolSummary {
  id: string;
  /** sha256 hex of index.html (grants and render leases bind to it) */
  contentDigest?: string;
  /** Byte length of index.html when present */
  contentLength?: number;
  /** Absolute path to index.html */
  contentPath: string;
  /** Data snapshot summary, or null when no data has been written yet */
  data: PageToolDataSummary | null;
  /** Source-action grants (user-approved; stale = digest mismatch or expired) */
  grants: Array<{
    id: string;
    kind: string;
    /** Source slug for api/mcp grants (absent for script grants) */
    sourceSlug?: string;
    /** Workspace-relative script path for script grants (absent otherwise) */
    script?: string;
    description?: string;
    expiresAt: number;
    stale: boolean;
  }>;
  /** Public share URL when published */
  shareUrl?: string;
  /** Full index.html content (only when requested with includeContent) */
  content?: string;
}

/** Input for create_page. */
export interface CreatePageToolInput {
  name: string;
  description?: string;
  /** 'static' | 'interactive' | 'live' (default: 'interactive') */
  kind?: string;
  /** Stable Project ID to bind the page to */
  projectId?: string;
  /** Full self-contained HTML document for index.html */
  content?: string;
  /** Built HTML file inside the workspace; mutually exclusive with content. */
  contentFile?: string;
  refresh?: PageToolRefreshSpec;
}

/** Patch for update_page — only provided fields change; null clears a field. */
export interface UpdatePageToolPatch {
  name?: string;
  description?: string | null;
  kind?: string;
  projectId?: string | null;
  /** Replaces index.html entirely (re-digests; existing grants go stale by design) */
  content?: string;
  /** Built HTML file inside the workspace; mutually exclusive with content. */
  contentFile?: string;
  refresh?: PageToolRefreshSpec | null;
}

/** Data mutation batch for write_page_data (applied in one transaction). */
export interface PageDataToolPatch {
  /** KV upserts: key → any JSON value */
  set?: Record<string, unknown>;
  /** KV keys to delete */
  delete?: string[];
  /** Timeseries appends: series name → points ({ t? epoch ms, v number }) */
  appendSeries?: Record<string, Array<{ t?: number; v: number }>>;
  /** Timeseries prunes: series name → deleteBefore timestamp (t < value removed) */
  pruneSeries?: Record<string, number>;
}

/** Result of write_page_data. */
export interface PageDataWriteSummary {
  slug: string;
  kvCount: number;
  seriesCount: number;
  generatedAt: number;
  snapshotPath: string;
  durationMs: number;
}

/** Result of delete_page. */
export interface DeletePageToolResult {
  deleted: true;
  /** True when the page was published and the remote copy may still exist */
  publicCopyMayRemain: boolean;
}

/**
 * Pages tool callbacks, injected by the backend (SessionManager). All storage
 * logic lives behind these — this package never touches pages/ directly.
 */
export interface PagesToolCallbacks {
  listPages(): PageToolSummary[] | Promise<PageToolSummary[]>;
  getPage(slug: string, options?: { includeContent?: boolean }): PageToolDetails | null | Promise<PageToolDetails | null>;
  createPage(input: CreatePageToolInput): Promise<PageToolDetails>;
  updatePage(slug: string, patch: UpdatePageToolPatch): Promise<PageToolDetails>;
  writePageData(slug: string, patch: PageDataToolPatch): Promise<PageDataWriteSummary>;
  deletePage(slug: string): Promise<DeletePageToolResult>;
}

// ============================================================
// Decision Tool Types (mirror @phaneris/shared/decisions — this package
// must stay free of that dependency, same rule as pages)
// ============================================================

export type DecisionToolQuestionType = 'choice' | 'score' | 'noul';

/** A sentence, or a small structured object such as { question, focus }. */
export type DecisionToolInstructions = string | Record<string, unknown>;

/**
 * choice: option key → description (string, structured object, or null when self-explanatory).
 * score: ordered array of level descriptions, lowest first.
 * noul: optional { true, false } descriptions.
 */
export type DecisionToolCriteria =
  | Record<string, string | null | Record<string, unknown>>
  | Array<string | Record<string, unknown>>;

export interface DecisionToolQuestion {
  type: DecisionToolQuestionType;
  instructions: DecisionToolInstructions;
  criteria?: DecisionToolCriteria;
}

/** Text, a JSON object, or an array of text values. */
export type DecisionToolState = string | Record<string, unknown> | unknown[];

export interface DecisionToolRequest {
  imageArtifactId?: string;
  imageRevision?: string;
  state: DecisionToolState;
  questions: Record<string, DecisionToolQuestion>;
  /** Wall-clock budget for the call, in ms. */
  deadlineMs?: number;
  /** Caller context written to the decision record (redacted by key name). Never the state. */
  meta?: Record<string, unknown>;
}

export type DecisionToolAnswer =
  | { type: 'choice'; choice: string; confidence: number; probabilities: Record<string, number> }
  | { type: 'score'; score: number; confidence: number; probabilities: Record<string, number>; legend?: Record<string, unknown> }
  | { type: 'noul'; noul: number };

export interface DecisionToolUsage {
  inputTokens: number;
  outputTokens: number;
}

/** Failure the agent may see. Never contains the API key or the state. */
export interface DecisionToolError {
  kind: string;
  message: string;
  status?: number;
}

export type DecisionToolResult =
  | { ok: true; model: string; answers: Record<string, DecisionToolAnswer>; usage: DecisionToolUsage; latencyMs: number; truncated: boolean }
  | { ok: false; error: DecisionToolError };

/**
 * Decision-layer callback, injected by the backend (SessionManager). Network,
 * validation, gating and recording all live behind it.
 */
export interface DecisionToolCallbacks {
  decide(request: DecisionToolRequest): Promise<DecisionToolResult>;
}

export type { SessionHistoryQuery } from './session-history-contracts.ts';
import type { SessionHistoryQuery } from './session-history-contracts.ts';

export interface SessionInfo {
  id: string;
  sessionKind?: 'resident_assistant';
  capabilities?: import('./assistant-capabilities.ts').AssistantCapabilityView;
  workerPermissionMode?: import('./assistant-capabilities.ts').AssistantCapabilityView['workerPermissionCeiling'];
  name: string;
  labels: string[];
  status: string;
  permissionMode: string;
  createdAt: number;
  updatedAt?: number;
  workingDirectory?: string;
  projectId?: string;
  llmConnection?: string;
  model?: string;
  description?: string;
  acceptanceCriteria?: string;
  startAt?: string;
  dueAt?: string;
  progress?: number;
  dependencySessionIds?: string[];
  parentSessionId?: string;
  isMilestone?: boolean;
  isActive: boolean;
}

/** Compact session summary (returned by list_sessions). */
export interface SessionListItem {
  id: string;
  name: string;
  labels: string[];
  status: string;
  createdAt: number;
  projectId?: string;
  startAt?: string;
  dueAt?: string;
  parentSessionId?: string;
}

/** Options for list_sessions filtering and pagination. */
export interface ListSessionsOptions {
  status?: string;
  label?: string;
  search?: string;
  sortBy?: 'recent' | 'name' | 'status';
  limit?: number;
  offset?: number;
}

/** Paginated result from list_sessions. */
export interface ListSessionsResult {
  total: number;
  returned: number;
  sessions: SessionListItem[];
}

/**
 * Result of delivering a cross-session message (send_agent_message).
 * Lets the sender report the truth instead of an unconditional "sent".
 */
export interface SendAgentMessageResult {
  /**
   * - `delivered`: durably accepted for independent processing, including a confirmed steer.
   * - `queued`: the target was mid-turn; the message is enqueued and will be
   *   processed after the current turn finishes.
   */
  delivery: 'delivered' | 'queued';
  /** Whether the target session was processing a turn when the message arrived. */
  targetBusy: boolean;
}

/**
 * A background task tracked by the main process (returned by
 * list_background_tasks). This is the cross-subprocess source of truth: the
 * SDK's in-subprocess task tools only see tasks launched in the CURRENT
 * subprocess, so they cannot report a task from a prior turn's (torn-down)
 * subprocess. `status: 'orphaned'` means the owning turn ended before a terminal
 * notification arrived — the task most likely died with its subprocess.
 */
export interface BackgroundTaskInfo {
  taskId: string;
  intent?: string;
  /** What the session's agent launched: a background agent, a Workflow, a Bash command, or another task. */
  kind?: 'agent' | 'workflow' | 'shell' | 'task';
  status: 'running' | 'completed' | 'failed' | 'stopped' | 'orphaned';
  /** ms timestamp when the task was backgrounded (absent for untracked tasks) */
  startTime?: number;
  /** seconds elapsed since start, derived at query time (absent for untracked tasks) */
  elapsedSeconds?: number;
  /** ms timestamp when the task reached a terminal/orphaned status, if any */
  completedAt?: number;
  /**
   * A completion seen for a task this session's agent did not launch (typically a subagent's
   * own background task); its start time is unknown.
   */
  untracked?: boolean;
}

// ============================================================
// MCP Validation Types
// ============================================================

/**
 * Config for stdio MCP connection validation
 */
export interface StdioMcpConfig {
  protocol?: McpSourceConfig['protocol'];
  cwd?: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
  /**
   * Absolute path to the owning plugin's root, when this server came from a
   * plugin bundle.
   *
   * The stored command keeps `${PLUGIN_ROOT}` / `${PLUGIN_DATA}` unexpanded so
   * the workspace stays movable, and expansion belongs to the host — this
   * package deliberately has no workspace dependencies. Forwarding the root lets
   * the host resolve the same way the runtime does before spawning anything,
   * so a plugin server is not reported as `Command not found:
   * "${PLUGIN_ROOT}/..."` by the test path while actually working at runtime.
   */
  pluginRoot?: string;
}

/**
 * Config for HTTP/SSE MCP connection validation.
 * Derived from McpSourceConfig to stay in sync automatically (DRY).
 *
 * `accessToken` is the resolved OAuth / bearer token for sources whose
 * credential lives in the credential store (no `headerNames`). The probe
 * forwards it to the underlying impl, which builds an
 * `Authorization: Bearer …` header — matching the runtime path.
 */
export type HttpMcpConfig = Required<Pick<McpSourceConfig, 'url'>>
  & Pick<McpSourceConfig, 'authType' | 'headers' | 'headerNames' | 'transport' | 'protocol'>
  & { accessToken?: string };

/**
 * Result from stdio MCP validation
 */
export interface StdioValidationResult {
  success: boolean;
  error?: string;
  toolCount?: number;
  toolNames?: string[];
  serverName?: string;
  serverVersion?: string;
}

/**
 * Result from HTTP MCP validation
 */
export interface McpValidationResult {
  success: boolean;
  error?: string;
  needsAuth?: boolean;
  toolCount?: number;
  toolNames?: string[];
  serverName?: string;
  serverVersion?: string;
}

/**
 * Result from API source test
 */
export interface ApiTestResult {
  success: boolean;
  status?: number;
  error?: string;
  hint?: string;
}

// ============================================================
// Context Factory Helpers
// ============================================================

/**
 * Create a basic file system implementation using Node.js fs.
 */
export function createNodeFileSystem(): FileSystemInterface {
  // Dynamic import to work in both environments
  const fs = require('node:fs');

  return {
    exists: (path: string) => fs.existsSync(path),
    readFile: (path: string) => fs.readFileSync(path, 'utf-8'),
    readFileBuffer: (path: string) => fs.readFileSync(path),
    writeFile: (path: string, content: string) => fs.writeFileSync(path, content, 'utf-8'),
    isDirectory: (path: string) => fs.existsSync(path) && fs.statSync(path).isDirectory(),
    readdir: (path: string) => fs.readdirSync(path),
    stat: (path: string) => {
      const stats = fs.statSync(path);
      return {
        size: stats.size,
        isDirectory: () => stats.isDirectory(),
      };
    },
  };
}

export interface McpSourceResource {
  uri: string;
  name: string;
  title?: string;
  description?: string;
  mimeType?: string;
  /** Size in bytes, when the server reports it */
  size?: number;
}

export interface McpSourceResourceTemplate {
  uriTemplate: string;
  name: string;
  title?: string;
  description?: string;
  mimeType?: string;
}

export interface McpSourceResourceList {
  resources: McpSourceResource[];
  resourceTemplates: McpSourceResourceTemplate[];
  /** The listing stopped at the backend's page cap while the server still had pages */
  truncated?: boolean;
}

export interface McpSourcePromptArgument {
  name: string;
  description?: string;
  required?: boolean;
}

export interface McpSourcePrompt {
  name: string;
  title?: string;
  description?: string;
  arguments?: McpSourcePromptArgument[];
}

export interface McpSourcePromptList {
  prompts: McpSourcePrompt[];
  /** The listing stopped at the backend's page cap while the server still had pages */
  truncated?: boolean;
}

export interface McpSourceToolCallbacks {
  listResources(sourceSlug: string, options?: { signal?: AbortSignal }): Promise<McpSourceResourceList>;
  /** Resource contents as text; binary contents are saved to files, large results saved with a summary. */
  readResource(sourceSlug: string, uri: string, options?: { signal?: AbortSignal }): Promise<string>;
  listPrompts(sourceSlug: string, options?: { signal?: AbortSignal }): Promise<McpSourcePromptList>;
  /** The prompt's messages, with the arguments filled in, rendered as text (role + content). */
  getPrompt(sourceSlug: string, name: string, args?: Record<string, string>, options?: { signal?: AbortSignal }): Promise<string>;
}
