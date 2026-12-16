const { _electron } = require('playwright')
const assert = require('node:assert/strict')
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

// Playwright exposes both WebContents as pages. Their creation order can vary.
async function startupPage(application) {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    const page = application.windows().find(page => /\/startup\.html(?:[?#]|$)/.test(page.url()))
    if (page) return page
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  throw new Error('The startup view did not load')
}

function covered({ BrowserWindow }) {
  const { primary, overlay, targets } = globalThis.startupTest
  return primary === targets[0] && primary.isVisible() && primary.getOpacity() === 1
    && primary.contentView.children.some(child => child.webContents === overlay && child.getVisible())
    && targets.slice(1).every(window => !window.isVisible())
    && BrowserWindow.getAllWindows().length === targets.length
}

// Read the actual running shader, without a diagnostic API in the product.
function loadingState() {
  const canvas = document.querySelector('canvas')
  const gl = canvas?.getContext('webgl2')
  const program = gl?.getParameter(gl.CURRENT_PROGRAM)
  if (!program) return null
  const uniform = name => gl.getUniform(program, gl.getUniformLocation(program, name))
  const grid = uniform('uGrid'), cell = uniform('uCell'), origin = uniform('uOrigin'), size = uniform('uResolution')
  return { visibility: uniform('uLoading'), breath: uniform('uLoadingBreath'), color: Array.from(uniform('uLoadingColor')),
    glyphs: Array.from({ length: 7 }, (_, i) => uniform(`uLoadingGlyphs[${i}]`)),
    cols: grid[0], rows: grid[1], dx: origin[0] + grid[0] * cell[0] / 2 - size[0] / 2,
    dy: origin[1] + grid[1] * cell[1] / 2 - size[1] / 2,
    background: Array.from(uniform('uBase')) }
}

;(async () => {
  const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  const checks = [], samples = [], errors = []
  for (const scene of ['slow', 'fast', 'reduced', 'no-webgl', 'context-lost', 'no-animation-end', 'multiple', 'multiple-late', 'minimized', 'cancel', 'crash']) {
    const profile = join(fixture.output, scene); mkdirSync(profile)
    const env = { ...process.env, PHANERIS_CONFIG_DIR: profile }
    delete env.ELECTRON_RUN_AS_NODE; delete env.VITE_DEV_SERVER_URL
    const dark = ['fast', 'reduced', 'no-webgl'].includes(scene)
    const paper = dark ? 'rgb(8, 9, 10)' : 'rgb(255, 255, 255)'
    const args = [fixture.entry]
    if (dark) args.push('--dark-startup')
    if (scene === 'no-webgl') args.push('--no-webgl')
    const application = await _electron.launch({ args, env, timeout: 30000 })
    const nativeProcess = application.process()
    let nativeLog = ''
    nativeProcess.stderr.on('data', data => { nativeLog += data.toString() })
    let tracing = false
    try {
      const page = await startupPage(application)
      page.on('pageerror', error => errors.push({ scene, message: error.message }))
      if (scene === 'slow') { await page.context().tracing.start({ screenshots: true, snapshots: true }); tracing = true }
      await page.emulateMedia({ reducedMotion: scene === 'reduced' ? 'reduce' : 'no-preference' })
      await page.locator('[data-startup-phase="loading"]').waitFor()
      const native = await application.browserWindow(page)
      await page.waitForFunction(() => document.querySelector('canvas'))
      assert(await native.evaluate(window => window.isVisible() || new Promise(resolve => window.once('show', () => resolve(true)))))
      await page.evaluate(() => { window.startupCanvas = document.querySelector('canvas') })
      const isolated = await page.evaluate(() => ({ node: typeof window.require, api: typeof window.electronAPI,
        paper: getComputedStyle(document.querySelector('.startup-surface')).backgroundColor,
        logo: !!document.querySelector('[data-testid="startup-logo"]'), overflow: document.body.scrollWidth > innerWidth }))
      assert.deepEqual(isolated, { node: 'undefined', api: 'undefined', paper, logo: false, overflow: false })
      assert.equal(new URL(page.url()).search, dark ? '?theme=dark' : '?theme=light')
      if (scene !== 'no-webgl') {
        await page.waitForFunction(loadingState)
        const word = await page.evaluate(loadingState)
        assert.equal(word.visibility, 1)
        assert.deepEqual(word.glyphs, [11, 14, 0, 3, 8, 13, 6])
        assert(Math.abs(word.dx) <= 1 && Math.abs(word.dy) <= 1 && word.cols % 2 && word.rows % 2)
        assert.deepEqual(word.color.map(value => Math.round(value * 255)), dark ? [225, 210, 255] : [76, 41, 111])
        assert.deepEqual(word.background.map(value => Math.round(value * 255)), dark ? [161, 150, 186] : [118, 106, 131])
      }
      if (scene === 'cancel') {
        const closed = new Promise(resolve => nativeProcess.once('exit', resolve))
        await native.evaluate(window => window.close())
        await closed
        checks.push('closing the startup surface cancels the process'); continue
      }
      if (scene === 'slow') {
        const size = await native.evaluate(window => {
          window.setBounds({ x: 34, y: 48, width: 964, height: 654 })
          return window.getContentSize()
        })
        await page.waitForFunction(([width, height]) => innerWidth === width && innerHeight === height, size)
      }
      const initialBounds = await native.evaluate(window => window.getBounds())
      await application.evaluate(async () => globalThis.startupTest.create(1))
      if (scene.startsWith('multiple')) await application.evaluate(async () => globalThis.startupTest.create(1))
      assert(await application.evaluate(covered))
      assert(await application.evaluate(() => {
        const { presentation, targets } = globalThis.startupTest
        return presentation.focusPending(targets.at(-1))
      }))
      assert(await application.evaluate(covered))
      assert.equal(await application.evaluate(() => globalThis.startupTest.presentation.ready(-100)), false)
      assert.equal(await application.evaluate(() => {
        const { presentation, overlay } = globalThis.startupTest
        return presentation.ready(overlay.id)
      }), false, 'The unprivileged overlay cannot declare the workspace ready')
      if (scene === 'slow') {
        await page.waitForTimeout(700)
        assert.equal(await page.locator('[data-testid="startup-logo"]').count(), 0)
        await page.screenshot({ path: join(fixture.output, 'white-loading.png') })
        const first = await page.screenshot()
        await page.waitForTimeout(180)
        assert.notDeepEqual(await page.screenshot(), first, 'The loading background must animate')
        const wordSamples = []
        for (let i = 0; i < 32; i++) {
          wordSamples.push(await page.evaluate(loadingState))
          await page.waitForTimeout(110)
        }
        const breaths = wordSamples.map(value => value.breath)
        assert(Math.min(...breaths) < 0.32 && Math.max(...breaths) > 0.62)
        assert(wordSamples.every(value => value.visibility === 1 && value.glyphs.join() === '11,14,0,3,8,13,6'))
        await page.mouse.move(800, 500); await page.mouse.click(800, 500)
        assert.deepEqual((await page.evaluate(loadingState)).glyphs, [11, 14, 0, 3, 8, 13, 6])
        writeFileSync(join(fixture.output, 'loading-word.json'), JSON.stringify(wordSamples, null, 2))
        checks.push('slow backend retains a centered deep-violet LOADING word with a 3.2-second breath and unchanged background')
      }
      if (scene === 'no-webgl') {
        assert.equal(await page.evaluate(() => document.querySelector('canvas').getContext('webgl2')), null)
        await page.locator('.startup-fallback').waitFor()
        await page.getByTestId('startup-loading-fallback').waitFor()
        assert.equal(await page.getByTestId('startup-loading-fallback').textContent(), 'LOADING')
        assert.equal(await page.getByTestId('startup-loading-fallback').evaluate(node => getComputedStyle(node).color), 'rgb(225, 210, 255)')
        assert.equal(await page.locator('.startup-fallback').evaluate(node => getComputedStyle(node).color), 'rgb(161, 150, 186)')
        await page.screenshot({ path: join(fixture.output, 'webgl-fallback.png') })
      }
      if (scene === 'context-lost') {
        await page.evaluate(() => document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
        await page.locator('.startup-fallback').waitFor()
        await page.locator('canvas').waitFor({ state: 'detached' })
        await page.getByTestId('startup-loading-fallback').waitFor()
        assert.equal(await page.getByTestId('startup-loading-fallback').evaluate(node => getComputedStyle(node).color), 'rgb(76, 41, 111)')
        await page.evaluate(() => { window.startupCanvas = null })
      }
      if (scene === 'reduced') {
        await page.waitForTimeout(200)
        const still = await page.screenshot()
        await page.waitForTimeout(180)
        assert.deepEqual(await page.screenshot(), still, 'Reduced motion must retain a static character frame')
      }
      if (scene === 'multiple') {
        assert.equal(await application.evaluate(() => {
          const { presentation, targets } = globalThis.startupTest
          return presentation.ready(targets[1].webContents.id)
        }), true)
        assert.equal(await page.locator('[data-testid="startup-logo"]').count(), 0)
      }
      if (scene === 'crash') {
        await application.evaluate(() => globalThis.startupTest.overlay.forcefullyCrashRenderer())
      } else {
        if (scene === 'minimized') await native.evaluate(window => window.minimize())
        if (scene === 'no-animation-end') {
          await page.evaluate(() => document.addEventListener('animationend', event => event.stopPropagation(), true))
        }
        const closed = page.waitForEvent('close', { timeout: 15000 })
        const start = Date.now()
        await application.evaluate(() => {
          const { presentation, targets } = globalThis.startupTest
          // Leave the inspector evaluation before starting the native animation.
          setTimeout(() => { globalThis.startupTest.readyResult = presentation.ready(targets[0].webContents.id) }, 50)
        })
        if (scene === 'minimized') {
          await page.waitForTimeout(200)
          assert.equal(await page.locator('[data-testid="startup-logo"]').count(), 0)
          assert(await native.evaluate(window => window.isMinimized()))
          await native.evaluate(window => window.restore())
        }
        if (scene !== 'reduced') {
          await page.locator('[data-startup-phase="revealing"]').waitFor()
          const entrance = await page.locator('.startup-ink').evaluate(node => node.getAnimations()[0].effect.getComputedTiming().endTime)
          assert(entrance > 200 && entrance <= 500, 'Include the loading fade but cap logo entry at 500ms')
          assert(await page.evaluate(() => window.startupCanvas === document.querySelector('canvas')))
          assert.equal(await page.getByTestId('startup-logo').evaluate(node => getComputedStyle(node).color),
            dark ? 'rgb(177, 148, 223)' : 'rgb(120, 81, 169)')
          assert(await application.evaluate(covered))
          if (scene === 'slow') {
            await page.evaluate(() => {
              for (const animation of document.querySelector('[data-testid="startup-logo"]').getAnimations({ subtree: true })) {
                animation.pause(); animation.currentTime = 180
              }
            })
            await page.screenshot({ path: join(fixture.output, 'white-logo-trace.png') })
            await page.evaluate(() => {
              for (const animation of document.querySelector('[data-testid="startup-logo"]').getAnimations({ subtree: true })) animation.currentTime = 400
            })
            await page.screenshot({ path: join(fixture.output, 'white-logo-fill.png') })
            await page.evaluate(() => {
              const surface = document.querySelector('.startup-surface')
              surface.addEventListener('animationstart', event => {
                if (event.target !== surface) return
                const fade = surface.getAnimations()[0]
                if (fade.effect.getComputedTiming().endTime > 160) throw new Error('Startup fade exceeds 160ms')
                fade.pause()
                fade.currentTime = fade.effect.getTiming().duration / 2
              })
              for (const animation of document.querySelector('[data-testid="startup-logo"]').getAnimations({ subtree: true })) {
                animation.currentTime = 0; animation.play()
              }
            })
            await page.waitForFunction(() => document.querySelector('.startup-surface').getAnimations()[0]?.playState === 'paused')
            const fade = await page.evaluate(() => ({
              opacity: Number(getComputedStyle(document.querySelector('.startup-surface')).opacity),
              html: getComputedStyle(document.documentElement).backgroundColor,
              body: getComputedStyle(document.body).backgroundColor,
            }))
            assert(fade.opacity > 0 && fade.opacity < 1)
            assert.equal(fade.html, 'rgba(0, 0, 0, 0)')
            assert.equal(fade.body, 'rgba(0, 0, 0, 0)')
            assert(await application.evaluate(covered), 'Only the overlay should fade, never the native window')
            checks.push('transparent document reveals the workspace inside a fully opaque frame')
            await page.evaluate(() => document.querySelector('.startup-surface').getAnimations()[0].play())
          }
          if (scene === 'no-webgl' || scene === 'context-lost') {
            await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-testid="startup-loading-fallback"]')).opacity === '0')
          } else await page.waitForFunction(() => {
            const gl = document.querySelector('canvas').getContext('webgl2'), program = gl.getParameter(gl.CURRENT_PROGRAM)
            return gl.getUniform(program, gl.getUniformLocation(program, 'uLoading')) === 0
          })
        }
        await closed
        const elapsed = Date.now() - start
        console.log(JSON.stringify({ scene, elapsed }))
        if (scene === 'reduced') assert(elapsed < 1500, 'Reduced motion must not wait for the logo animation')
        else if (scene !== 'slow') assert(elapsed >= 640, `${scene}: Handoff must wait for the mark and exit fade (${elapsed}ms)`)
        samples.push({ scene, elapsed, logoClockControlled: scene === 'slow', webglCapabilityEmulated: scene === 'no-webgl', isolated })
      }
      const deadline = Date.now() + 10000
      while (!await application.evaluate(() => globalThis.startupTest.overlay.isDestroyed())) {
        assert(Date.now() < deadline); await new Promise(resolve => setTimeout(resolve, 30))
      }
      assert.deepEqual(await native.evaluate(window => window.getBounds()), initialBounds)
      assert(await native.evaluate(window => window.isVisible() && window.getOpacity() === 1 && window.contentView.children.length === 0))
      if (scene !== 'crash') assert.equal(await application.evaluate(() => globalThis.startupTest.readyResult), true)
      if (scene === 'multiple-late') {
        assert.equal(await application.evaluate(() => globalThis.startupTest.targets[1].isVisible()), false)
        assert.equal(await application.evaluate(() => {
          const { presentation, targets } = globalThis.startupTest
          return presentation.ready(targets[1].webContents.id)
        }), true)
      }
      assert(await application.evaluate(() => globalThis.startupTest.targets.every(window => window.isVisible())))
      assert(await application.evaluate(() => globalThis.startupTest.settled))
      assert.equal(await application.evaluate(() => globalThis.startupTest.presentation.ready(-100)), false)
      checks.push(`${scene}: same native window and bounds, continuous canvas, isolated overlay released`)
      if (tracing) { await page.context().tracing.stop({ path: join(fixture.output, 'startup-trace.zip') }); tracing = false }
    } finally {
      writeFileSync(join(fixture.output, `${scene}-native.log`), nativeLog)
      if (tracing) await application.context().tracing.stop({ path: join(fixture.output, 'failure-trace.zip') })
      if (nativeProcess.exitCode === null) await application.close()
    }
  }
  // Exercise the real main/preload/App readiness path with disposable profiles.
  for (const mode of ['dark-workspace', 'light-onboarding', 'system-workspace']) {
    const profile = join(fixture.output, mode), workspace = join(profile, 'workspace')
    mkdirSync(workspace, { recursive: true })
    writeFileSync(join(profile, 'config.json'), JSON.stringify({
      workspaces: [{ id: 'startup-fixture', name: 'Startup workspace', rootPath: workspace, createdAt: 1 }],
      activeWorkspaceId: 'startup-fixture', activeSessionId: null, setupDeferred: mode !== 'light-onboarding', llmConnections: [],
      themeMode: mode.split('-')[0], colorTheme: 'default', themeFont: 'inter',
    }))
    if (mode === 'dark-workspace') {
      writeFileSync(join(profile, 'window-state.json'), JSON.stringify({ windows: [
        { type: 'main', workspaceId: 'removed', bounds: { x: 0, y: 0, width: 800, height: 600 } },
        { type: 'main', workspaceId: 'startup-fixture', bounds: { x: 40, y: 40, width: 980, height: 680 }, maximized: true },
      ] }))
    }
    const env = { ...process.env, PHANERIS_CONFIG_DIR: profile, PHANERIS_RPC_PORT: '0', PHANERIS_DISABLE_MESSAGING: '1',
      PHANERIS_TELEMETRY_ENABLED: '0', NODE_ENV: 'production' }
    delete env.ELECTRON_RUN_AS_NODE; delete env.VITE_DEV_SERVER_URL; delete env.PHANERIS_SERVER_URL
    const application = await _electron.launch({ args: [join(fixture.root, 'apps/electron')], cwd: fixture.root, env, timeout: 60000 })
    let diagnostics = ''
    application.process().stderr.on('data', data => { diagnostics += data.toString() })
    try {
      const startup = await startupPage(application)
      const dark = mode === 'system-workspace'
        ? await application.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors)
        : mode === 'dark-workspace'
      await startup.locator('[data-startup-phase="loading"]').waitFor()
      const frame = await application.browserWindow(startup)
      const initialId = await frame.evaluate(async window => {
        if (!window.isVisible()) await new Promise(resolve => window.once('show', resolve))
        return window.id
      })
      if (mode === 'dark-workspace') assert(await frame.evaluate(window => window.isMaximized()))
      assert.deepEqual(await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(w => w.id)), [initialId])
      const revealing = startup.locator('[data-startup-phase="revealing"]').waitFor({ timeout: 60000 })
      const initial = await startup.evaluate(() => {
        window.startupCanvas = document.querySelector('canvas')
        return { logo: !!document.querySelector('[data-testid="startup-logo"]'),
          paper: getComputedStyle(document.querySelector('.startup-surface')).backgroundColor }
      })
      assert.deepEqual(initial, { logo: false, paper: dark ? 'rgb(8, 9, 10)' : 'rgb(255, 255, 255)' })
      if (mode === 'dark-workspace') await startup.screenshot({ path: join(fixture.output, 'dark-loading.png') })
      const closed = startup.waitForEvent('close', { timeout: 70000 })
      await revealing
      assert(await startup.evaluate(() => window.startupCanvas === document.querySelector('canvas')))
      const business = application.windows().find(page => /\/renderer\/index\.html/.test(page.url()))
      assert(business, 'The actual workspace renderer must exist before logo entry')
      assert.equal(await (await application.browserWindow(business)).evaluate(window => window.id), initialId)
      business.on('pageerror', error => errors.push({ mode, message: error.message }))
      const state = await business.evaluate(() => ({ theme: document.documentElement.dataset.theme,
        status: document.documentElement.dataset.themeStatus, dark: document.documentElement.classList.contains('dark'), fonts: document.fonts.status,
        startupManaged: window.electronAPI.startupManaged, splashCanvases: document.querySelectorAll('.startup-field canvas').length }))
      assert.equal(state.status, 'ready'); assert.equal(state.fonts, 'loaded'); assert.equal(state.dark, dark)
      assert.equal(state.startupManaged, true); assert.equal(state.splashCanvases, 0)
      await closed
      assert(await frame.evaluate(window => window.isVisible() && window.contentView.children.length === 0))
      assert.deepEqual(await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(w => w.id)), [initialId])
      if (mode === 'dark-workspace') assert(await frame.evaluate(window => window.isMaximized()))
      await business.locator('[data-testid="app-splash"]').waitFor({ state: 'detached' })
      if (mode === 'light-onboarding') await business.locator('[data-onboarding-step]').waitFor()
      else {
        assert.equal(await business.locator('[data-onboarding-step]').count(), 0)
        assert.equal(await business.evaluate(() => window.electronAPI.getWindowWorkspace()), 'startup-fixture')
      }
      assert.equal(application.windows().filter(page => /\/startup\.html/.test(page.url())).length, 0)
      await business.screenshot({ path: join(fixture.output, `${mode}.png`) })
      samples.push({ mode, initial, state, text: (await business.locator('body').innerText()).slice(0, 800) })
      checks.push(`real application ${mode}: final theme/fonts readiness triggers logo and preserves destination theme`)
    } finally {
      writeFileSync(join(fixture.output, `${mode}.log`), diagnostics)
      await application.close()
    }
  }
  assert.deepEqual(errors, [])
  writeFileSync(join(fixture.output, 'feedback.json'), JSON.stringify({ checks, samples, errors }, null, 2))
})().catch(error => { console.error(error); process.exitCode = 1 })
