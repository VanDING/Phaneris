import assert from 'node:assert/strict'
import { setSystemTime } from 'bun:test'
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AssistantMetrics, PiUsage, Workspace } from '@phaneris/core/types'
import type { RuntimeEvent } from '@phaneris/shared/durable-runtime'
import { DurableRuntimeStore } from '../../packages/server-core/src/durable-runtime/store'
import { createPersonalUsageReader, readPersonalUsage, type PersonalUsageCache } from '../../packages/server-core/src/sessions/personal-usage'
import { verificationWorkflow } from './verification-artifacts'
import { buildFixturePage } from './fixture-bundle'
import { launchWorkflowBrowser } from './workflow-browser'

await verificationWorkflow('personal-usage', async run => {
  const now = Date.now(), newer = now - 3_600_000, older = now - 45 * 86_400_000
  const workspace = (name: string): Workspace => ({ id: name, name, slug: name, rootPath: join(run.directory, name), createdAt: older })
  const workspaces = [workspace('local-a'), workspace('local-b')]
  const remote = { ...workspace('remote'), remoteServer: { url: 'ws://example.invalid', remoteWorkspaceId: 'remote-id' } }
  function transcript(root: Workspace, id: string, header: object, rows: object[], trailing = '') {
    const directory = join(root.rootPath, 'sessions', id)
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'session.jsonl'), [
      { id, workspaceRootPath: root.rootPath, createdAt: older, ...header }, ...rows,
    ].map(row => JSON.stringify(row)).join('\n') + '\n' + trailing)
  }
  const usage: PiUsage = { input: 80, cacheRead: 20, cacheWrite: 0, output: 15, totalTokens: 115,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
  const timing: AssistantMetrics = { timingVersion: 2, timingSource: 'pi_provider_callbacks', timingRecorded: true,
    stepStartTime: newer, firstTokenTime: newer + 400, completedTime: newer + 1400, requestDurationMs: 1400,
    firstOutputLatencyMs: 400, generationDurationMs: 1000, outputTokens: 15, usageProvided: true }
  const request = { id: 'm1', type: 'assistant', content: 'private transcript', timestamp: newer, usage,
    requestSeq: 1, durableOperationId: 'run1', assistantMetrics: timing,
    contextSnapshot: { provider: 'fixture', model: 'model-a', capacity: { windowTokens: 200 } } }
  const tool = { id: 't1', type: 'tool', toolName: 'read', toolUseId: 'tool1', timestamp: newer, toolStatus: 'completed' }
  transcript(workspaces[0]!, 'active', {}, [request, tool, { ...tool, id: 'tool-result' }])
  transcript(workspaces[1]!, 'legacy', { isArchived: true }, [{
    id: 'legacy-message', type: 'assistant', timestamp: older, requestSeq: 1,
    usage: { ...usage, input: 10, cacheRead: 0, output: 2, totalTokens: 12 },
  }])
  transcript(workspaces[1]!, 'branch', { createdAt: newer + 100, branchFromMessageId: 'm1' }, [
    { ...request, durableOperationId: undefined }, { id: 'm2', type: 'assistant', timestamp: newer + 200, requestSeq: 2 },
    { ...tool, timestamp: newer + 200, isError: true },
  ], '{truncated')
  transcript(remote, 'ignored-remote', {}, [request])
  const stores = new Map(workspaces.map(({ rootPath }) => [rootPath, new DurableRuntimeStore(rootPath)]))
  const source = stores.get(workspaces[0]!.rootPath)!
  const decision: RuntimeEvent = {
    eventId: 'decision-1', operationId: 'run1', type: 'decision_observed', modelVisible: false, partial: false, schemaVersion: 1,
    sessionId: 'active', createdAt: newer, payload: {
      eventId: 'decision-1', kind: 'applied', decisionPointId: 'p1', sessionId: 'active', t: newer,
      feature: 'decideTool', application: { action: 'approve', status: 'applied', changed: true },
    },
  }
  source.commitFactsAndUsage({ events: [decision], usage: [
    { usageId: 'model:run1:1', operationId: 'run1', sessionId: 'active', provider: 'fixture', model: 'model-a',
      inputTokens: 80, outputTokens: 15, costUsd: 0, createdAt: newer, payload: { kind: 'model_attempt', usage, assistantMetrics: timing } },
    { usageId: 'aux-1', operationId: 'decision', sessionId: 'active', provider: 'fixture', model: 'aux',
      inputTokens: 5, outputTokens: 2, costUsd: .2, createdAt: newer, payload: { kind: 'decision' } },
  ] })
  const cache: PersonalUsageCache = new Map()
  const read = (reuse?: PersonalUsageCache) => readPersonalUsage([...workspaces, remote], root => stores.get(root)!.listUsage(),
    (root, sessionId) => stores.get(root)!.listDecisionEvents(sessionId), reuse)
  const report = await read(cache)
  try {
    assert.deepEqual(await read(cache), await read())
    assert.equal(cache.size, 2, 'Retry the partial branch')
    const snapshotFile = join(run.directory, 'personal-usage.json')
    const seenWorkspaces = [...workspaces, remote]
    let ledgerReads = 0
    const ledger = (root: string) => { ledgerReads++; return stores.get(root)!.listUsage() }
    const decisions = (root: string, sessionId: string) => stores.get(root)!.listDecisionEvents(sessionId)
    const initial = await createPersonalUsageReader(snapshotFile)(seenWorkspaces, ledger, decisions)
    assert.equal(ledgerReads, workspaces.length)
    const onRestart = createPersonalUsageReader(snapshotFile)
    const persisted = await onRestart(seenWorkspaces, ledger, decisions)
    assert.deepEqual(JSON.parse(JSON.stringify(persisted)), JSON.parse(JSON.stringify(initial)))
    assert.equal(ledgerReads, workspaces.length, 'Reopening a saved report skips the transcript and ledger scan')
    assert(!readFileSync(snapshotFile, 'utf8').includes('private transcript'))
    source.commitFactsAndUsage({ events: [], usage: [{ usageId: 'late-price', sessionId: 'active', operationId: 'aux',
      createdAt: older, costUsd: 3, payload: { kind: 'decision' } }] })
    const firstRefresh = onRestart(seenWorkspaces, ledger, decisions, true)
    assert.equal((await onRestart(seenWorkspaces, ledger, decisions)).report.all.totals.cost, initial.report.all.totals.cost)
    const [refreshed, joined] = await Promise.all([firstRefresh, onRestart(seenWorkspaces, ledger, decisions, true)])
    assert.equal(refreshed, joined, 'Simultaneous refreshes share the same scan')
    assert.equal(ledgerReads, workspaces.length * 2)
    assert.equal(refreshed.report.all.totals.cost, initial.report.all.totals.cost + 3)
    const reducedScope = await createPersonalUsageReader(snapshotFile)([workspaces[0]!], ledger, decisions)
    assert.deepEqual(reducedScope.report.all.workspaces.map(item => item.name), ['local-a'])
    assert.equal(reducedScope.report.all.sessions, 1)
    const corrupt = JSON.parse(readFileSync(snapshotFile, 'utf8'))
    corrupt.snapshot.report.all.models = null
    writeFileSync(snapshotFile, JSON.stringify(corrupt))
    const beforeRecovery = ledgerReads
    await createPersonalUsageReader(snapshotFile)([workspaces[0]!], ledger, decisions)
    assert.equal(ledgerReads, beforeRecovery + 1, 'An invalid snapshot scans and replaces the cache')
    const amended = await read(cache)
    assert.deepEqual(amended, await read())
    assert.equal(amended.all.totals.cost, report.all.totals.cost + 3)
    const legacyFile = join(workspaces[1]!.rootPath, 'sessions', 'legacy', 'session.jsonl')
    transcript(workspaces[1]!, 'legacy', {}, [{ ...request, timestamp: newer, id: 'replacement' }])
    const revised = await read(cache)
    assert.deepEqual(revised, await read())
    assert(revised.recent.totals.requests > amended.recent.totals.requests)
    unlinkSync(legacyFile)
    assert.deepEqual(await read(cache), await read())
    assert(!cache.has(legacyFile))
    setSystemTime(new Date(now + 31 * 86_400_000))
    try {
      const later = await read(cache)
      assert.deepEqual(later, await read())
      assert.equal(later.recent.totals.requests, 0)
      assert(later.all.totals.requests > 0)
    } finally { setSystemTime() }
  } finally { for (const store of stores.values()) store.close() }
  assert.equal(report.incomplete, true)
  assert.equal(report.all.sessions, 3)
  assert.equal(report.all.totals.requests, 3)
  assert.equal(report.all.totals.attempts, 4)
  assert.equal(report.all.totals.metered, 3)
  assert.equal(report.all.totals.priced, 2)
  assert.equal(report.all.totals.cost, .2)
  assert.equal(report.all.totals.input, 95)
  assert.equal(report.all.totals.cacheRead, 20)
  assert.equal(report.all.totals.output, 19)
  assert.equal(report.recent.totals.requests, 2)
  assert.equal(report.recent.sessions, 2)
  assert.deepEqual(report.all.tools, [{ name: 'read', calls: 2, failures: 1 }])
  assert.equal(report.all.timing.p50, 400)
  assert.equal(report.all.timing.p95, 400)
  assert.equal(report.all.timing.rate, 15)
  assert.equal(report.all.decisions.changed, 1)
  assert.equal(report.all.context[2], 1)
  assert(!JSON.stringify(report).includes('private transcript'))
  run.json('report.json', report)

  const rankedWorkspace = workspace('ranking')
  transcript(rankedWorkspace, 'ranking', {}, [
    { model: 'alpha', input: 200, cost: 4 }, { model: 'beta', input: 100, cost: 3 },
    { model: 'gamma', input: 80, cost: 2 }, { model: 'delta', input: 60, cost: 1 },
    { model: 'epsilon', input: 40, cost: .75 }, { model: 'zeta', input: 20, cost: .25 },
    { model: undefined, input: 400, cost: .5 },
  ].map(({ model, input, cost }, index) => ({
    id: `ranked-${index}`, type: 'assistant', timestamp: newer,
    contextSnapshot: { model, provider: model && 'fixture' },
    usage: { ...usage, input, output: 0, cacheRead: 0, totalTokens: input, cost: { ...usage.cost, total: cost } },
  })))
  const ranked = await readPersonalUsage([rankedWorkspace], () => [], () => [])
  const fixture = await buildFixturePage({ runDirectory: run.directory, entry: 'scripts/verification/fixtures/personal-usage.tsx' })
  const launched = await launchWorkflowBrowser().catch(async error => { await fixture.close(); throw error })
  try {
    const page = await launched.browser.newPage({ viewport: { width: 1140, height: 940 } })
    const errors: string[] = []
    page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
    await page.addInitScript(value => { Object.assign(window, { personalUsageFixture: value }) }, { initial: report, ranked })
    await page.goto(fixture.url + '?scenario=retry')
    const section = page.locator('section').filter({ has: page.getByRole('heading', { name: '使用分析', exact: true }) }).last()
    const models = section.getByRole('table', { name: '模型与费用' })
    await page.getByText('无法加载使用分析。').waitFor({ timeout: 10_000 })
    await page.getByRole('button', { name: '重试', exact: true }).click()
    const recent = section.getByRole('radio', { name: '近 30 天' })
    await recent.waitFor()
    await models.waitFor()
    assert.deepEqual(await models.getByRole('columnheader').allTextContents(), ['模型', '累计计量 tokens', 'Token 占比', '已知费用'])
    assert.equal(await section.getByText(/费用覆盖/).count(), 0)
    assert.equal(await models.locator('tbody tr').count(), 3, 'Fewer than four named models are shown without padding the table')
    await page.getByRole('heading', { name: '使用分析' }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(run.directory, 'desktop-light.png') })
    await recent.press('Space')
    await models.waitFor()
    const trend = section.getByRole('slider', { name: '使用左右方向键读取各时段数据。' })
    await trend.focus()
    await trend.press('ArrowRight')
    assert.match(await trend.locator('[aria-live]').innerText(), /\d{4}-\d{2}-\d{2}/)
    for (const title of ['会话与上下文', '活跃时段与工具', '运行表现与决策']) await section.locator('summary').filter({ hasText: title }).click()
    await section.getByRole('heading', { name: '决策处理结果' }).waitFor()
    assert.equal(await section.locator('details[open]').count(), 4)
    assert.equal(await section.locator('a').count(), 0)
    assert.equal(await section.getByRole('radio').count(), 5)
    const ordered = await page.locator('h2').allTextContents()
    assert(ordered.indexOf('使用分析') > ordered.indexOf('活动记录') && ordered.indexOf('使用分析') < ordered.indexOf('基本信息'))
    await page.setViewportSize({ width: 390, height: 860 })
    await page.goto(fixture.url + '?mode=dark')
    await page.getByRole('heading', { name: '使用分析' }).scrollIntoViewIfNeeded()
    await models.waitFor()
    assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth))
    const viewport = page.locator('[data-slot="scroll-area-viewport"]').first()
    assert(await viewport.evaluate(node => node.scrollWidth === node.clientWidth), 'Profile scroll area fits the narrow viewport')
    const sectionBox = await section.boundingBox()
    assert(sectionBox && sectionBox.x >= 0 && sectionBox.x + sectionBox.width <= 390, 'Usage section remains fully visible')
    await page.screenshot({ path: join(run.directory, 'narrow-dark.png') })
    await page.goto(fixture.url + '?scenario=stale')
    await page.waitForFunction(() => (window as unknown as { usageRequests: boolean[] }).usageRequests?.join(',') === 'false,true')
    await models.getByText('fixture / model-a').waitFor()
    assert(await section.getByRole('button', { name: '刷新' }).isDisabled(), 'The previous report remains visible during background refresh')
    await page.evaluate(() => (window as unknown as { finishUsageRefresh: () => void }).finishUsageRefresh())
    await models.getByText('fixture / alpha').waitFor()
    assert.deepEqual(await models.locator('tbody tr td:first-child').allTextContents(),
      ['fixture / alpha', 'fixture / beta', 'fixture / gamma', 'fixture / delta', '其他'])
    assert.deepEqual(await models.locator('tbody tr').last().getByRole('cell').allTextContents(), ['其他', '460', '51.1%', 'US$1.50'])
    await page.setViewportSize({ width: 1140, height: 940 })
    await models.scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(run.directory, 'model-ranking.png') })
    await page.goto(fixture.url + '?scenario=ranking')
    await models.getByText('fixture / alpha').waitFor()
    await section.getByRole('button', { name: '刷新' }).click()
    await page.waitForFunction(() => (window as unknown as { usageRequests: boolean[] }).usageRequests?.join(',') === 'false,true')
    await page.goto(fixture.url + '?scenario=unsupported')
    await page.getByText('使用分析可在桌面应用中查看。').waitFor()
    assert.deepEqual(errors, [])
    run.complete(['incremental-usage-matches-full-recount-after-amendments-removal-and-date-change', 'persistent-cache-refresh-and-corruption', 'local-transcript-and-ledger', 'profile-page-and-retry', 'range-and-disclosures', 'narrow-dark', 'top-four-others-and-background-refresh', 'unsupported-host'], [
      'Native preload transport and live providers', 'Remote workspace history',
    ])
  } finally {
    await launched.close()
    await fixture.close()
  }
})
