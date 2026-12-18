import { existsSync } from 'node:fs'
import type { AutomationRule } from '@phaneris/shared/automations/types'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { canonicalJson } from '@phaneris/shared/durable-runtime/identity'
import { MessageActionSchema, MissedScheduleSchema, APP_EVENTS, loadAutomationsConfigLenient, validateAutomationsConfig, type AppEvent, type AutomationMatcher } from '@phaneris/shared/automations'
import { join } from 'node:path'
import { readOccurrenceReceipt } from '../automations/occurrences'
import { openSqliteDatabase } from '../runtime/sqlite'
import { assertSupportedAutomationRule, readAutomationConfig, describeAutomationRules, findAutomationRule, newAutomationRuleId, writeAutomationConfig } from '@phaneris/shared/automations/config-store'

const text = z.string().trim().min(1)
export const AutomationRunRequest = z.object({
  id: text.max(512),
  scheduledAt: z.iso.datetime({offset:true}).optional().describe('The exact scheduled instant, including timezone, when making up an occurrence.'),
  separateRequest: text.max(2000).optional().describe('Exact words from this direct input authorizing an additional independent run. Required if another run of this rule has an uncertain outcome.'),
}).strict().refine(input => !(input.scheduledAt && input.separateRequest), 'Choose the scheduled occurrence or an additional run.')

/** The scheduler owns the identity and receipts for an exact occurrence. An additional
 * run has its own input identity and needs fresh authority when the earlier effect is unknown. */
export function assertAutomationRunIntent(value: unknown, unresolved: readonly unknown[], instruction: string) {
  const request = AutomationRunRequest.parse(value)
  if (request.scheduledAt) return
  if (request.separateRequest && instruction.includes(request.separateRequest)) return
  if (request.separateRequest) throw new Error('The stated authorization for a separate run is absent from the current user instruction')
  if (unresolved.some(prior => AutomationRunRequest.safeParse(prior).data?.id === request.id))
    throw new Error('An earlier run has an unsettled receipt. Select the exact scheduled occurrence or quote the current instruction authorizing a separate run.')
}

export const ScheduleChange = z.object({
  id: text.optional().describe('Existing schedule ID; omit only to create a named schedule.'),
  name: text.max(200).optional(), cron: text.max(150).optional().describe('Five-field minute cron expression'),
  timezone: text.max(100).optional().describe('IANA timezone'), prompt: text.max(12000).optional(),
  enabled: z.boolean().optional(), missedRuns: MissedScheduleSchema.optional(),
  replaceDelivery: z.object({ index: z.number().int().nonnegative(), expectedRevision: text, actions: z.array(MessageActionSchema).min(1).max(32) }).strict().optional(),
}).strict()

function scheduleView(row: AutomationRule, raw: Record<string, unknown>) {
  return {
    id: row.id, revision: createHash('sha256').update(canonicalJson(raw)).digest('hex'),
    name: row.name, cron: row.cron, timezone: row.timezone, enabled: row.enabled, missedRuns: row.missedRuns,
    actions: row.actions.map(action => action.type === 'message'
      ? action : action.type === 'prompt' ? { type: action.type, prompt: action.prompt } : { type: action.type }),
  }
}

export function inspectSchedules(root: string) {
  const document = readAutomationConfig(root)
  return describeAutomationRules(document).rules.filter(rule => rule.event === 'SchedulerTick')
    .map(rule => scheduleView(rule, findAutomationRule(document, rule.id).matcher))
}

function savedAutomations(root: string) {
  const { rules } = describeAutomationRules(readAutomationConfig(root))
  return rules.filter((rule): rule is AutomationRule & { event: AppEvent } => APP_EVENTS.includes(rule.event as AppEvent))
}

export function inspectRunnableAutomations(root: string) {
  return savedAutomations(root).map(({ id, name, enabled, event }) => ({ id, name, enabled, event }))
}

interface ManualRunReceipt {
  automationId: string
  inputId: string
  status: 'failed' | 'skipped' | 'submitted' | 'completed' | 'review_required'
  actions?: Array<{ type: string; sessionId?: string; success?: boolean; skipped?: string; error?: string; outcome?: string }>
  error?: string
}

function classifyActions(actions: NonNullable<ManualRunReceipt['actions']>): ManualRunReceipt['status'] {
  if (actions.some(action => ['unknown','retry_pending','not_dispatched'].includes(action.outcome ?? ''))) return 'review_required'
  if (actions.some(action => action.error || action.success === false)) return 'failed'
  if (actions.some(action => action.skipped)) return 'skipped'
  return actions.some(action => action.sessionId) ? 'submitted' : 'completed'
}

function reportManualRun(receipt: ManualRunReceipt) {
  if (receipt.status === 'failed') throw new Error('Manual automation failed. Recorded receipt: ' + JSON.stringify(receipt))
  return receipt
}

/** Look up the original occurrence without claiming or replaying an action. */
export function savedRunReceipt(root: string, sessionId: string, inputId: string, automationId: string, scheduledAt?: number): ManualRunReceipt | undefined {
  const path = join(root, 'assistant', 'manual-automations.db')
  if (!existsSync(path)) return
  const db = openSqliteDatabase(path)
  try {
    const row = db.prepare('SELECT receipt FROM manual_runs WHERE id=?').get(JSON.stringify(scheduledAt === undefined ? [sessionId,inputId,automationId] : [sessionId,inputId,automationId,scheduledAt])) as { receipt: string | null } | undefined
    if (!row) return
    const original = row.receipt ? JSON.parse(row.receipt) as ManualRunReceipt : undefined
    if (original && original.status !== 'review_required') return original
    const actions = readOccurrenceReceipt(root,automationId,JSON.stringify([sessionId,inputId]),scheduledAt)
    return actions ? {automationId,inputId,actions,status:classifyActions(actions)} : original
  } finally { db.close() }
}

/** Claim the user input before performing any action. After a host crash its outcome
 * may need reconciliation in automation history; replay must never send again. */
export async function runSavedAutomation(root: string, sessionId: string, inputId: string, automationId: string,
  execute: (event: AppEvent, matcher: AutomationMatcher) => Promise<NonNullable<ManualRunReceipt['actions']>>, scheduledAt?: number) {
  const db = openSqliteDatabase(join(root, 'assistant', 'manual-automations.db'))
  const key = JSON.stringify(scheduledAt === undefined ? [sessionId,inputId,automationId] : [sessionId,inputId,automationId,scheduledAt])
  try {
    db.exec('CREATE TABLE IF NOT EXISTS manual_runs (id TEXT PRIMARY KEY, receipt TEXT)')
    const prior = db.prepare('SELECT receipt FROM manual_runs WHERE id=?').get(key) as { receipt: string | null } | undefined
    if (prior) {
      const receipt = savedRunReceipt(root,sessionId,inputId,automationId,scheduledAt)
      if (!receipt) throw new Error('Manual run already claimed. Inspect automation history for its outcome before starting another run.')
      return reportManualRun(receipt)
    }
    // Match the scheduler's validated revision. Display rules add event, a
    // derived name and enabled defaults, which change the occurrence digest.
    const { config } = loadAutomationsConfigLenient(readAutomationConfig(root).raw)
    const event = APP_EVENTS.find(key => config?.automations[key]?.some(rule => rule.id === automationId))
    const matcher = event && config?.automations[event]?.find(rule => rule.id === automationId)
    if (!event || !matcher) throw new Error('Select one runnable workspace automation by its exact ID')
    assertSupportedAutomationRule(matcher)
    db.prepare('INSERT INTO manual_runs (id) VALUES (?)').run(key)
    let receipt: ManualRunReceipt
    try {
      const actions = await execute(event, matcher)
      const status = actions.length !== matcher.actions.length ? 'failed' : classifyActions(actions)
      receipt = { automationId, inputId, status, actions }
    } catch (error) {
      receipt = { automationId, inputId, status: 'failed', error: error instanceof Error ? error.message : String(error) }
    }
    db.prepare('UPDATE manual_runs SET receipt=? WHERE id=?').run(JSON.stringify(receipt), key)
    return reportManualRun(receipt)
  } finally { db.close() }
}

export async function changeSchedule(root: string, change: z.infer<typeof ScheduleChange>) {
  const document = readAutomationConfig(root)
  const matches = describeAutomationRules(document).rules
    .filter(rule => rule.event === 'SchedulerTick' && (change.id ? rule.id === change.id : rule.configuredName === change.name))
  if (matches.length > 1) throw new Error('Ambiguous schedule. Inspect schedules and choose an exact ID.')
  const row = matches[0]
  const existing = row && findAutomationRule(document, row.id)
  if (change.id && !existing) throw new Error('Schedule no longer exists at this reference. Inspect current schedules.')
  if (!change.id && !(change.name && change.cron && change.prompt && change.timezone)) throw new Error('A new schedule needs name, cron, timezone and prompt.')
  if (change.cron && change.cron.split(/\s+/).length !== 5) throw new Error('Use five cron fields at minute precision.')

  if (row && existing && !change.id) {
    const { id: _id, enabled = true, ...behavior } = existing.matcher
    if (enabled === (change.enabled ?? true) && isDeepStrictEqual(behavior, {
      name: change.name, cron: change.cron, timezone: change.timezone,
      ...(change.missedRuns ? { missedRuns: change.missedRuns } : {}), actions: [{ type: 'prompt', prompt: change.prompt }],
    })) return scheduleView(row, existing.matcher)
    throw new Error('A schedule already has this name. Inspect it and amend by ID.')
  }

  // Apply changes to the saved record so fields outside the assistant command survive.
  const actions = existing ? structuredClone(existing.matcher.actions) as AutomationMatcher['actions'] : [{ type: 'prompt' as const, prompt: change.prompt! }]
  const next: Record<string, unknown> = { ...existing?.matcher, id: row?.id ?? newAutomationRuleId(document), actions }
  if (change.name !== undefined) next.name = change.name
  if (change.cron !== undefined) next.cron = change.cron
  if (change.timezone !== undefined) next.timezone = change.timezone
  if (change.replaceDelivery) {
    const replacement = change.replaceDelivery
    if (!row || !existing || change.prompt || scheduleView(row, existing.matcher).revision !== replacement.expectedRevision || !actions[replacement.index])
      throw new Error('Inspect the exact current action revision before replacing a delivery')
    actions.splice(replacement.index, 1, ...replacement.actions)
  }
  if (change.missedRuns !== undefined) next.missedRuns = change.missedRuns
  if (change.enabled === true) assertSupportedAutomationRule(next)
  if (change.enabled !== undefined) next.enabled = change.enabled
  if (change.prompt !== undefined) {
    const [action] = actions
    if (actions.length !== 1 || action?.type !== 'prompt') throw new Error('Prompt edits require a single prompt action. Use a Task for a multi-action rule.')
    action.prompt = change.prompt
  }
  const valid = validateAutomationsConfig({ automations: { SchedulerTick: [next] } })
  if (!valid.valid) throw new Error(valid.errors.join('\n'))
  if (existing) {
    existing.matchers[existing.index] = next
  } else {
    const schedules = document.events.SchedulerTick ??= []
    if (!Array.isArray(schedules)) throw new Error('Correct the scheduler configuration before adding a rule.')
    schedules.push(next)
  }
  writeAutomationConfig(root, document.raw)
  const updated = describeAutomationRules(document).rules.find(rule => rule.id === next.id)!
  return scheduleView(updated, next)
}
