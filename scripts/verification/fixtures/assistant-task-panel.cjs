const assert = require('node:assert/strict')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { _electron } = require('playwright')
const { firstBusinessWindow } = require('./electron-windows.cjs')

/**
 * The assistant work board in the shipped application, on both surfaces it
 * appears: the titlebar peek and the panel inside the assistant's own view.
 *
 * The records were written by the Host store before launch, so a passing
 * assertion means a user would see these facts, not a fixture's copy of them.
 */
;(async () => {
  const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  const env = { ...process.env, PHANERIS_CONFIG_DIR: fixture.config, PHANERIS_RPC_PORT: '0', PHANERIS_DISABLE_MESSAGING: '0',
    PHANERIS_TELEMETRY_ENABLED: '0', NODE_ENV: 'production' }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.VITE_DEV_SERVER_URL
  const app = await _electron.launch({ ...(fixture.executable ? { executablePath: fixture.executable } : {}),
    args: [...(fixture.executable ? [] : [join(fixture.root, 'apps/electron')]), `--user-data-dir=${join(fixture.config, 'electron-profile')}`],
    cwd: fixture.root, env, timeout: 90_000 })
  const scenes = [], errors = []
  const page = await firstBusinessWindow(app, { timeout: 90_000 })
  page.on('pageerror', error => errors.push(error.message))
  await page.context().tracing.start({ screenshots: true, snapshots: true })
  const window = await app.browserWindow(page)
  try {
    await window.evaluate(window => { window.webContents.setBackgroundThrottling(false); window.setContentSize(1280, 900) })
    await page.waitForFunction(() => document.documentElement.dataset.themeStatus === 'ready')

    // ── Surface 1: the peek that opens on hover over the assistant's slot ──
    // Close the assistant view first if the restored route opened it: the peek
    // belongs to the ordinary workspace, and the surface covers the titlebar.
    const surface = page.getByTestId('resident-assistant-surface')
    if (await surface.count()) {
      await page.getByTestId('resident-close').click()
      await surface.waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {})
      await page.mouse.move(0, 400)
      await page.waitForTimeout(400)
    }
    // The island's look is the product's own and is not under test here; what
    // is tested is that resting on it shows the board.
    await page.getByTestId('resident-brand-entry').hover()
    const peek = page.getByTestId('resident-snapshot')
    await peek.waitFor({ state: 'visible', timeout: 30_000 })
    const peekBoard = peek.getByTestId('resident-peek-board')
    await peekBoard.waitFor({ timeout: 30_000 })
    await peekBoard.getByTestId('focus-board').waitFor({ timeout: 30_000 })
    const seeded = JSON.parse(readFileSync(join(fixture.output, 'task-store-records.json'), 'utf8'))
    const candidate = peekBoard.getByTestId('focus-peek-task').filter({ hasText: 'PANEL_TASK_AWAITING_ACCEPTANCE' })
    await candidate.waitFor()
    assert((await peekBoard.getByTestId('focus-peek-task').count()) <= 4)
    assert.equal(await peekBoard.getByTestId('focus-accept').count(), 0)
    await page.screenshot({ path: join(fixture.output, 'board-peek.png') })
    scenes.push('FB01-peek-shows-a-bounded-named-summary-without-decision-controls')

    await candidate.click()
    const assistant = page.getByTestId('resident-assistant-surface')
    const panel = page.getByTestId('resident-work-panel')
    const board = panel.getByTestId('focus-board')
    await board.getByTestId('focus-record').waitFor()
    await board.getByTestId('focus-task-picker').filter({ hasText: 'PANEL_TASK_AWAITING_ACCEPTANCE' }).waitFor()
    assert.equal(await board.getByTestId('focus-task-row').filter({ visible: true }).count(), 0)
    assert.equal(await board.getByTestId('focus-pause').count(), 0)
    const groups = await board.locator('details > summary').allTextContents()
    assert.deepEqual(groups.map(item => item.trim()), ['待办', '任务产物', '引用'])
    const chat = assistant.locator('.resident-surface-chat')
    const [chatBox, panelBox] = await Promise.all([chat.boundingBox(), panel.boundingBox()])
    assert(chatBox.x + chatBox.width <= panelBox.x + 1, 'right panel must leave the chat usable')
    assert.match(await panel.evaluate(node => getComputedStyle(node).boxShadow), /0px -3px 9px/)
    await assistant.locator('[contenteditable="true"]').click()
    assert(await panel.isVisible())
    await page.screenshot({ path: join(fixture.output, 'board-panel.png') })
    scenes.push('FB02-peek-opens-the-same-task-and-wide-panel-leaves-chat-usable')

    await board.getByTestId('focus-task-artifact').click()
    const preview = page.getByTestId('resident-deliverable-preview')
    await preview.frameLocator('iframe').getByText('PANEL_PINNED_RESULT', { exact: true }).waitFor()
    assert.equal(await preview.frameLocator('iframe').getByText('PANEL_LATER_FILE', { exact: true }).count(), 0)
    await page.screenshot({ path: join(fixture.output, 'board-pinned-output.png') })
    await page.keyboard.press('Escape')
    await preview.waitFor({ state: 'hidden' })
    assert(await panel.isVisible(), 'Escape at the file preview leaves the task panel open')
    await board.getByTestId('focus-accept').click()
    await page.waitForFunction(async ({ workspaceId, taskId, artifactRevision }) => {
      const state = (await window.electronAPI.getAssistantTasks(workspaceId, { taskId })).items[0]
      return state?.stage === 'accepted' && state.verification?.result?.outputs[0]?.revision === artifactRevision
    }, { workspaceId: fixture.workspaceId, taskId: seeded.taskIds[1], artifactRevision: seeded.candidate.outputs[0].revision })
    scenes.push('FB06-card-opens-and-accepts-the-pinned-artifact-revision')

    const selectTask = async taskId => {
      await board.getByTestId('focus-task-picker').click()
      await page.locator(`[data-testid="focus-task-row"][data-task="${taskId}"]`).click()
    }
    await selectTask(seeded.taskIds[4])
    const dispatchWait = board.getByTestId('focus-dispatch-wait')
    assert.match(await dispatchWait.textContent(), /panel-source.*panel-source-owner/)
    assert.equal(await board.getByTestId('focus-back').count(), 0)
    scenes.push('FB07-dispatch-wait-shows-its-owner-and-source')
    await selectTask(seeded.taskIds[2])
    await board.getByText('Use a dark background', { exact: true }).waitFor()
    assert.equal(await board.getByText('Use light background', { exact: true }).count(), 0)
    assert.equal(await board.getByTestId('focus-executed').count(), 0)
    scenes.push('FB10-only-the-affected-current-requirement-is-shown')
    await selectTask(seeded.taskIds[5])
    const failedNotification = board.getByTestId('focus-notification-exhausted')
    assert.match(await failedNotification.textContent(), /结果通知尝试\s*3/)
    assert.equal(await failedNotification.getByTestId('focus-retry-notification').isEnabled(), true)
    await page.screenshot({ path: join(fixture.output, 'board-notification-exhausted.png') })
    scenes.push('FB08-accepted-task-still-exposes-exhausted-notification')

    await board.getByTestId('focus-task-picker').click()
    await page.getByTestId('focus-task-row').first().waitFor()
    await page.screenshot({ path: join(fixture.output, 'board-picker.png') })
    await page.keyboard.press('Escape')
    await window.evaluate(window => window.setContentSize(850, 720))
    await page.waitForFunction(() => document.querySelector('.resident-surface-chat').inert)
    assert(await panel.isVisible())
    await page.screenshot({ path: join(fixture.output, 'board-narrow.png') })
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    assert(await assistant.isVisible(), 'Escape closes only the board')
    await page.waitForFunction(() => !document.querySelector('.resident-surface-chat').inert)
    scenes.push('FB09-narrow-overlay-closes-without-closing-the-assistant')
    await page.getByTestId('resident-details-trigger').click()
    await board.getByTestId('focus-task-picker').waitFor()
    const unnamed = await board.evaluate(node => [...node.querySelectorAll('button')]
      .filter(button => !(button.getAttribute('aria-label') ?? button.textContent ?? '').trim()).length)
    assert.equal(unnamed, 0, 'every control has an accessible name')
    const branchEvidence = await page.evaluate(async workspaceId => {
      const ctx = command => window.electronAPI.residentAssistantContext(workspaceId, command)
      const keep = await ctx({ action: 'create', requestId: 'panel-keep-branch', label: 'PANEL_KEEP_BRANCH' })
      const remove = await ctx({ action: 'create', requestId: 'panel-remove-branch', label: 'PANEL_REMOVE_BRANCH' })
      const keepId = keep.selectedBranchIds[0]
      const removeId = remove.selectedBranchIds[0]
      await ctx({ action: 'delete_branches', branchIds: [removeId] })
      const after = await ctx({ action: 'manage_branches', limit: 20 })
      return { keepId, removeId, remaining: after.branches.items.map(item => item.id), focusId: after.focus.topicId }
    }, fixture.workspaceId)
    assert(branchEvidence.remaining.includes(branchEvidence.keepId))
    assert(!branchEvidence.remaining.includes(branchEvidence.removeId))
    assert.notEqual(branchEvidence.focusId, branchEvidence.removeId)
    scenes.push('FB11-branch-management-deletes-only-the-selected-branch-and-clears-its-focus')
    assert.deepEqual(errors, [])
    writeFileSync(join(fixture.output, 'board-evidence.json'), JSON.stringify({ scenes, errors, branchEvidence }, null, 2))
  } catch (error) {
    await page.screenshot({ path: join(fixture.output, 'board-failure.png'), timeout: 5000 }).catch(() => {})
    writeFileSync(join(fixture.output, 'board-debug.json'), JSON.stringify(await page.evaluate(() => ({
      url: location.href,
      peek: !!document.querySelector('[data-testid="resident-snapshot"]'),
      board: document.querySelectorAll('[data-testid="focus-board"]').length,
      rows: document.querySelectorAll('[data-testid="focus-task-row"]').length,
      panel: !!document.querySelector('[data-testid="resident-work-panel"]'),
      surface: !!document.querySelector('[data-session-kind="resident_assistant"]'),
      body: document.body.innerText.slice(0, 900),
    })).catch(() => ({})), null, 2))
    throw error
  } finally {
    await page.context().tracing.stop({ path: join(fixture.output, 'board-trace.zip') }).catch(() => {})
    await app.close()
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
