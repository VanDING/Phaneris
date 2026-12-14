import { spawn, execFileSync, spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { AdminWindow } from '../../../apps/electron/src/main/computer-use/admin.ts'

const root = join(import.meta.dirname, '../../..')
const guard = join(root, 'apps/electron/dist/computer-use/WindowGuard.exe')
const net = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319')
const f = await fixture()
let child
try {
  const exe = join(f.dir, 'ControlProbe.exe')
  execFileSync(
    join(net, 'csc.exe'),
    [
      '/nologo',
      '/target:exe',
      '/out:' + exe,
      ...['WindowsBase', 'UIAutomationClient', 'UIAutomationTypes'].map(
        (lib) => '/r:' + join(net, 'WPF', lib + '.dll'),
      ),
      '/r:System.Web.Extensions.dll',
      join(root, 'apps/electron/src/main/computer-use/AdminControls.cs'),
      join(root, 'apps/electron/src/main/computer-use/AdminPipe.cs'),
      join(import.meta.dirname, 'AdminFixture.cs'),
    ],
    { windowsHide: true, stdio: 'inherit' },
  )
  // An ordinary guard cannot route administrative commands to a normal app.
  const guardResult = spawnSync(guard, [f.a, '--window'], {
    windowsHide: true,
    input: 'admin-start\n',
    encoding: 'utf8',
    timeout: 5000,
  })
  assert.equal(guardResult.status, 0)
  assert(!guardResult.stdout.split(/\r?\n/).includes('ok'))
  child = spawn(exe, [f.a, String(f.pid)], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const command = async (line) => {
    if (line === 'admin-start') return 'ok'
    child.stdin.write(line + '\n')
    return (await lines.next()).value
  }
  const driver = new AdminWindow(command, async () => {})
  const view = (r) => JSON.parse(r.view.text)
  const action = (v, label, action, extra = {}) => ({
    action,
    observationId: v.observationId,
    ref: label ? v.rows.find((r) => r.label === label).ref : 'e0',
    ...extra,
  })
  const locked = view(await driver.execute({}))
  assert.deepEqual(locked.window.actions, ['elevate'])
  const start = action(locked, null, 'elevate')
  assert.equal(driver.preview(start).effect, 'elevate')
  const ready = view(await driver.execute(start))
  assert(!driver.preview(start))
  const fill = action(ready, 'Draft title', 'fill', { value: '管理员窗口 · 演练' })
  assert.equal(driver.preview(fill).effect, 'admin')
  assert(!driver.preview({ ...fill, action: 'hotkey', keys: ['Ctrl', 'v'] }))
  const filled = await driver.execute(fill)
  assert.equal(filled.status, 'verified')
  assert.equal((await f.check()).text, fill.value)
  assert.equal((await f.check()).bLength, 0)
  assert.equal((await driver.execute(fill)).status, 'stale')
  const click = await driver.execute(action(view(filled), 'Preview', 'click'))
  assert.equal(click.status, 'delivered')
  assert.equal((await f.check()).clicks, 1)
  const changed = action(view(click), 'Draft title', 'clear')
  await f.check('change')
  assert.equal((await driver.execute(changed)).status, 'stale')
  const final = view(await driver.execute({}))
  child.stdin.write('stop\n')
  assert.equal((await driver.execute(action(final, 'Draft title', 'clear'))).status, 'stale')
  assert.equal((await f.check()).text, 'user-edit')
  await f.check('password')
  assert.equal(await command('admin-read'), 'refused')
  let attempts = 0
  const denied = new AdminWindow(
    async () => {
      attempts++
      return 'no'
    },
    async () => {},
  )
  const ask = action(view(await denied.execute({})), null, 'elevate')
  assert.equal((await denied.execute(ask)).denied, true)
  assert.equal((await denied.execute(ask)).status, 'stale')
  assert.equal((await denied.execute({})).denied, true)
  assert.equal(attempts, 1)
  console.log(
    'PASS: UIA admin command path on ordinary WPF, stale edits, cancellation, password denial and mock UAC decline',
  )
} finally {
  child?.stdin.end()
  f.child.stdin.end()
}
