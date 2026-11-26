import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { existsSync, readFileSync } from 'node:fs'
import { z } from 'zod'
import { validateAutomationsConfig } from '@phaneris/shared/automations'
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

function readSchedules(root: string) {
  const path = resolveAutomationsConfigPath(root)
  const config = envelope.parse(existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {})
  const events = config.automations ?? {}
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
