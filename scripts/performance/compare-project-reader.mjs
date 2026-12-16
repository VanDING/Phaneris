// Run from the repository root, with the pinned Bun on PATH. The worker sets
// PHANERIS_CONFIG_DIR to a fresh fixture before loading the memory service.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { summarizePairs } from './paired-summary.mjs'

if (!process.argv[2]) throw Error('Supply a new output directory, or an existing run with --summarize')
const root = resolve(process.argv[2])
const summarize = process.argv.includes('--summarize')
if (!summarize) mkdirSync(root, { recursive: true })
const groups = []
let source
for (let i = 0; i < 10; i++) {
  const folder = join(root, 'reader-paired-' + i)
  if (!summarize) {
    execFileSync('bun', ['run', 'scripts/verification/resident-assistant-project-memory-workflow.ts', '--output-dir=' + folder], {
      env: { ...process.env, PHANERIS_PERF_COMPARE_READER: '1' }, stdio: 'inherit', windowsHide: true,
    })
  }
  const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'))
  assert.equal(manifest.workflow, 'resident-assistant-project-memory')
  assert.equal(manifest.exitCode, 0)
  assert(manifest.sceneIds.includes('P05-live-project-reader-tracks-input-revocation-and-maintenance-expiry'))
  const identity = { head: manifest.source.headSha, lock: manifest.source.lockfileSha256, runtime: manifest.runtime,
    files: manifest.source.changedFiles.filter(f => f.path.startsWith('packages/') || f.path.endsWith('project-reader-reference.ts')
      || f.path.endsWith('resident-assistant-project-memory-workflow.ts')) }
  source ??= identity
  assert.deepEqual(identity, source)
  const bytes = readFileSync(join(folder, 'reader-samples.json'))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), manifest.artifacts.find(a => a.path === 'reader-samples.json')?.sha256)
  const { messageCount, timings } = JSON.parse(bytes)
  assert.equal(messageCount, 2400)
  const group = {}
  for (const key of ['direct', 'continuation']) {
    const pair = [timings[key + 'Baseline'], timings[key]]
    assert(pair.every(samples => samples.length === 10 && samples.every(ms => Number.isFinite(ms) && ms > 0)))
    group[key] = pair
  }
  groups.push(group)
}
const summary = summarizePairs(groups)
writeFileSync(join(root, 'reader-comparison.json'), JSON.stringify({ reference: 'ed2a48db3', source, groups, summary }, null, 2) + '\n', { flag: 'wx' })
console.table(summary)
