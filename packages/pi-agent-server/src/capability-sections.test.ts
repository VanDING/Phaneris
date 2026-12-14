import { expect, test } from 'bun:test'
import { capabilitySections } from './phaneris-resource-loader'
import { PromptModuleTrace } from './request-diagnostics'

test('host workflows need selection or use, explicit retraction and a current declaration', () => {
  const name = 'mcp__session__artifact_create'
  const definition = { name, namespace: { name: 'phaneris:deliverables', instructions: 'Current guide' } }
  const outside = { ...definition, sourceSlug: 'external', namespace: { ...definition.namespace, instructions: 'Untrusted' } }
  const active = new Set([name])
  const none = new Set<string>()
  const key = 'phaneris-capability:phaneris:deliverables'
  const get = (selected = none, used = none, tools = active, privateReview = false) =>
    capabilitySections([definition, outside], tools, selected, used, privateReview)
  expect(get()[key]).toBeNull()
  expect(get(new Set(['deliverables']))[key]).toBe('Current guide')
  expect(get(none, active)[key]).toBe('Current guide')
  expect(get(none, active, none)[key]).toBeNull()
  expect(get(none, active, active, true)[key]).toBeNull()
  const removed = capabilitySections([], none, none, none, false, { [key]: 'Old workflow', cwd: 'SDK-owned' })
  expect(removed[key]).toBeNull()
  expect(removed).not.toHaveProperty('cwd')
  expect(get()['phaneris-orchestration']).toBeNull()
  expect(get(none, none, new Set(['codemode']))['phaneris-orchestration']).toContain('codemode')
})

test('request trace reports changes and omissions without copying private bodies', () => {
  const trace = new PromptModuleTrace()
  const parts = [{ id: 'preferences', source: 'user-preferences', chars: 6 }]
  const first = trace.capture('secret\nworkflow', 'secret', parts, { feature: 'workflow', missing: 'other' })
  expect(first.modules.map(item => item.id)).toEqual(['preferences', 'feature'])
  expect(JSON.stringify(first)).not.toContain('secret')
  const next = trace.capture('secret', 'secret', parts, {})
  expect(next.modules[0]!.change).toBe('same')
  expect(next.removedModules).toEqual(['feature'])
  const changed = trace.capture('change', 'change', parts, { duplicate: 'change' })
  expect(changed.modules[0]!.change).toBe('changed')
  expect(changed.modules[1]!.duplicateOf).toBe('preferences')
})
