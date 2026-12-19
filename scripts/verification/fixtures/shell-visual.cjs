const { firstBusinessWindow } = require('./electron-windows.cjs')
/** Actual native app; no mocked shell components or theme delivery. */
const assert = require('node:assert/strict')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { _electron } = require('playwright')

;(async () => {
  const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  const env = { ...process.env, PHANERIS_CONFIG_DIR: fixture.config, PHANERIS_RPC_PORT: '0', PHANERIS_DISABLE_MESSAGING: '1', PHANERIS_TELEMETRY_ENABLED: '0', NODE_ENV: 'production' }
  delete env.ELECTRON_RUN_AS_NODE; delete env.VITE_DEV_SERVER_URL
  const app = await _electron.launch({ args: [join(fixture.root, 'apps/electron')], cwd: fixture.root, env, timeout: 60_000,
    recordVideo: { dir: fixture.output, size: { width: 1440, height: 1000 } } })
  const checks = [], targets = [], samples = [], errors = []
  const page = await firstBusinessWindow(app, { timeout: 60_000 })
  const video = page.video()
  const nativeWindow = await app.browserWindow(page)
  page.on('pageerror', error => errors.push(error.message))
  await page.context().tracing.start({ screenshots: true, snapshots: true })
  const target = (id, condition, actual) => {
    targets.push({ id, passed: Boolean(condition), actual })
    if (!fixture.baseline) assert(condition, `${id}: ${JSON.stringify(actual)}`)
    checks.push(`${fixture.baseline ? 'observed' : 'verified'} ${id}`)
  }
  const settle = () => page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))) })
  const choose = async (theme, mode = 'light') => {
    await page.evaluate(({ theme, mode }) => window.electronAPI.setThemePreferences({ mode, colorTheme: theme, font: 'inter' }), { theme, mode })
    await page.waitForFunction(theme => (document.documentElement.dataset.theme ?? 'default') === theme && document.documentElement.dataset.themeStatus === 'ready', theme)
    await settle()
  }
  const measure = () => page.evaluate(() => {
    const box = selector => {
      const element = document.querySelector(selector)
      if (!element) return null
      const rect = element.getBoundingClientRect(), css = getComputedStyle(element)
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, centerX: rect.x + rect.width / 2, centerY: rect.y + rect.height / 2,
        radius: [css.borderTopLeftRadius, css.borderTopRightRadius, css.borderBottomRightRadius, css.borderBottomLeftRadius],
        shadow: css.boxShadow, fontSize: css.fontSize, padding: [css.paddingLeft, css.paddingRight], outline: [css.outlineStyle, css.outlineWidth] }
    }
    return { platform: navigator.platform, theme: document.documentElement.dataset.theme,
      width: innerWidth, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      sidebar: box('[data-panel-role="sidebar"]'), button: box('.sidebar-new-session'), newIcon: box('.sidebar-new-session > svg'),
      // Panel titles are h1 only on the primary surface; navigator/workbench are
      // h2. The visual assertion is about alignment, not the tag name.
      navTitle: box('[data-panel-role="navigator"] :is(h1,h2)'), contentTitle: box('[data-panel-role="content"] :is(h1,h2)'),
      row: box('.sidebar-nav-button'), rowIcon: box('.sidebar-nav-button > span:first-child'),
      navigator: box('[data-panel-role="navigator"]'), content: box('[data-panel-role="content"]'),
      profile: box('.sidebar-profile-trigger'), settings: box('.sidebar-settings-trigger'),
      navGap: document.querySelector('nav[aria-label="Main navigation"]') ? parseFloat(getComputedStyle(document.querySelector('nav[aria-label="Main navigation"]')).rowGap) : null,
      border: getComputedStyle(document.documentElement).getPropertyValue('--border').trim(),
      density: getComputedStyle(document.documentElement).getPropertyValue('--theme-density').trim(),
      focus: { element: document.activeElement?.outerHTML.slice(0, 700), visible: document.activeElement?.matches(':focus-visible'),
        outline: document.activeElement ? getComputedStyle(document.activeElement).outline : null } }
  })
  const snapshot = async id => {
    await page.locator('[data-testid="app-splash"]').waitFor({ state: 'detached' })
    await settle(); const sample = await measure(); samples.push({ id, ...sample })
    await page.mouse.move(0, 0)
    if (id === 'native-zoom-200') {
      const png = await nativeWindow.evaluate(async window => (await window.webContents.capturePage()).toPNG().toString('base64'))
      writeFileSync(join(fixture.output, `${id}.png`), Buffer.from(png, 'base64'))
    } else await page.screenshot({ path: join(fixture.output, `${id}.png`) })
    return sample
  }
  const toggleSidebar = () => page.getByRole('button', { name: /^(Toggle Sidebar|切换侧栏)$/ }).first().click()
  const captureSwitch = async (id, action, duration = 500) => {
    await page.locator('[data-testid="app-splash"]').waitFor({ state: 'detached' })
    await page.evaluate(duration => {
      const row = document.querySelector('.sidebar-nav-button'), button = document.querySelector('.sidebar-new-session')
      const start = performance.now(), frames = []
      window.__sidebarStyleCapture = { frames, done: false }
      const sample = () => {
        const sidebar = document.querySelector('[data-panel-role="sidebar"]').getBoundingClientRect()
        const currentRow = document.querySelector('.sidebar-nav-button'), currentButton = document.querySelector('.sidebar-new-session')
        const box = element => {
          const rect = element.getBoundingClientRect()
          return { x: rect.x - sidebar.x, y: rect.y - sidebar.y, width: rect.width, height: rect.height,
            centerX: rect.x - sidebar.x + rect.width / 2, centerY: rect.y - sidebar.y + rect.height / 2 }
        }
        frames.push({ time: performance.now() - start, collapsed: document.querySelector('.sidebar-navigation').hasAttribute('data-collapsed'),
          tooltips: document.querySelectorAll('[data-slot="tooltip-content"]').length,
          tooltipTexts: [...document.querySelectorAll('[data-slot="tooltip-content"]')].map(node => node.textContent),
          focusLabel: document.activeElement?.getAttribute?.('aria-label') ?? document.activeElement?.tagName ?? null,
          sidebarWidth: sidebar.width, rowStable: currentRow === row, buttonStable: currentButton === button,
          row: box(currentRow), button: box(currentButton), rowIcon: box(currentRow.firstElementChild), newIcon: box(currentButton.querySelector('svg')),
          labelOpacity: Number(getComputedStyle(currentRow.querySelector('.sidebar-label')).opacity),
          profile: box(document.querySelector('.sidebar-profile-trigger')), settings: box(document.querySelector('.sidebar-settings-trigger')) })
        if (performance.now() - start < duration) requestAnimationFrame(sample)
        else window.__sidebarStyleCapture.done = true
      }
      sample()
    }, duration)
    await action()
    await page.waitForFunction(() => window.__sidebarStyleCapture.done)
    const frames = await page.evaluate(() => window.__sidebarStyleCapture.frames)
    writeFileSync(join(fixture.output, `${id}-frames.json`), JSON.stringify(frames, null, 2))
    return frames
  }
  const dragSash = async (name, delta) => {
    const sash = page.getByRole('slider', { name, exact: true })
    const rect = await sash.boundingBox()
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2
    await page.mouse.move(x, y); await page.mouse.down()
    await page.mouse.move(x + delta, y, { steps: 4 }); await page.mouse.up(); await settle()
  }
  const navigatorSash = page.getByRole('slider', { name: '调整导航列表宽度', exact: true })
  const resizeByKey = async key => { await page.keyboard.press(key); await page.waitForTimeout(350); await settle() }
  const verifySessionList = async () => {
    await navigatorSash.focus()
    await resizeByKey('Home')
    target('navigator width slider keyboard lower bound', Math.abs((await measure()).navigator.width - 240) < 1, await measure())
    const sessionListGeometry = () => page.evaluate(() => {
      const panel = document.querySelector('[data-panel-role="navigator"]')
      const viewport = panel.querySelector('[data-slot="scroll-area-viewport"]')
      const row = viewport.querySelector('.session-item')
      const title = row.querySelector('.entity-row-btn .font-sans').getBoundingClientRect()
      const status = row.querySelector('button[aria-haspopup="menu"]').getBoundingClientRect()
      const more = row.querySelector('button.craft-row-actions').getBoundingClientRect()
      const panelBox = panel.getBoundingClientRect()
      const sash = panel.querySelector('[role="slider"]')
      const sashBox = sash.getBoundingClientRect()
      const sashCenter = sashBox.x + sashBox.width / 2
      return {
        panelWidth: panelBox.width,
        viewportWidth: viewport.clientWidth,
        scrollWidth: viewport.scrollWidth,
        rightInset: panelBox.right - more.right,
        statusGap: title.left - status.right,
        statusOffset: (status.top + status.height / 2) - (title.top + title.height / 2),
        moreOffset: (more.top + more.height / 2) - (title.top + title.height / 2),
        sashOffset: sashCenter - panelBox.right,
        sashHit: document.elementFromPoint(sashCenter, sashBox.top + sashBox.height / 2)?.closest('[role="slider"]') === sash,
        sidebarIsRail: document.querySelector('.sidebar-navigation').hasAttribute('data-collapsed'),
        savedWidth: JSON.parse(localStorage.getItem('phaneris-session-list-width')),
      }
    })
    const narrow = await sessionListGeometry()
    target('240px session list fits and aligns its row actions', narrow.scrollWidth === narrow.viewportWidth
      && narrow.rightInset > 0 && narrow.statusGap <= 8 && Math.abs(narrow.statusOffset) < 1 && Math.abs(narrow.moreOffset) < 1, narrow)
    const moreActions = page.locator('.session-item button.craft-row-actions').first()
    await moreActions.focus()
    await page.keyboard.press('Enter')
    await page.getByRole('menu').waitFor()
    await page.keyboard.press('Escape')
    checks.push('narrow session row menu opens from the keyboard')
    await snapshot('session-list-at-minimum-width')
    await dragSash('调整导航列表宽度', 32)
    const resized = await sessionListGeometry()
    target('dragging the navigator uses its visible seam', Math.abs(resized.panelWidth - 272) < 1
      && resized.sashHit && resized.savedWidth === 272, resized)
    await navigatorSash.focus()
    await resizeByKey('End')
    target('navigator width slider keyboard upper bound', Math.abs((await measure()).navigator.width - 480) < 1, await measure())
    await nativeWindow.evaluate(window => window.setContentSize(820, 900))
    await page.waitForFunction(() => {
      const sash = document.querySelector('[data-panel-role="navigator"] [role="slider"]')
      const width = Number(sash?.getAttribute('aria-valuenow'))
      return width > 240 && width < 300
    })
    await page.waitForTimeout(350)
    const compressed = await sessionListGeometry()
    target('window compression fits the navigator and moves its sash to the seam', compressed.savedWidth === 480
      && Math.abs(compressed.panelWidth - compressed.viewportWidth) < 1
      && compressed.scrollWidth === compressed.viewportWidth && compressed.rightInset > 0
      && Math.abs(compressed.sashOffset - 3) < 1 && compressed.sashHit, compressed)
    target('automatic sidebar compression renders rail controls', compressed.sidebarIsRail, compressed)
    await snapshot('compressed-session-list')
    await page.keyboard.press('ControlOrMeta+1')
    await page.waitForFunction(() => document.activeElement?.matches('.sidebar-nav-button'))
    const firstRailItem = await page.evaluate(() => document.activeElement.getAttribute('aria-label'))
    await page.keyboard.press('ArrowDown')
    await page.waitForFunction(previous => document.activeElement?.matches('.sidebar-nav-button')
      && document.activeElement.getAttribute('aria-label') !== previous, firstRailItem)
    checks.push('automatic sidebar rail keeps keyboard navigation')
    await nativeWindow.evaluate(window => window.setContentSize(1440, 1000))
    await page.waitForTimeout(350)
    const restored = await sessionListGeometry()
    target('widening the window restores the preferred navigator width and expanded sidebar', Math.abs(restored.panelWidth - 480) < 1 && !restored.sidebarIsRail, restored)
  }

  try {
    await page.waitForFunction(() => document.documentElement.dataset.clientPlatform === 'electron', null, { timeout: 90_000 })
    await nativeWindow.evaluate(window => window.setContentSize(1440, 1000))
    await page.getByText(fixture.name, { exact: true }).first().click({ timeout: 60_000 })
    await page.locator('[data-panel-role="content"] h1').waitFor()
    await choose('default')
    if (process.env.PHANERIS_SHELL_VISUAL_SESSION_LIST_ONLY === '1') {
      await verifySessionList()
      assert.deepEqual(errors, [])
      checks.push('no native renderer errors')
      return
    }
    const initial = await snapshot('default-light-expanded')
    target('panel title centers align', Math.abs(initial.navTitle.centerY - initial.contentTitle.centerY) <= 1, initial)
    target('new-session top aligns with panel top', Math.abs(initial.button.y - initial.navigator.y) < .1, initial)
    target('new-session matches ordinary row height', Math.abs(initial.button.height - initial.row.height) < .1, initial)
    target('new-session has breathing room before navigation', initial.row.y - initial.button.y - initial.button.height >= 7, initial)
    target('expanded default width 200', Math.abs(initial.sidebar.width - 200) <= 1, initial.sidebar)
    target('sidebar has no extra navigator seam', Math.abs(initial.navigator.x - initial.sidebar.x - initial.sidebar.width) < .1, initial)
    target('navigation rows 28', Math.abs(initial.row.height - 28) <= 1, initial.row)
    target('navigation icons 16', Math.abs(initial.rowIcon.width - 16) <= .1, initial.rowIcon)
    target('new session symmetric insets', Math.abs(initial.button.x - initial.sidebar.x - (initial.sidebar.x + initial.sidebar.width - initial.button.x - initial.button.width)) <= 1, initial)
    target('navigation and first-row insets match', Math.abs(initial.row.x - initial.button.x) <= 1 && Math.abs(initial.row.width - initial.button.width) <= 1, initial)
    target('expanded footer retains bottom anchor', Math.abs(initial.settings.y + initial.settings.height - initial.sidebar.y - initial.sidebar.height) < .1, initial)
    const borderRGB = await page.evaluate(() => {
      const canvas = document.createElement('canvas'), context = canvas.getContext('2d')
      context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--border').trim(); context.fillRect(0, 0, 1, 1)
      return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
    })
    target('default light neutral border', Math.max(...borderRGB) - Math.min(...borderRGB) <= 3, borderRGB)
    const shadowAlpha = [...initial.navigator.shadow.matchAll(/(?:rgba\([^)]*,\s*|color\([^)]*\/\s*)([\d.]+)\)/g)].map(value => Number(value[1]))
    target('default light visible soft panel shadow', shadowAlpha.some(value => value >= .07), initial.navigator.shadow)
    const nativeRadius = process.platform === 'darwin' ? 10 : 6
    target('native default panel radius', Math.abs(parseFloat(initial.navigator.radius[0]) - nativeRadius) < .01, initial.navigator.radius)
    target('native default edge radius', Math.abs(parseFloat(initial.content.radius[2]) - (process.platform === 'darwin' ? 8 : 6)) < .01, initial.content.radius)
    checks.push(...await require('./workbench-motion.cjs').verifyWorkbenchMotion(page, nativeWindow, { ...fixture, quick: true }))
    await dragSash('调整侧栏宽度', 32)
    target('sidebar drag follows pointer delta without seam jump', Math.abs((await measure()).sidebar.width - 232) < 1, await measure())
    await dragSash('调整侧栏宽度', -32)
    await dragSash('调整导航列表宽度', 32)
    target('navigator drag follows pointer delta without seam jump', Math.abs((await measure()).navigator.width - 332) < 1, await measure())
    await dragSash('调整导航列表宽度', -32)
    const collapseFrames = await captureSwitch('collapse', toggleSidebar)
    const rail = await snapshot('default-light-collapsed')
    target('collapsed new-session keeps the panel top line', Math.abs(rail.button.y - rail.navigator.y) < .1, rail)
    target('collapsed width 48 with breathing room', Math.abs(rail.sidebar.width - 48) <= 1, rail.sidebar)
    const visibleRailCenter = (Math.max(0, rail.sidebar.x) + rail.navigator.x - 1) / 2
    target('icons centered in the visible rail including its boundary', Math.abs(rail.rowIcon.centerX - visibleRailCenter) <= .6 && Math.abs(rail.newIcon.centerX - visibleRailCenter) <= .6, { visibleRailCenter, rail })
    target('collapsed controls are 28px squares', [rail.row, rail.button, rail.profile, rail.settings].every(box => Math.abs(box.width - 28) < .1 && Math.abs(box.height - 28) < .1), rail)
    target('state-specific icon alignment', Math.abs(rail.rowIcon.centerX - rail.sidebar.centerX) <= .1 && Math.abs(initial.rowIcon.centerX - initial.newIcon.centerX) <= .1, { initial: initial.rowIcon, rail: rail.rowIcon, sidebar: rail.sidebar })
    const rowGap = await page.locator('nav[aria-label="Main navigation"]').evaluate(element => parseFloat(getComputedStyle(element).rowGap))
    target('both states share compact 2px navigation gaps', Math.abs(rowGap - 2) < .1 && Math.abs(initial.navGap - rowGap) < .1, { rowGap, initial })
    target('both states share one icon column', Math.abs(initial.rowIcon.centerX - initial.sidebar.x - (rail.rowIcon.centerX - rail.sidebar.x)) < .1, { initial, rail })
    target('first navigation center stays at same height', Math.abs(initial.rowIcon.centerY - initial.sidebar.y - (rail.rowIcon.centerY - rail.sidebar.y)) < .1, { initial, rail })
    target('collapse keeps original button nodes', collapseFrames.every(frame => frame.rowStable && frame.buttonStable), collapseFrames)
    target('collapse interpolates control width', collapseFrames.some(frame => frame.collapsed && frame.row.width > 29 && frame.row.width < initial.row.width - 1), collapseFrames)
    target('collapse fades text', collapseFrames.some(frame => frame.labelOpacity > .01 && frame.labelOpacity < .99), collapseFrames)
    target('collapse keeps icon column steady', Math.max(...collapseFrames.map(frame => frame.rowIcon.centerX)) - Math.min(...collapseFrames.map(frame => frame.rowIcon.centerX)) < .5 && Math.max(...collapseFrames.map(frame => frame.newIcon.centerX)) - Math.min(...collapseFrames.map(frame => frame.newIcon.centerX)) < .5, collapseFrames)
    target('footer icons centered', Math.abs(rail.settings.centerX - rail.sidebar.centerX) <= .1 && Math.abs(rail.profile.centerX - rail.sidebar.centerX) <= .1, rail)
    target('collapsed footer retains bottom anchor', Math.abs(rail.settings.y + rail.settings.height - rail.sidebar.y - rail.sidebar.height) < .1, rail)
    await dragSash('调整导航列表宽度', 32)
    target('collapsed navigator drag uses same geometry', Math.abs((await measure()).navigator.width - 332) < 1, await measure())
    await dragSash('调整导航列表宽度', -32)
    await page.locator('.sidebar-nav-button').first().hover()
    await page.getByRole('tooltip').waitFor({ timeout: 3000 })
    target('collapsed tooltip remains usable', (await page.getByRole('tooltip').textContent()).includes(await page.locator('.sidebar-nav-button').first().getAttribute('aria-label')), await page.getByRole('tooltip').textContent())
    await page.mouse.move(0, 0)
    const expandFrames = await captureSwitch('expand', toggleSidebar)
    target('expand keeps original button nodes', expandFrames.every(frame => frame.rowStable && frame.buttonStable), expandFrames)
    target('expand fades text', expandFrames.some(frame => frame.labelOpacity > .01 && frame.labelOpacity < .99), expandFrames)
    await page.locator('.sidebar-nav-button').first().hover(); await page.waitForTimeout(400)
    target('expanded navigation suppresses tooltip', await page.getByRole('tooltip').count() === 0, await measure())
    // Regression (786bf6d08): a controlled tooltip only reports a close when the
    // controlled value actually changes, so hovering or focusing the expanded
    // sidebar latched "open" on those rows forever. Collapsing then mounted one
    // stray label per visited row. The pointer is parked in the content area and
    // the collapse is keyboard-driven, so no pointer position can account for a
    // label appearing; then prove the rail tooltip still works and closes.
    const sidebarModifier = process.platform === 'darwin' ? 'Meta' : 'Control'
    // Only the top-level rail rows carry the collapsed flag; nested status rows
    // render with isCollapsed={false} and can never surface a label.
    const railRows = page.locator('nav[aria-label="Main navigation"] > .sidebar-section > .sidebar-nav-button')
    for (const index of [0, 1, 2, 3]) {
      await page.mouse.move(900, 700)
      await railRows.nth(index).hover()
      await page.waitForTimeout(400)
    }
    await page.mouse.move(900, 700)
    await railRows.nth(4).focus()
    await page.mouse.move(900, 700)
    const armedCollapse = await captureSwitch('collapse-after-expanded-hover-focus', () => page.keyboard.press(`${sidebarModifier}+b`))
    target('keyboard collapse after expanded hover and focus leaves no tooltip', armedCollapse.every(frame => frame.tooltips === 0), armedCollapse)
    await page.locator('.sidebar-nav-button').nth(1).hover()
    await page.getByRole('tooltip').waitFor({ timeout: 3000 })
    const railTooltipCount = await page.getByRole('tooltip').count()
    target('collapsed rail shows exactly the hovered tooltip', railTooltipCount === 1 && (await page.getByRole('tooltip').textContent()).includes(await page.locator('.sidebar-nav-button').nth(1).getAttribute('aria-label')), { railTooltipCount })
    await page.mouse.move(900, 700); await page.waitForTimeout(200)
    target('leaving the rail removes the tooltip', await page.getByRole('tooltip').count() === 0, await measure())
    const restoredFrames = await captureSwitch('expand-after-rail-tooltip', () => page.keyboard.press(`${sidebarModifier}+b`))
    target('expanding after a rail tooltip leaves no residue', restoredFrames.every(frame => frame.tooltips === 0), restoredFrames)
    await page.locator('.sidebar-nav-button').first().click({ button: 'right' }); await page.getByRole('menu').waitFor()
    target('expanded context menu remains usable', await page.locator('.sidebar-nav-button').first().getAttribute('data-state') === 'open', await measure())
    await page.keyboard.press('Escape'); await page.getByRole('menu').waitFor({ state: 'detached' })
    // Keyboard events avoid the mouse driver's "wait for a stable target"
    // check, which can otherwise finish the first transition before reversing.
    const reverseModifier = process.platform === 'darwin' ? 'Meta' : 'Control'
    const reverseFrames = await captureSwitch('reverse', async () => {
      await page.keyboard.press(`${reverseModifier}+b`)
      await page.waitForTimeout(80)
      await page.keyboard.press(`${reverseModifier}+b`)
    }, 700)
    const reversePoint = reverseFrames.findIndex((frame, index) => index > 0 && reverseFrames[index - 1].collapsed && !frame.collapsed)
    // The reversal must land while the close is still in flight. Sampling a
    // 16ms frame means the keypress can arrive on the very last frame of the
    // animation, where the width has already reached the rail: the signal that
    // matters is the *previous* frame still being wider than the rail (48px),
    // not an arbitrary 49px floor on the reversal frame itself.
    target('rapid reverse occurs before closing finishes', reversePoint > 0 && reverseFrames[reversePoint - 1].sidebarWidth > 48.5, reverseFrames)
    target('rapid reverse finishes at latest expanded state', !reverseFrames.at(-1).collapsed && Math.abs(reverseFrames.at(-1).sidebarWidth - 200) < .1 && reverseFrames.every(frame => frame.rowStable && frame.buttonStable), reverseFrames)
    await toggleSidebar(); await page.waitForTimeout(350)
    // The app uses explicit focus zones; a driver .focus() does not enter one.
    // Exercise the actual focus and fold shortcuts before arrow navigation.
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'
    await page.keyboard.press(`${modifier}+1`); await settle()
    await page.locator('.sidebar-nav-button').first().focus()
    await page.evaluate(() => { window.__sidebarFocusedNode = document.activeElement })
    await page.keyboard.press(`${modifier}+b`); await page.waitForTimeout(350)
    target('keyboard switch preserves focused navigation node', await page.evaluate(() => document.activeElement === window.__sidebarFocusedNode && window.__sidebarFocusedNode.isConnected), await measure())
    await page.keyboard.press('ArrowDown')
    await settle()
    // A keyboard focus indication is an accent ring in this product, not the OS
    // outline: nested row actions use `focus-visible:outline-none` plus
    // `focus-visible:ring-*` (a box-shadow). Accept either, but require one —
    // an element with neither is the defect this target exists to catch.
    const focused = await page.evaluate(() => ({
      inSidebar: Boolean(document.activeElement?.closest('.sidebar-navigation')),
      visible: document.activeElement?.matches(':focus-visible'),
      outline: document.activeElement ? getComputedStyle(document.activeElement).outlineStyle : null,
      boxShadow: document.activeElement ? getComputedStyle(document.activeElement).boxShadow : null,
    }))
    target('collapsed keyboard focus visible', focused.inSidebar && focused.visible
      && (focused.outline !== 'none' || Boolean(focused.boxShadow && focused.boxShadow !== 'none')), { focused, shell: await measure() })
    await page.locator('.sidebar-profile-trigger').click(); await page.getByRole('dialog').waitFor()
    checks.push('collapsed profile opens'); await page.keyboard.press('Escape')
    await toggleSidebar(); await page.waitForTimeout(350)
    await choose('default', 'dark'); await snapshot('default-dark-expanded'); checks.push('default dark retains own material')
    for (const [theme, radius] of [['ink', 2], ['geek', 4], ['cyberpunk-2077', 2]]) {
      await choose(theme); const sample = await snapshot(`${theme}-expanded`)
      target(`${theme} authored panel radius preserved`, parseFloat(sample.navigator.radius[0]) === radius && parseFloat(sample.content.radius[2]) === radius, sample)
    }
    await choose('default')
    const sidebarSash = page.getByRole('slider', { name: '调整侧栏宽度', exact: true })
    await sidebarSash.focus(); await resizeByKey('ArrowRight')
    target('sidebar width slider keyboard adjusts and persists', Math.abs((await measure()).sidebar.width - 216) < 1 && await page.evaluate(() => JSON.parse(localStorage.getItem('phaneris-sidebar-width')) === 216), await measure())
    const sashFocus = await sidebarSash.evaluate(element => ({ visible: element.matches(':focus-visible'), outline: getComputedStyle(element).outlineStyle }))
    target('width slider keyboard focus visible', sashFocus.visible && sashFocus.outline !== 'none', sashFocus)
    await resizeByKey('Home')
    target('sidebar width slider keyboard lower bound', Math.abs((await measure()).sidebar.width - 180) < 1, await measure())
    await resizeByKey('End')
    target('sidebar width slider keyboard upper bound', Math.abs((await measure()).sidebar.width - 320) < 1, await measure())
    await navigatorSash.focus(); await resizeByKey('ArrowRight')
    target('navigator width slider keyboard adjusts and persists', Math.abs((await measure()).navigator.width - 316) < 1 && await page.evaluate(() => JSON.parse(localStorage.getItem('phaneris-session-list-width')) === 316), await measure())
    await verifySessionList()
    await page.evaluate(() => localStorage.setItem('phaneris-sidebar-width', '256'))
    await page.evaluate(() => localStorage.removeItem('phaneris-session-list-width'))
    await page.reload(); await page.locator('.sidebar-new-session').waitFor(); await settle()
    target('saved width survives refresh', Math.abs((await measure()).sidebar.width - 256) <= 1, await measure())
    await page.evaluate(() => localStorage.removeItem('phaneris-sidebar-width'))
    await page.reload(); await page.locator('.sidebar-new-session').waitFor(); await settle()
    await nativeWindow.evaluate(window => window.webContents.setZoomFactor(2))
    await settle(); const zoom = await snapshot('native-zoom-200')
    target('200 percent native zoom reflows', zoom.overflow <= 1 && zoom.width <= 721, zoom)
    await nativeWindow.evaluate(window => window.webContents.setZoomFactor(1))
    await page.evaluate(() => document.documentElement.style.setProperty('font-size', '30px'))
    await page.waitForTimeout(350)
    await settle(); const text = await snapshot('large-text')
    target('large text rows expand together', text.row.height >= 44 && text.overflow <= 1 && Math.abs(text.button.height - text.row.height) < .1, text)
    await toggleSidebar(); await page.waitForTimeout(350)
    const largeRail = await snapshot('large-text-collapsed')
    target('large root text retains square rail', [largeRail.row, largeRail.button, largeRail.profile, largeRail.settings].every(box => Math.abs(box.width - box.height) < .1), largeRail)
    await toggleSidebar(); await page.waitForTimeout(350)
    await page.evaluate(() => document.documentElement.style.removeProperty('font-size'))
    await page.waitForTimeout(350)
    await nativeWindow.evaluate(window => window.setContentSize(1440, 600))
    await settle(); const short = await snapshot('short-window')
    target('scrolling navigation retains symmetric insets', Math.abs(short.row.x - short.button.x) <= 1 && Math.abs(short.row.width - short.button.width) <= 1, short)
    await page.locator('.sidebar-nav-button').last().scrollIntoViewIfNeeded()
    target('last navigation item reachable', await page.locator('.sidebar-nav-button').last().isVisible(), await measure())
    await nativeWindow.evaluate(window => window.setContentSize(1440, 1000))
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
    await page.waitForFunction(() => matchMedia('(pointer: coarse)').matches)
    await toggleSidebar(); await page.waitForTimeout(350)
    const touch = await snapshot('touch-collapsed')
    target('touch rail and controls remain usable', Math.abs(touch.sidebar.width - 60) <= 1 && touch.row.height >= 44 && touch.row.width >= 44 && touch.settings.width >= 44 && touch.profile.height >= 44, touch)
    await toggleSidebar(); await page.waitForTimeout(350)
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }); await cdp.detach()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.reload(); await page.locator('.sidebar-new-session').waitFor(); await settle()
    const reducedFrames = await captureSwitch('reduced-motion', toggleSidebar, 250)
    const reducedSettled = reducedFrames.filter(frame => frame.collapsed && frame.time >= 100)
    target('reduced motion reaches final geometry immediately', reducedSettled.length > 0 && reducedSettled.every(frame => Math.abs(frame.sidebarWidth - 48) < .1 && Math.abs(frame.row.width - 28) < .1), reducedFrames)
    await snapshot('reduced-motion-collapsed')
    await toggleSidebar(); await page.waitForTimeout(100)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.reload(); await page.locator('.sidebar-new-session').waitFor(); await settle()
    await choose('startup-small')
    await page.evaluate(() => localStorage.setItem('craft-theme', JSON.stringify({ version: 3, mode: 'light', colorTheme: 'default', font: 'inter' })))
    await page.context().addInitScript(() => {
      window.__shellStartupFrames = []
      const sample = () => {
        const header = document.querySelector('.sidebar-new-session'), splash = document.querySelector('[data-testid="app-splash"], .z-splash')
        if (header) window.__shellStartupFrames.push({ time: performance.now(), font: getComputedStyle(document.documentElement).fontSize,
          headerHeight: header.getBoundingClientRect().height, theme: document.documentElement.dataset.theme ?? 'default',
          cover: splash ? Number(getComputedStyle(splash).opacity) : 0 })
        if (window.__shellStartupFrames.length < 600) requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })
    await page.reload()
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'startup-small' && document.documentElement.dataset.themeStatus === 'ready')
    await page.locator('[data-testid="app-splash"]').waitFor({ state: 'detached' })
    await page.waitForTimeout(200)
    const startup = await page.evaluate(() => window.__shellStartupFrames)
    writeFileSync(join(fixture.output, 'startup-frames.json'), JSON.stringify(startup, null, 2))
    const revealed = startup.filter(frame => frame.cover < .95)
    target('startup reveals only the final persisted size', revealed.length > 0 && revealed.every(frame => frame.font === '13px' && frame.theme === 'startup-small'), { revealed: revealed.length, fonts: [...new Set(revealed.map(frame => frame.font))], themes: [...new Set(revealed.map(frame => frame.theme))] })
    await snapshot('startup-settled')
    await choose('default')
    await page.context().addInitScript(() => Object.defineProperty(navigator, 'platform', { get: () => 'Win32' }))
    await page.reload(); await page.locator('.sidebar-new-session').waitFor(); await settle()
    const windows = await snapshot('windows-policy')
    target('Windows default radius stays 6', parseFloat(windows.navigator.radius[0]) === 6 && parseFloat(windows.content.radius[2]) === 6, windows)
    assert.deepEqual(errors, []); checks.push('no native renderer errors')
  } finally {
    writeFileSync(join(fixture.output, 'shell-visual.json'), JSON.stringify({ baseline: fixture.baseline, checks, targets, samples, errors, platform: process.platform,
      scope: 'Real production Electron main/preload/renderer, seeded local conversation. Windows policy simulated; native Windows compositor untested.' }, null, 2))
    await page.context().tracing.stop({ path: join(fixture.output, 'trace.zip') })
    await app.close()
    if (video) { await video.saveAs(join(fixture.output, 'shell-recording.webm')); await video.delete() }
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
