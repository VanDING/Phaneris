// Production WindowGroup on an isolated pair of WPF windows. Do not enumerate the user's windows or launch programs.
const { app, desktopCapturer, shell } = require('electron')
const { buildSync } = require('esbuild')
const assert = require('node:assert/strict')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { mkdtempSync } = require('node:fs')
app.disableHardwareAcceleration()
app
  .whenReady()
  .then(async () => {
    const root = resolve(__dirname, '../../..')
    const output = join(mkdtempSync(join(tmpdir(), 'phaneris-targets-')), 'group.cjs')
    buildSync({
      entryPoints: [join(root, 'apps/electron/src/main/computer-use/targets.ts')],
      outfile: output,
      platform: 'node',
      bundle: true,
      external: ['electron'],
      define: { __dirname: JSON.stringify(join(root, 'apps/electron/dist')) },
    })
    const { WindowGroup, candidates } = require(output)
    const { fixture } = await import('./fixture.mjs')
    const f = await fixture()
    let sources = [f.a, f.b].map((hwnd) => ({ name: 'Phaneris test form', id: 'window:' + hwnd + ':0' }))
    desktopCapturer.getSources = async () => sources
    let launched
    shell.openPath = async (path) => {
      launched = path
      return ''
    }
    const grant = { write: true, vision: false }
    const view = (r) => JSON.parse(r.view.text)
    const action = (v, label, action, extra = {}) => ({
      observationId: v.observationId,
      ref: v.rows.find((r) => r.label === label).ref,
      action,
      ...extra,
    })
    async function group(desktop, fn) {
      let aborted = false
      const g = new WindowGroup(() => {
        aborted = true
      })
      const dispatch = g.execute.bind(g)
      g.execute = (input, fence = () => true) => dispatch(input, fence)
      try {
        await g.open(desktop)
        await fn(g)
        assert(!aborted)
      } finally {
        g.close()
        await new Promise((r) => setTimeout(r, 250))
      }
    }
    try {
      const [a, b] = await candidates()
      assert(a && b)
      console.log('Testing same-title WPF windows')
      await group(false, async (g) => {
        await g.select(a, false)
        await g.select(b, false)
        g.restrict('w1', true)
        assert.equal(g.writable, false)
        assert(g.labels.every(m => m.readOnly), 'Sibling windows share an application ceiling')
        await g.start(grant)
        g.restrict('w1', false)
        const v = view(await g.execute({ target: 'w2' }))
        assert(!v.rows.some(r => r.ref), 'Selecting another window cannot elevate the grant')
        assert.equal((await g.execute({ action: 'fill', ref: 'e1', value: 'no', observationId: v.observationId })).status, 'stale')
      })
      await group(false, async (g) => {
        await g.select(a, false)
        await g.select(b, false)
        await g.start(grant)
        const list = view(await g.execute({ list: true }))
        assert.deepEqual(
          list.windows.map((w) => w.target),
          ['w1', 'w2'],
        )
        const old = action(view(await g.execute({ target: 'w1' })), 'Draft title', 'fill', { value: 'wrong' })
        const v = view(await g.execute({ target: 'w2' }))
        assert(!(await g.preview(old)))
        const fill = action(v, 'Draft title', 'fill', { value: 'B only' })
        assert.equal((await g.preview(fill)).target, 'w2')
        assert.equal((await g.execute(fill)).status, 'verified')
        assert.equal((await f.check()).text, '')
        assert.equal((await f.check()).bLength, 6)
        assert.equal((await g.execute({ target: 'w3' })).status, 'stale')
        const stopped = action(view(await g.execute({ target: 'w1' })), 'Draft title', 'fill', {
          value: 'after revocation',
        })
        assert.equal((await g.execute(stopped, () => false)).status, 'stale')
        const comparison = view(await g.execute({ targets: ['w1', 'w2'], query: 'Draft title' }))
        assert.deepEqual(comparison.windows.map(w => w.target), ['w1', 'w2'])
        assert(comparison.windows.every(w => w.rows.length && w.rows.every(row => !row.ref && !row.actions)))
        assert.equal((await g.execute(stopped)).status, 'stale')
        assert.equal((await g.execute({ targets: ['w1', 'w3'] })).status, 'refused')
        assert.equal(g.previewWindow, undefined)
        const fresh = view(await g.execute({ target: 'w1', changesOnly: true }))
        assert(fresh.rows.length && !fresh.changedSince)
        assert.equal(view(await g.execute({ target: 'w1', changesOnly: true })).changedSince, fresh.observationId)
        g.invalidate()
        assert(!view(await g.execute({ target: 'w1', changesOnly: true })).changedSince)
        assert.equal((await f.check()).text, '')
      })
      console.log('Testing file delivery and physical cross-window drag')
      await group(false, async (g) => {
        await g.select(a, false)
        await g.select(b, false)
        const file = join(f.dir, 'file-test.txt')
        require('fs').writeFileSync(file, 'example')
        await g.attach([file])
        await g.start({ ...grant, vision: true })
        const catalog = view(await g.execute({ list: true }))
        assert.equal(catalog.files[0].name, 'file-test.txt')
        await f.check('pair')
        // Wait for Windows to finish the monitor/DPI transition before snapshotting.
        await new Promise((r) => setTimeout(r, 550))
        const dest = view(await g.execute({ target: 'w2', screenshot: true }))
        assert(dest.location && dest.window.actions.includes('drop_files'), JSON.stringify(dest.location))
        const drop = {
          action: 'drop_files',
          ref: 'e0',
          files: [catalog.files[0].ref],
          intent: 'import',
          observationId: dest.observationId,
          to: [0.5, 0.72],
        }
        assert.equal((await g.preview(drop))?.effect, 'import')
        await f.check('quiet')
        const result = await g.execute(drop)
        assert.equal(result.status, 'delivered', JSON.stringify(result))
        assert.equal(result.gesture.path.length, 1)
        await new Promise((r) => setTimeout(r, 250))
        assert.equal((await f.check()).bLength, 12)
        assert.equal((await g.execute(drop)).status, 'stale')
        const to = view(await g.execute({ target: 'w2', screenshot: true }))
        const from = view(await g.execute({ target: 'w1', screenshot: true }))
        if (from.location.displays.length > 1) assert.notEqual(from.location.display, to.location.display)
        console.log('Dragging between', from.location.display, 'and', to.location.display)
        const drag = {
          action: 'drag_to',
          ref: 'e0',
          destination: 'w2',
          destinationObservationId: to.observationId,
          observationId: from.observationId,
          from: [0.5, 0.72],
          to: [0.5, 0.72],
        }
        assert(!(await g.preview({ ...drag, destination: 'w1' })))
        assert(!(await g.preview({ ...drag, destinationObservationId: from.observationId })))
        assert.equal((await g.preview(drag))?.effect, 'drag')
        await f.check('quiet')
        const moved = await g.execute(drag)
        assert.equal(moved.status, 'delivered', JSON.stringify(moved))
        assert.equal(g.previewWindow.alias, 'w2')
        assert(moved.gesture.path[0].every(value => value > 0 && value < 1))
        await new Promise((r) => setTimeout(r, 350))
        assert.equal((await f.check()).bLength, 7)
        assert.equal((await g.execute(drag)).status, 'stale')
      })
      await group(false, async (g) => {
        console.log('Testing changed file')
        await g.select(b, false)
        const file = join(f.dir, 'file-test.txt')
        await g.attach([file])
        await g.start({ ...grant, vision: true })
        const catalog = view(await g.execute({ list: true }))
        require('fs').appendFileSync(file, ' changed')
        const dest = view(await g.execute({ target: 'w1', screenshot: true }))
        const drop = {
          action: 'drop_files',
          ref: 'e0',
          files: [catalog.files[0].ref],
          intent: 'move',
          observationId: dest.observationId,
          to: [0.5, 0.72],
        }
        assert.equal((await g.execute(drop)).status, 'stale')
        assert.equal((await f.check()).bLength, 7)
        assert(require('fs').existsSync(file))
      })
      console.log('Testing desktop catalog')
      await group(true, async (g) => {
        await g.start({ ...grant, desktop: true })
        const list = view(await g.execute({ list: true }))
        assert.equal(list.windows.length, 2)
        const program = list.apps.find((p) => p.name === 'notepad')
        assert(program)
        assert(list.apps.some((p) => p.name === 'explorer'))
        const launch = { action: 'launch', observationId: list.observationId, ref: program.ref }
        assert.equal((await g.preview(launch)).effect, 'launch')
        assert.equal((await g.execute(launch)).status, 'delivered')
        assert(launched.toLowerCase().endsWith('notepad.exe'))
        assert.equal((await g.execute(launch)).status, 'stale')
        assert.equal(view(await g.execute({ target: 'w2' })).target, 'w2')
      })
      await group(false, async (g) => {
        console.log('Testing owned dialog')
        await g.select(a, true)
        await g.start(grant)
        assert.equal(view(await g.execute({ list: true })).windows.length, 1)
        await f.check('dialog')
        const modal = (await f.check('modal')).foreground
        sources.push({ name: 'test dialog', id: 'window:' + modal + ':0' })
        const list = view(await g.execute({ list: true }))
        assert.deepEqual(
          list.windows.map((w) => w.title),
          ['Phaneris test form', 'test dialog'],
        )
        assert.equal(view(await g.execute({ target: 'w2' })).target, 'w2')
      })
      const forms = await fixture(true)
      try {
        sources = [{ name: 'Phaneris test form', id: 'window:' + forms.a + ':0' }]
        await group(false, async (g) => {
          console.log('Testing WinForms')
          const [target] = await candidates()
          assert(target, 'WinForms target was not visible')
          await g.select(target, false)
          await g.start(grant)
          async function act(label, op, args = {}) {
            console.log('WinForms', op)
            const v = view(await g.execute({}))
            const row = v.rows.find((r) => r.label === label)
            assert(
              row?.actions?.includes(op),
              op + ' ' + JSON.stringify(v.rows.map((r) => [r.label, r.role, r.actions])),
            )
            const req = action(v, label, op, args)
            const facts = await g.preview(req)
            assert(facts)
            if (op === 'click') assert.equal(facts.effect, 'save')
            const r = await g.execute(req)
            assert(['verified', 'delivered'].includes(r.status), op + ' ' + r.status + ' ' + r.reason)
          }
          const draft = '第一段。\r\n\r\n第二段。'
          await act('Draft', 'fill', { value: draft })
          const proof = await forms.check()
          assert.equal(proof.text, draft)
          assert.equal(proof.clicks, 0)
          await act('Save', 'click')
          assert.equal(require('fs').readFileSync(join(forms.dir, 'saved.txt'), 'utf8'), draft)
        })
      } finally {
        forms.child.stdin.end()
      }
      console.log('PASS: multi-window isolation, exact dialog ownership, desktop catalog and single-use launch refs')
    } finally {
      f.child.stdin.end()
    }
  })
  .then(
    () => app.exit(0),
    (err) => {
      console.error(err)
      app.exit(1)
    },
  )
setTimeout(() => app.exit(2), 145000)
