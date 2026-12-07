/**
 * Session Tools Core - Types
 *
 * Shared type definitions for session-scoped tools used by both
 * Claude (in-process) and Codex (subprocess) implementations.
 */

// ============================================================
// Credential Input Modes
// ============================================================

/**
 * Credential input modes for different authentication types
 */
export type CredentialInputMode = 'bearer' | 'basic' | 'header' | 'query' | 'multi-header';

// ============================================================
// Service Types (simplified for portability)
// ============================================================

/**
 * Google service types for OAuth
 */
export type GoogleService = 'gmail' | 'calendar' | 'drive' | 'docs' | 'sheets' | 'youtube' | 'searchconsole';

/**
 * Slack service types for OAuth
 */
export type SlackService = 'messaging' | 'channels' | 'users' | 'files' | 'full';

/**
 * Microsoft service types for OAuth
 * Note: 'microsoft-calendar' is used to distinguish from Google calendar
 */
export type MicrosoftService = 'outlook' | 'microsoft-calendar' | 'onedrive' | 'teams' | 'sharepoint';

// ============================================================
// Auth Request Types
// ============================================================

/**
 * Auth request type discriminator
 */
export type AuthRequestType =
  | 'credential'
  | 'oauth'
  | 'oauth-google'
  | 'oauth-slack'
  | 'oauth-microsoft';

/**
 * Base auth request fields shared by all auth types
 */
export interface BaseAuthRequest {
  requestId: string;
  sessionId: string;
  sourceSlug: string;
  sourceName: string;
}

/**
 * Credential auth request - prompts for API key, bearer token, etc.
 */
export interface CredentialAuthRequest extends BaseAuthRequest {
  type: 'credential';
  mode: CredentialInputMode;
  labels?: {
    credential?: string;
    username?: string;
    password?: string;
  };
  description?: string;
  hint?: string;
  headerName?: string;
  /** Header names for multi-header auth (e.g., ["DD-API-KEY", "DD-APPLICATION-KEY"]) */
  headerNames?: string[];
  /** Source URL/domain for password manager credential matching (1Password, etc.) */
  sourceUrl?: string;
  /** For basic auth: whether password is required. Default true for backward compatibility. */
  passwordRequired?: boolean;
}

/**
 * MCP OAuth auth request - standard OAuth 2.0 + PKCE
 */
export interface McpOAuthAuthRequest extends BaseAuthRequest {
  type: 'oauth';
}

/**
 * Google OAuth auth request - Google-specific OAuth
 */
export interface GoogleOAuthAuthRequest extends BaseAuthRequest {
  type: 'oauth-google';
  service?: GoogleService;
}

/**
 * Slack OAuth auth request - Slack-specific OAuth
 */
export interface SlackOAuthAuthRequest extends BaseAuthRequest {
  type: 'oauth-slack';
  service?: SlackService;
}

/**
 * Microsoft OAuth auth request - Microsoft-specific OAuth
 */
export interface MicrosoftOAuthAuthRequest extends BaseAuthRequest {
  type: 'oauth-microsoft';
  service?: MicrosoftService;
}

/**
 * Union of all auth request types
 */
export type AuthRequest =
  | CredentialAuthRequest
  | McpOAuthAuthRequest
  | GoogleOAuthAuthRequest
  | SlackOAuthAuthRequest
  | MicrosoftOAuthAuthRequest;

/**
 * Auth result - sent back to agent after auth completes
 */
export interface AuthResult {
  requestId: string;
  sourceSlug: string;
  success: boolean;
  cancelled?: boolean;
  error?: string;
  // Additional info for successful auth
  email?: string;      // For Google/Microsoft OAuth
  workspace?: string;  // For Slack OAuth
}

// ============================================================
// Ask User (interactive question answered in place)
// ============================================================

/**
 * Mirrors `@phaneris/core`'s ask-user vocabulary, duplicated here on purpose so
 * this package stays dependency-free (same rule as `CreateTaskInput`). The
 * backend maps the real core types onto these at the boundary.
 */

/** One selectable answer offered to the user. */
export interface AskUserOption {
  /** User-facing label; also the value echoed back in `selected`. */
  label: string;
  /** Optional extra context rendered next to the label. */
  description?: string;
}

/**
 * Presentation intent for capable UIs; changes layout only, never the answer
 * encoding.
 *
 * DORMANT EXTENSION POINT — no producer ships today, and it is deliberately
 * absent from `AskUserSchema` so the model cannot raise a plan-approval card
 * outside `SubmitPlan`. See the matching note on
 * `AskUserQuestionIntent` in `@phaneris/core` for why `SubmitPlan` is not
 * being replaced by this card.
 */
export interface AskUserIntent {
  /** A plan submitted for review: `detail` carries the plan markdown. */
  kind: 'plan-review';
  /** The option label that approves the plan; every other option declines it. */
  approve: string;
}

/** One question in an ask_user request. */
export interface AskUserQuestion {
  /** Stable caller-provided id, echoed in the answer. */
  id: string;
  /** The question to display. */
  question: string;
  /** Optional supporting detail (Markdown) rendered with the question. */
  detail?: string;
  /** Optional short heading/group label. */
  header?: string;
  /** Optional choices. Omitted = free-text answer only. */
  options?: AskUserOption[];
  /** Whether more than one option may be selected. Defaults to single-select. */
  multiSelect?: boolean;
  /** Optional presentation intent for capable UIs. */
  intent?: AskUserIntent;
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

/** The human's answer to an ask_user request. */
export interface AskUserResponse {
  /** Structured answers keyed by question id. */
  answers: AskUserAnswerItem[];
  /** True when the user dismissed the question instead of answering it. */
  cancelled?: boolean;
  /** Internal Host settlement for a delegated turn whose newer Task input is queued. */
  supersededByTaskRevision?: boolean;
}

// ============================================================
// Developer Feedback
// ============================================================

/**
 * Freeform feedback from the agent to the development team.
 * Persisted as individual JSON files for later review/batch-send.
 */
export interface DeveloperFeedback {
  id: string;
  timestamp: string;
  sessionId: string;
  message: string;
}

// ============================================================
// Callback Message (IPC)
// ============================================================

/**
 * Callback message for IPC with main process.
 * Used by Codex subprocess to communicate via stderr.
 */
export interface CallbackMessage {
  __callback__: string;
  [key: string]: unknown;
}

// ============================================================
// Tool Result Types
// ============================================================

/**
 * Text content block for tool responses
 */
export interface TextContent {
  type: 'text';
  text: string;
}

/**
 * Standard tool result type compatible with both SDK and MCP patterns
 */
export interface ToolResult {
  /** Host-confirmed lifecycle outcome; absence means normal continuation. */
  continuation?: 'continue' | 'await_user' | 'complete_assignment';
  content: TextContent[];
  /**
   * Optional structured payload for MCP clients.
   * Keep this as an object (not null) for compatibility with strict tool_result parsers.
   */
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

// ============================================================
// Validation Result Types
// ============================================================

/**
 * Individual validation issue
 */
export interface ValidationIssue {
  path: string;
  message: string;
  suggestion?: string;
}

/**
 * Result of validation operations
 */
export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

// ============================================================
// Source Config Types (simplified for core package)
// ============================================================

/**
 * Source type discriminator
 */
export type SourceType = 'mcp' | 'api' | 'local';

/**
 * MCP transport type
 */
export type McpTransport = 'http' | 'sse' | 'stdio';

/**
 * MCP auth type
 */
export type McpAuthType = 'oauth' | 'bearer' | 'none';

/**
 * API auth type
 */
export type ApiAuthType = 'bearer' | 'header' | 'query' | 'basic' | 'oauth' | 'none';

/**
 * MCP source configuration block
 */
export interface McpSourceConfig {
  cwd?: string;
  protocol?: 'auto' | '2026-07-28';
  transport?: McpTransport;
  url?: string;
  authType?: McpAuthType;
  clientId?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  headers?: Record<string, string>;
  /** Header names for credential-store auth (e.g., ["X-API-Key"]) */
  headerNames?: string[];
}

/**
 * API source configuration block
 */
export interface ApiSourceConfig {
  baseUrl: string;
  authType: ApiAuthType;
  headerName?: string;
  /** Header names for multi-header auth (e.g., ["DD-API-KEY", "DD-APPLICATION-KEY"]) */
  headerNames?: string[];
  queryParam?: string;
  authScheme?: string;
  testEndpoint?: {
    method: 'GET' | 'POST';
    path: string;
    body?: Record<string, unknown>;
    headers?: Record<string, string>;
  };
  // Google OAuth
  googleService?: GoogleService;
  googleScopes?: string[];
  googleOAuthClientId?: string;
  googleOAuthClientSecret?: string;
  // Slack OAuth
  slackService?: SlackService;
  // Microsoft OAuth
  microsoftService?: MicrosoftService;
  microsoftScopes?: string[];
  // Generic OAuth config (when authType is 'oauth' and provider is not google/slack/microsoft)
  oauth?: {
    authorizationUrl: string;
    tokenUrl: string;
    clientId: string;
    clientSecret?: string;
    scopes?: string[];
    audience?: string;
    extraParams?: Record<string, string>;
  };
}

/**
 * Local source configuration block
 */
export interface LocalSourceConfig {
  path: string;
  format?: string;
}

/**
 * Connection status for sources
 */
export type ConnectionStatus = 'connected' | 'disconnected' | 'error' | 'unknown' | 'needs_auth';

/**
 * Full source configuration (simplified version for core package)
 */
export interface SourceConfig {
  id: string;
  name: string;
  slug: string;
  enabled: boolean;
  provider: string;
  type: SourceType;
  mcp?: McpSourceConfig;
  api?: ApiSourceConfig;
  local?: LocalSourceConfig;
  isAuthenticated?: boolean;
  lastTestedAt?: number; // millisecond timestamp
  createdAt?: number;
  updatedAt?: number;
  // Display fields
  tagline?: string;
  icon?: string; // URL, emoji, or omitted for local file
  // Connection tracking
  connectionStatus?: ConnectionStatus;
  connectionError?: string;
  /**
   * Workspace-relative plugin root this source was materialized from, e.g.
   * `plugins/my-plugin`. Absent for hand-configured sources. Carried so the
   * host can expand `${PLUGIN_ROOT}` in a stdio command before testing it.
   */
  pluginRoot?: string;
}
