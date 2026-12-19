import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { verificationWorkflow } from './verification-artifacts'
import { gotoWithRetry, launchWorkflowBrowser, waitForBrowserCondition } from './workflow-browser'
import { startProcess, testSecret } from './fixtures/governance-process-support'

// Exercise workspace navigation while the assistant's metadata request is held.
await verificationWorkflow('navigation-startup', async run => {
  const root = resolve(import.meta.dir, '../..'), config = join(run.directory, 'config'); mkdirSync(config)
  if (process.env.PHANERIS_NAVIGATION_SKIP_BUILD !== '1') {
    const build = Bun.spawn([process.execPath, 'run', 'webui:build'], { cwd: root, stdout: 'pipe', stderr: 'pipe' })
    const [stdout, stderr, code] = await Promise.all([new Response(build.stdout).text(), new Response(build.stderr).text(), build.exited])
    writeFileSync(join(run.directory, 'build.log'), stdout + stderr); assert.equal(code, 0)
  }
  const dist = join(root, 'apps/webui/dist')
  run.json('build-hashes.json', Object.fromEntries(readdirSync(dist, { recursive: true, encoding: 'utf8' }).map(String).filter(file => /\.(js|css|html|wasm)$/.test(file)).map(file => [file.replaceAll('\\', '/'), createHash('sha256').update(readFileSync(join(dist, file))).digest('hex')])))
  const child = await startProcess({ config, entry: join(import.meta.dir, 'fixtures/planning-performance-server.ts'), extra: { PHANERIS_C02_SIZE: '4', PHANERIS_NAVIGATION_UI: '1' } })
  const launched = await launchWorkflowBrowser(), base = child.url.replace(/^ws/, 'http')
  const checks: string[] = [], failures: unknown[] = [], errors: string[] = []
  const control = async (command: string) => {
    const response = await fetch(base + '/__planning', { method: 'POST', headers: { authorization: `Bearer ${testSecret}`, 'content-type': 'application/json' }, body: JSON.stringify({ command }), signal: AbortSignal.timeout(10_000) })
    assert(response.ok); return response.json() as Promise<{ residentBlocked: number }>
  }
  const launchPaths = {
    'delayed-project-click': '/',
    'last-explicit-navigation-wins': '/',
    'project-deep-link': '/?sv=2&route=projects',
    'bare-default-workspace': '/',
    'unsupported-session-link': '/?sv=1&route=allSessions/session/planning-00000',
    'all-sessions-root': '/?sv=2&route=allSessions',
    'explicit-session-before-resident': '/?sv=2&route=allSessions/session/planning-00000',
    'empty-workspace': '/?workspace=other',
  }
  try {
    for (const [id, path] of Object.entries(launchPaths)) {
      const context = await launched.browser.newContext({ viewport: { width: 1600, height: 900 }, reducedMotion: 'reduce' })
      const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message))
      const historyReads = new Set<string>()
      page.on('websocket', socket => socket.on('framesent', frame => {
        if (typeof frame.payload !== 'string') return
        try {
          const message = JSON.parse(frame.payload)
          if (message.type === 'request' && message.channel === 'sessions:readHistory') historyReads.add(message.args[0])
        } catch { /* Ignore non-RPC frames. */ }
      }))
      try {
        await control('hold-resident')
        await context.addInitScript(restoreSession => {
          localStorage.setItem('i18nextLng', 'en')
          if (restoreSession) localStorage.setItem('phaneris-last-selected-session-id:planning', JSON.stringify('planning-00001'))
        }, id === 'all-sessions-root' || id === 'unsupported-session-link')
        assert((await context.request.post(base + '/api/auth', { data: { password: testSecret } })).ok())
        await gotoWithRetry(page, base + path)
        await page.getByTestId('app-splash').waitFor({ state: 'hidden', timeout: 30_000 })
        const until = Date.now() + 10_000
        while (!(await control('metrics')).residentBlocked) { assert(Date.now() < until); await Bun.sleep(25) }
        const sessionStart = id === 'bare-default-workspace' || id === 'all-sessions-root' || id === 'explicit-session-before-resident' || id === 'unsupported-session-link'
        let ordinaryRoute: string | null = null
        if (sessionStart) {
          await page.waitForURL(url => url.searchParams.get('route')?.startsWith('allSessions/session/') === true, { timeout: 5000 })
          ordinaryRoute = new URL(page.url()).searchParams.get('route')!
          const selectedId = ordinaryRoute.split('/').at(-1)!
          const visibleSessionIds = await page.evaluate(async () => (await window.electronAPI.getSessions())
            .filter(session => !session.hidden && !session.isArchived && !session.sessionKind).map(session => session.id))
          assert(visibleSessionIds.includes(selectedId), 'Startup selects a visible ordinary session')
          if (id === 'all-sessions-root' || id === 'unsupported-session-link') assert.equal(selectedId, 'planning-00001')
          if (id === 'explicit-session-before-resident') assert.equal(selectedId, 'planning-00000')
          const ordinaryUntil = Date.now() + 5000
          while (!historyReads.has(selectedId)) { assert(Date.now() < ordinaryUntil, 'Ordinary session must open while resident metadata is blocked'); await Bun.sleep(25) }
        } else if (id === 'empty-workspace') {
          await page.getByText('No session selected', { exact: true }).waitFor()
        }
        if (id === 'last-explicit-navigation-wins') await page.evaluate(() => window.dispatchEvent(new CustomEvent('phaneris-navigate', { detail: { route: 'calendar' } })))
        if (id === 'delayed-project-click' || id === 'last-explicit-navigation-wins') {
          await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Projects', exact: true }).click()
        }
        await control('release-resident')
        await waitForBrowserCondition(page, async () => (await window.electronAPI.getTransportConnectionState()).status === 'connected')
        await page.waitForTimeout(800)
        const surface = page.getByTestId('resident-assistant-surface')
        assert.equal(await surface.count(), 0)
        if (sessionStart) {
          assert.equal(new URL(page.url()).searchParams.get('route'), ordinaryRoute)
          if (id === 'unsupported-session-link') assert(!historyReads.has('planning-00000'), 'An unsupported route must not even prefetch history')
          if (id === 'bare-default-workspace') {
            const resident = await page.evaluate(() => window.electronAPI.getResidentAssistantMetadata('planning'))
            assert(!historyReads.has(resident.id), 'Workspace startup must not fetch assistant history')
            await page.getByTestId('resident-brand-entry').click()
            await surface.waitFor({ state: 'visible' })
            assert.equal(await surface.getAttribute('data-resident-route'), 'allSessions/session/' + resident.id)
            await surface.getByTestId('resident-close').click()
            await surface.waitFor({ state: 'detached' })
            assert.equal(new URL(page.url()).searchParams.get('route'), ordinaryRoute)
            await gotoWithRetry(page, base + '/?sv=2&route=allSessions/session/' + encodeURIComponent(resident.id))
            await surface.waitFor({ state: 'visible' })
            assert.equal(await surface.getAttribute('data-resident-route'), 'allSessions/session/' + resident.id)
            checks.push('explicit-assistant-deep-link')
          }
        } else if (id === 'empty-workspace') {
          await page.getByText('No session selected', { exact: true }).waitFor()
          await page.getByTestId('resident-brand-entry').click()
          await surface.waitFor({ state: 'visible' })
          await page.locator('[data-workspace-switcher="topbar"]').click()
          await page.getByRole('menuitem', { name: /C02 workspace/ }).click()
          await surface.waitFor({ state: 'detached' })
          await page.waitForURL(url => url.searchParams.get('route')?.startsWith('allSessions/session/planning-') === true, { timeout: 5000 })
          assert(await page.locator('.resident-workspace-background:not([inert])').isVisible())
          checks.push('switch-from-assistant-to-ordinary-workspace')
          await page.locator('[data-workspace-switcher="topbar"]').click()
          await page.getByRole('menuitem', { name: /C02 other/ }).click()
          await page.getByText('No session selected', { exact: true }).waitFor({ timeout: 5000 })
          assert.equal(await surface.count(), 0)
        } else {
          await page.getByText('No projects yet', { exact: true }).waitFor({ state: 'visible', timeout: 5000 })
        }
        checks.push(id)
      } catch (error) { failures.push({ id, error: String(error) }) }
      finally {
        run.json(id + '.json', { url: page.url(), text: await page.locator('body').innerText().catch(() => ''), errors })
        await page.screenshot({ path: join(run.directory, id + '.png'), fullPage: true }).catch(() => {})
        await context.close()
      }
    }
    run.json('scenarios.json', { checks, failures, errors }); assert.deepEqual(errors, []); assert.equal(failures.length, 0, JSON.stringify(failures))
    run.complete(checks, ['Real production WebUI and Host; Electron native window input is not covered.'])
  } finally { await control('release-resident').catch(() => {}); await launched.close(); writeFileSync(join(run.directory, 'server.log'), child.stdout() + child.stderr()); await child.stop() }
})
