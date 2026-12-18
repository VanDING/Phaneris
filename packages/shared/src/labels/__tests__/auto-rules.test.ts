import { expect, test } from 'bun:test'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { validateLabels, validateLabelsContent } from '../../config/validators.ts'
import { AutoLabelRuleSchema } from '../../config/schemas.ts'
import { collectAutoLabelRules, evaluateAutoLabels } from '../auto/evaluator.ts'
import type { LabelConfig } from '../types.ts'

test('only regex rules can be configured and matched, including alongside unsupported legacy rules', () => {
  const old = { semantic: 'Should this be tagged?', threshold: 0.9 }
  const regex = { pattern: 'invoice', flags: 'i' }
  expect(AutoLabelRuleSchema.safeParse(old).success).toBe(false)
  expect(AutoLabelRuleSchema.safeParse(regex).success).toBe(true)

  const labels: LabelConfig[] = JSON.parse(JSON.stringify([
    { id: 'retired', name: 'Retired', autoRules: [old] },
    { id: 'billing', name: 'Billing', autoRules: [old, regex] },
  ]))
  expect(collectAutoLabelRules(labels).map(entry => entry.rule)).toEqual([regex])
  expect(evaluateAutoLabels('An unrelated request', labels)).toEqual([])
  expect(evaluateAutoLabels('Review this Invoice', labels).map(match => match.labelId)).toEqual(['billing'])
})

test('an existing inactive rule does not block other edits or allow new questions', () => {
  const root = mkdtempSync(join(tmpdir(), 'retired-label-'))
  try {
    mkdirSync(join(root, 'labels'))
    const path = join(root, 'labels', 'config.json')
    const raw = JSON.stringify({ version: 1, labels: [{ id: 'project', name: 'Project', children: [
      { id: 'billing', name: 'Billing', autoRules: [{ semantic: 'Review?' }, { pattern: 'invoice' }] },
    ] }] })
    writeFileSync(path, raw)
    const result = validateLabels(root)
    expect(result.valid).toBe(true)
    expect(result.warnings.some(issue => issue.path === 'labels[0].children[0].autoRules[0]')).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe(raw)
    expect(validateLabelsContent(raw).valid).toBe(false)
    writeFileSync(path, raw.replace('invoice', '['))
    const invalid = validateLabels(root)
    expect(invalid.valid).toBe(false)
    expect(invalid.errors[0]?.path).toBe('labels[0].children[0].autoRules[1].pattern')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
