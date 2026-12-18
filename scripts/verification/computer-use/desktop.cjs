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
        windowsHide: true,
        timeout: 3000,
        input: '',
      })
      assert.equal(competitor.status, 2, 'A second process must not acquire another window')
      await request({ type: 'start', grant: { write: true, vision: true, desktop: true } })
      const observe = async (input = {}) => JSON.parse((await execute(input)).view.text)
      const take = (v, label, action) => ({
        observationId: v.observationId,
        ref: v.rows.find((r) => r.label === label && r.actions.includes(action)).ref,
        action,
      })
      const first = await observe()
      assert(first.rows.find((r) => r.label === 'Submit')?.ref)
      const unchanged = await observe({ changesOnly: true })
      assert.equal(unchanged.changedSince, first.observationId)
      assert.equal(unchanged.rows.length, 0)
      assert(!await request({ type: 'preview', input: { ...take(first, 'Draft title', 'fill'), observationId: unchanged.observationId, value: 'hidden' } }))
      const fill = { ...take(await observe(), 'Draft title', 'fill'), value: '窗口检查 123\r\n第二行' }
      assert((await request({ type: 'preview', input: fill })).role === 'Edit')
      const result = await execute(fill)
      assert.equal(result.status, 'verified')
      assert(result.gesture.path.length > 0)
      assert.equal((await execute(fill)).status, 'stale')
      const next = JSON.parse(result.view.text)
      const clicked = await execute(take(next, 'Preview', 'click'))
      assert.equal(clicked.status, 'delivered')
      assert(clicked.gesture.path.length > 1 && clicked.gesture.path.length <= 25)
      assert(clicked.gesture.path.flat().every(Number.isFinite))
      const { foreground, ...proof } = await f.check()
      assert.deepEqual(proof, { text: fill.value, clicks: 1, bLength: 0, bClicks: 0 })
      // Other apps can switch between themselves while this fixture is running.
      assert(foreground === f.focus || ![f.a, f.b].includes(foreground), 'Background write activated the fixture')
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
      let lastView
      const act = async (action, args = {}, waits = 0) => {
        // This test calls the single-window worker directly, without WindowGroup's
        // foreground input gap. Give the fixture the same quiet interval.
        const foreground = ['activate', 'type', 'press', 'hotkey'].includes(action)
        const before = foreground && await f.check('gap')
        let view = await observe()
        if (action === 'type' && !view.rows.some((row) => row.label === 'Draft title' && row.focused)) {
          // Request a fresh, verified focus before attempting to type. Never replay an input.
          await f.check('focus')
          assert.equal(await act('activate'), 'delivered')
          view = await observe()
        }
        const d = { ...take(view, 'Draft title', action), ...args }
        const effect = await request({ type: 'preview', input: d })
        assert.ok(effect, 'No effect for ' + action)
        const result = await execute(d)
        // Only fresh attempts after a pre-dispatch rejection. Never replay a
        // delivered or uncertain input, or continue if fixture contents changed.
        const interrupted = result.status === 'stale' ||
          (result.status === 'refused' && ['notready', 'input'].includes(result.reason))
        if (foreground && interrupted && waits < 2) {
          const current = await f.check('quiet')
          assert.equal(current.text, before.text)
          assert.equal(current.clicks, before.clicks)
          assert.equal(current.bLength, before.bLength)
          assert.equal(current.bClicks, before.bClicks)
          return act(action, args, waits + 1)
        }
        console.log(action, result.status, result.reason ?? '')
        lastView = result.view ? JSON.parse(result.view.text) : undefined
        return result.status
      }
      assert.equal(await act('append', { value: '。追加' }), 'verified')
      assert.equal((await f.check()).text, 'user-edit。追加')
      assert.equal(await act('clear'), 'verified')
      const long = '新的一段。'.repeat(850)
      assert.equal(await act('fill', { value: long }), 'verified')
      assert.equal((await f.check()).text, long)
      assert.equal(await act('fill', { value: 'AB' }), 'verified')
      await f.check('focus')
      assert.equal(await act('activate'), 'delivered')
      assert.equal(await act('press', { key: 'home' }), 'delivered')
      assert.equal(await act('press', { key: 'right' }), 'delivered')
      assert.equal(await act('type', { text: '正文' }), 'verified')
      assert.equal((await f.check()).text, 'A正文B')
      assert.equal(await act('hotkey', { keys: ['ctrl', 'a'] }), 'delivered')
      assert.equal(await act('type', { text: '已替换' }), 'verified')
      assert.equal((await f.check()).text, '已替换')
      const original = await f.check()
      assert.equal(original.clicks, 1)
      // Freeze the reference returned by the verified write, before moving the caret.
      const focused = view => view?.rows.some(row => row.label === 'Draft title' && row.focused)
      if (!focused(lastView)) {
        await f.check('focus')
        assert.equal(await act('activate'), 'delivered')
      }
      assert(focused(lastView))
      const frozen = take(lastView, 'Draft title', 'type')
      await request({ type: 'preview', input: { ...frozen, text: 'not inserted' } })
      await f.check('move')
      assert.equal((await execute({ ...frozen, text: 'not inserted' })).status, 'stale')
      assert.equal((await f.check()).text, original.text)
      assert.equal(await act('press', { key: 'Enter' }), 'delivered')
      assert.equal((await f.check('ctrl')).clicks, 2)
      assert.equal(await act('hotkey', { keys: ['Ctrl', 'Enter'] }), 'delivered')
      assert.equal((await f.check()).clicks, 3)
      console.log('Testing screenshot-relative drag')
      await f.check('focus')
      const visual = await observe({ screenshot: true })
      const [x, y, w, h] = visual.rows.find((r) => r.label === 'Draft title').approximateImageXYWH
      assert(visual.window.actions.includes('drag'))
      const drag = {
        action: 'drag',
        observationId: visual.observationId,
        ref: visual.window.ref,
        from: [(x + w * 0.35) / visual.imageWidth, (y + h * 0.5) / visual.imageHeight],
        to: [(x + w * 0.6) / visual.imageWidth, (y + h * 0.5) / visual.imageHeight],
      }
      assert.equal((await request({ type: 'preview', input: drag })).foreground, true)
      assert.equal((await execute(drag)).status, 'delivered')
      assert.equal((await f.check()).bLength, 0)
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
setTimeout(() => app.exit(2), 145000)
