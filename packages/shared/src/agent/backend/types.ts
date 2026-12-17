import type { CompactionThreshold } from '../compaction-threshold'
/**
 * Backend Abstraction Types
 *
 * Defines the core interface that all AI backends (Claude, OpenAI, etc.) must implement.
 * The PiAgent facade delegates to these backends, enabling provider switching while
 * maintaining a consistent API surface.
 *
 * Key design decisions:
 * - Provider-agnostic events: All backends emit the same AgentEvent types
 * - Capabilities-driven UI: Model/thinking selectors read from capabilities()
 * - Callback pattern: Facade sets callbacks after creating backend
 * - AsyncGenerator for streaming: Consistent with existing PiAgent API
 */

import type { AgentEvent } from '@phaneris/core/types';
import type { FileAttachment } from '../../utils/files.ts';
import type { ThinkingLevel } from '../thinking-levels.ts';
import type { PermissionMode } from '../mode-manager.ts';
import type { LoadedSource } from '../../sources/types.ts';
import type { AuthRequest } from '../session-scoped-tools.ts';
import type { AskUserQuestion, AskUserResponse } from '@phaneris/session-tools-core';
import type { McpClientPool } from '../../mcp/mcp-pool.ts';
import type { McpServer } from '@modelcontextprotocol/server';
import type { Workspace } from '../../config/storage.ts';
import type { SessionConfig as Session } from '../../sessions/storage.ts';
import type { SourceManager } from '../core/source-manager.ts';
import type { GuardedModeCheck } from '../core/guarded-mode.ts';

// Import AbortReason and RecoveryMessage from core module (single source of truth)
import { AbortReason, type RecoveryMessage } from '../core/index.ts';
export { AbortReason, type RecoveryMessage };

import type { ModelProvider } from '../../config/models.ts';
import type { DurableCanonicalModelContext, DurableModelBoundary, DurableToolBoundary } from '../../durable-runtime/types.ts';

// Import LLM connection types for auth
import type { LlmAuthType, LlmProviderType } from '../../config/llm-connections.ts';
export type { LlmAuthType, LlmProviderType } from '../../config/llm-connections.ts';

export interface BackendRuntimeUpdate {
  model: string;
  providerType?: LlmProviderType;
  authType?: LlmAuthType;
  runtime?: {
    baseUrl?: string;
    piAuthProvider?: string;
    customEndpoint?: { api: string; supportsImages?: boolean };
    customModels?: Array<string | {
      id: string;
      contextWindow?: number;
      maxTokens?: number;
      supportsImages?: boolean;
      supportsThinking?: boolean;
      thinkingLevelMap?: Partial<Record<ThinkingLevel, string | null>>;
    }>;
    [key: string]: unknown;
  };
}
import type { AutomationSystem } from '../../automations/index.ts';

/**
 * Provider identifier for AI backends.
 * @deprecated Use ModelProvider from config/models.ts instead
 */
export type AgentProvider = ModelProvider;


// ============================================================
// Callback Types
// ============================================================

/**
 * Permission prompt types for different tool categories.
 */
export type PermissionRequestType = 'bash' | 'file_write' | 'mcp_mutation' | 'api_mutation' | 'admin_approval';

/**
 * Permission request callback signature.
 * Called when a tool requires user permission before execution.
 */
export type PermissionCallback = (request: {
  requestId: string;
  toolName: string;
  imageRequest?: import('@phaneris/core/types').PermissionRequest['imageRequest'];
  command?: string;
  description: string;
  type?: PermissionRequestType;
  appName?: string;
  reason?: string;
  impact?: string;
  requiresSystemPrompt?: boolean;
  rememberForMinutes?: number;
  commandHash?: string;
  approvalTtlSeconds?: number;
  risks?: import("@phaneris/core/types").PermissionRisk[];
  /** False when the operation has no safe session-scoped approval to remember. */
  canRemember?: boolean;
}) => void;

/**
 * Plan submission callback signature.
 * Called when agent submits a plan for user review.
 */
export type PlanCallback = (planPath: string) => void | Promise<void>;

/**
 * Auth request callback signature.
 * Called when a source requires authentication.
 */
export type AuthCallback = (request: AuthRequest) => void;

/**
 * Ask-user request callback signature.
 *
 * Called when the agent asks the user a question, with the request id the
 * eventual answer must carry. Purely informational for the host (publish the
 * request so the UI can render it); the answer travels back through the
 * agent's `respondToAskUser`.
 */
export type AskUserRequestCallback = (requestId: string, questions: AskUserQuestion[]) => void;

/**
 * Source change callback signature.
 * Called when a source is activated, deactivated, or modified.
 */
export type SourceChangeCallback = (slug: string, source: LoadedSource | null) => void;

/**
 * Source activation request callback.
 * Returns true if source was successfully activated.
 */
export type SourceActivationCallback = (sourceSlug: string) => Promise<boolean>;

// ============================================================
// Lifecycle Types
// ============================================================

/**
 * Result of backend post-initialization (auth injection, config setup).
 * Returned by postInit() so the session layer can surface warnings.
 */
export interface PostInitResult {
  /** Whether auth credentials were successfully injected */
  authInjected: boolean;
  /** Optional warning message to surface in UI */
  authWarning?: string;
  /** Severity level for the warning */
  authWarningLevel?: 'error' | 'warning' | 'info';
}

/**
 * Host runtime context passed from the application shell (Electron/CLI/etc.).
 * This is intentionally provider-agnostic metadata; backend drivers resolve
 * provider-specific paths from this context internally.
 */
export interface BackendHostRuntimeContext {
  /** App root path (packaged app path or repository root in development) */
  appRootPath: string;
  /** Optional resources path (needed for packaged Windows runtime resolution) */
  resourcesPath?: string;
  /** Whether the host app is running as a packaged build */
  isPackaged: boolean;
  /** Optional runtime override for Node/Bun executable */
  nodeRuntimePath?: string;
  /** Optional interceptor bundle override (CJS bundle loaded via --require) */
  interceptorBundlePath?: string;
}

/**
 * Provider-agnostic backend configuration used by the session layer.
 * Provider-specific runtime details are resolved by backend drivers internally.
 */
export interface CoreBackendConfig {
  contextPolicy?: import('../context-policy').ContextPolicy;
  /** Historical wire name; percentage overrides are represented as { percent }. */
  compactionThresholdTokens?: CompactionThreshold;
  /** Workspace configuration */
  workspace: Workspace;

  /** Session configuration (for resume) */
  session?: Session;

  /** Initial model ID */
  model?: string;

  /** Mini/utility model for summarization/title generation/mini-completions */
  miniModel?: string;
  /** An isolated auxiliary backend attributes usage to this parent without
   * taking ownership of the parent's tool callbacks or session lifecycle. */
  utilitySessionId?: string;
  queryCallLlmConnection?: (slug: string, request: import('../llm-tool.ts').LLMQueryRequest, signal?: AbortSignal) =>
    Promise<import('../llm-tool.ts').LLMQueryResult>;

  /** Initial thinking level */
  thinkingLevel?: ThinkingLevel;

  /** Pi reports the model-clamped effective level after init/model/level changes. */
  onThinkingLevelStateUpdate?: (state: {
    effectiveLevel: ThinkingLevel;
    availableLevels: ThinkingLevel[];
  }) => void;

  /** Headless mode flag (disables interactive tools) */
  isHeadless?: boolean;

  /** Skip agent-level config file watching (server already owns a workspace-level watcher) */
  skipConfigWatcher?: boolean;

  /** Debug mode configuration */
  debugMode?: {
    enabled: boolean;
    logFilePath?: string;
  };

  /** System prompt preset ('default' | 'mini' | custom string) */
  systemPromptPreset?: 'default' | 'mini' | string;

  /** Workspace-level automation system for user-defined automations (automations.json) */
  automationSystem?: AutomationSystem;

  /**
   * Per-session environment variable overrides for the SDK subprocess.
   * Spread after process.env in backend-specific option builders.
   */
  envOverrides?: Record<string, string>;

  /**
   * Centralized MCP client pool for source tool execution.
   * Owns all MCP source connections in the main process.
   */
  mcpPool?: McpClientPool;

  /**
   * URL of the McpPoolServer HTTP endpoint for this session.
   * External SDK subprocesses connect here to access pool-managed MCP tools.
   */
  poolServerUrl?: string;

  /** Runtime-Host-owned durable T1/T2 boundary for all real tool effects. */
  durableToolBoundary?: DurableToolBoundary;

  /** Runtime-Host-owned durable boundary for provider model attempts. */
  durableModelBoundary?: DurableModelBoundary;
  /** Invalidates an active prompt snapshot; the Host owns any bounded continuation. */
  onProjectMaterialsStale?: () => void;

  /** Canonical committed history for provider context; current accepted run is excluded by identity. */
  getCanonicalModelContext?: (excludeOperationId?: string) => DurableCanonicalModelContext | undefined | Promise<DurableCanonicalModelContext | undefined>;

  /** Open/close a non-chat model run so mini/title/compaction/query calls use the same T1/T2 ledger. */
  beginDurableUtilityRun?: (input: { requestId: string; prompt: string; kind: 'mini_completion' | 'llm_query' | 'compaction' }) => { runOperationId: string; turnId: string };
  completeDurableUtilityRun?: (runOperationId: string, reason: 'complete' | 'error' | 'timeout') => void;

  /** Callback when SDK session ID is captured/updated */
  onSdkSessionIdUpdate?: (sdkSessionId: string) => void;

  /** Callback when SDK session ID is cleared (e.g., after failed resume) */
  onSdkSessionIdCleared?: () => void;

  /**
   * Called when the agent decides the persisted branch-fork metadata
   * (branchFromSdkSessionId / branchFromSdkCwd / branchFromSdkTurnId) is
   * unrecoverable on this machine — typically because the parent's sdk cwd
   * doesn't exist locally (cross-machine session import) or the SDK fork
   * spawn failed before establishing a child session.
   *
   * Implementations MUST clear all four fields (including sdkSessionId)
   * atomically and persist. `onSdkSessionIdCleared` is insufficient because
   * it only clears sdkSessionId — branch fields would reload from disk
   * on next launch and re-trigger the failure.
   */
  onBranchForkInvalidated?: () => void;

  /** Callback to get recent messages for recovery context */
  getRecoveryMessages?: () => RecoveryMessage[];

  /** Live product task projection. This port supplies data, never runtime authority. */
  getExecutionRole?: () => 'worker' | 'unattended' | undefined;
  getSessionTaskContext?: () => import('../../sessions/types.ts').SessionTaskContext | undefined;
  getTaskContinuityContext?: (budgetChars?: number) => import('../core/task-continuity.ts').TaskContinuityContext;

  /**
   * Get ALL parent messages for branch fork fallback (not limited to 6).
   * Called when SDK-level branch fork fails and we need to summarize
   * the parent conversation for context injection via mini completion.
   * Returns empty array for non-branched sessions.
   */
  getBranchFallbackMessages?: () => RecoveryMessage[];

  /**
   * Callback to get branch seed messages (up to branch cutoff) for first turn in seeded branch mode.
   * When provided and non-empty, BaseAgent injects a hidden context block before the first user turn.
   */
  getBranchSeedMessages?: () => RecoveryMessage[];

  /** Callback invoked after branch seed context has been injected. */
  markBranchSeedApplied?: () => void;

  /** One-shot hidden summary to inject on the first turn of a transferred session. */
  getTransferredSessionSummary?: () => string | null;

  /** Callback invoked after transferred session summary has been injected. */
  markTransferredSessionSummaryApplied?: () => void;

  /**
   * Optional callback to resize an oversized image for API compatibility.
   * Called from PreToolUse when Read targets an image exceeding the base64 size limit.
   * Returns path to the resized temp file, or null if resize not possible.
   * Provided by the host app (Electron uses nativeImage, server could use sharp, etc.).
   */
  onImageResize?: (filePath: string, maxSizeBytes: number) => Promise<string | null>;

  /**
   * Pre-computed source configurations for initial setup.
   * Passed at construction so backends can set up sources in postInit().
   */
  initialSources?: {
    enabledSources: LoadedSource[];
    mcpServers: Record<string, AgentMcpServerConfig>;
    apiServers: Record<string, McpServer>;
    enabledSlugs: string[];
  };
}

// ============================================================
// Backend Interface
// ============================================================

/**
 * Options for the chat method.
 */
export interface ChatOptions {
  /** Original durable input identity, preserved across transport acknowledgements. */
  inputId?: string;
  selectedSkillSlugs?: string[];
  /** Internal host callback; preparing context alone must not consume one-shot facts. */
  onContextDelivered?: () => void;
  /** Retry flag (internal use for session recovery) */
  isRetry?: boolean;
  /** Override thinking level for this message only */
  thinkingOverride?: ThinkingLevel;
  /** Host guidance for this turn only, outside the durable user message. */
  turnContext?: string;
  /** Host-prepared instructions and explicitly selected installed capability families. */
  taskPreparation?: { instructions: string; capabilityFamilies: string[]; sourceContext?: string; budgetChars?: number };
  /** Durable parent operation for this accepted unit of agent work. */
  durableRunOperationId?: string;
  /** Stable product turn identity used by durable projections. */
  durableTurnId?: string;
}

/**
 * MCP server configuration for agent backends.
 * Supports HTTP/SSE (remote) and stdio (local subprocess) transports.
 */
export type AgentMcpServerConfig = { protocol?: import('@earendil-works/pi-mcp').McpProtocolMode } & (
  | {
      type: 'http' | 'sse';
      url: string;
      headers?: Record<string, string>;
      /** Host-owned credential source for a live HTTP transport. */
      authProvider?: import('@earendil-works/pi-mcp').AuthProvider;
      /** Environment variable name containing a bearer token. */
      bearerTokenEnvVar?: string;
    }
  | {
      type: 'stdio';
      command: string;
      args?: string[];
      /** Environment variables to set (literal values) */
      env?: Record<string, string>;
      /** Environment variable names to forward from the parent process. */
      envVars?: string[];
      /** Working directory for the server process. */
      cwd?: string;
    });

/**
 * Core backend interface - all AI providers must implement this.
 *
 * The interface is designed to:
 * 1. Keep the host independent from the embedded backend implementation
 * 2. Enable the facade pattern in PiAgent
 * 3. Support streaming via AsyncGenerator
 * 4. Allow capability-based UI adaptation
 */
export interface AgentBackend {
  // ============================================================
  // Chat & Lifecycle
  // ============================================================

  /**
   * Send a message and stream back events.
   * This is the core agentic loop - handles tool execution, permission checks, etc.
   *
   * @param message - User message text
   * @param attachments - Optional file attachments
   * @param options - Optional chat configuration
   * @yields AgentEvent stream
   */
  chat(
    message: string,
    attachments?: FileAttachment[],
    options?: ChatOptions
  ): AsyncGenerator<AgentEvent>;

  /**
   * Abort current query (user stop or internal abort).
   *
   * @param reason - Optional reason for abort (for logging/debugging)
   */
  abort(reason?: string): Promise<void>;

  /**
   * Force abort with specific reason.
   * Used for true hard-stop semantics (user stop, redirect fallback, teardown).
   *
   * @param reason - AbortReason enum value
   */
  forceAbort(reason: AbortReason): void;

  /**
   * WS2: register a sink for background task events that arrive BETWEEN turns
   * (when no chat() generator is being consumed) under keep-alive mode. Backends
   * without a persistent cross-turn query may leave this unimplemented.
   */
  setBackgroundEventSink?(sink: ((event: AgentEvent) => void) | null): void;

  /**
   * Interrupt the current turn because control is being handed to the UI.
   *
   * Used for pause points like plan submission and auth requests, where the
   * session should stop cleanly without necessarily using the backend's
   * hardest abort primitive.
   *
   * @param reason - AbortReason enum value for the handoff boundary
   */
  interruptForHandoff(reason: AbortReason): void;

  /**
   * Redirect the agent mid-stream with a new user message.
   * Called when the user sends a message while the agent is still processing.
   *
   * Each backend decides its own strategy:
   * - Backends with native steering (e.g., Pi) inject the message into the
   *   current stream and return true — events continue through the existing
   *   generator, no abort needed.
   * - Backends without steering call forceAbort(Redirect) internally and
   *   return false — the session layer queues the message for re-send.
   *
   * @param message - The new user message
   * @returns true if steered (events flow through existing stream),
   *          false if aborted (session layer must queue + re-send)
   */
  redirect(message: string): boolean;
  /** Correlated SDK acknowledgement. Unknown delivery must never be automatically replayed. */
  redirectConfirmed?(message: string, inputId: string): Promise<import('./pi/protocol.ts').PiInputReception>;

  /**
   * Whether a manual context compaction owns the current turn.
   *
   * While true there is no agent loop consuming steers, so a mid-stream text
   * message must be queued for replay after `complete` instead of handed to
   * redirect() (craft-agents-oss#1058). Optional: backends without the concept
   * report false.
   */
  isCompactionInFlight?(): boolean;
  canSteerNow?(): boolean;

  /**
   * Run a simple text completion using the backend's auth infrastructure.
   * Used for connection testing, title generation, and summarization.
   */
  runMiniCompletion(prompt: string): Promise<string | null>;
  queryLlm?(request: import('../llm-tool.ts').LLMQueryRequest, signal?: AbortSignal): Promise<import('../llm-tool.ts').LLMQueryResult>;

  /**
   * Clean up resources (MCP connections, watchers, etc.)
   */
  destroy(): void;

  /**
   * Alias for destroy() for consistency.
   */
  dispose(): void;

  /**
   * Post-construction initialization.
   * Handles auth injection, initial config generation, etc.
   * Called after construction and callback wiring, before first chat().
   */
  postInit(): Promise<PostInitResult>;

  /**
   * Ensure branch sessions are backend-ready before first user message.
   * Called at branch creation time to avoid creating "fake branches" that have
   * copied transcript history but no actual backend branch context.
   *
   * Default behavior can be a no-op for providers that don't need preflight.
   */
  ensureBranchReady(): Promise<void>;

  /**
   * Check if currently processing a query.
   */
  isProcessing(): boolean;

  // ============================================================
  // Model & Thinking Configuration
  // ============================================================

  /** Get current model ID */
  getModel(): string;

  /** Set model (should validate against capabilities) */
  setModel(model: string): void;

  /**
   * Update runtime-affecting provider config without recreating the backend.
   * Backends return false when the update cannot be applied in-place and the
   * session manager should fall back to an idle restart.
   */
  updateRuntimeConfig?(update: BackendRuntimeUpdate): Promise<boolean>;

  /** Apply the global browser-tool gate without interrupting an active turn. */
  updateBrowserToolEnabled?(enabled: boolean): void;

  /**
   * Apply the global extended-prompt-cache setting to the live backend.
   * Implementations that own a subprocess must not interrupt an active turn.
   */
  updateExtendedPromptCache?(enabled: boolean): void;
  updateContextPolicy?(policy: import('../context-policy').ContextPolicy): Promise<void>;
  updateCompactionThreshold?(value: CompactionThreshold): Promise<void>;
  /** Make the next model request produce a handoff document instead of an answer. */
  forceContextHandoff?(): Promise<void>;
  updatePromptCacheWarming?(enabled: boolean): void;

  /**
   * Dispose resources before an idle backend restart. Backends with subprocesses
   * can wait for child process exit here to avoid transient process leaks.
   */
  disposeForRestart?(): Promise<void>;
  /** True only when no RPC, permission or tool work depends on the live runtime. */
  canHibernate?(): boolean;
  hasResidentProcess?(): boolean;

  /** Get current thinking level */
  getThinkingLevel(): ThinkingLevel;

  /** Set thinking level */
  setThinkingLevel(level: ThinkingLevel): void;

  // ============================================================
  // Permission Mode
  // ============================================================

  /** Get current permission mode */
  getPermissionMode(): PermissionMode;

  /** Set permission mode */
  setPermissionMode(mode: PermissionMode): void;

  /** Cycle to next permission mode */
  cyclePermissionMode(): PermissionMode;

  // ============================================================
  // State
  // ============================================================

  /** Get SDK session ID (for resume, null if no session) */
  getSessionId(): string | null;

  /** Whether this backend supports session branching */
  readonly supportsBranching: boolean;

  // ============================================================
  // Source Management
  // ============================================================

  /**
   * Set the MCP server configurations for sources.
   * Called by facade when sources are activated/deactivated.
   *
   * @param mcpServers Pre-built MCP server configs with auth headers
   * @param apiServers In-process MCP servers for REST APIs
   * @param intendedSlugs Source slugs that should be considered active
   */
  setSourceServers(
    mcpServers: Record<string, AgentMcpServerConfig>,
    apiServers: Record<string, McpServer>,
    intendedSlugs?: string[]
  ): void | Promise<void>;

  /**
   * Get currently active source slugs.
   */
  getActiveSourceSlugs(): string[];

  /**
   * Get the raw user message for the current turn (cleared between turns).
   * Used by SessionManager.activateSourceInSessionFn to capture the message
   * that should be re-sent after a source_test-triggered auto-restart.
   */
  getCurrentTurnUserMessage(): string | null;

  /**
   * Schedule a source-activation auto-restart. Consumed by the backend's
   * event loop after the tool results, which stops the SDK and awaits its
   * settlement acknowledgement before yielding `source_activated`.
   * SessionManager's `source_activated` handler
   * then schedules the server-side resend with a "[{slug} activated]" suffix
   * (craft-agents-oss#804). Set by SessionManager after a successful mid-turn
   * activation (source_test auto-enable).
   */
  setPendingSourceActivationRestart(pending: { sourceSlug: string; userMessage: string }): void;

  /**
   * Get all sources (for context injection).
   */
  getAllSources(): LoadedSource[];

  /**
   * Set all sources (for context injection).
   */
  setAllSources(sources: LoadedSource[]): void;

  /**
   * Mark a source as unseen (will show introduction text again).
   */
  markSourceUnseen(sourceSlug: string): void;

  /**
   * Get a bound summarize callback for passing to API tool builders.
   */
  getSummarizeCallback(): (prompt: string) => Promise<string | null>;

  // ============================================================
  // Session & Workspace State
  // ============================================================

  /** Update the working directory */
  updateWorkingDirectory(path: string): void;
  /** Refresh project prompt context at a safe input boundary. */
  updateProjectContext?(projectId: string | undefined): void;

  /** Update the SDK cwd (transcript storage location) */
  updateSdkCwd(path: string): void;

  /** Set workspace configuration */
  setWorkspace(workspace: Workspace): void;

  /** Set session ID */
  setSessionId(sessionId: string | null): void;

  /** Get SourceManager for advanced queries */
  getSourceManager(): SourceManager;

  /** Generate a session title from user message */
  generateTitle(message: string, options?: { language?: string }): Promise<string | null>;

  /** Regenerate a session title from recent conversation */
  regenerateTitle(recentUserMessages: string[], lastAssistantResponse: string, options?: { language?: string }): Promise<string | null>;

  // ============================================================
  // Permission Resolution
  // ============================================================

  /**
   * Respond to a pending permission request.
   *
   * @param requestId - Permission request ID
   * @param allowed - Whether permission was granted
   * @param alwaysAllow - Whether to remember this permission for session
   */
  /** Legacy providers may return void; only true confirms delivery to a live request. */
  respondToPermission(requestId: string, allowed: boolean, alwaysAllow?: boolean): boolean | void;

  /**
   * Resolve a pending ask_user question with the human's answer.
   *
   * @param requestId - Ask-user request ID
   * @param response - Structured answers (or `cancelled` when dismissed)
   * @returns true when a pending question accepted the answer
   */
  respondToAskUser(requestId: string, response: AskUserResponse): boolean;

  // ============================================================
  // Callbacks (set by facade after construction)
  // ============================================================

  /** Called when a tool requires permission */
  onPermissionRequest: PermissionCallback | null;

  /** Guarded-mode risk check (decision model): may turn an allowed call into a permission prompt, never the reverse */
  guardedModeCheck: GuardedModeCheck | null;

  /** Called when agent submits a plan */
  onPlanSubmitted: PlanCallback | null;

  /** Called when a source requires authentication */
  onAuthRequest: AuthCallback | null;

  /** Called when the agent asks the user a question (publish it for the UI) */
  onAskUserRequest: AskUserRequestCallback | null;
  onAskUserSettled?: ((requestId: string) => void) | null;

  /** Called when a source config changes */
  onSourceChange: SourceChangeCallback | null;

  /** Called when permission mode changes */
  onPermissionModeChange: ((mode: PermissionMode) => void) | null;

  /** Called with debug messages */
  onDebug: ((message: string) => void) | null;

  /** Called when a source tool is used but source isn't active */
  onSourceActivationRequest: SourceActivationCallback | null;

  /**
   * Called when backend-specific authentication is required.
   * Unified callback — the session layer wires this to surface auth warnings in the UI.
   */
  onBackendAuthRequired: ((reason: string) => void) | null;

  /** Called when agent requests spawning a new session */
  onSpawnSession: ((request: import('../base-agent.ts').SpawnSessionRequest) => Promise<import('../base-agent.ts').SpawnSessionResult>) | null;
}

/**
 * Configuration for creating a backend.
 */
export interface BackendConfig extends CoreBackendConfig {
  /**
   * Provider/SDK to use for this backend.
   * Determines which agent class is instantiated:
   * - 'pi' → PiAgent (Pi SDK subprocess)
   */
  provider: AgentProvider;

  /**
   * Full provider type from LLM connection.
   * Includes compat variants and cloud providers.
   * Used for routing validation, credential lookup, etc.
   */
  providerType?: LlmProviderType;

  /**
   * Authentication mechanism from LLM connection.
   * Determines how credentials are retrieved and passed to the backend.
   */
  authType?: LlmAuthType;

  /**
   * @deprecated Use authType instead. Kept for backwards compatibility.
   */
  legacyAuthType?: 'api_key' | 'oauth_token';

  /** MCP token override (for testing) */
  mcpToken?: string;

  /**
   * Connection slug for credential routing.
   * Set by factory when creating from a connection.
   * Used to read/write credentials under the correct key.
   */
  connectionSlug?: string;

  /** Workspace-level automation system for user-defined SDK hooks (automations.json) */
  automationSystem?: AutomationSystem;

  /**
   * Opaque runtime payload resolved by backend drivers.
   * This keeps provider-specific runtime details out of the public config surface.
   */
  runtime?: Record<string, unknown>;
}
