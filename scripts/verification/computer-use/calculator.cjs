// Opt-in only. The launcher must provide a fresh, disposable Windows Calculator.
const { app, utilityProcess } = require('electron')
const { once } = require('node:events')
const { join } = require('node:path')
const assert = require('node:assert/strict')
app.disableHardwareAcceleration()
app
  .whenReady()
  .then(async () => {
    const hwnd = process.env.PHANERIS_TEST_CALCULATOR
    assert.match(hwnd, /^[1-9]\d*$/)
    const root = process.env.PHANERIS_CUA_FIXTURE_DIR || join(__dirname, '../../../apps/electron/dist/computer-use')
    const child = utilityProcess.fork(join(root, 'worker.mjs'), [], { stdio: 'ignore' })
    const exited = once(child, 'exit')
    async function send(data) {
      const next = once(child, 'message')
      child.postMessage(data)
      const [r] = await Promise.race([next, exited])
      assert.equal(r?.ok, true, data.type + ' interrupted: ' + JSON.stringify(r))
      return r.data
    }
    try {
      const identity = await send({ type: 'bind', hwnd })
      assert(identity.writable && identity.target.calculator)
      await send({ type: 'start', grant: { write: true, vision: false } })
      const observe = async () => JSON.parse((await send({ type: 'execute', input: {} })).view.text)
      let v = await observe()
      const screen = () => v.rows.find((r) => r.role === 'Text' && /^(显示为 |Display is )/i.test(r.label))?.label
      assert.match(screen(), / (0|42)$/)
      const digits = [/^(二|two|2)$/i, /^(三|three|3)$/i, /^(四|four|4)$/i, /^(五|five|5)$/i, /^(六|six|6)$/i]
      for (const a of [6, 2 + Math.floor(Math.random() * 4)]) {
        for (const label of [
          /^(清除|clear)$/i,
          digits[a - 2],
          /^(乘以|multiply by|×)$/i,
          /^(七|seven|7)$/i,
          /^(等于|equals|=)$/i,
        ]) {
          const ref = v.rows.find((r) => r.ref && label.test(r.label))?.ref
          assert(ref)
          const reply = await send({ type: 'execute', input: { observationId: v.observationId, ref, action: 'click' } })
          assert.equal(reply.status, 'delivered')
          assert(reply.view)
          v = JSON.parse(reply.view.text)
        }
        assert(screen().endsWith(' ' + a * 7))
        console.log('PASS: Windows Calculator ' + a + ' x 7, UIA readback ' + screen())
      }
      child.postMessage({ type: 'close' })
      assert.equal((await exited)[0], 0)
    } finally {
      child.kill()
    }
  })
  .then(
    () => app.exit(0),
    (e) => {
      console.error(e)
      app.exit(1)
    },
  )
setTimeout(() => app.exit(2), 60000)
