/**
 * Session-Scoped Tool Callback Registry
 *
 * Extracted from session-scoped-tools.ts to break the dependency between
 * the callback registry (used by the Pi backend's main-process tool execution)
 * and the SDK adapter layer.
 *
 * The registry is a simple Map keyed by sessionId. Each backend registers
 * callbacks when a session starts and merges additional callbacks (e.g.
 * browser pane functions) as they become available.
 */

import type { LLMQueryRequest, LLMQueryResult } from './llm-tool.ts';
import type { SpawnSessionFn } from './spawn-session-tool.ts';
import type { BrowserPaneFns } from './browser-tools.ts';
import type { AuthRequest } from '@phaneris/session-tools-core';
import { debug } from '../utils/debug.ts';

/**
 * Callbacks that can be registered per-session
 */
export interface SessionScopedToolCallbacks {
  assistantMemorySearchFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantMemorySearch'];
  assistantHistorySearchFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantHistorySearch'];
  assistantMemoryUpdateFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantMemoryUpdate'];
  assistantMemoryInspectFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantMemoryInspect'];
  assistantMethodFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantMethod'];
  assistantScenarioCaptureFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantScenarioCapture'];
  assistantScenarioSearchFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantScenarioSearch'];
  assistantMemoryMaintenanceFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantMemoryMaintenance'];
  assistantContextHistoryFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantContextHistory'];
  assistantContextFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantContext'];
  assistantDeliveryAckFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantDeliveryAck'];
  reportTaskResultFn?: import('@phaneris/session-tools-core').SessionToolContext['reportTaskResult'];
  assistantDelegateFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantDelegate'];
  assistantWorkerOptionsFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantWorkerOptions'];
  assistantWorkFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantWork'];
  assistantCancelWorkFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantCancelWork'];
  assistantCoordinateFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantCoordinate'];
  delegationCreateFn?: import('@phaneris/session-tools-core').SessionToolContext['delegationCreate'];
  delegationAmendFn?: import('@phaneris/session-tools-core').SessionToolContext['delegationAmend'];
  delegationQueryFn?: import('@phaneris/session-tools-core').SessionToolContext['delegationQuery'];
  delegationControlFn?: import('@phaneris/session-tools-core').SessionToolContext['delegationControl'];
  delegationVerifyFn?: import('@phaneris/session-tools-core').SessionToolContext['delegationVerify'];
  assistantWorkerControlFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantWorkerControl'];
  assistantMemoryReadFn?: import('@phaneris/session-tools-core').SessionToolContext['assistantMemoryRead'];
  /**
   * Called when a plan is submitted via SubmitPlan tool.
   * Receives the path to the plan markdown file.
   */
  onPlanSubmitted?: (planPath: string) => void;

  /**
   * Called when authentication is requested via OAuth/credential tools.
   * The auth UI should be shown and execution paused.
   */
  onAuthRequest?: (request: AuthRequest) => void;

  /**
   * Agent-native LLM query callback for call_llm tool (OAuth path).
   * Each agent backend sets this to its own queryLlm implementation.
   */
  queryFn?: (request: LLMQueryRequest) => Promise<LLMQueryResult>;

  /**
   * Callback for spawn_session tool — creates an independent session and sends initial prompt.
   * Each agent backend delegates to its onSpawnSession callback.
   */
  spawnSessionFn?: SpawnSessionFn;

  /**
   * Browser pane functions for browser_* tools.
   * Set by the Electron session manager — wraps BrowserPaneManager
   * with the session's bound browser instance.
   */
  browserPaneFns?: BrowserPaneFns;
  terminalReadFn?: (maxChars?: number) => import('@phaneris/shared/protocol').TerminalReadResult | null;

  /** Set labels on a session (defaults to current). */
  setSessionLabelsFn?: (sessionId: string | undefined, labels: string[]) => void | Promise<void>;
  /** Set status on a session (defaults to current). */
  setSessionStatusFn?: (sessionId: string | undefined, status: string) => void | Promise<void>;
  /** Update task/schedule metadata on a session (defaults to current). */
  updateSessionPlanningFn?: (
    input: import('@phaneris/session-tools-core').UpdateSessionPlanningInput
  ) => void | Promise<void>;
  /** Archive (archived=true) or unarchive (archived=false) a session by ID. */
  archiveSessionFn?: (sessionId: string, archived: boolean) => void | Promise<void>;
  /** Get detailed info about a session (defaults to current). */
  getSessionInfoFn?: (sessionId?: string) => import('@phaneris/session-tools-core').SessionInfo | null;
  readSessionMessagesFn?: (sessionId: string | undefined, query: import('@phaneris/session-tools-core').SessionHistoryQuery) => Promise<unknown>;
  /** List sessions in the workspace with pagination. */
  listSessionsFn?: (options?: import('@phaneris/session-tools-core').ListSessionsOptions) => import('@phaneris/session-tools-core').ListSessionsResult;
  /** List background tasks (running + terminal) for a session from the main-process registry. */
  listBackgroundTasksFn?: (sessionId?: string) => import('@phaneris/session-tools-core').BackgroundTaskInfo[];
  /** Resolve label display names to IDs. */
  resolveLabelsFn?: (labels: string[]) => import('@phaneris/session-tools-core').ResolvedLabelsResult;
  /** Resolve a status display name to its ID. */
  resolveStatusFn?: (status: string) => import('@phaneris/session-tools-core').ResolvedStatusResult;
  /** Send a message to another session (inter-session messaging). Resolves with delivery status. */
  sendAgentMessageFn?: (sessionId: string, message: string, attachments?: Array<{ path: string; name?: string }>, deliveryId?: string) => Promise<import('@phaneris/session-tools-core').SendAgentMessageResult>;
  /**
   * Activate a source in the running session (source_test auto-enable flow).
   * Wired by SessionManager to the per-session onSourceActivationRequest callback
   * plus a backend-aware readiness signal (Pi vs Claude).
   */
  activateSourceInSessionFn?: (sourceSlug: string) => Promise<{
    ok: boolean;
    reason?: string;
    availability?: 'immediate' | 'next-turn';
  }>;
  /** Get messaging bindings for a session. */
  getMessagingBindingsFn?: (sessionId: string) => Array<{ platform: string; channelId: string; threadId?: number; channelName?: string; enabled: boolean }>;
  /** Unbind messaging channels from a session. Returns count of removed bindings. */
  unbindMessagingChannelFn?: (sessionId: string, platform?: string) => number;
  /** Create a Phaneris Task (board card + task.yaml + orchestrator session) without running it. */
  createTaskFn?: (
    input: import('@phaneris/session-tools-core').CreateTaskInput,
    context?: { operationId?: string },
  ) => Promise<import('@phaneris/session-tools-core').CreateTaskResult>;
  artifactStatusFn?: (artifactId?: string) => Promise<import('@phaneris/session-tools-core').ArtifactToolResult>;
  artifactCreateFn?: (input: import('@phaneris/session-tools-core').ArtifactCreateInput) => Promise<import('@phaneris/session-tools-core').ArtifactToolResult>;
  artifactApplyFn?: (
    artifactId: string,
    input: import('@phaneris/session-tools-core').ArtifactApplyInput,
  ) => Promise<import('@phaneris/session-tools-core').ArtifactToolResult>;
  artifactInspectFn?: (artifactId: string) => Promise<import('@phaneris/session-tools-core').ArtifactToolResult>;
  artifactSubmitFn?: (
    artifactId: string,
    expectedRevision?: string,
  ) => Promise<import('@phaneris/session-tools-core').ArtifactToolResult>;
  imageGenerateFn?: (
    input: import('@phaneris/session-tools-core').ImageGenerateInput,
  ) => Promise<import('@phaneris/session-tools-core').ArtifactToolResult>;

  /**
   * Pages tools (list/get/create/update/write data/delete) — grouped in one
   * object because the six operations always ship together. Wired by
   * SessionManager to the invoking session's workspace.
   */
  pages?: import('@phaneris/session-tools-core').PagesToolCallbacks;
  mcpSources?: import('@phaneris/session-tools-core').McpSourceToolCallbacks;
  appendProjectMemoryFn?: (input: import('@phaneris/session-tools-core').ProjectMemoryAppendInput) => Promise<import('@phaneris/session-tools-core').ProjectMemoryAppendResult>;
  readProjectMemoryFn?: NonNullable<import('@phaneris/session-tools-core').SessionToolContext['readProjectMemory']>;
  productCapabilities?: NonNullable<import('@phaneris/session-tools-core').SessionToolContext['productCapabilities']>;
  inspectProduct?: NonNullable<import('@phaneris/session-tools-core').SessionToolContext['inspectProduct']>;
  configureProduct?: NonNullable<import('@phaneris/session-tools-core').SessionToolContext['configureProduct']>;
  searchProjectMemoryFn?: NonNullable<import('@phaneris/session-tools-core').SessionToolContext['searchProjectMemory']>;
  /**
   * Decision-layer callback for the `decide` tool (Jev / System One). Wired by
   * SessionManager from `@phaneris/shared/decisions`; gating (Settings switch,
   * feature toggle, key) happens inside the callback at call time.
   */
  decide?: import('@phaneris/session-tools-core').DecisionToolCallbacks;
}

// Registry of callbacks keyed by sessionId
const sessionScopedToolCallbackRegistry = new Map<string, SessionScopedToolCallbacks>();

/**
 * Register callbacks for a specific session
 */
export function registerSessionScopedToolCallbacks(
  sessionId: string,
  callbacks: SessionScopedToolCallbacks
): void {
  sessionScopedToolCallbackRegistry.set(sessionId, callbacks);
  debug('session-scoped-tools', `Registered callbacks for session ${sessionId}`);
}

/**
 * Merge additional callbacks into an existing session's callback set.
 * Used by the Electron session manager to add browser pane functions
 * after the agent has already registered its core callbacks.
 */
export function mergeSessionScopedToolCallbacks(
  sessionId: string,
  callbacks: Partial<SessionScopedToolCallbacks>
): void {
  const existing = sessionScopedToolCallbackRegistry.get(sessionId) ?? {};
  sessionScopedToolCallbackRegistry.set(sessionId, { ...existing, ...callbacks });
  debug('session-scoped-tools', `Merged callbacks for session ${sessionId}`);
}

/**
 * Unregister callbacks for a session
 */
export function unregisterSessionScopedToolCallbacks(sessionId: string): void {
  sessionScopedToolCallbackRegistry.delete(sessionId);
  debug('session-scoped-tools', `Unregistered callbacks for session ${sessionId}`);
}

/**
 * Get callbacks for a session
 */
export function getSessionScopedToolCallbacks(sessionId: string): SessionScopedToolCallbacks | undefined {
  return sessionScopedToolCallbackRegistry.get(sessionId);
}
