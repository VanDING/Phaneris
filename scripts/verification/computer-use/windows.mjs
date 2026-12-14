import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'

if (process.platform !== 'win32' || process.arch !== 'x64')
  throw new Error('Requires an interactive Windows x64 session')
const root = resolve(import.meta.dirname, '../../..')
const electron = createRequire(import.meta.url)('electron')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
function run(exe, args, extra = {}) {
  const result = spawnSync(exe, args, {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
    timeout: 150_000,
    env: { ...env, ...extra },
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error('Window check failed: ' + args[0])
}
run(process.execPath, ['--experimental-transform-types', join(import.meta.dirname, 'isolation.mjs')])
run(process.execPath, ['--experimental-transform-types', join(import.meta.dirname, 'admin.mjs')])
for (const script of ['desktop.cjs', 'groups.cjs'])
  run(electron, [
    join(import.meta.dirname, script),
    '--user-data-dir=' + mkdtempSync(join(tmpdir(), 'phaneris-window-electron-')),
  ])
for (const vision of ['0', '1'])
  run(process.execPath, [join(import.meta.dirname, 'app.cjs')], { PHANERIS_TEST_VISION: vision })
