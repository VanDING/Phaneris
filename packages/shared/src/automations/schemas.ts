/**
 * Automations Schema Definitions
 *
 * Zod schemas for validating automations.json configuration.
 * Extracted from index.ts for better separation of concerns.
 */

import { z } from 'zod';
import type { ValidationIssue } from '../config/validators.ts';
import { APP_EVENTS, AGENT_EVENTS } from './types.ts';
import { THINKING_LEVEL_IDS } from '../agent/thinking-levels.ts';

// ============================================================================
// Zod Schemas
// ============================================================================

const ThinkingLevelInputSchema = z.enum(THINKING_LEVEL_IDS).optional();

export const PromptActionSchema = z.object({
  type: z.literal('prompt'),
  prompt: z.string().min(1, 'Prompt cannot be empty'),
  llmConnection: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  thinkingLevel: ThinkingLevelInputSchema,
});

export const WebhookActionSchema = z.object({
  type: z.literal('webhook'),
  url: z.string().min(1, 'URL cannot be empty').refine(
    (url) => {
      // Allow env var templates — validated at runtime after expansion
      if (url.includes('$')) return true;
      // Literal URLs must be valid http/https
      try {
        const parsed = new URL(url);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    'URL must be a valid http/https URL or contain $VAR templates'
  ),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional(),
  retryPolicy: z.enum(['never', 'idempotent', 'allow-duplicates']).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  bodyFormat: z.enum(['json', 'form', 'raw']).optional(),
  body: z.unknown().optional(),
  captureResponse: z.boolean().optional(),
  auth: z.union([
    z.object({
      type: z.literal('basic'),
      username: z.string().min(1),
      password: z.string(),
    }),
    z.object({
      type: z.literal('bearer'),
      token: z.string().min(1),
    }),
  ]).optional(),
});

export const ScriptActionSchema = z.object({
  type: z.literal('script'),
  script: z.string().min(1, 'Script path cannot be empty').superRefine((script, ctx) => {
    // Workspace-relative only; the executor re-validates with symlink resolution.
    if (script.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(script)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Script path must be relative to the workspace root' });
    }
    if (script.split(/[\\/]/).includes('..')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Script path must not contain ".." segments' });
    }
  }),
  args: z.array(z.string()).optional(),
  runtime: z.enum(['bun', 'node', 'python3']).optional(),
  timeoutMs: z.number().int().positive().optional(),
  page: z.string().min(1).optional(),
});

/**
 * Strict action union — unknown action types are validation errors.
 * (Replaced the legacy `.passthrough()` escape hatch: silently-ignored actions
 * hid typos and let unvalidated config reach handlers.)
 */
export const MissedScheduleSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('skip') }).strict(),
  z.object({ mode: z.enum(['catch_up','ask']), windowMinutes: z.number().int().min(1).max(10080) }).strict(),
]);

export const MessageActionSchema = z.object({ type: z.literal('message'), platform: z.literal('wecom'),
  bindingId: z.string().min(1), accountId: z.string().min(1), channelId: z.string().min(1),
  text: z.string().trim().min(1).max(12000).optional(),
  file: z.object({ artifactId: z.string().min(1), revision: z.string().regex(/^[0-9a-f]{64}$/), filename: z.string().min(1).max(200).refine(name => name !== '.' && name !== '..' && !Array.from(name).some(c => c.charCodeAt(0) < 32),'Invalid delivery filename').regex(/^[^/\\\\\r\n]+$/) }).strict().optional(),
}).strict().refine(action => Boolean(action.text) !== Boolean(action.file), 'Choose one text or one pinned file per delivery');

export const ActionDefinitionSchema = z.discriminatedUnion('type', [
  PromptActionSchema.strict(),
  WebhookActionSchema.strict(),
  ScriptActionSchema.strict(),
  MessageActionSchema,
]);

// ============================================================================
// Condition Schemas
// ============================================================================

const VALID_WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

export const TimeConditionSchema = z.object({
  condition: z.literal('time'),
  after: z.string().regex(/^\d{2}:\d{2}$/, 'Must be HH:MM format').optional(),
  before: z.string().regex(/^\d{2}:\d{2}$/, 'Must be HH:MM format').optional(),
  weekday: z.array(z.enum(VALID_WEEKDAYS)).optional(),
  timezone: z.string().optional(),
}).strict();

export const StateConditionSchema = z.object({
  condition: z.literal('state'),
  field: z.string().min(1, 'Field name cannot be empty'),
  value: z.unknown().optional(),
  from: z.unknown().optional(),
  to: z.unknown().optional(),
  contains: z.string().optional(),
  not_value: z.unknown().optional(),
}).strict().superRefine((data, ctx) => {
  const hasValue = data.value !== undefined;
  const hasFromOrTo = data.from !== undefined || data.to !== undefined;
  const hasContains = data.contains !== undefined;
  const hasNotValue = data.not_value !== undefined;

  const operatorCount =
    (hasValue ? 1 : 0) +
    (hasFromOrTo ? 1 : 0) +
    (hasContains ? 1 : 0) +
    (hasNotValue ? 1 : 0);

  if (operatorCount === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'State condition must have at least one operator (value, from/to, contains, or not_value)',
      path: ['field'],
    });
    return;
  }

  if (operatorCount > 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'State condition must use exactly one operator group (value, from/to, contains, or not_value)',
      path: ['field'],
    });
  }
});

export const AutomationConditionSchema: z.ZodType = z.lazy(() =>
  z.discriminatedUnion('condition', [
    TimeConditionSchema,
    StateConditionSchema,
    z.object({
      condition: z.enum(['and', 'or', 'not']),
      conditions: z.array(AutomationConditionSchema).min(1, 'Logical condition must have at least one sub-condition'),
    }).strict(),
  ])
);

// ============================================================================
// Matcher Schema
// ============================================================================

export const AutomationMatcherSchema = z.object({
  id: z.string().min(1).refine(id => id.trim() === id, 'Invalid rule ID'),
  name: z.string().optional(),
  matcher: z.string().optional(),
  cron: z.string().optional(),
  timezone: z.string().optional(),
  missedRuns: MissedScheduleSchema.optional(),
  permissionMode: z.enum(['safe', 'ask', 'allow-all']).optional(),
  labels: z.array(z.string()).optional(),
  enabled: z.boolean().optional(),
  conditions: z.array(AutomationConditionSchema).optional(),
  // Telegram forum-topic name (1–128 chars). Silently ignored at runtime when
  // no supergroup is paired or the Telegram adapter is not connected.
  telegramTopic: z.string().min(1).max(128).optional(),
  actions: z.array(ActionDefinitionSchema).min(1, 'At least one action required'),
}).strict();

export const VALID_EVENTS: readonly string[] = [...APP_EVENTS, ...AGENT_EVENTS];

export const AutomationsConfigSchema = z.object({
  version: z.number().optional(),
  automations: z.record(z.string(), z.array(AutomationMatcherSchema)).optional(),
}).strict().superRefine((data, ctx) => {
  const ids = new Set<string>();
  for (const [event, rules] of Object.entries(data.automations ?? {})) {
    if (!VALID_EVENTS.includes(event)) ctx.addIssue({ code: 'custom', path: ['automations', event], message: 'Unknown event' });
    rules.forEach(({ id }, index) => {
      if (ids.has(id)) ctx.addIssue({ code: 'custom', path: ['automations', event, index, 'id'], message: 'Duplicate rule ID ' + id });
      ids.add(id);
    });
  }
}).transform(data => ({ ...data, automations: data.automations ?? {} }));

// ============================================================================
// Schema Utilities
// ============================================================================

/**
 * Convert Zod error to ValidationIssues (matches validators.ts pattern)
 */
export function zodErrorToIssues(error: z.ZodError, file: string): ValidationIssue[] {
  return error.issues.map((issue) => ({
    file,
    path: issue.path.join('.') || 'root',
    message: issue.message,
    severity: 'error' as const,
  }));
}
