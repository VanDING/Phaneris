/**
 * Message types for conversations
 */

import type { ContextUsageSnapshot } from './context-usage.ts';

/**
 * Message roles for display (runtime)
 */
export type MessageRole =
  | 'user'
  | 'assistant'
  | 'tool'
  | 'error'
  | 'status'
  | 'info'
  | 'warning'
  | 'plan'
  | 'auth-request';

/**
 * Credential input modes for different auth types
 */
export type CredentialInputMode =
  | 'bearer'       // Single token field (Bearer Token, API Key)
  | 'basic'        // Username + Password fields
  | 'header'       // API Key with custom header name
  | 'query'        // API Key for query parameter
  | 'multi-header'; // Multiple header fields

/**
 * Auth request types
 */
export type AuthRequestType =
  | 'credential'
  | 'oauth'
  | 'oauth-google'
  | 'oauth-slack'
  | 'oauth-microsoft';

/**
 * Auth request status
 */
export type AuthStatus = 'pending' | 'completed' | 'cancelled' | 'failed';

/**
 * Tool execution status
 */
export type ToolStatus = 'pending' | 'executing' | 'completed' | 'error' | 'backgrounded' | 'unknown';

/**
 * Tool display metadata - embedded at storage time for viewer compatibility
 * Icons are base64-encoded to work in both Electron and web viewer
 */
export interface ToolDisplayMeta {
  /** Display name for the tool (e.g., "Commit", "Linear") */
  displayName: string;
  /** Base64-encoded icon as data URL (e.g., "data:image/png;base64,...") - 32x32px */
  iconDataUrl?: string;
  /** Description of what this tool does */
  description?: string;
  /** Category for grouping/styling */
  category?: 'skill' | 'source' | 'native' | 'mcp';
}

/**
 * Attachment type categories
 */
export type AttachmentType = 'image' | 'text' | 'pdf' | 'office' | 'audio' | 'unknown';

/**
 * Attachment preview for display in user messages (runtime, before storage)
 */
export interface MessageAttachment {
  type: AttachmentType;
  name: string;
  mimeType: string;
  size: number;
  base64?: string;  // For images - enables thumbnail rendering
}

/** Compact, request-time manifest of the actual model context composition. */
export interface RequestContextSnapshot {
  version: 1;
  capturedAt: number;
  provider: string;
  model: string;
  capacity?: { usedTokens: number; windowTokens: number; reserveTokens: number; availableInputTokens: number; basis: string };
  system: { hash: string; chars: number; textChars?: number;
    modules?: Array<{ id: string; source: string; chars: number; hash: string; change: 'new' | 'same' | 'changed'; duplicateOf?: string }>;
    removedModules?: string[];
  };
  messages: Array<{
    role: string;
    /** Legacy diagnostic digest/size includes transport data and runtime metadata. */
    hash: string;
    chars: number;
    toolCallId?: string;
    /** Semantic model content only. Binary data is hashed, never counted as text. */
    content?: {
      hash: string;
      textChars: number;
      imageCount: number;
      toolCalls?: Array<{ id: string; hash: string; textChars: number }>;
    };
  }>;
  tools: Array<{
    name: string;
    description?: string;
    hash: string;
    schemaChars: number;
  }>;
}

/**
 * Content badge for inline display in user messages
 * Badges are self-contained with all display data (label, icon)
 */
export interface ContentBadge {
  /** Badge type - used for fallback icon if iconBase64 not available */
  type: 'source' | 'skill' | 'context' | 'command' | 'file' | 'folder';
  /** Display label (e.g., "Linear", "Commit") */
  label: string;
  /** Original text pattern (e.g., "@linear", "@commit") */
  rawText: string;
  /** Icon as data URL (e.g., "data:image/png;base64,...") - preserves mime type */
  iconDataUrl?: string;
  /** Start position in content string */
  start: number;
  /** End position in content string */
  end: number;
  /**
   * Collapsed label for context badges (e.g., "Edit: Permissions")
   * When set, the badge replaces the entire marked range with this label
   * and hides the original content
   */
  collapsedLabel?: string;
  /**
   * File path for file badges - stores the full path for click handler
   * Used when the badge represents a clickable file reference
   */
  filePath?: string;
}

/**
 * Author metadata for annotations
 */
export interface AnnotationAuthor {
  id: string;
  name?: string;
  type?: 'user' | 'agent' | 'system';
}

/**
 * Annotation body payloads (extensible)
 */
export type AnnotationBody =
  | { type: 'highlight' }
  | { type: 'note'; text: string; format?: 'plain' | 'markdown' }
  | { type: 'tag'; value: string };

/**
 * Annotation intent (tight v1 semantics).
 */
export type AnnotationIntent = 'highlight' | 'comment' | 'question';

/**
 * Optional lifecycle status for annotation workflows.
 */
export type AnnotationStatus = 'pending' | 'acknowledged' | 'resolved' | 'dismissed';

/**
 * Block types for block selectors.
 */
export type AnnotationBlockType =
  | 'paragraph'
  | 'code'
  | 'latex'
  | 'mermaid'
  | 'datatable'
  | 'spreadsheet'
  | 'image-preview'
  | 'pdf-preview'
  | 'html-preview';

/**
 * Selector union used to anchor an annotation target.
 * Multiple selectors can be stored for robust fallback resolution.
 */
export type AnnotationSelector =
  | {
      type: 'text-quote';
      exact: string;
      prefix?: string;
      suffix?: string;
    }
  | {
      type: 'text-position';
      start: number;
      end: number;
      textVersion?: string;
    }
  | {
      type: 'block';
      blockType: AnnotationBlockType;
      path: string;
      blockId?: string;
    }
  | {
      type: 'xywh';
      unit: 'pixel' | 'percent';
      x: number;
      y: number;
      w: number;
      h: number;
      page?: number;
      rotation?: number;
    }
  | {
      type: 'table-cell';
      rowKey: string | number;
      columnKey: string;
    };

/**
 * Annotation target definition.
 */
export interface AnnotationTarget {
  source: {
    sessionId: string;
    messageId: string;
  };
  selectors: AnnotationSelector[];
}

/**
 * Persisted annotation payload (schema-versioned for migration safety).
 */
export interface AnnotationV1 {
  id: string;
  schemaVersion: 1;
  createdAt: number;
  updatedAt?: number;
  createdBy?: AnnotationAuthor;
  deletedAt?: number;
  body: AnnotationBody[];
  target: AnnotationTarget;
  /** Optional workflow intent (tight v1 semantics). */
  intent?: AnnotationIntent;
  /** Optional lifecycle status. */
  status?: AnnotationStatus;
  /** Optional reference to the conversation/thread around this annotation. */
  threadRef?: {
    threadId?: string;
    sessionId?: string;
  };
  style?: {
    color?: 'yellow' | 'green' | 'blue' | 'pink' | string;
    opacity?: number;
  };
  meta?: Record<string, unknown>;
}

/**
 * Stored attachment metadata (persisted to disk, no base64)
 * Created when user sends a message with attachments
 */
export interface StoredAttachment {
  id: string;                    // Unique identifier
  type: AttachmentType;
  // Display name of the stored artifact. Equals the upload's filename unless the
  // server re-encoded the image (HEIC/HEIF -> JPEG, or a resize that changed the
  // format), in which case it carries the extension the stored bytes have.
  name: string;
  mimeType: string;
  size: number;                  // Final size (after any resize)
  originalSize?: number;         // Original size before resize (if applicable)
  storedPath: string;            // Full path to copied file on disk
  thumbnailPath?: string;        // Path to OS-generated thumbnail (images/PDFs/Office)
  thumbnailBase64?: string;      // Base64-encoded thumbnail PNG (for renderer display)
  markdownPath?: string;         // For Office files: converted markdown for Claude
  wasResized?: boolean;          // True if image was auto-resized for Claude API limits
  resizedBase64?: string;        // Base64 of resized image (only when wasResized=true, for Claude API)
}

export type AutomationRunTrigger = 'scheduled' | 'event' | 'manual' | 'test';

export interface AutomationInputSource {
  kind: 'automation';
  automationId?: string;
  automationName?: string;
  /** Absent on runs recorded before the launch path was captured. */
  trigger?: AutomationRunTrigger;
  triggeredAt?: number;
}

/**
 * Runtime message type (includes transient fields like isStreaming)
 */
export interface Message {
  id: string;
  role: MessageRole;
  content: string;
  timestamp: number;
  // Tool-specific fields
  toolName?: string;
  toolUseId?: string;
  toolInput?: Record<string, unknown>;
  toolResult?: string;
  toolStatus?: ToolStatus;
  toolDuration?: number;
  /** Canonical runtime operation for this tool invocation. */
  durableOperationId?: string;
  /** Highest canonical runtime event sequence reflected by this message. */
  durableSeq?: number;
  /** Full provider usage breakdown for assistant messages (Pi SDK). */
  usage?: PiUsage;
  /** Per-session request ordinal for trajectory request-header grouping. */
  requestSeq?: number;
  /** Effective system prompt at this request (trajectory prompt diff). */
  promptSnapshot?: string;
  /** Request-time model context manifest (content-addressed to avoid O(n²) persistence). */
  contextSnapshot?: RequestContextSnapshot;
  /** Wall-clock step metrics (TTFT / decoding) for trajectory timing. */
  assistantMetrics?: AssistantMetrics;
  /** Structured content blocks in model order (trajectory details panel). */
  outputBlocks?: TrajectorySourceBlock[];
  toolIntent?: string;
  toolDisplayName?: string;
  /** Tool display metadata with base64 icon - embedded at storage time for viewer */
  toolDisplayMeta?: ToolDisplayMeta;
  // Parent tool ID for nested tool calls (e.g., child tools inside Task subagent)
  parentToolUseId?: string;
  // Background task fields
  taskId?: string;          // For Task with run_in_background
  shellId?: string;         // For Bash with run_in_background
  elapsedSeconds?: number;  // Live progress updates
  isBackground?: boolean;   // Flag for UI differentiation
  // Stored attachments for user messages (persistent, no base64)
  attachments?: StoredAttachment[];
  // Content badges for inline display (sources, skills)
  badges?: ContentBadge[];
  /** User selections frozen on send, separate from the authored message body. */
  references?: import('./message-references.ts').MessageReferences;
  /** Explicit input selection; undefined preserves legacy inline mentions, [] clears selection. */
  skillSlugs?: string[];
  /** Host-attributed actor; provider role=user alone does not grant user authority. */
  inputSource?: { kind: 'direct_user'; channel: 'rpc' | 'messaging' | 'host' | 'legacy' }
    | AutomationInputSource
    | { kind: 'task'; taskRunId?: string }
    | { kind: 'session_message' } | { kind: 'delegation'; delegationId: string; assistantSessionId: string; originMessageId: string }
    | { kind: 'imported_history'; importId: string; importedAt: number }
    | { kind: 'resident_event'; eventIds: string[]; taskResultsOnly?: boolean }
    | { kind: 'memory_maintenance'; jobId: string; sourceSessionId: string }
    | { kind: 'runtime_continuation'; reason: 'source_activation' | 'commission_check' | 'commission_review' | 'memory_refresh' | 'worker_control' | 'context_handoff' | 'background_task' | 'plan' | 'decision'; inputMessageIds: string[] };
  delegationInput?: import('./session-execution').SessionDelegationInput;
  /** Confirmed dispatches displayed after this final assistant response. */
  assistantTaskDispatches?: import('./session-execution').AssistantTaskDispatch[];
  /** Host-captured turn ownership. Explicit null remains unassigned after later project switches. */
  projectScope?: { projectId: string | null };
  delegationRefresh?: { originalInputId: string; retiredRunOperationId: string; materialDependencies: NonNullable<import('./session-execution').SessionDelegationInput['materialDependencies']> };
  /** Annotation payloads for this message */
  annotations?: AnnotationV1[];
  isError?: boolean;
  isStreaming?: boolean;
  // Pending: streaming text where we don't yet know if it's intermediate
  // Set to true when text_delta creates message, false when text_complete arrives
  // Also used for optimistic user messages before backend confirmation
  isPending?: boolean;
  /** Renderer identity alias; avoids remounting optimistic bubbles on backend confirmation. */
  backendMessageId?: string;
  // Queued: user message that is waiting to be processed (sent during ongoing response)
  isQueued?: boolean;
  /** Host admission and SDK admission are independently observable. */
  inputReception?: { disposition: 'saved' | 'started' | 'queued' | 'handled' | 'rejected' | 'unknown'; reason?: string };
  // Intermediate text (commentary between tool calls, not final response)
  isIntermediate?: boolean;
  // Hidden: a system-generated message that must reach the model (it drives a
  // turn) but must NOT render as a bubble in the transcript — e.g. the WS2
  // background-task-completion nudge that wakes an idle session to present a
  // finished background agent's result. Filtered out in groupMessagesByTurn so
  // it never appears as a user/assistant bubble (desktop + viewer).
  hidden?: boolean;
  // Turn ID: Correlation ID from the API's message.id, groups all messages in an assistant turn
  turnId?: string;
  // Status type for special status messages (retrying is transient renderer state)
  statusType?: 'compacting' | 'compaction_complete' | 'retrying';
  /** Structured compaction lifecycle record (trajectory view). */
  compaction?: {
    reason: 'manual' | 'threshold' | 'overflow';
    aborted?: boolean;
    willRetry?: boolean;
    errorMessage?: string;
  };
  // Info level for info messages (determines icon/color)
  /** Immutable outputs declared by a completed commissioned task. */
  commission?: {
    inputId: string
    kind: 'waiting' | 'delivery'
    outputs?: { artifactId: string; revision: string; sessionId: string; title: string; mimeType?: string }[]
  };
  infoLevel?: 'info' | 'warning' | 'error' | 'success';
  // Error-specific fields (for typed errors with diagnostics)
  errorCode?: string;
  errorTitle?: string;
  errorDetails?: string[];
  errorOriginal?: string;
  errorCanRetry?: boolean;
  retryInputId?: string;
  errorActions?: Array<{
    key: string;
    label: string;
    action?: 'retry' | 'settings' | 'reauth' | 'open_url' | 'reconnect_source' | 'recover_images';
    url?: string;
    sourceSlug?: string;
  }>;
  // Plan-specific fields (for role='plan')
  planPath?: string;  // Path to the plan markdown file
  // Auth-request-specific fields (for role='auth-request')
  authRequestId?: string;         // Unique ID for the auth request
  authRequestType?: AuthRequestType;
  authSourceSlug?: string;
  authSourceName?: string;
  authStatus?: AuthStatus;
  authCredentialMode?: CredentialInputMode;  // For credential requests
  authHeaderName?: string;        // For header auth - the header name
  authHeaderNames?: string[];     // For multi-header auth (e.g., ["DD-API-KEY", "DD-APPLICATION-KEY"])
  authLabels?: {                  // Custom field labels
    credential?: string;
    username?: string;
    password?: string;
  };
  authDescription?: string;       // Description/instructions
  authHint?: string;              // Hint about where to find credentials
  authSourceUrl?: string;         // Source URL for password manager domain matching (1Password)
  authPasswordRequired?: boolean; // For basic auth: whether password is required (default true)
  authError?: string;             // Error message if auth failed
  authEmail?: string;             // Authenticated email (for OAuth)
  authWorkspace?: string;         // Authenticated workspace (for Slack)
}

/**
 * Stored message format (persistence)
 * Excludes transient runtime-only fields (isStreaming, isPending)
 */
export interface StoredMessage {
  commission?: Message['commission'];
  id: string;
  type: MessageRole;
  content: string;
  timestamp?: number;
  // Tool-specific fields
  toolName?: string;
  toolUseId?: string;
  toolInput?: Record<string, unknown>;
  toolResult?: string;
  toolStatus?: ToolStatus;
  toolDuration?: number;
  durableOperationId?: string;
  durableSeq?: number;
  /** Full provider usage breakdown for assistant messages (Pi SDK). */
  usage?: PiUsage;
  /** Per-session request ordinal for trajectory request-header grouping. */
  requestSeq?: number;
  /** Effective system prompt at this request (trajectory prompt diff). */
  promptSnapshot?: string;
  /** Request-time model context manifest (content-addressed to avoid O(n²) persistence). */
  contextSnapshot?: RequestContextSnapshot;
  /** Wall-clock step metrics (TTFT / decoding) for trajectory timing. */
  assistantMetrics?: AssistantMetrics;
  /** Structured content blocks in model order (trajectory details panel). */
  outputBlocks?: TrajectorySourceBlock[];
  toolIntent?: string;
  toolDisplayName?: string;
  /** Tool display metadata with base64 icon - embedded at storage time for viewer */
  toolDisplayMeta?: ToolDisplayMeta;
  // Parent tool ID for nested tool calls (persisted for session restore)
  parentToolUseId?: string;
  // Background task fields (persisted)
  taskId?: string;
  shellId?: string;
  elapsedSeconds?: number;
  isBackground?: boolean;
  isError?: boolean;
  /** Stored attachments for user messages (persisted to disk) */
  attachments?: StoredAttachment[];
  /** Content badges for inline display (sources, skills) */
  badges?: ContentBadge[];
  /** User selections frozen on send, separate from the authored message body. */
  references?: import('./message-references.ts').MessageReferences;
  /** Persist the original explicit input selection across recovery and handoff. */
  skillSlugs?: string[];
  inputSource?: Message['inputSource'];
  delegationInput?: Message['delegationInput'];
  assistantTaskDispatches?: Message['assistantTaskDispatches'];
  projectScope?: Message['projectScope'];
  delegationRefresh?: Message['delegationRefresh'];
  /** Annotations persisted at message level */
  annotations?: AnnotationV1[];
  // Turn grouping - critical for TurnCard rendering after reload
  isIntermediate?: boolean;
  turnId?: string;
  // Status type (retry progress is not persisted by the session manager)
  statusType?: 'compacting' | 'compaction_complete' | 'retrying';
  /** Structured compaction lifecycle record (trajectory view, persisted). */
  compaction?: {
    reason: 'manual' | 'threshold' | 'overflow';
    aborted?: boolean;
    willRetry?: boolean;
    errorMessage?: string;
  };
  // Info level for info messages (persisted for reload)
  infoLevel?: 'info' | 'warning' | 'error' | 'success';
  // Error display fields
  errorCode?: string;
  errorTitle?: string;
  errorDetails?: string[];
  errorOriginal?: string;
  errorCanRetry?: boolean;
  retryInputId?: string;
  errorActions?: Array<{
    key: string;
    label: string;
    action?: 'retry' | 'settings' | 'reauth' | 'open_url' | 'reconnect_source' | 'recover_images';
    url?: string;
    sourceSlug?: string;
  }>;
  // Plan-specific fields (for role='plan')
  planPath?: string;
  // Auth-request-specific fields (for role='auth-request')
  authRequestId?: string;
  authRequestType?: AuthRequestType;
  authSourceSlug?: string;
  authSourceName?: string;
  authStatus?: AuthStatus;
  authCredentialMode?: CredentialInputMode;
  authHeaderName?: string;
  authHeaderNames?: string[];
  authLabels?: {
    credential?: string;
    username?: string;
    password?: string;
  };
  authDescription?: string;
  authHint?: string;
  authSourceUrl?: string;
  authPasswordRequired?: boolean;
  authError?: string;
  authEmail?: string;
  authWorkspace?: string;
  // Queued: user message that is waiting to be processed (persisted for recovery)
  isQueued?: boolean;
  inputReception?: Message['inputReception'];
  /** Hidden messages are filtered from turn grouping; persisted so reloads keep them hidden (audit L-1). */
  hidden?: boolean;
}

/**
 * Token usage tracking
 */
export interface TokenUsage {
  /** Cumulative input, including cache reads and writes, across all requests. */
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  /** Current context occupancy; independent of cumulative usage. */
  contextTokens: number;
  costUsd: number;
  /** Requests whose price was not supplied. costUsd is only the known subtotal. */
  unknownCostRequests?: number;
  /** Requests with a reported or estimated numeric cost, including a real zero. */
  knownCostRequests?: number;
  estimatedCostRequests?: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
  /** Cumulative provider buckets from the deduplicated request ledger. */
  full?: PiUsage;
}

/**
 * Recovery action for typed errors
 */
export interface RecoveryAction {
  /** Keyboard shortcut (single letter) */
  key: string;
  /** Description of the action */
  label: string;
  /** Slash command to execute (e.g., '/settings') */
  command?: string;
  /** Custom action type for special handling */
  action?: 'retry' | 'settings' | 'reauth' | 'open_url' | 'reconnect_source' | 'recover_images';
  /** URL to open (for open_url action) */
  url?: string;
  /** Source slug (for reconnect_source action) */
  sourceSlug?: string;
}

/**
 * Error codes for typed errors - must match AgentError.code in shared/agent/errors.ts
 */
export type ErrorCode =
  | 'invalid_api_key'
  | 'invalid_credentials'
  | 'response_too_large'
  | 'expired_oauth_token'
  | 'token_expired'
  | 'rate_limited'
  | 'service_error'
  | 'service_unavailable'
  | 'network_error'
  | 'proxy_error'           // Proxy/firewall/captive portal intercepted the request
  | 'mcp_auth_required'
  | 'mcp_unreachable'
  | 'billing_error'
  | 'model_no_tool_support'  // Model doesn't support tool/function calling
  | 'invalid_model'          // Model ID not found
  | 'data_policy_error'      // OpenRouter data policy restriction
  | 'invalid_request'        // API rejected the request (e.g., bad image, invalid content)
  | 'image_too_large'        // Image exceeds API dimension/size limits
  | 'provider_error'         // AI provider experiencing issues (overloaded, unavailable)
  | 'queued_message_replay_failed'  // A message queued during an active turn could not be auto-replayed (#616)
  | 'sdk_cwd_missing'        // SDK subprocess cwd not present on disk (stale cross-machine import)
  | 'unknown_error';

/**
 * Typed error from agent
 */
export interface TypedError {
  /** Error code for programmatic handling */
  code: ErrorCode;
  /** User-friendly title */
  title: string;
  /** Detailed message explaining what went wrong */
  message: string;
  /** Suggested recovery actions */
  actions: RecoveryAction[];
  /** Whether auto-retry is possible */
  canRetry: boolean;
  /** Retry delay in ms (if canRetry is true) */
  retryDelayMs?: number;
  /** Diagnostic check results for debugging */
  details?: string[];
  /** Original error message for debugging */
  originalError?: string;
}

/**
 * Permission request type categories
 */
export type PermissionRequestType = 'bash' | 'file_write' | 'mcp_mutation' | 'api_mutation' | 'admin_approval';

/**
 * What a permission prompt's action does, as judged by the decision model
 * (opt-in, `riskBadges`). Informational badges only: they never change the
 * prompt or its outcome.
 */
export type PermissionRisk = 'deletes' | 'sends' | 'publishes' | 'credentials' | 'system' | 'spends';

/**
 * Permission request from agent (e.g., bash command approval)
 */
export interface PermissionRequest {
  requestId: string;
  toolName: string;
  /** Display-only parameters. Never put binary data or credentials in an approval. */
  imageRequest?: {
    sessionConnectionSlug?: string;
    prompt: string; connectionSlug?: string; model?: string; size?: string;
    aspectRatio?: string; quality?: string; edit: boolean; region: boolean;
  };
  command?: string;  // Optional: bash commands have it, MCP tools may not
  description: string;
  type?: PermissionRequestType;  // Type of permission request
  /** Friendly app/package label for admin approval prompts */
  appName?: string;
  /** Plain-language reason shown in admin approval prompt */
  reason?: string;
  /** Plain-language impact shown in admin approval prompt */
  impact?: string;
  /** Whether native OS auth prompt is expected */
  requiresSystemPrompt?: boolean;
  /** Optional remember window for this exact command */
  rememberForMinutes?: number;
  /** Hash binding for approval integrity checks */
  commandHash?: string;
  /** Approval validity window */
  approvalTtlSeconds?: number;
  /** Informational decision-model risk badges. */
  risks?: PermissionRisk[];
  /** False when the operation has no safe session-scoped approval to remember. */
  canRemember?: boolean;
}

// ---------------------------------------------------------------------------
// Ask-user questions (interactive agent → human question, answered in place)
// ---------------------------------------------------------------------------

/** One selectable answer offered to the user. */
export interface AskUserQuestionOption {
  /** User-facing label; also the value echoed back in `selected`. */
  label: string;
  /** Optional extra context rendered next to the label. */
  description?: string;
}

/**
 * A caller-declared presentation intent: the question IS this kind of
 * decision, so a UI that recognises the tag presents it as such instead of as
 * a generic option list. An intent changes presentation only — the answer
 * encoding is identical either way, so a UI that does not know the tag still
 * renders a correct (generic) flow.
 *
 * DORMANT EXTENSION POINT — no producer ships today.
 *
 * The `plan-review` card is fully built (validator, renderer, tests) and
 * deliberately unreachable: `ask_user` does NOT expose `intent` in its
 * model-facing schema, so the model cannot raise a plan-approval card, and the
 * plan workflow still owns that decision through `SubmitPlan`. The vocabulary
 * lives here so that a host-side producer can adopt it later without a wire
 * change — the natural candidate is a future convergence of the plan-approval
 * presentation, which is explicitly not planned.
 *
 * `SubmitPlan` is intentionally NOT being replaced by this. It persists the plan
 * as a session message, carries a first-class "modify" outcome, and ends the
 * turn at an approval boundary — a workflow transition, where a question is a
 * value exchange. Read docs before assuming the two are interchangeable.
 */
export type AskUserQuestionIntent = {
  /** A plan submitted for review: `detail` carries the plan markdown. */
  kind: 'plan-review';
  /**
   * The option label that approves the plan; every other option declines it.
   * Named rather than positional so no UI infers the verdict from option order.
   */
  approve: string;
};

/** One question in an ask-user request. */
export interface AskUserQuestion {
  /** Stable caller-provided id, echoed in the answer. */
  id: string;
  /** The question to display. */
  question: string;
  /** Optional supporting detail (Markdown) rendered with the question but kept out of option labels. */
  detail?: string;
  /** Optional short heading/group label. */
  header?: string;
  /** Optional choices the UI can render as a menu. Omitted = free-text answer only. */
  options?: AskUserQuestionOption[];
  /** Whether more than one option may be selected. Defaults to single-select. */
  multiSelect?: boolean;
  /** Optional presentation intent for capable UIs. */
  intent?: AskUserQuestionIntent;
}

/**
 * A question request from the agent to the human. The model-facing `ask_user`
 * tool blocks on this until the user answers, skips, or dismisses it, and the
 * answer returns to the model as that tool's result.
 */
export interface AskUserRequest {
  /** Unique id correlating the request with its answer. */
  requestId: string;
  /** Session that asked. */
  sessionId: string;
  /** Tool that raised the request (always 'ask_user' today). */
  toolName: string;
  /** Questions to display. */
  questions: AskUserQuestion[];
}

/** Answer to one question. */
export interface AskUserAnswerItem {
  /** The answered question id. */
  id: string;
  /** Selected option labels. Empty for a skipped question. */
  selected: string[];
  /** Optional free-text "Other" answer. */
  custom?: string;
}

/**
 * The human's answer to an {@link AskUserRequest}.
 *
 * `cancelled` marks a dismissal: the user closed the question without
 * answering. The tool still returns a result (so the turn continues), but the
 * model is told the question was not answered and must not block on it.
 */
export interface AskUserResponse {
  /** Structured answers keyed by question id. */
  answers: AskUserAnswerItem[];
  /** True when the user dismissed the question instead of answering it. */
  cancelled?: boolean;
}

/**
 * One source content block preserved in model order for the trajectory
 * details panel (mirrors the VanDSH TrajectorySourceBlock shape).
 */
export interface TrajectorySourceBlock {
  type: string;
  /** Original provider block index; stable while streaming and after completion. */
  index?: number;
  /** Transient client projection only; completed provider blocks omit this. */
  isStreaming?: boolean;
  content?: string;
  imageSrc?: string;
  imageAlt?: string;
  callId?: string;
  toolName?: string;
}

/**
 * Client-observed assistant request timing and output usage.
 * v2 uses one subprocess monotonic clock from provider dispatch through first
 * nonempty output to the terminal stream event, before persistence/transport.
 * Legacy host-side timestamps remain readable but are not comparable v2 data.
 */
export interface AssistantMetrics {
  /** v2 observes provider dispatch and all output kinds in the subprocess. */
  timingVersion?: 2;
  timingSource?: 'pi_provider_callbacks';
  /** Reason this request cannot supply comparable v2 timings. */
  timingUnavailableReason?: 'start_unobserved' | 'multiple_attempts' | 'no_output' | 'invalid_interval' | 'aborted' | 'failed';
  /** True when request start and first output were both observed. */
  timingRecorded: boolean;
  stepStartTime: number | null;
  /** Kept for compatibility: first visible text, not reasoning/tool output. */
  firstTokenTime: number | null;
  firstOutputTime?: number | null;
  firstTextTime?: number | null;
  completedTime: number | null;
  /** Durations use one monotonic clock; epoch timestamps are for display only. */
  requestDurationMs?: number | null;
  firstOutputLatencyMs?: number | null;
  firstTextLatencyMs?: number | null;
  generationDurationMs?: number | null;
  usageProvided: boolean;
  outputTokens: number | null;
}

/**
 * Full provider usage breakdown mirroring the Pi SDK Usage shape.
 * Carried verbatim on text_complete / complete / usage_update events so the
 * trajectory view can render per-request token buckets and cost splits.
 */
export interface PiUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cacheWrite1h?: number;
  /** Reasoning/thinking tokens; subset of output when the provider reports it. */
  reasoning?: number;
  totalTokens: number;
  cost: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
}

/**
 * Usage data emitted by PiAgent in 'complete' events
 * Input/output/cache/cost are totals for this turn, not the last request.
 */
export interface AgentEventUsage {
  inputTokens: number;
  outputTokens: number;
  contextTokens?: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
  costUsd?: number;
  /** Model's context window size in tokens (from SDK modelUsage) */
  contextWindow?: number;
  /** Full provider usage breakdown when the backend exposes it (Pi SDK). */
  full?: PiUsage;
}

/**
 * Events emitted by PiAgent during chat
 * turnId: Correlation ID from the API's message.id, groups all events in an assistant turn
 */
export type AgentEvent =
  | { type: 'input_received'; id: string; disposition: 'started' | 'queued' | 'handled' | 'rejected' | 'unknown'; reason?: string }
  | { type: 'context_handoff'; phase: 'generating' | 'ready' | 'failed'; document?: string; error?: string }
  // Failed assistant output is discarded before a retry can produce more text.
  | { type: 'text_discard'; turnId: string }
  | { type: 'retry'; phase: 'backoff'; message: string }
  | { type: 'retry'; phase: 'active' | 'end' }
  | { type: 'status'; message: string }
  | { type: 'info'; message: string }
  | { type: 'text_delta'; text: string; turnId?: string; parentToolUseId?: string; timestamp?: number }
  | { type: 'thinking_delta'; text: string; turnId: string; blockIndex: number; complete?: boolean }
  | { type: 'text_complete'; text: string; isIntermediate?: boolean; turnId?: string; parentToolUseId?: string; sdkMessageId?: string; timestamp?: number; usage?: PiUsage; requestSeq?: number; promptSnapshot?: string; contextSnapshot?: RequestContextSnapshot; assistantMetrics?: AssistantMetrics; outputBlocks?: TrajectorySourceBlock[]; durableOperationId?: string; durableSeq?: number }
  | { type: 'pi_turn_anchor'; sdkMessageId: string; sdkTurnAnchor: string }
  | { type: 'tool_start'; toolName: string; toolUseId: string; input: Record<string, unknown>; intent?: string; displayName?: string; turnId?: string; parentToolUseId?: string; toolDisplayMeta?: ToolDisplayMeta; timestamp?: number; durableOperationId?: string; durableSeq?: number }
  | { type: 'tool_result'; toolUseId: string; toolName?: string; result: string; isError: boolean; input?: Record<string, unknown>; turnId?: string; parentToolUseId?: string; timestamp?: number; durationMs?: number; durableOperationId?: string; durableSeq?: number }
  | { type: 'compaction_start'; reason: 'manual' | 'threshold' | 'overflow' }
  | { type: 'compaction_end'; reason: 'manual' | 'threshold' | 'overflow'; aborted: boolean; willRetry: boolean; errorMessage?: string }
  | {
      type: 'permission_request';
      requestId: string;
      toolName: string;
      command?: string;
      description: string;
      permissionType?: PermissionRequestType;
      appName?: string;
      reason?: string;
      impact?: string;
      requiresSystemPrompt?: boolean;
      rememberForMinutes?: number;
      commandHash?: string;
      approvalTtlSeconds?: number;
  /** Informational decision-model risk badges. */
  risks?: PermissionRisk[];
      canRemember?: boolean;
    }
  | { type: 'ask_user_request'; requestId: string; questions: AskUserQuestion[] }
  | { type: 'error'; message: string }
  | { type: 'typed_error'; error: TypedError }
  | { type: 'complete'; usage?: AgentEventUsage; fullUsage?: PiUsage }
  | { type: 'working_directory_changed'; workingDirectory: string }
  | { type: 'task_backgrounded'; toolUseId: string; taskId: string; intent?: string; turnId?: string; kind?: 'workflow'; workflowId?: string }
  | { type: 'shell_backgrounded'; toolUseId: string; shellId: string; intent?: string; command?: string; turnId?: string }
  | { type: 'task_progress'; toolUseId: string; elapsedSeconds: number; turnId?: string }
  | { type: 'task_completed'; taskId: string; status: 'completed' | 'failed' | 'stopped'; outputFile?: string; summary?: string; turnId?: string }
  | { type: 'workflow_agent_completed'; workflowId: string; agentId: string; turnId?: string }
  | { type: 'shell_killed'; shellId: string; turnId?: string }
  | { type: 'source_activated'; sourceSlug: string; originalMessage: string }
  // Backend context update: inputTokens is the legacy name for current occupancy, not cumulative input.
  | { type: 'usage_update'; usage: { inputTokens: number; contextWindow?: number }; full?: PiUsage }
  // Authoritative occupancy snapshot; the backend's own count, never derived from billing usage.
  | { type: 'context_usage'; contextUsage: ContextUsageSnapshot }
  | { type: 'steer_undelivered'; message: string };

/**
 * Generate a unique message ID
 */
export function generateMessageId(): string {
  // Audit L-2: crypto random (was Math.random — collision-prone under burst).
  const cryptoObj: { randomUUID?: () => string } | undefined = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const rand =
    cryptoObj?.randomUUID
      ? cryptoObj.randomUUID().replaceAll('-', '').slice(0, 12)
      : Math.random().toString(36).slice(2, 8);
  return `msg-${Date.now()}-${rand}`;
}
