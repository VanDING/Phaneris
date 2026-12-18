import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { changeAutomationRules, describeAutomationRules, readAutomationConfig } from './config-store.ts'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function fixture(automations: Record<string, unknown>) {
  const root = mkdtempSync(join(tmpdir(), 'automation-config-test-'))
  roots.push(root)
  const path = join(root, 'automations.json')
  writeFileSync(path, JSON.stringify({ version: 2, automations }))
  return { root, path, view: () => describeAutomationRules(readAutomationConfig(root)) }
}

test('uses stable IDs across desktop snapshots and rejects stale batches atomically', () => {
  const actions = [{ type: 'prompt', prompt: 'Fixture' }]
  const { root, path, view } = fixture({ LabelAdd: [{ id: 'a', name: 'A', actions }, { name: 'B', actions }] })
  const b = view().rules[1]!.id
  expect(view().rules[1]!.id).toBe(b)
  expect(readFileSync(path, 'utf8')).toContain(b)
  changeAutomationRules(root, { type: 'duplicate', id: 'a' })
  changeAutomationRules(root, { type: 'setEnabled', ids: [b], enabled: false })
  expect(view().rules.map(({ name, enabled }) => [name, enabled])).toEqual([['A', true], ['A Copy', true], ['B', false]])

  const before = readFileSync(path, 'utf8')
  expect(() => changeAutomationRules(root, { type: 'delete', ids: ['a', 'removed-id'] })).toThrow()
  expect(readFileSync(path, 'utf8')).toBe(before)
})

test('shows canonical labels and diagnostics without activating invalid entries', () => {
  const actions = [{ type: 'script', script: 'update.js', page: 'daily' }]
  const { view } = fixture({
    TodoStateChange: [{ actions }],
    UnrecognizedEvent: [{ actions }],
    LabelAdd: [{ id: 'same', actions }, { id: 'same', actions }],
  })
  const snapshot = view()
  expect(snapshot.rules.map(({ name, event }) => [name, event])).toEqual([['Refresh page daily', 'SessionStatusChange']])
  expect(snapshot.diagnostics.join('\n')).toContain('UnrecognizedEvent')
  expect(snapshot.diagnostics.join('\n')).toContain('Duplicate rule ID same')
})

test('retains unsupported conditions for review without enabling the rule or changing siblings', () => {
  const actions = [{ type: 'prompt', prompt: 'Fixture' }]
  const semanticCondition = { question: 'Review?' }
  const { root, view, path } = fixture({
    LabelAdd: [
      { id: 'legacy', permissionMode: 'guarded', semanticCondition, actions },
      { id: 'normal', actions },
    ],
  })
  const snapshot = view()
  expect(snapshot.rules.map(rule => rule.enabled)).toEqual([false, true])
  expect(snapshot.rules[0]?.permissionMode).toBe('ask')
  expect(snapshot.diagnostics.join(' ')).toContain('retired semantic condition')
  expect(() => changeAutomationRules(root, { type: 'setEnabled', ids: ['legacy'], enabled: true })).toThrow('retired semantic condition')
  expect(JSON.parse(readFileSync(path, 'utf8')).automations.LabelAdd[0].semanticCondition).toEqual(semanticCondition)
})
