import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { verificationWorkflow } from './verification-artifacts'
import { buildFixturePage } from './fixture-bundle'
import { launchWorkflowBrowser, gotoWithRetry } from './workflow-browser'

const longTitle = '整理访谈纪要并保留每次访谈的原始出处及引用依据'.repeat(4)
const items = ['candidate_result', 'running', 'queued', 'ready', 'paused', 'accepted'].map((stage, index) => ({
  task: {
    id: `task-${index}`, goalId: 'goal', title: index === 1 ? longTitle : `Quarterly cost review · Task ${index}`,
    scopeIn: ['Source records'], scopeOut: ['Forecasts'],
    acceptance: [{ id: 'criterion', statement: 'Every reported figure links to its primary source.' }],
    dependsOn: [], definitionVersion: 2, createdAt: 1, updatedAt: 1,
  },
  goal: { id: 'goal', title: 'Quarterly cost review', successCriteria: [], createdAt: 1, updatedAt: 1 },
  requirements: [{
    id: `requirement-${index}`, taskId: `task-${index}`, version: 2, scope: 'goal', state: 'active', createdAt: 1,
    statement: 'Use the same cost basis for every quarter.',
  }],
  activeRequirements: [], changes: [], assignments: [],
  stage, definitionVersion: 2, definitionAheadOfExecution: false,
}))

await verificationWorkflow('resident-focus-board', async run => {
  const bundle = await buildFixturePage({ runDirectory: run.directory, entry: resolve(import.meta.dir, 'fixtures/resident-focus-board.tsx') })
  const launched = await launchWorkflowBrowser()
  const context = await launched.browser.newContext({ viewport: { width: 1100, height: 820 } })
  const page = await context.newPage()
  const errors: string[] = []
  const scenes: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await context.addInitScript(value => { window.focusBoardData = value }, {
    items,
    deliverables: [],
    scheduling: { occupied: 1, capacity: 18, queued: 2, paused: 1 },
  })
  await context.tracing.start({ screenshots: true, snapshots: true })
  try {
    await gotoWithRetry(page, bundle.url)
    const board = page.getByTestId('focus-board')
    const summary = board.getByTestId('focus-peek-task')
    await summary.first().waitFor()
    assert.equal(await summary.count(), 3)
    assert.equal(await summary.first().getAttribute('data-task'), 'task-0')
    assert.equal(await board.getByTestId('focus-accept').count(), 0)
    await page.screenshot({ path: join(run.directory, 'focus-board-peek.png') })
    scenes.push('FB01-peek-prioritizes-review-and-bounds-the-summary')

    await page.evaluate(() => window.focusBoardSurface('dock'))
    const row = board.getByTestId('focus-task-row').filter({ hasText: longTitle })
    await row.waitFor()
    const card = board.getByTestId('focus-task-card').filter({ hasText: longTitle })
    assert.equal(await card.getAttribute('open'), null)
    await page.screenshot({ path: join(run.directory, 'focus-board-dock-list.png') })
    await row.focus()
    await page.keyboard.press('Enter')
    const record = board.getByTestId('focus-record')
    await record.waitFor()
    await card.locator('.focus-card-details').waitFor()
    assert.equal(await record.locator('.focus-card[open] .focus-card-title').textContent(), longTitle)
    assert.equal(await card.getByTestId('focus-accept').count(), 0)
    await page.keyboard.press('Enter')
    await card.locator('.focus-card-details').waitFor({ state: 'detached' })
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-task') === 'task-1')
    scenes.push('FB02-named-navigation-restores-keyboard-focus-and-running-tasks-avoid-decision-copy')

    await page.setViewportSize({ width: 320, height: 580 })
    await page.evaluate(() => window.focusBoardMode(true))
    await row.waitFor()
    await row.click()
    await record.waitFor()
    const geometry = await board.evaluate(node => {
      const scroll = node.querySelector('.focus-viewport')!
      return { overflow: scroll.scrollWidth - scroll.clientWidth,
        width: Math.round(node.getBoundingClientRect().width),
        dark: document.documentElement.classList.contains('dark') }
    })
    assert.equal(geometry.dark, true)
    assert(geometry.width <= 320 && geometry.overflow <= 1)
    await page.screenshot({ path: join(run.directory, 'focus-board-dock-dark-narrow.png') })
    scenes.push('FB03-long-chinese-title-fits-narrow-dark-detail')

    await page.evaluate(() => { window.focusBoardSurface('peek'); window.focusBoardEmpty(true) })
    await board.locator('.focus-empty').waitFor()
    assert.equal(await summary.count(), 0)
    assert.equal(await board.locator('.focus-empty').textContent(), 'Nothing in progress.')
    await page.screenshot({ path: join(run.directory, 'focus-board-empty.png') })
    scenes.push('FB04-empty-summary-keeps-a-task-list-entry')
    assert.deepEqual(errors, [])
    run.json('focus-board-evidence.json', { scenes, geometry, errors })
    run.complete(scenes, ['Electron navigation and pinned artifact preview covered by assistant-task-panel'])
  } finally {
    await context.tracing.stop({ path: join(run.directory, 'focus-board-trace.zip') })
    await launched.close()
    await bundle.close()
  }
})
