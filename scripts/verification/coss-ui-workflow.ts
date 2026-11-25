
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { build, loadConfigFromFile, preview } from 'vite'
import type { Locator } from 'playwright'
import { verificationWorkflow } from './verification-artifacts'
import { gotoWithRetry, launchWorkflowBrowser } from './workflow-browser'

await verificationWorkflow('coss-ui', async run => {
  const root = resolve(import.meta.dirname, '../..')
  const fixture = '/scripts/verification/fixtures/coss-ui.tsx'
  const fixturePath = relative(root, run.directory).replaceAll('\\', '/') + '/index.html'
  const outDir = join(run.directory, 'dist')
  const css = relative(run.directory, join(root, 'apps/electron/src/renderer/index.css')).replaceAll('\\', '/')
  writeFileSync(join(run.directory, 'index.html'), '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="./host.css"><div id="root"></div><script type="module" src="' + fixture + '"></script>')
  writeFileSync(join(run.directory, 'host.css'), '@import "' + css + '";\n@source "' + join(root, fixture).replaceAll('\\', '/') + '";\n')

  const host = await loadConfigFromFile({ command: 'build', mode: 'production' }, join(root, 'apps/electron/vite.config.ts'))
  assert(host)
  await build({
    ...host.config,
    configFile: false,
    root,
    build: { outDir, emptyOutDir: false, sourcemap: false, rolldownOptions: { input: [join(root, fixturePath)] } },
  })
  const server = await preview({ configFile: false, root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
  const launched = await launchWorkflowBrowser()
  const context = await launched.browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const errors: string[] = []
  page.on('pageerror', error => {
    errors.push(error.message)
    console.error(error.message)
  })
  const port = (server.httpServer!.address() as { port: number }).port
  try {
    await gotoWithRetry(page, 'http://127.0.0.1:' + port + '/' + fixturePath, { waitUntil: 'load', timeoutMs: 20_000 })
    const trigger = page.getByRole('button', { name: 'Open dialog' })
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: 'Workspace' })
    const permission = dialog.getByRole('combobox', { name: 'Permissions' })
    assert.match(await permission.innerText(), /Ask each time/)
    await permission.click()
    await page.getByRole('option', { name: 'Read only' }).click()
    assert.match(await permission.innerText(), /Read only/)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert(await trigger.evaluate(element => element === document.activeElement))

    await page.getByRole('button', { name: 'Actions' }).click()
    await page.getByRole('menuitem', { name: 'Keep open' }).click()
    await page.getByText('Kept open').waitFor()
    await page.getByRole('menuitem', { name: 'More' }).hover()
    await page.getByRole('menuitem', { name: 'Select nested' }).click()
    await page.getByText('Submenu selected').waitFor()

    await page.getByRole('button', { name: 'Right-click target' }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Select context' }).click()
    await page.getByText('Context selected').waitFor()
    await page.getByRole('button', { name: 'Anchor' }).click()
    await page.getByText('Anchored content').waitFor()
    await page.keyboard.press('Escape')
    await page.getByText('Anchored content').waitFor({ state: 'hidden' })

    await page.getByRole('tab', { name: 'All' }).focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.getByRole('tab', { name: 'Done' }).getAttribute('aria-selected'), 'true')
    assert(await page.locator('[data-slot="scroll-area-viewport"]').first().evaluate(element => element.scrollHeight > element.clientHeight))

    const search = page.getByRole('combobox', { name: 'Search commands' })
    await search.fill('notes')
    await search.press('ArrowDown')
    await search.press('Enter')
    assert.equal(await page.locator('output').innerText(), 'Open notes')

    await page.getByRole('button', { name: 'Notify' }).click()
    await page.getByText('Workspace saved').waitFor()
    await page.getByRole('button', { name: 'Undo' }).click()
    await page.getByText('Undone').waitFor()
    await page.getByText('Workspace saved').waitFor({ state: 'hidden' })

    const name = page.getByRole('textbox', { name: 'Workspace name' })
    assert.equal(await name.getAttribute('aria-invalid'), 'true')
    assert(await name.getAttribute('aria-describedby'))
    await name.fill('Team workspace')
    await page.getByText('Enter a name').waitFor({ state: 'hidden' })

    const date = page.getByRole('button', { name: 'Due date' })
    await date.click()
    await page.getByRole('grid').getByRole('button').first().click()
    assert.match(await date.innerText(), /\d{4}-\d{2}-\d{2}/)

    await page.getByRole('button', { name: 'Help' }).hover()
    await page.getByRole('tooltip').getByText('Workspace help').waitFor()
    await page.getByRole('button', { name: 'Request confirmation' }).click()
    const confirm = page.getByRole('alertdialog', { name: 'Confirm reset' })
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await confirm.waitFor({ state: 'hidden' })

    const planTriggerState = (trigger: Locator) => trigger.evaluate(async button => {
      const chevron = button.querySelector('.lucide-chevron-down')!
      await Promise.allSettled([...chevron.getAnimations(), ...button.getAnimations()].map(animation => animation.finished))
      return { open: button.hasAttribute('data-popup-open'), rotation: getComputedStyle(chevron).rotate, background: getComputedStyle(button).backgroundColor }
    })
    const desktopPlan = page.getByRole('button', { name: 'Accept desktop plan' })
    await page.mouse.move(0, 0)
    const desktopClosed = await planTriggerState(desktopPlan)
    await desktopPlan.press('Enter')
    const desktopAccept = page.getByRole('menuitem', { name: /^Run desktop plan/ })
    await desktopAccept.waitFor()
    const desktopOpen = await planTriggerState(desktopPlan)
    assert.equal(desktopOpen.open, true)
    assert.equal(desktopOpen.rotation, '180deg')
    assert.notEqual(desktopOpen.background, desktopClosed.background)
    await desktopAccept.click()
    await page.getByText('Desktop plan accepted', { exact: true }).waitFor()
    await page.mouse.move(0, 0)
    assert.deepEqual(await planTriggerState(desktopPlan), desktopClosed)

    await page.setViewportSize({ width: 390, height: 844 })
    // Modal drawers hide their trigger from the accessibility tree while open.
    const compactPlan = page.locator('button[aria-label="Accept compact plan"]')
    const compactClosed = await planTriggerState(compactPlan)
    await compactPlan.press('Enter')
    const compactAccept = page.getByRole('button', { name: /^Run compact plan/ })
    await compactAccept.waitFor()
    const compactOpen = await planTriggerState(compactPlan)
    assert.equal(compactOpen.open, true)
    assert.equal(compactOpen.rotation, '180deg')
    await compactAccept.click()
    await page.getByText('Compact plan accepted', { exact: true }).waitFor()
    await page.mouse.move(0, 0)
    assert.deepEqual(await planTriggerState(compactPlan), compactClosed)
    run.json('accept-plan-trigger-states.json', { desktopClosed, desktopOpen, compactClosed, compactOpen })

    await page.getByRole('button', { name: 'Open drawer' }).click()
    const drawer = page.getByRole('dialog', { name: 'Task detail' })
    await drawer.waitFor()
    await page.screenshot({ path: join(run.directory, 'mobile-drawer.png'), animations: 'disabled' })
    await drawer.getByRole('button', { name: 'Finish review' }).click()
    await drawer.waitFor({ state: 'hidden' })
    const widths = (locator: Locator) => locator.evaluate(node => ({
      client: node.clientWidth, scroll: node.scrollWidth,
    }))
    const outer = await widths(page.getByTestId('vertical-scroll').locator('[data-slot="scroll-area-viewport"]'))
    const inner = await widths(page.getByTestId('local-horizontal-scroll'))
    const explicit = await widths(page.getByTestId('explicit-wide-scroll').locator('[data-slot="scroll-area-viewport"]'))
    const geometry = { outer, inner, explicit }
    assert.equal(outer.scroll, outer.client, JSON.stringify(geometry))
    assert(inner.scroll > inner.client, JSON.stringify(geometry))
    assert(explicit.scroll > explicit.client, JSON.stringify(geometry))
    for (const id of ['local-horizontal-scroll', 'explicit-wide-scroll']) {
      const root = page.getByTestId(id)
      const scroller = id === 'explicit-wide-scroll' ? root.locator('[data-slot="scroll-area-viewport"]') : root
      assert(await scroller.evaluate(node => { node.scrollLeft = 80; return node.scrollLeft }) > 0, id)
    }

    await page.setViewportSize({ width: 280, height: 760 })
    const popupBounds = async (slot: string) => {
      const popup = page.locator(`[data-slot="${slot}"]:visible`).last()
      await popup.waitFor()
      const box = await popup.boundingBox()
      assert(box && box.x >= -1 && box.x + box.width <= 281, `${slot}: ${JSON.stringify(box)}`)
      return box
    }
    await page.getByRole('button', { name: 'Anchor' }).click()
    const popover = await popupBounds('popover-content')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Actions' }).click()
    const menu = await popupBounds('dropdown-menu-content')
    await page.keyboard.press('Escape')
    await trigger.click()
    await permission.click()
    const select = await popupBounds('select-content')
    run.json('narrow-geometry.json', { ...geometry, popover, menu, select })
    assert.deepEqual(errors, [])
    const checks = ['nested-select', 'menu-dismissal', 'right-click', 'popover-anchor', 'tabs-and-scroll', 'command-keyboard', 'toast-action', 'field-validation', 'local-date', 'tooltip', 'confirmation', 'accept-plan-dropdown-open-state', 'accept-plan-drawer-open-state', 'mobile-drawer', 'nested-horizontal-scroll', 'narrow-positioned-overlays']
    run.json('checks.json', { checks })
    run.complete(checks)
  } finally {
    await context.close()
    await launched.close()
    await server.close()
  }
})
