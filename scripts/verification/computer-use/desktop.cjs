// Real Electron utility process and external WPF fixture, never a user's window.
const { app, utilityProcess } = require('electron')
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { once } = require('node:events')
app.disableHardwareAcceleration()
app
  .whenReady()
  .then(async () => {
    const { fixture } = await import('./fixture.mjs')
    const f = await fixture()
    const root = process.env.PHANERIS_CUA_FIXTURE_DIR || join(__dirname, '../../../apps/electron/dist/computer-use')
    const child = utilityProcess.fork(join(root, 'worker.mjs'), [], { stdio: 'pipe' })
    child.stderr.on('data', (chunk) => console.error(String(chunk)))
    const exited = once(child, 'exit')
    const request = async (data) => {
      const next = once(child, 'message')
      child.postMessage(data)
      const [response] = await Promise.race([next, exited])
      assert.equal(response.ok, true, 'worker failed at ' + data.type + ' ' + JSON.stringify(response))
      return response.data
    }
    const execute = (input) => request({ type: 'execute', input })
    try {
      const identity = await request({ type: 'bind', hwnd: f.a })
      assert.equal(identity.target.pid, f.pid)
      const competitor = require('node:child_process').spawnSync(join(root, 'WindowGuard.exe'), [f.b], {
        windowsHide: true, timeout: 3000, input: '',
      })
      assert.equal(competitor.status, 2, 'A second process must not acquire another window')
      await request({ type: 'start', grant: { write: true, vision: true } })
      const observe = async (input = {}) => JSON.parse((await execute(input)).view.text)
      const take = (v, label, action) => ({
        observationId: v.observationId,
        ref: v.rows.find((r) => r.label === label && r.actions.includes(action)).ref,
        action,
      })
      const first = await observe()
      assert(!first.rows.find((r) => r.label === 'Submit')?.ref)
      const fill = { ...take(first, 'Draft title', 'fill'), value: '窗口检查 123\r\n第二行' }
      assert((await request({ type: 'preview', input: fill })).label === 'Draft title')
      const result = await execute(fill)
      assert.equal(result.status, 'verified')
      assert.equal((await execute(fill)).status, 'stale')
      const next = JSON.parse(result.view.text)
      assert.equal((await execute(take(next, 'Preview', 'click'))).status, 'delivered')
      assert.deepEqual(await f.check(), { text: fill.value, clicks: 1, bLength: 0, bClicks: 0, foreground: f.focus })
      const before = await observe()
      await f.check('change')
      assert.equal((await execute({ ...take(before, 'Draft title', 'fill'), value: 'should fail' })).status, 'stale')
      assert.equal((await f.check()).text, 'user-edit')
      const visible = await execute({ screenshot: true })
      assert.ok(visible.view.image?.data)
      assert.ok(
        JSON.parse(visible.view.text).rows.some(
          (row) => row.label === 'Preview' && row.approximateImageXYWH?.length === 4,
        ),
      )
      console.log(
        'Desktop fixture passed: background fill, click, read-back, focus, sibling, stale refs, user edit, image.',
      )
      await f.check('dialog')
      const [exit] = await exited
      assert.equal(exit, 4)
      console.log('Owned dialog revoked control.')
    } finally {
      f.child.stdin.end()
      child.kill()
    }
  })
  .then(
    () => app.exit(0),
    (error) => {
      console.error(error)
      app.exit(1)
    },
  )
setTimeout(() => app.exit(2), 30000)
