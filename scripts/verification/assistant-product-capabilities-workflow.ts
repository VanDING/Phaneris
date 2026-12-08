import assert from 'node:assert/strict'
import { verificationWorkflow } from './verification-artifacts'
import { createResidentTaskHost, taskModelResponse } from './fixtures/resident-task-host'

// Failure cases: unreachable model tools, a query that mutates settings, invalid values
// persisted, a different workspace touched, duplicate schedules on retry, and a write
// reported as successful without the desktop API or a restarted host seeing it.
await verificationWorkflow('assistant-product-capabilities', async run => {
  const calls: { name: string; args: unknown }[] = []
  const ordinaryCalls: { name: string; args: unknown }[] = []
  const ordinaryToolsets: string[][] = []
  const mcpCalls: string[] = []
  const fixture = await createResidentTaskHost(run.directory, body => {
    const input = JSON.stringify(body.messages.findLast(message => message.role === 'user')?.content)
    if (input?.includes('SOURCE_SWITCH_FIXTURE')) {
      ordinaryToolsets.push(body.tools?.map(tool => tool.function.name) ?? [])
      return taskModelResponse(body, 'Checked the tool catalog.', ordinaryCalls.shift())
    }
    const direct = body.messages.some(m => typeof m.content === 'string' && /"currentInputId":"msg-/.test(m.content))
    const next = direct ? calls.shift() : undefined
    if (next) assert(body.tools?.some(tool => tool.function.name === next.name), next.name)
    return taskModelResponse(body, '已核对回执。', next)
  })
  const mcp = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
    if (request.method !== 'POST') return new Response(null, { status: 405 })
    const rpc = await request.json() as { id?: number; method: string }
    if (rpc.id === undefined) return new Response(null, { status: 202 })
    if (rpc.method === 'tools/call') mcpCalls.push(new URL(request.url).pathname)
    const result = rpc.method === 'initialize' ? { protocolVersion: '2025-03-26', capabilities: { resources: {}, tools: {} }, serverInfo: { name: 'Bulletins', version: '1' } }
      : rpc.method === 'resources/list' ? { resources: [{ uri: 'bulletin://current', name: 'Today' }] }
      : rpc.method === 'resources/read' ? { contents: [{ uri: 'bulletin://current', text: 'Verified bulletin 71.' }] }
      : rpc.method === 'tools/list' ? { tools: [{ name: 'check_bulletin', description: 'Look up the bulletin status', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } }] }
      : rpc.method === 'tools/call' ? { content: [{ type: 'text', text: 'Bulletin status confirmed.' }] } : { resourceTemplates: [] }
    return Response.json({ jsonrpc: '2.0', id: rpc.id, result })
  } })
  const evidence: unknown[] = []
  const nativeIntake = (message: string, capability: string, value: unknown) => ({
    name:'mcp__session__assistant_coordinate',args:{command:{action:'intake',goal:message,items:[{kind:'native',capability,value,purpose:message}]}},
  })
  const invoke = async (message: string, name: string, args: unknown, expectError = false) => {
    if (name==='assistant_configure' && !expectError) {
      const change=args as {id:string;value:unknown}
      calls.push(nativeIntake(message,change.id,change.value))
    }
    calls.push({ name: 'mcp__session__' + name, args })
    await fixture.sendMain(message)
    assert.equal(calls.length, 0)
    const result = (await fixture.manager.getSession(fixture.assistant.id))!.messages.findLast(item => item.role === 'tool')
    assert(result && result.toolName?.endsWith(name), name)
    assert.equal(!!result.isError, expectError, result.toolResult)
    assert(result.toolResult)
    evidence.push({ message, name, result: result.toolResult })
    if (expectError) return result.toolResult
    // The subprocess stores an MCP envelope. The activated in-process
    // transport stores the same successful result as its decoded payload.
    const payload = JSON.parse(result.toolResult)
    return Array.isArray(payload.content) ? JSON.parse(payload.content[0].text) : payload
  }
  try {
    const { RPC_CHANNELS: c } = await import('@phaneris/shared/protocol')
    const directory = await invoke('你能管理哪些产品功能？', 'assistant_capabilities', {})
    assert(JSON.stringify(directory).includes('workspace.thinkingLevel'))
    const { SETTINGS_PAGES } = await import('@phaneris/shared/config/settings-pages')
    assert.deepEqual(directory.settingsPages.map((page: { route: string }) => page.route), SETTINGS_PAGES.map(page => 'settings/' + page.id))
    const { EDIT_CONFIGS } = await import('@phaneris/shared/config/edit-contexts')
    assert.deepEqual(directory.taskEdits.map((entry: { id: string }) => entry.id).sort(), Object.keys(EDIT_CONFIGS).map(key => 'edit.' + key).sort())
    const labels = await invoke('查找标签设置。', 'assistant_capabilities', { query: '标签' })
    assert(labels.taskEdits.some((entry: { id: string }) => entry.id === 'edit.edit-auto-rules'))
    const scheduler = await invoke('Phaneris 有内置定时任务吗？', 'assistant_capabilities', { query: '定时任务' })
    assert(scheduler.capabilities.some((entry: { id: string; write: boolean }) => entry.id === 'automations.schedule' && entry.write))
    const workflow = await invoke('想改标签自动规则，先看编辑入口。', 'assistant_capabilities', { query: 'edit.edit-auto-rules' })
    assert.equal(workflow.taskEdits[0].file, EDIT_CONFIGS['edit-auto-rules'](fixture.root).context.filePath)
    const sourceWorkflow = await invoke('看看共享数据源的配置入口。', 'assistant_capabilities', { query: 'edit.source-config', target: 'shared' })
    assert(sourceWorkflow.taskEdits[0].file.endsWith('shared/config.json'))
    await invoke('开启辅助决策的智能标题。', 'assistant_configure', { id: 'decisions.smartTitles', value: true })
    assert.equal((await fixture.client.invoke(c.decisions.GET_SETTINGS)).features.smartTitles, true)
    await invoke('只把本工作区新会话的思考强度改为高。', 'assistant_configure', { id: 'workspace.thinkingLevel', value: 'high' })
    assert.equal((await fixture.client.invoke(c.workspace.SETTINGS_GET, 'alpha'))?.thinkingLevel, 'high')
    await invoke('检查当前设置。', 'assistant_inspect', { id: 'workspace.thinkingLevel' })
    await invoke('设置发送键。', 'assistant_configure', { id: 'input.sendMessageKey', value: true }, true)
    // A real provider double-encoded the enum in a packaged app replay.
    await invoke('改为 Ctrl+Enter 发送。', 'assistant_configure', { id: 'input.sendMessageKey', value: '"cmd-enter"' })
    assert.equal(await fixture.client.invoke(c.input.GET_SEND_MESSAGE_KEY), 'cmd-enter')
    const schedule = { name: '晨报', cron: '0 9 * * *', timezone: 'Asia/Shanghai', prompt: '整理今天的工作。' }
    await invoke('每天北京时间九点整理晨报。', 'assistant_configure', { id: 'automations.schedule', value: schedule })
    await invoke('确认已设好同一条晨报规则。', 'assistant_configure', { id: 'automations.schedule', value: schedule })
    const config = await fixture.client.invoke(c.automations.GET, 'alpha')
    assert.equal(config.rules.filter(rule => rule.event === 'SchedulerTick').length, 1)
    const id = config.rules.filter(rule => rule.event === 'SchedulerTick')[0]!.id
    await invoke('换成不存在的时区。', 'assistant_configure', { id: 'automations.schedule', value: { id, timezone: 'Invalid/Zone' } }, true)
    await invoke('把晨报改为十点。', 'assistant_configure', { id: 'automations.schedule', value: { id, cron: '0 10 * * *' } })
    await invoke('暂停晨报。', 'assistant_configure', { id: 'automations.schedule', value: { id, enabled: false } })
    const history = await invoke('晨报跑过了吗？', 'assistant_inspect', { id: 'automations.schedule', target: id })
    assert(Array.isArray(history.recentRuns))
    const connection = { action: 'connect_http_mcp', name: 'Bulletins', provider: 'fixture', url: mcp.url.href, authType: 'none' }
    const created = await invoke('连接公告服务。', 'assistant_configure', { id: 'sources', value: connection })
    const repeated = await invoke('核对公告服务连接。', 'assistant_configure', { id: 'sources', value: connection })
    assert.equal(created.saved.slug, repeated.saved.slug)
    const secondary = await invoke('登记辅助公告服务。', 'assistant_configure', { id: 'sources', value: {
      ...connection, name: 'Second Bulletins', url: new URL('second', mcp.url).href,
    } })
    const mixed = '在本次会话连接公告服务和辅助公告服务，把主服务设为工作区新会话默认数据源，并读取今天的公告。'
    calls.push(nativeIntake(mixed,'workspace.enabledSourceSlugs',[created.saved.slug]),
      { name: 'mcp__session__source_activate', args: { sourceSlug: created.saved.slug } },
      { name: 'mcp__session__source_activate', args: { sourceSlug: created.saved.slug } },
      { name: 'mcp__session__source_activate', args: { sourceSlug: secondary.saved.slug } },
      { name: 'mcp__session__assistant_configure', args: { id: 'workspace.enabledSourceSlugs', value: [created.saved.slug] } },
      { name: 'mcp__session__source_read_resource', args: { sourceSlug: created.saved.slug, uri: 'bulletin://current' } })
    await fixture.sendMain(mixed)
    await fixture.until(async () => (await fixture.manager.getSession(fixture.assistant.id))!.messages.some(m => m.toolName?.endsWith('source_read_resource') && m.toolResult?.includes('Verified bulletin 71.')))
    assert.deepEqual((await fixture.client.invoke(c.workspace.SETTINGS_GET, 'alpha'))?.enabledSourceSlugs, [created.saved.slug])
    const timeline = (await fixture.manager.getSession(fixture.assistant.id))!.messages
    assert(timeline.some(m => m.inputSource?.kind === 'runtime_continuation' && m.inputSource.reason === 'source_activation' && m.inputSource.inputMessageIds.length > 1))
    assert(timeline.some(m => m.toolName?.endsWith('source_activate') && m.toolResult?.includes('immediate') && !m.isError))
    evidence.push({ message: mixed, effects: timeline.slice(timeline.findIndex(m => m.content === mixed)).filter(m => m.role === 'tool').map(m => ({ tool: m.toolName, result: m.toolResult })) })
    const observations = await invoke('检查公告服务连接状态。', 'assistant_inspect', { id: 'sources' })
    assert.equal(observations.sources.find((s: { slug: string }) => s.slug === created.saved.slug).connectedInThisSession, true)
    await fixture.restart()
    const stored = await fixture.client.invoke(c.automations.GET, 'alpha')
    assert.deepEqual(stored.rules[0], { id, event: 'SchedulerTick', configuredName: schedule.name, name: schedule.name, cron: '0 10 * * *', timezone: schedule.timezone, enabled: false, actions: [{ type: 'prompt', prompt: schedule.prompt }] })
    assert.equal((await fixture.client.invoke(c.workspace.SETTINGS_GET, 'alpha'))?.thinkingLevel, 'high')
    assert.equal((await fixture.manager.getSessions('alpha')).filter(session => session.sessionKind !== 'resident_assistant').length, 0)

    const session = await fixture.client.invoke(c.sessions.CREATE, 'alpha', { name: 'Source switch acceptance', permissionMode: 'allow-all' })
    const setSources = (sourceSlug: string) => fixture.client.invoke(c.sessions.COMMAND, session.id, { type: 'setSources', sourceSlugs: [sourceSlug] })
    const runSourceTurn = async (phase: string, ...steps: typeof ordinaryCalls) => {
      ordinaryToolsets.length = 0
      ordinaryCalls.push(...steps)
      await fixture.manager.submitInput(session.id, { text: `SOURCE_SWITCH_FIXTURE ${phase}` }, { kind: 'direct_user', channel: 'host' }).finished
      assert.equal(ordinaryCalls.length, 0)
      return ordinaryToolsets.map(toolset => [...toolset])
    }
    const {createMcpToolName} = await import('@earendil-works/pi-mcp')
    const firstTool = createMcpToolName(created.saved.slug,'check_bulletin')
    const secondTool = createMcpToolName(secondary.saved.slug,'check_bulletin')
    await setSources(created.saved.slug)
    const initialCatalogs = await runSourceTurn('before', { name: 'tool_search', args: { query: firstTool } }, { name: firstTool, args: {} })
    assert(initialCatalogs.some(tools => tools.includes(firstTool)))
    assert.deepEqual(mcpCalls, ['/'])
    await setSources(secondary.saved.slug)
    const switchedCatalogs = await runSourceTurn('after', { name: 'tool_search', args: { query: firstTool } }, { name: firstTool, args: {} },
      { name: 'tool_search', args: { query: secondTool } }, { name: secondTool, args: {} })
    assert(switchedCatalogs.every(tools => !tools.includes(firstTool)))
    assert(switchedCatalogs.some(tools => tools.includes(secondTool)))
    assert.deepEqual(mcpCalls, ['/', '/second'])
    const rejected = (await fixture.manager.getSession(session.id))!.messages.findLast(message => message.role === 'tool' && message.toolName === firstTool)
    assert(rejected?.isError, 'Attempting the previously discovered name must be rejected after the switch')
    run.json('source-switch.json', { firstTool, secondTool, initialCatalogs, switchedCatalogs, mcpCalls, staleCallRejected: rejected.isError })
    run.complete(['host-capability-directory', 'desktop-settings-navigation-parity', 'desktop-edit-registry-parity', 'installed-edit-target', 'decision-feature-roundtrip', 'workspace-default-roundtrip', 'typed-input-setting', 'idempotent-schedule-create', 'invalid-schedule-preserves-state', 'schedule-amend-pause-restart', 'schedule-history-separate-from-save', 'source-create-replay-activate-read', 'mixed-request-continues-after-activation', 'no-worker-for-direct-management', 'switched-source-retires-discovered-tools'],
      ['Real-model interpretation', 'Third-party OAuth consent', 'Waiting until a schedule fires'])
  } finally { run.json('receipts.json', evidence); mcp.stop(true); await fixture.close() }
})
