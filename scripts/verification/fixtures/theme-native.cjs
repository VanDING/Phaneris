const { firstBusinessWindow } = require('./electron-windows.cjs')
/** Production Electron main + preload + renderer; no fake browser theme delivery. */
const assert = require('node:assert/strict')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { _electron } = require('playwright')
const { createServer } = require('node:http')
;(async () => {
  const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  const env = { ...process.env, PHANERIS_CONFIG_DIR: fixture.config, PHANERIS_RPC_PORT: '0', PHANERIS_DISABLE_MESSAGING: '1', PHANERIS_TELEMETRY_ENABLED: '0', NODE_ENV: 'production' }
  delete env.ELECTRON_RUN_AS_NODE; delete env.VITE_DEV_SERVER_URL
  const app = await _electron.launch({ args: [join(fixture.root, 'apps/electron')], cwd: fixture.root, env, timeout: 60_000 })
  const checks = [], samples = [], errors = []
  const website = createServer((_request, response) => { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><body>Owned website content</body>') })
  await new Promise(resolve => website.listen(0, '127.0.0.1', resolve))
  const page = await firstBusinessWindow(app, { timeout: 60_000 }); page.on('pageerror', error => errors.push(error.message))
  const mainWindow = await app.browserWindow(page)
  const viewStates = () => app.evaluate(async ({ webContents }) => {
    const views = webContents.getAllWebContents().filter(view => /browser-(?:toolbar|empty-state)\.html/.test(view.getURL()))
    return Promise.all(views.map(async view => ({ url: view.getURL(), value: await view.executeJavaScript(`({id: document.documentElement.dataset.theme ?? 'default', status: document.documentElement.dataset.themeStatus, mode: document.documentElement.classList.contains('dark') ? 'dark' : 'light', revision: document.documentElement.dataset.themeRevision, color: getComputedStyle(document.body).color})`) })))
  })
  const waitViews = async (id, mode) => {
    const deadline = Date.now() + 30000
    let states
    do { states = await viewStates(); if (states.length >= 2 && states.every(view => view.value.id === id && view.value.status === 'ready' && view.value.mode === mode)) return states
      await new Promise(resolve => setTimeout(resolve, 100))
    } while (Date.now() < deadline)
    throw new Error('Native view delivery did not settle: ' + JSON.stringify(states))
  }
  try {
    await page.waitForFunction(() => document.documentElement.dataset.clientPlatform === 'electron', null, { timeout: 90_000 })
    await page.waitForFunction(() => window.electronAPI?.getThemePreferences, null, { timeout: 30_000 })
    await page.evaluate(() => window.electronAPI.setThemePreferences({ mode: 'light', colorTheme: 'default', font: 'inter' }))
    await page.waitForFunction(() => !document.documentElement.dataset.theme && document.documentElement.dataset.themeStatus === 'ready'
      && !document.documentElement.classList.contains('dark'))
    checks.push('native authoritative preferences apply before acceptance')
    await mainWindow.evaluate(window => window.setContentSize(1440, 900))
    await page.getByTestId('resident-close').click()
    const navigatorToggle = page.getByRole('button', { name: /^(Show navigation list|Hide navigation list|显示导航列表|收起导航列表)$/ })
    await navigatorToggle.waitFor()
    if (await navigatorToggle.getAttribute('aria-expanded') === 'false') await navigatorToggle.click()
    await page.getByText(fixture.sessionName, { exact: true }).first().click()
    await page.getByRole('heading', { name: '纸上的春天' }).waitFor()
    const id = await page.evaluate(() => window.electronAPI.browserPane.create({ workspaceId: 'fixture', show: false }))
    samples.push(await waitViews('default', 'light')); checks.push('real main preload deliver initial theme to toolbar and empty state')
    const presets = await page.evaluate(() => window.electronAPI.loadPresetThemes())
    assert.deepEqual(presets.map(preset => preset.id), ['default', 'local-test'])
    // Switch adjacent palettes in the same mode, including with the animation clock stopped.
    for (const mode of ['light', 'dark']) for (const { id: theme, supportedModes } of presets) {
      const actualMode = supportedModes?.length === 1 ? supportedModes[0] : mode
      const preferences = await page.evaluate(({ theme, mode }) => window.electronAPI.setThemePreferences({ mode, colorTheme: theme, font: 'theme' }), { theme, mode })
      assert.equal(preferences.colorTheme, theme); assert.equal(preferences.mode, mode)
      await page.waitForFunction(({ expected, mode }) => (document.documentElement.dataset.theme ?? 'default') === expected
        && document.documentElement.dataset.themeStatus === 'ready'
        && document.documentElement.classList.contains('dark') === (mode === 'dark'), { expected: theme, mode: actualMode })
      samples.push({ requestedTheme: theme, preferences, views: await waitViews(theme, actualMode) })
      if (theme === presets[0].id) await page.emulateMedia({ reducedMotion: mode === 'light' ? 'reduce' : 'no-preference' })
      await page.waitForFunction(() => {
        const field = document.querySelector('.resident-pixels')
        const ink = document.createElement('canvas').getContext('2d')
        ink.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
        ink.fillRect(0, 0, 1, 1)
        const [r, g, b] = ink.getImageData(0, 0, 1, 1).data
        const pixels = field.getContext('2d').getImageData(0, 0, field.width, field.height).data
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] > 100 && Math.abs(pixels[i] - r) <= 2 &&
            Math.abs(pixels[i + 1] - g) <= 2 && Math.abs(pixels[i + 2] - b) <= 2) return true
        }
        return false
      }, null, { timeout: 5_000 })
      const design = await page.evaluate(async () => {
        await document.fonts.ready
        const root = document.documentElement, style = getComputedStyle(root)
        return { depth: root.dataset.themeDepth, density: root.dataset.themeDensity,
          radius: style.getPropertyValue('--theme-radius').trim(), font: getComputedStyle(document.body).fontFamily }
      })
      const preset = await page.evaluate(theme => window.electronAPI.loadPresetTheme(theme), theme)
      const authored = actualMode === 'dark' ? { ...preset.theme, ...preset.theme.dark } : preset.theme
      if (authored.depth) assert.equal(design.depth, authored.depth)
      if (authored.density) assert.equal(design.density, authored.density)
      if (authored.radius) assert.equal(design.radius, authored.radius)
      if (authored.fontSans) assert(design.font.includes(authored.fontSans.split(',')[0].replaceAll('"', '')), design.font)
      const [tabColor, canvasColor] = await page.getByRole('button', { name: 'New Tab actions' }).evaluate(async tab => {
        await Promise.all(tab.getAnimations().map(animation => animation.finished))

        const probe = document.createElement('span')
        probe.style.color = 'var(--background)'
        document.body.append(probe)
        const color = getComputedStyle(probe).color
        probe.remove()
        return [getComputedStyle(tab).backgroundColor, color]
      })
      assert.equal(tabColor, canvasColor, 'New Tab badge follows the active app canvas')
      samples.push({ theme, mode, design, tabColor })
      await page.screenshot({ path: join(fixture.output, `conversation-${theme}-${mode}.png`), animations: 'disabled' })
      checks.push(`native theme delivery ${theme}/${mode} resolves to ${theme}/${actualMode}`)
    }
    await mainWindow.evaluate(window => { window.setContentSize(1280, 900); window.webContents.setZoomFactor(2) })
    // Native resize and Chromium zoom reach the renderer asynchronously; two
    // animation frames can still observe the old viewport on a busy runner.
    let geometry, native
    try {
      await page.waitForFunction(() => Math.abs(innerWidth - 640) <= 1, null, { timeout: 30_000 })
    } finally {
      geometry = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth,
        panels: [...document.querySelectorAll('[data-panel-role]')].map(element => ({ role: element.getAttribute('data-panel-role'), x: element.getBoundingClientRect().x, width: element.getBoundingClientRect().width })) }))
      native = await mainWindow.evaluate(window => ({ contentSize: window.getContentSize(), zoomFactor: window.webContents.getZoomFactor() }))
      samples.push({ zoom: 2, native, geometry })
    }
    assert.equal(native.contentSize[0], 1280); assert.equal(native.zoomFactor, 2)
    assert(Math.abs(geometry.width - 640) <= 1); assert(geometry.scroll <= geometry.viewport + 1)
    // capturePage records the full native framebuffer; Page.screenshot can crop
    // Electron's zoomed physical window to its CSS viewport.
    const zoomImage = await mainWindow.evaluate(async window => (await window.webContents.capturePage()).toPNG().toString('base64'))
    writeFileSync(join(fixture.output, 'native-zoom-200.png'), Buffer.from(zoomImage, 'base64')); checks.push('real Chromium browser zoom 200 percent reflows')
    await mainWindow.evaluate(window => window.webContents.setZoomFactor(1))
    const foreign = `http://127.0.0.1:${website.address().port}/owned`
    await page.evaluate(({ id, foreign }) => window.electronAPI.browserPane.navigate(id, foreign), { id, foreign })
    const leaked = await app.evaluate(async ({ webContents }, foreign) => {
      const view = webContents.getAllWebContents().find(view => view.getURL() === foreign)
      return view ? view.executeJavaScript('typeof window.__phanerisBrowserTheme') : 'undefined'
    }, foreign)
    assert.equal(leaked, 'undefined'); checks.push('foreign page receives no private theme payload')
    assert.deepEqual(errors, []); checks.push('native renderer has no unhandled errors')
    await page.screenshot({ path: join(fixture.output, 'native-theme.png') })
  } finally {
    writeFileSync(join(fixture.output, 'theme-native.json'), JSON.stringify({ checks, samples, errors, platform: process.platform, electron: await app.evaluate(() => process.versions.electron),
      scope: 'Production bundles, real Electron main/preload and BrowserViews, disposable config, local RPC; no signed installer acceptance.' }, null, 2))
    await app.close()
    await new Promise(resolve => website.close(resolve))
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
