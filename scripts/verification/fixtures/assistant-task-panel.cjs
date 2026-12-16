const assert = require('node:assert/strict')
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { _electron } = require('playwright')
const { firstBusinessWindow } = require('./electron-windows.cjs')

;(async () => {
  const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  const seeded = JSON.parse(readFileSync(join(fixture.output, 'task-store-records.json'), 'utf8'))
  const env = { ...process.env, PHANERIS_CONFIG_DIR: fixture.config, PHANERIS_RPC_PORT: '0', PHANERIS_DISABLE_MESSAGING: '0',
    PHANERIS_TELEMETRY_ENABLED: '0', NODE_ENV: 'production' }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.VITE_DEV_SERVER_URL
  const app = await _electron.launch({ ...(fixture.executable ? { executablePath: fixture.executable } : {}),
    args: [...(fixture.executable ? [] : [join(fixture.root, 'apps/electron')]), '--lang=zh-CN', '--user-data-dir=' + join(fixture.config, 'electron-profile')],
    cwd: fixture.root, env, timeout: 90_000 })
  const scenes = [], errors = []
  const page = await firstBusinessWindow(app, { timeout: 90_000 })
  page.on('pageerror', error => errors.push(error.message))
  await page.context().tracing.start({ screenshots: true, snapshots: true })
  const window = await app.browserWindow(page)
  const auditContext = join(fixture.output, 'assistant-task-context.jsonl')
  const workerRequests = join(fixture.output, 'worker-requests.jsonl')
  const records = file => existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []
  const until = async (test, label) => {
    const end = Date.now() + 25_000
    while (!await test()) {
      assert(Date.now() < end, 'Did not observe ' + label)
      await new Promise(resolve => setTimeout(resolve, 150))
    }
  }
  try {
    await window.evaluate(window => {
      window.webContents.setBackgroundThrottling(false)
      window.setIgnoreMouseEvents(true)
      window.setFocusable(false)
      window.setOpacity(0)
      window.showInactive()
      window.setContentSize(1280, 900)
    })
    await page.evaluate(() => localStorage.setItem('i18nextLng', 'zh-Hans'))
    await page.reload()
    await page.waitForFunction(() => document.documentElement.dataset.themeStatus === 'ready')
    await page.evaluate(() => {
      window.panelActions = []
      window.addEventListener('phaneris-navigate', event => window.panelActions.push({ route: event.detail.route, stack: new Error().stack }))
      document.addEventListener('click', event => window.panelActions.push({ click: event.target.closest('button')?.innerText }), true)
    })
    const assistant = page.getByTestId('resident-assistant-surface')
    const panelTrigger = page.getByTestId('resident-details-trigger')
    const titlebarEntry = page.getByTestId('resident-brand-entry')
    const taskStatus = titlebarEntry.getByText('待验收', { exact: true })
    await taskStatus.waitFor()
    assert.match(await taskStatus.getAttribute('title'), /在呢.*待验收/)
    const overview = await page.evaluate(async id => window.electronAPI.getAssistantTasks(id, { limit: 1 }), fixture.workspaceId)
    assert.equal(overview.items.length, 1)
    assert.equal(overview.workspaceSummary.counts.candidate_result, 1)
    assert.equal(overview.workspaceSummary.counts.running, 1)
    scenes.push('host-workspace-summary-shows-task-review-and-assistant-availability-together')
    const ordinary = page.locator('.resident-workspace-background')
    const measureFrames = host => host.locator('[data-workbench-row]').evaluate(row => {
      const [chat, tool] = row.querySelectorAll('[data-panel-role="content"]')
      const left = chat.getBoundingClientRect(), right = tool.getBoundingClientRect()
      const chatStyle = getComputedStyle(chat), toolStyle = getComputedStyle(tool)
      return {
        atDefaultWidth: left.width === Math.round((left.width + right.width) * 0.45),
        gap: right.left - left.right, topOffset: right.top - left.top, heightDifference: right.height - left.height,
        corners: [chatStyle.borderTopRightRadius, chatStyle.borderBottomRightRadius, toolStyle.borderTopLeftRadius, toolStyle.borderBottomLeftRadius],
        shadows: [chatStyle.boxShadow, toolStyle.boxShadow], backgrounds: [chatStyle.backgroundColor, toolStyle.backgroundColor],
      }
    })
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('phaneris-navigate', { detail: { route: 'allSessions/session/panel-worker-interviews' } })))
    await ordinary.locator('[data-transcript-turn]').first().waitFor()
    await page.keyboard.press((process.platform === 'darwin' ? 'Meta' : 'Control') + '+Shift+e')
    await ordinary.getByRole('tab', { name: '已更改', exact: true }).click()
    await until(async () => (await measureFrames(ordinary)).atDefaultWidth, 'ordinary split to reach its default proportion')
    const reference = await measureFrames(ordinary)
    assert(reference.gap > 0 && reference.corners.every(radius => parseFloat(radius) > 0) && reference.shadows.every(shadow => shadow !== 'none'))
    await page.screenshot({ path: join(fixture.output, 'ordinary-files-split.png') })
    await ordinary.getByRole('button', { name: '关闭 文件', exact: true }).click()
    await titlebarEntry.click()
    const assertPanelIcon = async open => {
      if (open && await assistant.getByTestId('session-header-overflow').isVisible()) {
        assert.equal(await assistant.locator('.resident-conversation-actions button:visible').count(), 1)
        return
      }
      assert.equal(await panelTrigger.getAttribute('aria-expanded'), String(open))
      const icon = panelTrigger.locator('svg[data-ui-icon="panel-right"]')
      assert.equal(await icon.locator('[data-variant="duotone"]').isVisible(), open)
      assert.equal(await icon.locator('[data-variant="duocolor"]').isVisible(), !open)
    }
    await panelTrigger.waitFor()
    await assertPanelIcon(false)
    await panelTrigger.click()

    const panel = page.getByTestId('resident-work-panel')
    const board = panel.getByTestId('focus-board')
    await board.waitFor()
    await assertPanelIcon(true)
    const taskCard = index => board.locator('[data-testid="focus-task-card"][data-task="' + seeded.taskIds[index] + '"]')
    const action = (index, command) => taskCard(index).getByTestId('focus-' + command)
    const open = index => taskCard(index).getByTestId('focus-task-row').click()
    const taskId = seeded.taskIds[2]
    const getTask = () => page.evaluate(async ({ workspaceId, taskId }) =>
      (await window.electronAPI.getAssistantTasks(workspaceId, { taskId })).items[0], { workspaceId: fixture.workspaceId, taskId })
    const inspectAssistant = async (stage, actorAction) => {
      const before = records(auditContext).length
      await page.evaluate(async ({ assistantId, stage }) => {
        await window.electronAPI.sendMessage(assistantId, '请读当前任务状态。验收标记 ' + stage)
      }, { assistantId: seeded.assistantId, stage })
      await until(() => records(auditContext).slice(before).some(frame => frame.definitions?.some(item =>
        item.id === taskId && item.stage === stage && (!actorAction || item.control?.action === actorAction && item.control?.actor === 'user'))),
      'Assistant context for ' + stage)
      await until(() => page.evaluate(async ({ workspaceId }) => !(await window.electronAPI.getResidentAssistant(workspaceId)).isProcessing,
        { workspaceId: fixture.workspaceId }), 'Assistant audit reply for ' + stage)
    }
    await open(0)
    await taskCard(0).getByTestId('focus-dispatch-wait').waitFor({ timeout: 30_000 })
    const expandedCards = board.locator('.focus-card[data-expanded="true"]')
    assert.equal(await expandedCards.count(), 1)
    await taskCard(0).getByRole('button', { name: '11 月 21 日的双联知识推送', exact: true }).waitFor()
    scenes.push('FB01-the-blocked-card-expands-in-place-and-names-the-holding-task')

    await open(0)
    assert.equal(await expandedCards.count(), 0)
    const taskTab = board.getByRole('tab', { name: /当前任务/ })
    const fileTab = board.getByRole('tab', { name: /交付物/ })
    const history = board.getByTestId('focus-history')
    assert.equal(await taskTab.textContent(), '当前任务5')
    assert.equal(await fileTab.textContent(), '交付物5')
    assert.equal(await history.getAttribute('aria-expanded'), 'false')
    assert.deepEqual(await board.locator('.focus-card-title').allTextContents(), [5, 1, 0, 2, 3].map(i => seeded.titles[i]))
    assert.equal(await taskCard(0).locator('.focus-state').textContent(), '受阻')
    assert.deepEqual(await board.locator('.focus-output-name').allTextContents(), [seeded.files[1]])
    const size = async () => {
      const box = await panel.boundingBox()
      return { width: box.width, height: box.height }
    }
    const dock = assistant.locator('[data-workbench-dock]')
    const assertFillsDock = async () => {
      const [outer, inner] = await Promise.all([dock.boundingBox(), panel.boundingBox()])
      assert(Math.abs(inner.width - outer.width) < 2)
      assert(Math.abs(outer.y + outer.height - inner.y - inner.height) < 2)
    }
    await until(async () => (await measureFrames(assistant)).atDefaultWidth, 'assistant split to reach its default proportion')
    const desktopSize = await size()
    await assertFillsDock()
    await until(async () => (await measureFrames(assistant)).gap === reference.gap, 'assistant split to reach the workspace gutter')
    assert.deepEqual(await measureFrames(assistant), reference, 'Tasks must use the same independent panel edges and gutter as the ordinary Files sidebar')
    assert.deepEqual(await assistant.evaluate(node => [getComputedStyle(node).backgroundColor, getComputedStyle(node, '::after').content]),
      ['rgba(0, 0, 0, 0)', 'none'], 'The space between the two panels must expose the window canvas')
    await page.screenshot({ path: join(fixture.output, 'resident-task-split.png') })
    assert.equal(await dock.getByRole('tab', { name: '任务摘要', exact: true }).getAttribute('aria-selected'), 'true')
    await page.keyboard.press((process.platform === 'darwin' ? 'Meta' : 'Control') + '+Shift+e')
    await dock.getByRole('tab', { name: '已更改', exact: true }).click()
    assert.deepEqual(await measureFrames(assistant), reference)
    await page.screenshot({ path: join(fixture.output, 'resident-files-split.png') })
    await dock.getByRole('tab', { name: '任务摘要', exact: true }).click()
    scenes.push('ordinary-files-and-assistant-tasks-and-files-share-the-same-two-panel-frame')
    const chatBox = await assistant.locator('.resident-surface-chat').boundingBox()
    const panelBox = await panel.boundingBox()
    assert(chatBox.x + chatBox.width <= panelBox.x + 1)
    await page.mouse.move(12, 600)
    await panel.screenshot({ path: join(fixture.output, 'board-collapsed.png') })
    await taskCard(1).getByTestId('focus-task-row').press('Enter')
    await taskCard(1).getByText('待办 1 / 3', { exact: true }).waitFor()
    assert.equal(await expandedCards.count(), 1)
    assert.deepEqual(await size(), desktopSize)
    assert.equal(await taskCard(1).getByTestId('focus-task-artifact').count(), 0)
    assert.equal(await taskCard(1).getByTestId('focus-task-row').evaluate(node => document.activeElement === node), true)
    await taskCard(1).getByTestId('focus-task-row').blur()
    await page.mouse.move(12, 600)
    await panel.screenshot({ path: join(fixture.output, 'board-expanded.png') })
    await page.screenshot({ path: join(fixture.output, 'board-panel.png') })
    scenes.push('FB02-native-client-matches-the-demo-data-sections-and-fixed-dimensions')

    await open(5)
    await action(5, 'accept').click()
    await until(async () => (await page.evaluate(async ({ ws, id }) =>
      (await window.electronAPI.getAssistantTasks(ws, { taskId: id })).items[0]?.stage,
      { ws: fixture.workspaceId, id: seeded.taskIds[5] })) === 'accepted', 'Host acceptance')
    await taskCard(5).waitFor({ state: 'detached' })
    assert.equal(await taskTab.textContent(), '当前任务4')
    assert.equal(await history.getAttribute('aria-expanded'), 'false')
    await history.click()
    await taskCard(5).waitFor()
    await board.getByText('等待上一期回执', { exact: true }).waitFor()
    await board.getByText('已过期', { exact: true }).waitFor()
    await history.click()
    scenes.push('FB09-acceptance-moves-the-result-into-collapsed-history')

    await fileTab.click()
    const group = board.locator('.focus-file-group').filter({ has: page.getByRole('button', { name: new RegExp(seeded.titles[4]) }) })
    assert.deepEqual(await group.locator('.focus-output-name').allTextContents(), seeded.files)
    await group.getByTestId('focus-task-artifact').first().click()
    const preview = page.getByTestId('file-reader')
    await preview.frameLocator('iframe').getByText('PANEL_PINNED_RESULT', { exact: true }).waitFor()
    await dock.getByRole('tab', { name: '任务摘要', exact: true }).click()
    await group.waitFor()
    await dock.getByRole('tab', { name: '文件', exact: true }).click()
    await preview.frameLocator('iframe').getByText('PANEL_PINNED_RESULT', { exact: true }).waitFor()
    assert.equal(await preview.frameLocator('iframe').getByText('PANEL_LATER_FILE', { exact: true }).count(), 0)
    assert(await preview.evaluate(node => !!node.closest('#resident-assistant-surface [data-workbench-dock]')))
    assert(await assistant.locator('.resident-surface-chat').evaluate(node => node.getBoundingClientRect().right <= document.querySelector('[data-testid="file-reader"]').getBoundingClientRect().left))
    assert.deepEqual(await measureFrames(assistant), reference)
    await page.locator('[data-slot="toast"]').first().waitFor({ state: 'hidden', timeout: 12000 })
    await page.screenshot({ path: join(fixture.output, 'resident-reader.png') })
    await preview.getByRole('button', { name: '展开至全宽' }).click()
    await preview.getByRole('button', { name: '还原布局' }).click()
    await preview.getByRole('button', { name: '更多操作' }).click()
    await page.getByRole('menuitem', { name: '任务详情' }).click()
    await preview.waitFor({ state: 'hidden' })
    await taskCard(4).locator('.focus-card-details').waitFor()
    assert.equal(await taskTab.getAttribute('aria-selected'), 'true')
    assert.deepEqual(await taskCard(4).locator('.focus-output-name').allTextContents(), seeded.files)
    await taskCard(4).getByTestId('focus-task-artifact').first().click()
    await preview.waitFor()
    await page.keyboard.press('Escape')
    await preview.waitFor({ state: 'hidden' })
    await history.click()
    assert(await panel.isVisible())
    scenes.push('FB03-global-file-list-opens-the-delivered-revision')

    await fileTab.click()
    await board.getByRole('button', { name: /对话简报.md/ }).click()
    await preview.getByRole('button', { name: '更多操作' }).click()
    await page.getByRole('menuitem', { name: '在对话中定位' }).click()
    await assistant.locator('[data-transcript-turn^="turn-panel-direct-turn-"].ring-2').waitFor()
    assert(await panel.isVisible())
    await taskTab.click()
    scenes.push('FB10-direct-delivery-links-back-to-the-producing-chat-turn')

    await open(2)
    await action(2, 'start').click()
    await until(async () => {
      const alert = taskCard(2).getByRole('alert')
      if (await alert.count()) throw new Error(await alert.textContent())
      return records(workerRequests).length === 1
    }, 'first Worker execution')
    const started = await getTask()
    assert.equal(started.stage, 'running')
    const assignment = started.assignments.at(-1)
    assert(assignment.id && assignment.sessionId && assignment.delegationId)
    const work = await page.evaluate(async ({ workspaceId, id }) => (await window.electronAPI.getAssistantWork(workspaceId, { id })).items[0],
      { workspaceId: fixture.workspaceId, id: assignment.delegationId })
    assert.equal(work.originMessageId, seeded.originId, 'the Worker must execute the recorded instruction even after an unrelated turn')
    await inspectAssistant('running')
    scenes.push('FB04-start-uses-the-recorded-source-and-is-visible-to-the-assistant')

    await action(2, 'pause').click()
    await until(async () => (await getTask()).stage === 'paused', 'Worker pause')
    await inspectAssistant('paused', 'pause')
    await action(2, 'resume').click()
    await until(() => records(workerRequests).length >= 2, 'resumed Worker execution')
    const resumed = await getTask()
    assert.equal(resumed.assignments.length, 1)
    assert.equal(resumed.assignments.at(-1).sessionId, assignment.sessionId)
    await inspectAssistant('running', 'resume')
    scenes.push('FB05-pause-and-resume-are-visible-to-the-assistant-and-keep-the-worker')

    await action(2, 'terminate').click()
    assert.equal((await getTask()).stage, 'running')
    await taskCard(2).getByTestId('focus-confirm-terminate').click()
    await until(async () => (await getTask()).stage === 'cancelled', 'Worker termination')
    await inspectAssistant('cancelled', 'terminate')
    assert.equal(await action(2, 'start').count(), 0)
    assert.deepEqual(await size(), desktopSize)
    scenes.push('FB06-termination-is-confirmed-in-place-and-reaches-the-assistant')

    await window.evaluate(window => { window.setMinimumSize(500, 600); window.setContentSize(700, 720) })
    await page.waitForFunction(() => document.querySelector('[data-surface-id="resident-chat"]').inert)
    await assertFillsDock()
    await page.waitForFunction(() => Math.abs(document.querySelector('#resident-assistant-surface').clientWidth -
      document.querySelector('#resident-workbench').clientWidth) < 2)
    assert((await size()).height < desktopSize.height)
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    assert(await assistant.isVisible())
    await page.waitForFunction(() => !document.querySelector('[data-surface-id="resident-chat"]').inert)
    scenes.push('FB07-narrow-overlay-fills-the-workspace-and-returns-to-chat')

    await window.evaluate(window => window.setContentSize(1280, 900))
    await assistant.getByTestId('resident-close').click()
    await assistant.waitFor({ state: 'hidden' })
    const brand = page.getByTestId('resident-brand-entry')
    await brand.hover()
    const lead = page.getByTestId('resident-peek-board').getByTestId('focus-peek-task').first()
    await lead.waitFor()
    const aligned = await page.getByTestId('resident-peek-board').getByTestId('focus-peek-task').evaluateAll(rows => rows.every(row => {
      const title = row.querySelector('.focus-card-title').getBoundingClientRect()
      const state = row.querySelector('.focus-state').getBoundingClientRect()
      return state.left > title.right && Math.abs(state.top - title.top) <= 2
    }))
    assert(aligned, 'Every floating task, including the first running task, puts its state to the right of the title')
    await page.getByTestId('resident-snapshot').screenshot({ path: join(fixture.output, 'board-peek.png') })
    const selectedId = await lead.getAttribute('data-task')
    assert(selectedId)
    await lead.click()
    await board.waitFor()
    const selected = expandedCards
    await selected.waitFor()
    assert.equal(await selected.getAttribute('data-task'), selectedId)
    assert.equal(await board.getByRole('tab').count(), 2)
    assert.equal(await board.getByRole('searchbox').count(), 0)
    await assistant.locator('[contenteditable="true"]').first().click()
    assert(await panel.isVisible())
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'resident-details-trigger')
    await assertPanelIcon(false)
    scenes.push('FB08-titlebar-task-opens-in-the-board-and-focus-returns-to-the-conversation-header')

    assert.deepEqual(errors, [])
    writeFileSync(join(fixture.output, 'board-evidence.json'), JSON.stringify({ scenes, errors, desktopSize, taskId, assignment }, null, 2))
  } catch (error) {
    await page.screenshot({ path: join(fixture.output, 'board-failure.png'), timeout: 5000 }).catch(() => {})
    writeFileSync(join(fixture.output, 'board-debug.json'), JSON.stringify(await page.evaluate(() => ({
      url: location.href,
      panel: !!document.querySelector('[data-testid="resident-work-panel"]'),
      rows: [...document.querySelectorAll('[data-testid="focus-task-row"]')].map(row => row.textContent),
      actions: window.panelActions,
      body: document.body.innerText.slice(-1800),
    })).catch(() => ({})), null, 2))
    throw error
  } finally {
    await page.context().tracing.stop({ path: join(fixture.output, 'board-trace.zip') }).catch(() => {})
    await app.close()
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
