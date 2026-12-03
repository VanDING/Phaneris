import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { existsSync, readFileSync } from 'node:fs'
import { z } from 'zod'
import { APP_EVENTS, validateAutomationsConfig, type AppEvent, type AutomationMatcher } from '@phaneris/shared/automations'
import { join } from 'node:path'
import { openSqliteDatabase } from '../runtime/sqlite'
import { generateShortId, resolveAutomationsConfigPath } from '@phaneris/shared/automations/resolve-config-path'
import { atomicWriteFileSync } from '@phaneris/shared/utils/files'
import { withAutomationConfigLock } from '../automations/config-lock'

const text = z.string().trim().min(1)
export const ScheduleChange = z.object({
  id: text.optional().describe('Existing schedule ID; omit only to create a named schedule.'),
  name: text.max(200).optional(), cron: text.max(150).optional().describe('Five-field minute cron expression'),
  timezone: text.max(100).optional().describe('IANA timezone'), prompt: text.max(12000).optional(),
  enabled: z.boolean().optional(),
}).strict()

const schedule = z.object({ id: z.string().optional(), name: z.string().optional(), cron: z.string().optional(),
  timezone: z.string().optional(), enabled: z.boolean().optional(), actions: z.array(z.looseObject({ type: z.string() })) }).passthrough()
const envelope = z.looseObject({ automations: z.record(z.string(), z.unknown()).optional() })

function readAutomationFile(root: string) {
  const path = resolveAutomationsConfigPath(root)
  const config = envelope.parse(existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {})
  return { path, config, events: config.automations ?? {} }
}

function readSchedules(root: string) {
  const { path, config, events } = readAutomationFile(root)
  const schedules = z.array(schedule).parse(events.SchedulerTick ?? [])
  return { path, config, events, schedules }
}

function scheduleView(row: z.infer<typeof schedule>) {
  // Older matchers may lack ids. A content-bound reference can never select a
  // different rule after a desktop edit or reordering.
  const id = row.id ?? 'legacy-' + createHash('sha256').update(JSON.stringify(row)).digest('hex')
  return { id, name: row.name, cron: row.cron, timezone: row.timezone, enabled: row.enabled !== false,
    actions: row.actions.map(action => action.type === 'prompt' ? { type: action.type, prompt: action.prompt } : { type: action.type }) }
}

export function inspectSchedules(root: string) { return readSchedules(root).schedules.map(scheduleView) }

function savedAutomations(root: string) {
  const { events } = readAutomationFile(root)
  return APP_EVENTS.flatMap(event => {
    const rows = events[event]
    if (!Array.isArray(rows)) return []
    return rows.flatMap(value => {
      const row = schedule.safeParse(value)
      if (!row.success) return []
      const { id, name, enabled } = scheduleView(row.data)
      return [{ id, name, enabled, event, matcher: row.data }]
    })
  })
}

export function inspectRunnableAutomations(root: string) {
  return savedAutomations(root).map(({ id, name, enabled, event }) => ({ id, name, enabled, event }))
}

interface ManualRunReceipt {
  automationId: string
  inputId: string
  status: 'failed' | 'skipped' | 'submitted' | 'completed'
  actions?: Array<{ type: string; sessionId?: string; success?: boolean; skipped?: string; error?: string }>
  error?: string
}

function reportManualRun(receipt: ManualRunReceipt) {
  if (receipt.status === 'failed') throw new Error('Manual automation failed. Recorded receipt: ' + JSON.stringify(receipt))
  return receipt
}

/** Look up the original occurrence without claiming or replaying an action. */
export function savedRunReceipt(root: string, sessionId: string, inputId: string, automationId: string): ManualRunReceipt | undefined {
  const path = join(root, 'assistant', 'manual-automations.db')
  if (!existsSync(path)) return
  const db = openSqliteDatabase(path)
  try {
    const row = db.prepare('SELECT receipt FROM manual_runs WHERE id=?').get(JSON.stringify([sessionId, inputId, automationId])) as { receipt: string | null } | undefined
    return row?.receipt ? JSON.parse(row.receipt) as ManualRunReceipt : undefined
  } finally { db.close() }
}

/** Claim the user input before performing any action. After a host crash its outcome
 * may need reconciliation in automation history; replay must never send again. */
export async function runSavedAutomation(root: string, sessionId: string, inputId: string, automationId: string,
  execute: (event: AppEvent, matcher: AutomationMatcher) => Promise<NonNullable<ManualRunReceipt['actions']>>) {
  const db = openSqliteDatabase(join(root, 'assistant', 'manual-automations.db'))
  const key = JSON.stringify([sessionId, inputId, automationId])
  try {
    db.exec('CREATE TABLE IF NOT EXISTS manual_runs (id TEXT PRIMARY KEY, receipt TEXT)')
    const prior = db.prepare('SELECT receipt FROM manual_runs WHERE id=?').get(key) as { receipt: string | null } | undefined
    if (prior) {
      if (!prior.receipt) throw new Error('Manual run already claimed. Inspect automation history for its outcome before starting another run.')
      return reportManualRun(JSON.parse(prior.receipt))
    }
    const matches = savedAutomations(root).filter(row => row.id === automationId)
    if (matches.length !== 1) throw new Error('Select one runnable workspace automation by its exact ID')
    const { event, matcher: saved } = matches[0]!
    const parsed = validateAutomationsConfig({ automations: { [event]: [{ ...saved, id: automationId }] } })
    const matcher = parsed.config?.automations[event]?.[0]
    if (!matcher || parsed.errors.length) throw new Error(parsed.errors.join('\n') || 'Invalid saved automation')
    db.prepare('INSERT INTO manual_runs (id) VALUES (?)').run(key)
    let receipt: ManualRunReceipt
    try {
      const actions = await execute(event, matcher)
      const status = actions.length !== matcher.actions.length || actions.some(action => action.error || action.success === false)
        ? 'failed' : actions.some(action => action.skipped) ? 'skipped' : actions.some(action => action.sessionId) ? 'submitted' : 'completed'
      receipt = { automationId, inputId, status, actions }
    } catch (error) {
      receipt = { automationId, inputId, status: 'failed', error: error instanceof Error ? error.message : String(error) }
    }
    db.prepare('UPDATE manual_runs SET receipt=? WHERE id=?').run(JSON.stringify(receipt), key)
    return reportManualRun(receipt)
  } finally { db.close() }
}

export function changeSchedule(root: string, change: z.infer<typeof ScheduleChange>) {
  return withAutomationConfigLock(root, async () => {
    const { path, config, events, schedules } = readSchedules(root)
    const matches = schedules.filter(row => change.id ? scheduleView(row).id === change.id : row.name === change.name)
    if (matches.length > 1) throw new Error('Ambiguous schedule. Inspect schedules and choose an exact ID.')
    const row = matches[0]
    if (change.id && !row) throw new Error('Schedule no longer exists at this reference. Inspect current schedules.')
    if (!change.id && !(change.name && change.cron && change.prompt && change.timezone)) throw new Error('A new schedule needs name, cron, timezone and prompt.')
    if (change.cron && change.cron.split(/\s+/).length !== 5) throw new Error('Use five cron fields at minute precision.')
    if (row && !change.id) {
      // An existing conditional rule or a prompt with delivery settings
      // is a different request even when its name and cron match.
      const { id: _id, enabled = true, ...behavior } = row
      if (enabled === (change.enabled ?? true) && isDeepStrictEqual(behavior, {
        name: change.name, cron: change.cron, timezone: change.timezone, actions: [{ type: 'prompt', prompt: change.prompt }],
      })) return scheduleView(row)
      throw new Error('A schedule already has this name. Inspect it and amend by ID.')
    }
    const next = row ?? { id: generateShortId(), actions: [{ type: 'prompt', prompt: change.prompt! }] }
    next.id ??= generateShortId()
    if (change.name !== undefined) next.name = change.name
    if (change.cron !== undefined) next.cron = change.cron
    if (change.timezone !== undefined) next.timezone = change.timezone
    if (change.enabled !== undefined) next.enabled = change.enabled
    if (change.prompt !== undefined) {
      const [action] = next.actions
      if (next.actions.length !== 1 || action?.type !== 'prompt') throw new Error('Prompt edits require a single prompt action. Use a Task for a multi-action rule.')
      action.prompt = change.prompt
    }
    const valid = validateAutomationsConfig({ automations: { SchedulerTick: [next] } })
    if (!valid.valid) throw new Error(valid.errors.join('\n'))
    if (!row) schedules.push(next)
    atomicWriteFileSync(path, JSON.stringify({ ...config, automations: { ...events, SchedulerTick: schedules } }, null, 2) + '\n')
    return inspectSchedules(root).find(item => item.id === next.id)!
  })
}
