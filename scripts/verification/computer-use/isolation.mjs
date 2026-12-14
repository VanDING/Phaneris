import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { openBounded, WindowDriver } from '../../../apps/electron/src/main/computer-use/driver.ts'

const f = await fixture()
const target = { pid: f.pid, hwnd: f.a, calculator: false }
const grant = { write: false, vision: false }
const session = 'bounded-denied'
const native = openBounded(target, grant)
try {
  await native.startSession({ session })
  const read = (hwnd) =>
    native.getWindowState({ session, pid: f.pid, windowId: BigInt(hwnd), includeScreenshot: false })
  assert.equal((await read(f.a)).windowId, BigInt(f.a))
  await assert.rejects(read(f.b), (e) => e.inner?.errorCode === 'bounded_resource_outside_manifest')
  const desktop = await native.getDesktopState({ session, includeScreenshot: false })
  assert(desktop.isError && desktop.errorCode === 'permission_denied' && !desktop.images.length)
  const write = await native.callTool(
    'set_value',
    JSON.stringify({
      session,
      pid: f.pid,
      window_id: Number(f.a),
      element_token: 'unused',
      value: 'forbidden',
      delivery_mode: 'background',
    }),
  )
  assert(write.isError && /permission|bounded/.test(write.errorCode))
  assert.equal((await f.check()).text, '')
  await native.endSession({ session })
  const driver = new WindowDriver(target, grant, async () => {})
  try {
    await driver.start()
    const r = await driver.execute({ screenshot: true })
    assert(!r.view.image)
    assert(!JSON.parse(r.view.text).rows.some((row) => row.ref))
    await f.check('password')
    await assert.rejects(driver.execute({}), /Protected input/)
    console.log('PASS: bounded sibling, desktop, write and password denial, read-only isolation')
  } finally {
    await driver.close()
  }
} finally {
  f.child.stdin.end()
  await native.shutdown()
}
