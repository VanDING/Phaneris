import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '../../..')
const out = join(root, '.cache/verification/shared-button-form')
execFileSync(process.execPath, [
  join(import.meta.dirname, 'probes.mjs'), 'button', join(root, 'packages/ui/src/components/ui/Button.tsx'), out,
], { stdio: 'inherit' })
const { passed, observations } = JSON.parse(readFileSync(join(out, 'observations.json'), 'utf8'))
assert.deepEqual(passed, Array(8).fill(true), JSON.stringify(observations))
console.log('Shared Button passed all eight browser checks.')
