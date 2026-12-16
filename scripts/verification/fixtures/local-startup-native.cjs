const assert = require('node:assert/strict')
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { _electron } = require('playwright')
const { firstBusinessWindow } = require('./electron-windows.cjs')

;(async () => {
  const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  const env = { ...process.env, PHANERIS_CONFIG_DIR: fixture.config, PHANERIS_RPC_PORT: '0',
    PHANERIS_DISABLE_MESSAGING: '1', PHANERIS_TELEMETRY_ENABLED: '0', NODE_ENV: 'production' }
  for (const key of ['ELECTRON_RUN_AS_NODE', 'VITE_DEV_SERVER_URL', 'PHANERIS_SERVER_URL', 'PHANERIS_SERVER_TOKEN', 'PHANERIS_HEADLESS']) delete env[key]
  const started = Date.now()
  const app = await _electron.launch({ ...(fixture.executablePath ? { executablePath: fixture.executablePath, args: [] }
    : { args: [join(fixture.root, 'apps/electron')] }), cwd: fixture.root, env, timeout: 30000 })
  const errors = [], checks = [], samples = []
  let diagnostics = '', tracing = false, page
  app.process().stderr.on('data', data => { diagnostics += data.toString() })
  // Observe actual server frames before the business window starts requesting.
  // This changes no handler/client behavior and records no message content.
  await app.evaluate(() => {
    const net = process.getBuiltinModule('net'), original = net.Socket.prototype.write
    globalThis.startupRpc = []
    net.Socket.prototype.write = function(chunk, ...args) {
      const data = typeof chunk === 'string' ? chunk : Buffer.isBuffer(chunk) ? chunk.toString('utf8') : ''
      const start = data.indexOf('{"id"')
      if (start >= 0) {
        try {
          const value = JSON.parse(data.slice(start))
          if (value.type === 'response') globalThis.startupRpc.push({ channel: value.channel, at: Date.now(), error: value.error })
        } catch { /* Non-JSON or split network frame. */ }
      }
      return original.call(this, chunk, ...args)
    }
  })
  try {
    page = await firstBusinessWindow(app, { timeout: 60000 })
    const resident = page.getByTestId('resident-assistant-surface')
    assert(await page.locator('.resident-workspace-background:not([inert])').isVisible(), 'Workspace must be interactive at the native handoff')
    assert.equal(await resident.count(), 0)
    checks.push('ordinary-workspace-visible-at-native-handoff')
    page.on('pageerror', error => errors.push(error.message))
    await page.context().tracing.start({ screenshots: true, snapshots: true }); tracing = true
    const rows = page.locator('[data-session-id^="cold-history-"]')
    await rows.first().waitFor({ state: 'attached' })
    const capture = () => page.evaluate(() => [...document.querySelectorAll('[data-session-id^="cold-history-"]')].map(row => ({
      id: row.getAttribute('data-session-id'), icon: row.querySelector('button[aria-haspopup="menu"]')?.innerHTML,
      pending: !!row.querySelector('[data-icon-state]'),
    })))
    samples.push({ phase: 'first-mounted', elapsedMs: Date.now() - started, rows: await capture() })
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll('[data-session-id^="cold-history-"]')]
      return rows.length > 0 && rows.every(row => row.querySelector('button[aria-haspopup="menu"] svg path')
        && !row.querySelector('[data-icon-state]'))
    }, null, { timeout: 10000 })
    samples.push({ phase: 'first-document-settled', elapsedMs: Date.now() - started, rows: await capture() })
    assert(samples[1].rows.every(row => !row.icon.includes('lucide-circle')))
    checks.push('640-completed-sessions-show-real-status-icons-without-navigation')
    await page.screenshot({ path: join(fixture.output, 'cold-startup.png') })
    await page.getByTestId('resident-brand-entry').click()
    const reply = resident.getByText('Resident startup message 79', { exact: true })
    await reply.waitFor({ state: 'visible' })
    assert(await resident.locator('[data-load-earlier-history]').count(), 'Earlier assistant history is available on demand')
    checks.push('titlebar-opens-resident-transcript-with-paged-history')
    await reply.scrollIntoViewIfNeeded()
    const word = await reply.evaluate(element => {
      const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()
      const range = document.createRange()
      range.setStart(text, 0)
      range.setEnd(text, 'Resident'.length)
      const rect = range.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    })
    await page.mouse.dblclick(word.x, word.y)
    assert.equal((await page.evaluate(() => getSelection().toString())).trim(), 'Resident', 'Conversation text remains selectable on desktop')
    const rpc = await app.evaluate(() => globalThis.startupRpc)
    assert(rpc.some(frame => frame.channel === 'sessions:get'), 'Observation must include the initial directory request')
    const permissions = rpc.filter(frame => frame.channel === 'sessions:getPermissionModeState')
    assert(permissions.length <= 2, `Unexpected history-wide permission reconciliation: ${permissions.length}`)
    checks.push('initial-server-frames-have-no-history-wide-permission-fanout')
    const histories = (await page.evaluate(() => window.electronAPI.getSessions())).filter(session => session.id.startsWith('cold-history-'))
    assert.equal(histories.length, 640)
    assert.equal(histories.filter(session => session.llmConnection === 'offline').length, 320)
    assert.equal(histories.filter(session => session.llmConnection === 'removed').length, 320)
    checks.push('native-directory-retains-all-completed-history')
    assert.deepEqual(await page.evaluate(() => window.electronAPI.getAllDrafts()), { 'cold-history-0': { text: 'Unsaved text' } })
    checks.push('native-draft-recovery')
    const resources = await page.evaluate(async root => {
      const [skills, catalog] = await Promise.all([window.electronAPI.getSkills('fixture', root), window.electronAPI.getPlugins('fixture')])
      return { source: skills.find(skill => skill.slug === 'startup-skill')?.source,
        native: catalog.plugins.find(plugin => plugin.name === 'startup-probe')?.skills[0], errors: catalog.errors.length }
    }, fixture.workspace)
    assert.equal(resources.source, 'project')
    assert.equal(resources.errors, 0)
    assert.equal(resources.native?.availability, 'configured')
    assert.equal(resources.native?.description, 'native')
    checks.push('native-resource-worker-keeps-project-overrides-out-of-plugin-roster')
    const milestones = readFileSync(join(fixture.config, 'logs', 'lifecycle.log'), 'utf8').trim().split('\n')
      .map(line => JSON.parse(line)).find(record => record.message.startsWith('Startup milestones'))?.meta
    assert(milestones?.workspaceVisible >= milestones?.workspaceReady)
    assert(milestones.workspaceReady >= milestones.catalogReady && milestones.catalogReady >= milestones.headersReady)
    assert(Object.values(milestones).every(Number.isFinite))
    checks.push('native-startup-diagnostics-only-contain-timings')
    await page.waitForTimeout(1600)
    assert(!existsSync(join(fixture.workspace, 'runtime/backups')))
    checks.push('native-startup-does-not-create-runtime-backups')
    assert.deepEqual(errors, [])
    const identity = await app.evaluate(({ app }) => ({ packaged: app.isPackaged, version: app.getVersion(), executable: process.execPath }))
    assert.equal(identity.packaged, !!fixture.executablePath)
    checks.push('verified-runtime-matches-requested-source-or-package')
    writeFileSync(join(fixture.output, 'local-startup-native.json'), JSON.stringify({ checks, samples, rpc, identity, errors }, null, 2))
  } finally {
    if (tracing) await page.context().tracing.stop({ path: join(fixture.output, 'trace.zip') })
    writeFileSync(join(fixture.output, 'main.log'), diagnostics)
    await app.close()
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
