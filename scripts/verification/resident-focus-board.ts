import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { verificationWorkflow } from './verification-artifacts'
import { buildFixturePage } from './fixture-bundle'
import { launchWorkflowBrowser, gotoWithRetry } from './workflow-browser'
import type { TaskProjectionView, TaskStage } from '@phaneris/session-tools-core/task-delegation-contracts'
import type { TaskDeliverable, TaskOutputReference } from '@phaneris/session-tools-core/task-result-contracts'
import type { ResolvedArtifact } from '@phaneris/shared/artifacts'

const longTitle = '整理访谈纪要并保留每次访谈的原始出处及引用依据'.repeat(4)
const stages: TaskStage[] = ['candidate_result', 'running', 'queued', 'ready', 'paused', 'accepted']
const items: TaskProjectionView[] = stages.map((stage, index) => ({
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
const at = Date.now()
const running = items[1]!
running.executedVersion = 1
running.definitionAheadOfExecution = true
running.changes.push({ id: 'edit', taskId: running.task.id, requestId: 'revise', items: [],
  acceptance: { before: [], after: running.task.acceptance }, producedVersion: 2, createdAt: at })
const pending = 'Change pending · Every reported figure links to its primary source.'
const file: TaskOutputReference = { id: 'draft', key: 'summary', role: 'final', title: 'Summary', sourcePath: '/work/summary.md',
  artifactId: 'summary', revision: 'a'.repeat(64), mimeType: 'text/markdown', size: 40 }
const source = { sessionId: 'worker', messageId: 'worker-message' }
items[0]!.assignments.push({ id: 'assignment', delegationId: 'delegation', taskId: 'task-0', state: 'completed', sessionId: source.sessionId,
  definitionVersion: 2, requirementIds: [], createdAt: at - 2000, updatedAt: at - 1000,
  result: { definitionVersion: 2, manifestRevision: 2, source, outputs: [file] } })
const published: TaskDeliverable = { ...file, delegationId: 'delegation', taskTitle: 'Original title', createdAt: at - 1000,
  result: source, manifestRevision: 2, supporting: [] }
const deliverables: TaskDeliverable[] = [published, { ...published, taskId: 'task-0', revision: 'b'.repeat(64), createdAt: at - 2000 },
  { ...published, delegationId: 'legacy', taskTitle: 'Legacy worker', artifactId: 'notes', sourcePath: '/work/notes.md' },
  { ...published, id: 'hidden', hidden: true, artifactId: 'private' }]
const direct: ResolvedArtifact = { activePath: '/work/brief.md', editablePath: null, artifact: {
  id: 'direct', workspaceId: 'fixture', sessionId: 'fixture-assistant', turnId: 'turn-18', title: 'Brief',
  sourcePath: '/work/brief.md', kind: 'text', engineId: 'native-preview', mimeType: 'text/markdown', status: 'current',
  capabilities: { preview: true, inspect: true, edit: false, materialize: false }, provenance: { origin: 'generated', createdAt: at },
  createdAt: at, updatedAt: at, currentRevision: 'c'.repeat(64), baseRevision: null, draftRevision: null,
  revisions: [{ id: 'c'.repeat(64), contentHash: 'c'.repeat(64), size: 32, createdAt: at, origin: 'create' }], previews: [], deliverables: [],
} }
const watches = [
  { inputId: 'watch-1', position: 0, goalId: 'watch-goal-1', purpose: 'Wait for receipts', state: 'active' as const, expiresAt: at + 60000 },
  { inputId: 'watch-2', position: 0, goalId: 'watch-goal-2', purpose: 'Wait for prior quarter', state: 'expired' as const, expiresAt: at - 60000 },
]

await verificationWorkflow('resident-focus-board', async run => {
  const bundle = await buildFixturePage({ runDirectory: run.directory, entry: resolve(import.meta.dir, 'fixtures/resident-focus-board.tsx') })
  const launched = await launchWorkflowBrowser()
  const context = await launched.browser.newContext({ viewport: { width: 1100, height: 820 } })
  const page = await context.newPage()
  const errors: string[] = []
  const scenes: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await context.addInitScript(value => { window.focusBoardData = value }, {
    items, watches, deliverables, artifacts: [direct],
  })
  await context.tracing.start({ screenshots: true, snapshots: true })
  try {
    await gotoWithRetry(page, bundle.url)
    const board = page.getByTestId('focus-board')
    const summary = board.getByTestId('focus-peek-task')
    await summary.first().waitFor()
    assert.equal(await summary.count(), 3)
    assert.equal(await summary.first().getAttribute('data-task'), 'task-0')
    assert.equal(await summary.filter({ hasText: pending }).count(), 1)
    const assertStatusAlignment = async () => {
      const rows = await summary.evaluateAll(nodes => nodes.map(node => {
        const title = node.querySelector('.focus-card-title')!.getBoundingClientRect()
        const state = node.querySelector('.focus-state')!.getBoundingClientRect()
        return { titleRight: title.right, titleTop: title.top, stateLeft: state.left, stateRight: state.right, stateTop: state.top }
      }))
      assert.equal(rows.length, 3)
      for (const row of rows) {
        assert(row.stateLeft > row.titleRight)
        assert(Math.abs(row.stateTop - row.titleTop) <= 2)
        assert(Math.abs(row.stateRight - rows[0]!.stateRight) <= 1)
      }
    }
    await assertStatusAlignment()
    await page.setViewportSize({ width: 320, height: 580 })
    await assertStatusAlignment()
    await page.setViewportSize({ width: 1100, height: 820 })
    scenes.push('FB09-first-and-following-statuses-share-a-right-aligned-first-line-at-both-widths')
    assert.equal(await board.getByTestId('focus-accept').count(), 0)
    assert.equal(await board.getByRole('heading').count(), 0)
    assert.equal(await board.getByTestId('focus-channels').count(), 0)
    assert.equal(await board.getByTestId('focus-task-artifact').count(), 1)
    await board.getByTestId('focus-task-artifact').click()
    assert.deepEqual(await page.evaluate(() => window.focusBoardLastPreview), { revision: file.revision, artifactId: file.artifactId })
    await page.screenshot({ path: join(run.directory, 'focus-board-peek.png') })
    scenes.push('FB01-peek-prioritizes-review-and-bounds-the-summary')

    await summary.first().click()
    const taskTab = board.getByRole('tab', { name: /Current tasks/ })
    const fileTab = board.getByRole('tab', { name: /Deliverables/ })
    await page.waitForSelector('.focus-card[data-task="task-0"][data-expanded="true"]')
    assert.equal(await taskTab.textContent(), 'Current tasks6')
    assert.equal(await fileTab.textContent(), 'Deliverables4')
    assert.equal(await board.getByTestId('focus-accept').count(), 1)
    const archive = board.getByTestId('focus-history')
    assert.equal(await archive.getAttribute('aria-expanded'), 'false')
    await archive.click()
    await board.getByText('Expired', { exact: true }).waitFor()
    await board.getByText(items[5]!.task.title, { exact: true }).waitFor()
    await archive.click()
    assert.equal(await board.getByText('Expired', { exact: true }).count(), 0)
    scenes.push('FB05-paged-current-count-and-collapsed-ended-and-expired-history')

    const channels = board.getByTestId('focus-channels')
    await channels.getByText('Reconnect (1)', { exact: true }).waitFor()
    await channels.getByRole('button').click()
    assert.deepEqual(await channels.locator('.focus-binding small').allTextContents(), ['Design room', 'Review group'])
    await page.evaluate(() => window.focusBoardChannel('other', 'lark', { state: 'connected', connected: true }))
    await channels.getByText('Disconnected', { exact: true }).waitFor()
    await page.evaluate(() => window.focusBoardChannel('fixture', 'lark', { state: 'connected', connected: true }))
    await channels.locator('.focus-channel-summary [data-health="connected"]').waitFor()
    await channels.locator('.focus-channel-summary').click()
    scenes.push('FB06-workspace-and-assistant-binding-isolation-and-live-platform-health')

    await taskTab.focus()
    await page.keyboard.press('ArrowRight')
    const groups = board.locator('.focus-file-group')
    await groups.first().waitFor()
    assert.equal(await fileTab.getAttribute('aria-selected'), 'true')
    assert.equal(await groups.count(), 3)
    const group = groups.filter({ hasText: items[0]!.task.title })
    assert.equal(await group.getByTestId('focus-task-artifact').count(), 2)
    await group.getByTestId('focus-task-artifact').last().click()
    assert.equal(await page.evaluate(() => window.focusBoardLastPreview?.revision), 'b'.repeat(64))
    await groups.filter({ hasText: 'Assistant conversation' }).locator('.focus-source').click()
    assert.deepEqual(await page.evaluate(() => window.focusBoardLastSource), { kind: 'assistant', sessionId: 'fixture-assistant', turnId: 'turn-18' })
    await groups.filter({ hasText: 'Legacy worker' }).locator('.focus-source').click()
    assert.deepEqual(await page.evaluate(() => window.focusBoardLastSource), { kind: 'worker', title: 'Legacy worker', ...source })
    await page.screenshot({ path: join(run.directory, 'focus-board-files.png') })
    await group.locator('.focus-source').click()
    assert.equal(await taskTab.getAttribute('aria-selected'), 'true')
    assert.equal(await board.locator('.focus-card[data-expanded="true"]').getAttribute('data-task'), 'task-0')
    scenes.push('FB07-files-grouped-by-owner-pinned-to-revisions-and-linked-to-exact-source')

    const row = board.getByTestId('focus-task-row').filter({ hasText: longTitle })
    await row.waitFor()
    assert.equal(await row.locator('.focus-card-reason').textContent(), pending)
    scenes.push('FB10-peek-and-panel-show-the-same-pending-edit')
    const card = board.getByTestId('focus-task-card').filter({ hasText: longTitle })
    assert.equal(await card.getAttribute('data-expanded'), 'false')
    await page.screenshot({ path: join(run.directory, 'focus-board-dock-list.png') })
    await row.focus()
    await page.keyboard.press('Enter')
    const record = board.getByTestId('focus-record')
    await record.waitFor()
    await card.locator('.focus-card-details').waitFor()
    assert.equal(await record.locator('.focus-card[data-expanded="true"] .focus-card-title').textContent(), longTitle)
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
    await board.locator('.focus-peek-footer').click()
    await channels.getByRole('button').click()
    await page.getByRole('menuitem', { name: 'WeChat', exact: true }).click()
    await page.waitForFunction(() => window.focusBoardPair?.platform === 'wechat')
    assert.equal(await page.evaluate(() => window.focusBoardPair?.session), 'fixture-assistant')
    scenes.push('FB08-unbound-channel-picker-routes-pairing-to-the-assistant')
    assert.deepEqual(errors, [])
    run.json('focus-board-evidence.json', { scenes, geometry, errors })
    run.complete(scenes, ['Electron navigation and pinned artifact preview covered by assistant-task-panel'])
  } finally {
    await context.tracing.stop({ path: join(run.directory, 'focus-board-trace.zip') })
    await launched.close()
    await bundle.close()
  }
})
