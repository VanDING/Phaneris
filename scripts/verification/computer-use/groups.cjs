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
        assert.equal((await f.check()).text, '')
      })
      console.log('Testing desktop catalog')
      await group(true, async (g) => {
        await g.start({ ...grant, desktop: true })
        const list = view(await g.execute({ list: true }))
        assert.equal(list.windows.length, 2)
        const program = list.apps.find((p) => p.name === 'notepad')
        assert(program)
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
setTimeout(() => app.exit(2), 80000)
