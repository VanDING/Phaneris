import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { WindowDriver } from '../../../apps/electron/src/main/computer-use/driver.ts'

const [hwnd, file] = process.argv.slice(2)
const exe = join(import.meta.dirname, '../../../apps/electron/dist/computer-use/WindowGuard.exe')
const info = execFileSync(exe, ['--filter', hwnd], { windowsHide: true, encoding: 'utf8' }).trim().split('|')
assert.equal(info[4], 'explorer')
assert.equal(info[5], 'user')
const guard = spawn(exe, [hwnd, '--app'], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] })
const lines = createInterface({ input: guard.stdout })[Symbol.asyncIterator]()
async function command(value) {
  guard.stdin.write(value + '\n')
  return (await lines.next()).value
}
try {
  assert.equal((await lines.next()).value.split('|')[4], 'explorer')
  const selection = await command('selection')
  assert(selection?.startsWith('Wy'), 'Explorer did not return a selection')
  const files = JSON.parse(Buffer.from(selection, 'base64').toString('utf8'))
  assert(files.length === 1 && files[0].toLowerCase() === file.toLowerCase(), 'Selection mismatch')
  const driver = new WindowDriver(
    { pid: +info[1], hwnd, explorer: true, calculator: false },
    { write: true, vision: true },
    async () => assert.equal(await command('check'), 'ok'),
    command,
  )
  try {
    await driver.start()
    const result = await driver.execute({ screenshot: true })
    const view = JSON.parse(result.view.text)
    assert(view.explorer)
    assert(view.location)
    assert(view.window?.actions.includes('drop_files'), 'No Explorer drop endpoint')
    assert(
      view.rows.some((r) => r.label?.startsWith('sample') && r.actions?.length),
      'No selectable file row',
    )
    console.log('PASS: native File Explorer window, selection, file row, image and drop endpoint')
  } finally {
    await driver.close()
  }
} finally {
  guard.stdin.end()
}
