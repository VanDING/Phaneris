import { readJsonFileSync, atomicWriteFileSync } from '../utils/files.ts'
import { generateShortId, resolveAutomationsConfigPath } from './resolve-config-path.ts'
import { automationObject, type AutomationRuleSnapshot, type AutomationRuleChange } from './types.ts'
import { loadAutomationsConfigLenient } from './validation.ts'
import { deriveAutomationName } from './name-utils.ts'

interface AutomationConfigDocument {
  raw: Record<string, unknown>
  events: Record<string, unknown>
}

export function writeAutomationConfig(root: string, raw: Record<string, unknown>): void {
  atomicWriteFileSync(resolveAutomationsConfigPath(root), JSON.stringify(raw, null, 2) + '\n')
}

function configuredRuleIds(events: Record<string, unknown>): Set<string> {
  return new Set(Object.values(events).flatMap(matchers =>
    Array.isArray(matchers) ? matchers.flatMap(matcher => {
      const id = automationObject(matcher)?.id
      return typeof id === 'string' ? [id] : []
    }) : []))
}

function allocateId(usedIds: Set<string>): string {
  let id: string
  do { id = generateShortId() } while (usedIds.has(id))
  usedIds.add(id)
  return id
}

export function newAutomationRuleId(document: AutomationConfigDocument): string {
  return allocateId(configuredRuleIds(document.events))
}

/** Keep reads, ID migration, and product read-modify-write commands synchronous.
 * The host runs these without yielding, and the file is replaced atomically. */
export function readAutomationConfig(root: string): AutomationConfigDocument {
  let value: unknown
  try {
    value = readJsonFileSync(resolveAutomationsConfigPath(root))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    value = {}
  }
  const raw = automationObject(value)
  const events = raw && (raw.automations === undefined ? {} : automationObject(raw.automations))
  if (!raw || !events) throw new SyntaxError('automations.json: Expected an object containing an automations object')

  const usedIds = configuredRuleIds(events)
  let migrated = false
  for (const matchers of Object.values(events)) {
    if (!Array.isArray(matchers)) continue
    for (const value of matchers) {
      const rule = automationObject(value)
      if (rule && (rule.id === undefined || rule.id === null || rule.id === '')) {
        rule.id = allocateId(usedIds)
        migrated = true
      }
    }
  }
  raw.automations = events
  if (migrated) writeAutomationConfig(root, raw)
  return { raw, events }
}

export function findAutomationRule(document: AutomationConfigDocument, id: string) {
  const matches = Object.entries(document.events).flatMap(([event, matchers]) =>
    Array.isArray(matchers) ? matchers.flatMap((value, index) => {
      const matcher = automationObject(value)
      return matcher?.id === id ? [{ event, matchers, matcher, index }] : []
    }) : [])
  if (matches.length !== 1) throw new Error('Select a current automation rule by its unique ID.')
  return matches[0]!
}

export function describeAutomationRules(document: AutomationConfigDocument): AutomationRuleSnapshot {
  const { config, errors, warnings } = loadAutomationsConfigLenient(document.raw)
  return {
    rules: Object.entries(config?.automations ?? {}).flatMap(([event, matchers]) =>
      (matchers ?? []).flatMap(matcher => matcher.id ? [{
        ...matcher,
        id: matcher.id,
        event: event as import('./types.ts').AutomationEvent,
        name: deriveAutomationName(event, matcher),
        configuredName: matcher.name,
        enabled: matcher.enabled !== false,
      }] : [])),
    diagnostics: [...errors, ...warnings],
    schedulerTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }
}

// Stored rules with an unsupported condition must not be run from manual entry points
// that bypass event matching, even if a client submits only their saved actions.
export function assertSupportedAutomationRule(rule: unknown): void {
  if (automationObject(rule)?.semanticCondition !== undefined) {
    throw new Error('Replace the retired semantic condition before enabling or running this automation.')
  }
}

export function changeAutomationRules(root: string, command: AutomationRuleChange): number {
  const document = readAutomationConfig(root)
  if (command.type === 'duplicate') {
    const { matchers, matcher, index } = findAutomationRule(document, command.id)
    const name = typeof matcher.name === 'string' && matcher.name ? matcher.name + ' Copy' : 'Untitled Copy'
    matchers.splice(index + 1, 0, { ...matcher, id: newAutomationRuleId(document), name })
    writeAutomationConfig(root, document.raw)
    return 1
  }

  const ids = [...new Set(command.ids)]
  // Resolve every ID before modifying anything, so a stale selection cannot partially succeed.
  const selected = ids.map(id => findAutomationRule(document, id))
  for (const { event, matchers, matcher } of selected) {
    if (command.type === 'delete') {
      matchers.splice(matchers.indexOf(matcher), 1)
      if (!matchers.length) delete document.events[event]
    } else if (command.enabled) {
      assertSupportedAutomationRule(matcher)
      delete matcher.enabled
    } else {
      matcher.enabled = false
    }
  }
  if (ids.length) writeAutomationConfig(root, document.raw)
  return ids.length
}
