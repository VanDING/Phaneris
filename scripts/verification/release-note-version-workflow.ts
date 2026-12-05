import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dir, '../..')
const fixture = mkdtempSync(join(tmpdir(), 'phaneris-release-notes-'))
const gate = 'scripts/check-versions.ts'
const noteDir = join(fixture, 'apps/electron/resources/release-notes')
mkdirSync(noteDir, { recursive: true })
mkdirSync(join(fixture, 'scripts'))
copyFileSync(join(root, gate), join(fixture, gate))
const contract = 'packages/shared/src/release-notes/filename.ts'
mkdirSync(join(fixture, 'packages/shared/src/release-notes'), { recursive: true })
copyFileSync(join(root, contract), join(fixture, contract))
writeFileSync(join(fixture, 'package.json'), JSON.stringify({ version: '1.10.0', scripts: { 'version:check': 'bun run ' + gate } }))
writeFileSync(join(fixture, 'bun.lock'), '{}')
for (const name of ['next.md', '1.9.99.md', '1.10.0.md']) writeFileSync(join(noteDir, name), '')
const check = () => spawnSync(process.execPath, ['run', 'version:check'], { cwd: fixture, encoding: 'utf8' })
assert.equal(check().status, 0, 'Pending notes and historical or current releases must pass')
writeFileSync(join(noteDir, '1.10.1.md'), '')
const future = check()
assert.notEqual(future.status, 0, 'A future note must fail the release gate')
assert.match(future.stderr, /1\.10\.1\.md/)
rmSync(join(noteDir, '1.10.1.md'))
assert.equal(check().status, 0)
const evidence = join(root, '.cache/verification')
mkdirSync(evidence, { recursive: true })
writeFileSync(join(evidence, 'release-note-version.json'), JSON.stringify({ fixture, legal: true, futureRejected: true, recovery: true }) + '\n')
console.log('Release-note version gate verified.')
