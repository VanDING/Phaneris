/** Authored before implementation: production theme/compiler/CSS/settings + isolated storage migration. */
import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { BUILTIN_THEMES, DEFAULT_THEME_FILE } from '../../packages/shared/src/config/theme'
import zh from '../../packages/shared/src/i18n/locales/zh-Hans.json'
import { verificationWorkflow } from './verification-artifacts'
import { buildFixturePage } from './fixture-bundle'
import { launchWorkflowBrowser } from './workflow-browser'

await verificationWorkflow('default-theme-refinement', async run => {
  const root = resolve(import.meta.dir, '../..'), checks: { id: string; passed: boolean; error?: string }[] = [], samples: unknown[] = [], errors: string[] = []
  async function check(id: string, action: () => unknown | Promise<unknown>) {
    try { await action(); checks.push({ id, passed: true }); console.log(`PASS ${id}`) }
    catch (error) { checks.push({ id, passed: false, error: String(error) }); console.log(`FAIL ${id}: ${error}`) }
  }
  await check('D01-product-themes-bundled', () => {
    assert.deepEqual(readdirSync(join(root, 'apps/electron/resources/themes')).filter(name => name.endsWith('.json')).sort(),
      Object.keys(BUILTIN_THEMES).map(id => id + '.json').sort())
  })
  await check('D02-legacy-storage', async () => {
    const configDir = join(run.directory, 'isolated-config'); mkdirSync(join(configDir, 'themes'), { recursive: true })
    writeFileSync(join(configDir, 'config.json'), JSON.stringify({ credentials: {}, workspaces: [], activeWorkspaceId: '', themeMode: 'light', colorTheme: 'owned', themeFont: 'system' }))
    writeFileSync(join(configDir, 'themes/owned.json'), JSON.stringify({ name: 'Owned', accent: '#3b82f6' }))
    const source = `import assert from 'node:assert/strict';
      import {getThemePreferences,setThemePreferences,loadPresetThemes} from './packages/shared/src/config/appearance.ts';
      import {getWorkspaceColorTheme} from './packages/shared/src/workspaces/storage.ts';
      import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'; import {join} from 'node:path';
      assert.deepEqual(getThemePreferences(),{mode:'light',colorTheme:'owned',font:'system'});
      assert.equal(setThemePreferences({mode:'dark',colorTheme:'twilight',font:'inter'}).colorTheme,'default');
      const ids = [...${JSON.stringify(Object.keys(BUILTIN_THEMES))}, 'owned'];
      assert.deepEqual(loadPresetThemes().map(t=>t.id), ids);
      for (const colorTheme of ids) {
        const preferences = {mode:'dark',colorTheme,font:'system'};
        assert.deepEqual(setThemePreferences(preferences), preferences);
        assert.deepEqual(getThemePreferences(), preferences);
        assert.equal(JSON.parse(readFileSync(join(process.env.PHANERIS_CONFIG_DIR, 'config.json'))).colorTheme, colorTheme);
      }
      const ws=join(process.env.PHANERIS_CONFIG_DIR,'workspace'); mkdirSync(ws,{recursive:true});
      const data={id:'fixture',name:'Legacy',defaults:{colorTheme:'owned'}}; writeFileSync(join(ws,'config.json'),JSON.stringify(data));
      assert.equal(getWorkspaceColorTheme(ws),undefined); assert.equal(JSON.parse(readFileSync(join(ws,'config.json'),'utf8')).defaults.colorTheme,'owned');
      assert.equal(JSON.parse(readFileSync(join(process.env.PHANERIS_CONFIG_DIR,'themes/owned.json'),'utf8')).name,'Owned');
      console.log('Built-in selection, legacy fallback, mode/font preservation, workspace inheritance and user ownership verified');`
    const child = Bun.spawn([process.execPath, '-e', source], { cwd: root, env: { ...process.env, PHANERIS_CONFIG_DIR: configDir }, stdout: 'pipe', stderr: 'pipe' })
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    samples.push({ storage: stdout, stderr }); assert.equal(code, 0, stderr)
  })
  const server = await buildFixturePage({ runDirectory: run.directory, entry: 'scripts/verification/fixtures/theme-contract.tsx' })
  const launched = await launchWorkflowBrowser()
  const context = await launched.browser.newContext({ viewport: { width: 1280, height: 920 }, reducedMotion: 'reduce', colorScheme: 'light' })
  const page = await context.newPage(); page.on('pageerror', error => errors.push(error.stack ?? error.message)); await context.tracing.start({ screenshots: true, snapshots: true })
  try {
    for (const host of ['electron', 'ui', 'viewer', 'webui']) {
      await page.goto(`${server.url}?css=${host}.css`, { waitUntil: 'networkidle', timeout: 120_000 })
      await page.locator('[data-contract-ready]').waitFor()
      for (const mode of ['light', 'dark'] as const) await check(`D03-${host}-${mode}-static-runtime-parity`, async () => {
        await page.evaluate(mode => window.themeContract.choose('default', mode), mode)
        await page.waitForFunction(mode => {
          const state = JSON.parse(document.querySelector('[data-testid="state"]')!.textContent!); return state.status === 'ready' && state.mode === mode
        }, mode)
        const sample = await page.evaluate(() => {
          const root = document.documentElement, style = document.getElementById('craft-theme-overrides') as HTMLStyleElement
          const keys = ['accent', 'info', 'success', 'destructive'].flatMap(role => [`--${role}`, `--${role}-text`, `--on-${role}`])
          const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!
          const color = (value: string) => { const el = document.createElement('i'); el.style.color = value; document.body.append(el); const css = getComputedStyle(el).color; el.remove(); ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); return Array.from(ctx.getImageData(0, 0, 1, 1).data) }
          const read = () => Object.fromEntries(keys.map(key => [key, color(getComputedStyle(root).getPropertyValue(key))]))
          const runtime = read(); style.disabled = true; const baseline = read(); style.disabled = false
          return { runtime, baseline }
        })
        samples.push({ host, mode, sample }); assert.deepEqual(sample.runtime, sample.baseline)
        if (host === 'electron') await page.screenshot({ path: join(run.directory, `semantic-${mode}.png`) })
      })
    }
    await check('D04-raw-color-is-retained-when-readable', async () => {
      const result = await page.evaluate(async theme => {
        const compiled = await window.themeContract.compile(theme)
        return compiled.tokens
      }, { ...DEFAULT_THEME_FILE, accent: '#17428A', success: '#1B5939' })
      assert.equal(result.light['--accent-text']?.toLowerCase(), '#17428a')
      assert.equal(result.light['--success-text']?.toLowerCase(), '#1b5939')
    })
    await check('D05-poor-text-adjusted-raw-untouched', async () => {
      const result = await page.evaluate(async theme => (await window.themeContract.compile(theme)).tokens.light,
        { ...DEFAULT_THEME_FILE, accent: '#f5d900', success: '#a0eeaa' })
      assert.equal(result['--accent'], '#f5d900'); assert.equal(result['--success'], '#a0eeaa')
      assert.notEqual(result['--accent-text'], '#f5d900'); assert.notEqual(result['--success-text'], '#a0eeaa')
      assert.equal(result['--on-accent'], '#000000')
    })
    await check('D08-default-status-hover-contrast', async () => {
      const ratios = await page.evaluate(async theme => {
        const compiled = await window.themeContract.compile(theme), canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!
        const rgb = (value: string) => { ctx.fillStyle = value; ctx.fillRect(0, 0, 1, 1); return Array.from(ctx.getImageData(0, 0, 1, 1).data) }
        const luminance = (color: number[]) => color.slice(0, 3).reduce((sum, value, index) => {
          const c = value / 255; return sum + (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4) * [.2126, .7152, .0722][index]!
        }, 0)
        return (['light', 'dark'] as const).flatMap(mode => {
          const tokens = compiled.tokens[mode]
          return ['accent', 'info', 'success', 'destructive'].flatMap(role => {
            const text = rgb(tokens[`--${role}-text`]!), raw = rgb(tokens[`--${role}`]!)
            return ['background', 'paper', 'muted', 'card', 'input', 'popover-solid', 'secondary', 'user-message-bubble'].map(surface => {
              const base = rgb(tokens[`--${surface}`]!), wash = base.slice(0, 3).map((value, i) => raw[i]! * .2 + value * .8)
              const a = luminance(text), b = luminance(wash)
              return { mode, role, surface, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) }
            })
          })
        })
      }, DEFAULT_THEME_FILE)
      samples.push({ hoverContrasts: ratios }); assert(ratios.every(sample => sample.ratio >= 4.5), JSON.stringify(ratios.filter(sample => sample.ratio < 4.5)))
    })
    await check('D06-appearance-default-theme', async () => {
      await page.goto(`${server.url}?css=electron.css&appearance=true`, { waitUntil: 'networkidle', timeout: 120_000 })
      const picker = page.getByRole('combobox', { name: zh['settings.appearance.colorTheme'], exact: true })
      const choices = [...Object.entries(BUILTIN_THEMES), ['owned', { name: 'Owned' }], ['default', DEFAULT_THEME_FILE]] as const
      for (const [id, { name }] of choices) {
        await picker.click()
        await page.getByRole('option', { name, exact: true }).click()
        await page.waitForFunction(id => (document.documentElement.dataset.theme ?? 'default') === id
          && document.documentElement.dataset.themeStatus === 'ready', id)
        assert.equal((await page.evaluate(() => window.electronAPI.getThemePreferences())).colorTheme, id)
      }
      let lightBounds

      for (const mode of ['light', 'dark'] as const) {
        await page.getByRole('radio', { name: mode === 'light' ? '浅色' : '深色', exact: true }).click()
        await page.waitForFunction(mode => document.documentElement.dataset.themeStatus === 'ready'
          && document.documentElement.classList.contains(mode), mode)
        assert.equal((await page.evaluate(() => window.electronAPI.getThemePreferences())).colorTheme, 'default')
        const bounds = await picker.boundingBox()
        assert(bounds)
        if (mode === 'light') lightBounds = bounds
        else {
          assert.deepEqual(bounds, lightBounds, 'Default mode switch must preserve control geometry')
          assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement, '::before').backgroundColor), 'rgb(8, 9, 10)')
        }
        await page.screenshot({ path: join(run.directory, `appearance-default-${mode}.png`) })
      }
      assert.equal(await page.getByText('工作区主题', { exact: true }).count(), 0)
    })
    const controls = `${server.url}?css=electron.css&appearance=true&controls`
    await check('D10-tool-names-and-command-badges-fit', async () => {
      await page.goto(controls, { waitUntil: 'networkidle' })
      const table = page.getByRole('table').filter({ has: page.getByText('Phaneris', { exact: true }) })
      await table.waitFor()
      await page.evaluate(() => document.fonts.ready)
      for (const width of [337, 390, 1040]) {
        await page.setViewportSize({ width, height: 920 })
        await page.waitForFunction(width => document.querySelector('.settings-tool-icons')?.clientWidth === Math.min(800, width - 40), width)
        const layout = await table.evaluate(node => {
          const rows = Array.from(node.querySelectorAll<HTMLTableRowElement>('tbody tr'))
          const broken = rows.filter(row => {
            const [icon, name, commands] = row.querySelectorAll('td')
            const image = icon.querySelector('img')!
            const label = name.firstElementChild!
            const range = document.createRange()
            range.selectNodeContents(label)
            const badges = [...commands.querySelectorAll('span')]
            return image.clientWidth < 18 || !image.naturalWidth || range.getClientRects().length !== 1
              || label.scrollWidth > label.clientWidth + 1
              || badges.some((badge, i) => {
                const prev = badges[i - 1]?.getBoundingClientRect(), rect = badge.getBoundingClientRect()
                range.selectNodeContents(badge)
                if (range.getClientRects().length !== 1) return true
                return prev && (prev.top === rect.top ? rect.left - prev.right : rect.top - prev.bottom) < 4
              })
          })
          const [icon, name, commands] = Array.from(rows[0].cells, cell => cell.getBoundingClientRect())
          const tableWidth = node.getBoundingClientRect().width
          return { rows: rows.length, broken: broken.map(row => row.cells[1].textContent),
            nameStart: (name.left - icon.left) / tableWidth,
            commandsStart: (commands.left - icon.left) / tableWidth,
            overflow: node.scrollWidth > node.parentElement!.clientWidth + 1 }
        })
        assert(layout.rows > 20)
        assert.deepEqual(layout.broken, [], `Broken tool rows at ${width}px: ${layout.broken.join(', ')}`)
        assert(!layout.overflow)
        if (width >= 1000) {
          assert(layout.nameStart >= 0.16 && layout.nameStart <= 0.25, 'Use the available space between the icon and tool name')
          assert(layout.commandsStart >= 0.44 && layout.commandsStart <= 0.56, 'Commands should occupy the right half on desktop')
        }
        await page.locator('.settings-tool-icons').screenshot({ path: join(run.directory, `tools-${width}.png`) })
      }
    })
    await check('D11-long-select-browsing-and-search', async () => {
      await page.setViewportSize({ width: 1040, height: 920 })
      await page.goto(controls, { waitUntil: 'networkidle' })
      const picker = page.getByRole('combobox', { name: zh['settings.appearance.colorTheme'], exact: true })
      const search = page.getByRole('dialog').locator('input')
      const selected = page.getByRole('option', { name: 'Sample 20', exact: true })
      await picker.click()
      await search.waitFor()
      await page.waitForFunction(() => (document.querySelector('[role="listbox"]')?.scrollTop ?? 0) > 0, null, { timeout: 3000 })
      assert(!await search.evaluate(node => node === document.activeElement), 'Opening the menu must not focus search')
      assert(await selected.evaluate(node => {
        const item = node.getBoundingClientRect(), list = node.closest('[role="listbox"]')!.getBoundingClientRect()
        return item.top >= list.top - 1 && item.bottom <= list.bottom + 1
      }), 'The selected item must be in view')
      assert(await page.getByRole('listbox').evaluate(list => {
        const bounds = list.getBoundingClientRect()
        return Array.from(list.querySelectorAll('[role="option"]')).every(option => {
          const row = option.getBoundingClientRect()
          return row.bottom <= bounds.top + 1 || row.top >= bounds.top - 1
        })
      }), 'Opening a long list should not leave a partial row under search')
      await page.getByRole('dialog').screenshot({ path: join(run.directory, 'searchable-select.png') })
      await page.keyboard.type('23')
      assert.equal(await search.inputValue(), '23')
      await page.getByRole('option', { name: 'Sample 23', exact: true }).click()
      assert.equal(await picker.textContent(), 'Sample 23')
      await picker.click()
      assert.equal(await search.inputValue(), '')
      assert(!await search.evaluate(node => node === document.activeElement))
      await search.click()
      await page.keyboard.type('Sample 14')
      await page.keyboard.press('Enter')
      assert.equal(await picker.textContent(), 'Sample 14')
      await picker.focus()
      await page.keyboard.press('Enter')
      await search.waitFor()
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Escape')
      await search.waitFor({ state: 'hidden' })
      assert(await picker.evaluate(node => node === document.activeElement))
    })
    await check('D07-no-page-errors', () => assert.deepEqual(errors, []))
    await check('D09-status-actions-keyboard-and-touch', async () => {
      const touch = await launched.browser.newContext({ viewport: { width: 390, height: 920 }, hasTouch: true, reducedMotion: 'reduce' })
      touch.setDefaultTimeout(30_000)
      try {
        const actions = await touch.newPage(); actions.on('pageerror', error => errors.push(error.message))
        await actions.goto(`${server.url}?css=electron.css&inline=true`, { waitUntil: 'networkidle', timeout: 120_000 })
        await actions.locator('[data-contract-ready]').waitFor()
        for (const mode of ['light', 'dark'] as const) {
          await actions.evaluate(mode => window.themeContract.choose('default', mode), mode)
          await actions.waitForFunction(mode => JSON.parse(document.querySelector('[data-testid="state"]')!.textContent!).mode === mode, mode)
          for (const [surface, name] of [['inline-success', 'Done'], ['inline-error', 'Retry']]) {
            const button = actions.getByTestId(surface!).getByRole('button', { name, exact: true })
            const rect = await button.boundingBox(); assert(rect && rect.width >= 43.9 && rect.height >= 43.9)
            await button.focus(); await actions.keyboard.press('Enter')
          }
        }
        assert.deepEqual(await actions.evaluate(() => window.themeContract.inlineCalls), ['dismiss', 'retry', 'dismiss', 'retry'])
        await actions.screenshot({ path: join(run.directory, 'status-actions-dark-390.png') })
      } finally { await touch.close() }
    })
    assert.deepEqual(errors, [])
  } finally {
    run.json('checks.json', { checks, samples, errors }); await context.tracing.stop({ path: join(run.directory, 'trace.zip') })
    await context.close(); await server.close(); await launched.close()
  }
  run.complete(checks.filter(check => check.passed).map(check => check.id), ['Packaged/native clients', 'Physical macOS/Linux devices'])
  assert(checks.every(check => check.passed), JSON.stringify(checks.filter(check => !check.passed), null, 2))
})
