/**
 * Automation System Type Definitions
 *
 * All types, interfaces, and type exports for the automations system.
 */

import type { AutomationRunTrigger } from '@phaneris/core/types';
import type { PermissionMode } from '../agent/mode-types.ts';
import type { ThinkingLevel } from '../agent/thinking-levels.ts';

// ============================================================================
// Event Types
// ============================================================================

/** App events - handled by Craft */
export type AppEvent =
  | 'LabelAdd'
  | 'LabelRemove'
  | 'LabelConfigChange'
  | 'PermissionModeChange'
  | 'FlagChange'
  | 'SessionStatusChange'
  | 'SchedulerTick';

/** Agent lifecycle and tool events emitted by the Craft backend. */
export type AgentEvent =
  | 'PreToolUse'
  | 'PostToolUse'
  | 'PostToolUseFailure'
  | 'Notification'
  | 'UserPromptSubmit'
  | 'SessionStart'
  | 'SessionEnd'
  | 'Stop'
  | 'SubagentStart'
  | 'SubagentStop'
  | 'PreCompact'
  | 'PermissionRequest'
  | 'Setup';

export type AutomationEvent = AppEvent | AgentEvent;

export const APP_EVENTS: AppEvent[] = [
  'LabelAdd', 'LabelRemove', 'LabelConfigChange',
  'PermissionModeChange', 'FlagChange', 'SessionStatusChange', 'SchedulerTick'
];

export const AGENT_EVENTS: AgentEvent[] = [
  'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'Notification',
  'UserPromptSubmit', 'SessionStart', 'SessionEnd', 'Stop',
  'SubagentStart', 'SubagentStop', 'PreCompact', 'PermissionRequest', 'Setup'
];

// ============================================================================
// Action Definitions
// ============================================================================

/** A prompt action - sends a prompt to Phaneris */
export interface PromptAction {
  type: 'prompt';
  prompt: string;
  /** LLM connection slug for the created session (falls back to default if not found) */
  llmConnection?: string;
  /** Model ID for the created session (falls back to provider default if invalid) */
  model?: string;
  /**
   * Thinking level for the created session.
   * When omitted, falls back to the workspace default (then DEFAULT_THINKING_LEVEL).
   */
  thinkingLevel?: ThinkingLevel;
}

/** HTTP method for webhook actions */
export type WebhookHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Body format for webhook actions */
export type WebhookBodyFormat = 'json' | 'form' | 'raw';

/** Authentication shorthand for webhook actions */
export type WebhookAuth =
  | { type: 'basic'; username: string; password: string }
  | { type: 'bearer'; token: string };

/** A webhook action - sends an HTTP request to an endpoint */
export interface WebhookAction {
  type: 'webhook';
  /** The URL to send the webhook to (http or https) */
  url: string;
  /** HTTP method (default: POST) */
  method?: WebhookHttpMethod;
  /** Opt a write into automatic retry. Idempotent receivers must honor Idempotency-Key. */
  retryPolicy?: 'never' | 'idempotent' | 'allow-duplicates';
  /** HTTP headers as key-value pairs */
  headers?: Record<string, string>;
  /** Body format: 'json' sends Content-Type application/json, 'form' URL-encodes, 'raw' sends as-is */
  bodyFormat?: WebhookBodyFormat;
  /** Request body — JSON object when bodyFormat is 'json' or 'form', string when 'raw' */
  body?: unknown;
  /** Capture response body in result (truncated to 4KB). Default: false */
  captureResponse?: boolean;
  /** Authentication shorthand (applied before custom headers) */
  auth?: WebhookAuth;
}

/** Runtime a script action executes under (resolved via resolveScriptRuntime) */
export type ScriptActionRuntime = 'bun' | 'node' | 'python3';

/**
 * A script action — spawns a workspace-local script via argv (never a shell).
 *
 * Security model (locked design):
 * - The script path is workspace-relative and must stay within the workspace
 *   (symlink-aware check at execution time).
 * - argv spawn through resolveScriptRuntime — no shell interpretation.
 * - The child env contains ONLY PHANERIS_* variables (event context + workspace
 *   paths + pass-through of the user's PHANERIS_* exports), never full process.env.
 * - Runs of the same matcher never overlap (per-matcher concurrency lock).
 */
export interface ScriptAction {
  type: 'script';
  /** Script path relative to the workspace root */
  script: string;
  /** Extra argv appended after the script path */
  args?: string[];
  /** Script runtime (default: 'bun') */
  runtime?: ScriptActionRuntime;
  /** Per-run timeout in ms (default 60_000, clamped to [1_000, 900_000]) */
  timeoutMs?: number;
  /**
   * Page slug this script refreshes. When set, the executor injects
   * PHANERIS_PAGE_* env vars and records the outcome on the page's page.json
   * (the completion marker the config watcher turns into `pages:changed`).
   */
  page?: string;
}

export interface MessageAction {
  type: 'message';
  bindingId: string;
  platform: 'wecom';
  accountId: string;
  channelId: string;
  text?: string;
  file?: { artifactId: string; revision: string; filename: string };
}

export type AutomationAction = PromptAction | WebhookAction | ScriptAction | MessageAction;
export type MissedSchedule = { mode: 'skip' } | { mode: 'catch_up' | 'ask'; windowMinutes: number };
export interface OccurrenceActionReceipt {
  type: string;
  success?: boolean;
  sessionId?: string;
  error?: string;
  skipped?: string;
  outcome?: string;
  deliveryId?: string;
  platformReceipt?: string;
  statusCode?: number;
}
export type AutomationDelivery = (workspaceId: string, action: MessageAction, effectId: string, reconcile: boolean, attachment?: Buffer) => Promise<OccurrenceActionReceipt>;
export type ScheduledEffect = (rule: AutomationMatcher, due: number, index: number, effectId: string, reconcile: boolean, trigger?: 'scheduled' | 'manual') => Promise<OccurrenceActionReceipt>;
export interface ScheduleOccurrences {
  synchronize(rules: AutomationMatcher[], now: number): void;
  tick(rules: AutomationMatcher[], now: number, execute: ScheduledEffect): Promise<void>;
  run(rule: AutomationMatcher, due: number, execute: ScheduledEffect, now: number): Promise<OccurrenceActionReceipt[]>;
  runAdditional(rule: AutomationMatcher, inputKey: string, execute: ScheduledEffect, now: number): Promise<OccurrenceActionReceipt[]>;
  permitsRetry(effectId: string): boolean;
  inspect(ruleId: string): unknown;
  drain(): Promise<void>;
  close(): void;
}

// ============================================================================
// Condition Types
// ============================================================================

/** Time-of-day and day-of-week condition */
export interface TimeCondition {
  condition: 'time';
  /** Start time in 24h HH:MM format */
  after?: string;
  /** End time in 24h HH:MM format */
  before?: string;
  /** Days of week (3-letter lowercase: mon, tue, wed, thu, fri, sat, sun) */
  weekday?: string[];
  /** IANA timezone (falls back to matcher timezone, then system local) */
  timezone?: string;
}

/** State/field check condition with HA-style from/to for transitions */
export interface StateCondition {
  condition: 'state';
  /** Field name to check (e.g. 'permissionMode', 'sessionStatus', 'labels', 'isFlagged') */
  field: string;
  /** Exact value match */
  value?: unknown;
  /** Transition: previous value (mapped via TRANSITION_FIELDS) */
  from?: unknown;
  /** Transition: new value (mapped via TRANSITION_FIELDS) */
  to?: unknown;
  /** Array membership check */
  contains?: string;
  /** Negation: matches anything except this value */
  not_value?: unknown;
}

/** Logical composition condition (and/or/not) */
export interface LogicalCondition {
  condition: 'and' | 'or' | 'not';
  conditions: AutomationCondition[];
}

/** Union of all condition types */
export type AutomationCondition = TimeCondition | StateCondition | LogicalCondition;

/**
 * Yes/no question the decision model answers before a prompt action starts a
 * session (Settings > AI > Decision model, toggle `automationConditions`). The
 * run is skipped when the "yes" probability is below `threshold` (default 0.5).
 * Inert when the decision model is off or unavailable: the automation runs as
 * it would without the condition.
 */
export interface SemanticCondition {
  question: string;
  threshold?: number;
}

// ============================================================================
// Matcher Definition
// ============================================================================

export interface AutomationMatcher {
  /** Short 6-character hex ID for stable identification across config changes. */
  id?: string;
  /** Optional display name. If omitted, derived from the first action. */
  name?: string;
  /** Regex pattern for matching event data (not used for SchedulerTick) */
  matcher?: string;
  /** Cron expression for SchedulerTick events (5-field format) */
  cron?: string;
  missedRuns?: MissedSchedule;
  /** IANA timezone for cron evaluation (e.g., "Europe/Budapest", "America/New_York") */
  timezone?: string;
  /** Permission mode for sessions created by prompt actions. */
  permissionMode?: PermissionMode;
  /** Labels to apply to sessions created by prompt actions */
  labels?: string[];
  /** Whether this automation matcher is enabled. Defaults to true. Set to false to disable without removing. */
  enabled?: boolean;
  /** Optional conditions that must all pass (AND) after matcher matches, before actions fire */
  conditions?: AutomationCondition[];
  /** Optional decision-model condition checked before prompt actions start a session */
  semanticCondition?: SemanticCondition;
  /**
   * Optional Telegram forum-topic name. When set, sessions spawned by this
   * matcher are bound to a forum topic of this name in the workspace's paired
   * supergroup. The topic is created on first use and reused thereafter.
   * Multiple matchers using the same value share one topic.
   *
   * Silently ignored when:
   *   - No supergroup is paired in Settings → Messaging → Telegram
   *   - The Telegram bot is not connected
   *   - The bot lacks "Manage Topics" permission in the supergroup
   */
  telegramTopic?: string;
  actions: AutomationAction[];
}

export interface AutomationsConfig {
  automations: Partial<Record<AutomationEvent, AutomationMatcher[]>>;
}

// ============================================================================
// Action Results
// ============================================================================

/** References parsed from a prompt (@name for sources and skills) */
export interface PromptReferences {
  /**
   * All @name references found in the prompt.
   * These could be sources (@linear, @github) or skills (@commit, @review-pr).
   * The caller should resolve which are sources vs skills based on available configurations.
   */
  mentions: string[];
}

/** Result of a prompt action - returns the prompt to be executed by caller */
export interface PromptActionResult {
  type: 'prompt';
  prompt: string;
  /** The expanded prompt with environment variables substituted */
  expandedPrompt: string;
  /** References to sources and skills found in the prompt */
  references: PromptReferences;
}

/** Result of a webhook action */
export interface WebhookActionResult {
  deliveryId?: string;
  outcome?: 'unknown' | 'retry_pending';
  type: 'webhook';
  /** The URL that was called */
  url: string;
  /** HTTP status code from the response */
  statusCode: number;
  /** Whether the request was successful (2xx status) */
  success: boolean;
  /** Error message if the request failed */
  error?: string;
  /** Number of attempts made (1 = no retry, 2+ = retried) */
  attempts?: number;
  /** Total duration including retries, in ms */
  durationMs?: number;
  /** Captured response body (only when captureResponse is true, truncated to 4KB) */
  responseBody?: string;
}

/** Result of a script action */
export interface ScriptActionResult {
  type: 'script';
  /** Workspace-relative script path as configured */
  script: string;
  /** Whether the run completed with exit code 0 */
  success: boolean;
  /** Exit code, or null when the process was killed (timeout) or never spawned */
  exitCode: number | null;
  /** True when the run was rejected before spawning (path/runtime violation) */
  blocked?: boolean;
  /** True when the run was skipped because the matcher was still running */
  skipped?: boolean;
  /** True when the process was killed after exceeding its timeout */
  timedOut?: boolean;
  /** Captured stdout (capped) */
  stdout: string;
  /** Captured stderr, or the block/spawn error (capped) */
  stderr: string;
  durationMs: number;
  /** Page slug when this run refreshed a page */
  page?: string;
}

export type ActionExecutionResult = PromptActionResult | WebhookActionResult | ScriptActionResult;

/** A pending prompt with its metadata */
export interface PendingPrompt {
  trigger?: AutomationRunTrigger;
  /** Origin event for deterministic automation loop guards, independent of decisions. */
  event?: string;
  eventPayload?: Record<string, unknown>;
  /** The session ID this prompt should be sent to */
  sessionId: string | undefined;
  /** The automation matcher ID this prompt originated from */
  matcherId?: string;
  /** Human-readable automation name (from matcher.name or derived fallback) */
  automationName?: string;
  /** Derived list titles may contain the prompt itself. */
  nameIsDerived?: boolean;
  /** The expanded prompt text */
  prompt: string;
  /**
   * All @mentions found in the prompt (sources and skills).
   * The caller should resolve which are sources vs skills based on available configurations.
   */
  mentions: string[];
  /** Labels to apply to the created session */
  labels?: string[];
  /** Permission mode for the created session (from matcher config) */
  permissionMode?: PermissionMode;
  /** LLM connection slug for the created session (falls back to default if not found) */
  llmConnection?: string;
  /** Model ID for the created session (falls back to provider default if invalid) */
  model?: string;
  /** Thinking level for the created session (falls back to workspace default when omitted) */
  thinkingLevel?: ThinkingLevel;
  /** Forum-topic name to bind the new session to (Telegram supergroup, when paired). */
  telegramTopic?: string;
  /** Decision-model condition from the matcher, with the event it is judged against. */
  semanticCondition?: SemanticCondition;
  /** Event that fired the matcher (for `semanticCondition`). */
  /** Event payload (for `semanticCondition`). */
}

export interface AutomationResult {
  event: string;
  matched: number;
  results: ActionExecutionResult[];
  /** Prompts that should be executed by Phaneris (with metadata) */
  pendingPrompts: PendingPrompt[];
}

// ============================================================================
// Validation Types
// ============================================================================

/** Internal validation result that includes the parsed config */
export type AutomationsValidationResult = {
  valid: boolean;
  errors: string[];
  config: AutomationsConfig | null;
};

// ============================================================================
// Agent Event Types
// ============================================================================

/**
 * Backend-neutral input carried by agent lifecycle/tool automation events.
 */
export interface AgentAutomationInput {
  hook_event_name: string;
  // Tool events
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_response?: string;
  tool_use_id?: string;
  // Session events
  source?: string;  // startup, resume, clear, compact
  model?: string;
  // Subagent events
  agent_id?: string;
  agent_type?: string;
  // User prompt events
  prompt?: string;
  // Notification events
  message?: string;
  title?: string;
  // Error events
  error?: string;
}

// ============================================================================
// Session Metadata
// ============================================================================

/**
 * Lightweight session metadata for diffing.
 * Only includes fields that trigger automations.
 */
export interface SessionMetadataSnapshot {
  permissionMode?: string;
  labels?: string[];
  isFlagged?: boolean;
  sessionStatus?: string;
  /** Session name (user-defined or auto-generated) */
  sessionName?: string;
}


export interface AutomationRule extends Omit<AutomationMatcher, 'id' | 'name' | 'enabled'> {
  id: string
  event: AutomationEvent
  name: string
  configuredName?: string
  enabled: boolean
}

export interface AutomationRuleSnapshot {
  rules: AutomationRule[]
  diagnostics: string[]
  schedulerTimezone: string
}

export type AutomationRuleChange =
  | { type: 'setEnabled'; ids: string[]; enabled: boolean }
  | { type: 'delete'; ids: string[] }
  | { type: 'duplicate'; id: string }

export function automationObject(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}
