import assert from 'node:assert/strict'
import type { Locator, Page } from 'playwright'
import { buildFixturePage } from './fixture-bundle'
import { gotoWithRetry, launchWorkflowBrowser } from './workflow-browser'
import { verificationWorkflow } from './verification-artifacts'

async function drag(page: Page, source: Locator, target: Locator, cancel = false) {
  const from = await source.boundingBox(), to = await target.boundingBox()
  assert(from && to)
  const origin = { x: from.x + from.width / 2, y: from.y + from.height / 2 }
  await page.mouse.move(origin.x, origin.y)
  await page.mouse.down()
  await page.mouse.move(origin.x, origin.y + 9, { steps: 3 })
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  if (cancel) await page.keyboard.press('Escape')
  await page.mouse.up()
}

await verificationWorkflow('drag-reorder', async evidence => {
  const fixture = await buildFixturePage({ runDirectory: evidence.directory, entry: 'scripts/verification/fixtures/drag-reorder.tsx' })
  try {
    const browser = await launchWorkflowBrowser()
    try {
      const page = await browser.browser.newPage({ viewport: { width: 960, height: 720 } })
      await gotoWithRetry(page, fixture.url)
      const first = page.getByRole('button', { name: 'One', exact: true })
      const third = page.getByRole('button', { name: 'Three', exact: true })
      await first.focus()
      await page.keyboard.press('Space')
      assert.equal(await page.getByTestId('activated').textContent(), 'One')
      assert.equal(await first.evaluate(element => document.activeElement === element), true)

      await drag(page, page.getByRole('button', { name: 'Action One', exact: true }), third)
      assert.equal(await page.getByTestId('order').textContent(), 'One,Two,Three')
      await drag(page, first, third, true)
      await page.locator('.sortable-overlay').waitFor({ state: 'hidden' })
      assert.equal(await page.getByTestId('order').textContent(), 'One,Two,Three')
      await drag(page, first, third)
      await page.waitForFunction(() => document.querySelector('[data-testid="order"]')?.textContent === 'Two,Three,One')

      const task = page.getByText('Movable task', { exact: true }).first()
      const destination = page.getByTestId('board').locator('.overflow-y-auto').last()
      await drag(page, task, destination)
      await page.waitForFunction(() => document.querySelector('[data-testid="column"]')?.textContent === 'done')
      evidence.complete(['keyboard-navigation-focus', 'interactive-child-guard', 'escape-cancels', 'same-list-reorder', 'cross-column-placement'], [])
    } finally { await browser.close() }
  } finally { await fixture.close() }
})
