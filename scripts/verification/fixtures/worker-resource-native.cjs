const assert = require('node:assert/strict')
const { readFileSync, writeFileSync } = require('node:fs')
const { dirname, join } = require('node:path')
const { _electron } = require('playwright')
const { firstBusinessWindow } = require('./electron-windows.cjs')

;(async () => {
  const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  const env = { ...process.env, PHANERIS_CONFIG_DIR: fixture.config, PHANERIS_DISABLE_MESSAGING: '1',
    PHANERIS_RPC_PORT: '0', PHANERIS_TELEMETRY_ENABLED: '0', NODE_ENV: 'production' }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.VITE_DEV_SERVER_URL
  const app = await _electron.launch({ executablePath: fixture.executable, args: [], cwd: dirname(fixture.executable), env })
  let page
  try {
    page = await firstBusinessWindow(app, { timeout: 60_000 })
    await page.waitForFunction(() => document.documentElement.dataset.clientPlatform === 'electron')
    const statuses = []
    for (const expected of fixture.sessions) {
      await page.evaluate(id => window.dispatchEvent(new CustomEvent('phaneris-navigate', { detail: { route: `allSessions/session/${id}` } })), expected.sessionId)
      const status = page.getByTestId('assistant-assignment-status')
      const text = expected.status === 'read' ? /^(Resource read verified|已核实资料读取)$/ : /^(Resource read unverified|资料读取未核实)$/
      await status.getByText(text).waitFor({ state: 'visible' })
      assert((await status.innerText()).includes(expected.uri))
      statuses.push(await status.innerText())
      await page.screenshot({ path: join(fixture.output, `native-worker-resource-${expected.status}.png`) })
    }
    writeFileSync(join(fixture.output, 'native-worker-resource.json'), JSON.stringify({ executable: fixture.executable, statuses }, null, 2) + '\n')
  } catch (error) {
    if (page) await page.screenshot({ path: join(fixture.output, 'native-worker-failure.png') }).catch(() => {})
    throw error
  } finally { await app.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
