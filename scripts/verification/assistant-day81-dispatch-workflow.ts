import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createResidentTaskHost, fixtureToolDiscovery, taskModelResponse } from './fixtures/resident-task-host'
import { verificationWorkflow } from './verification-artifacts'

await verificationWorkflow('assistant-day81-dispatch', async run => {
  const goal = '手动触发今日的双联知识推送任务'
  const correction = '你自己认真看下自动化任务，目前并没有走到Day84'
  const scheduleId = 'cb4925'
  const sink = 'day-81-outbox.json'
  const delivery = JSON.stringify({ day: 81, destination: 'local-fixture', messages: ['text', 'image'] })
  const script: Array<() => Promise<{ name: string; args: unknown }>> = []
  const call = (name: string, args: () => unknown) => script.push(async () => ({ name: 'mcp__session__' + name, args: await args() }))
  const starts: Record<string, number> = {}
  let final = '已核对存档，当前最大编号为 Day 80。'
  const fixture = await createResidentTaskHost(run.directory, async body => {
    const content = JSON.stringify(body.messages)
    if (content.includes('resident_assistant_role')) {
      const direct=!!body.tools?.some(tool => tool.function.name === 'tool_search')
      const requested=direct && script[0] ? await script[0]() : undefined
      const search=fixtureToolDiscovery(body,requested?.name)
      if (requested && !search) script.shift()
      return taskModelResponse(body,final,search ?? requested)
    }
    const kind = content.includes('DAY81_SCHEDULE') ? 'schedule' : ''
    if (!kind) return taskModelResponse(body, 'OK')
    starts[kind] = (starts[kind] ?? 0) + 1
    if (starts[kind] === 1) {
      const writer = body.tools?.find(tool => /(^|__)write$/i.test(tool.function.name))?.function.name
      assert(writer, 'A real execution session must receive its file writer')
      return taskModelResponse(body, '', { name: writer, args: { path: sink, content: delivery } })
    }
    return taskModelResponse(body, 'Day 81 已写入本地测试收件箱。')
  })
  const { RPC_CHANNELS } = await import('@phaneris/shared/protocol')
  const cards = async () => (await fixture.client.invoke(RPC_CHANNELS.residentAssistant.TASKS, 'alpha', {})).items
  const transcript = async () => (await fixture.manager.getSession(fixture.assistant.id))!.messages
  const historyPath = join(fixture.root, 'automations-history.jsonl')
  const proof = async (id: string) => {
    const path = join(fixture.root, 'sessions', id, sink)
    await fixture.until(() => existsSync(path))
    assert.equal(readFileSync(path, 'utf8'), delivery)
    await fixture.until(() => fixture.durableRuntime.queries.events(fixture.root, { sessionId: id }).some(event => event.type === 'operation_terminal'))
    const events = fixture.durableRuntime.queries.events(fixture.root, { sessionId: id })
    assert(events.some(event => event.type === 'model_dispatch_committed'), 'Worker must actually reach the provider')
    assert(events.some(event => {
      if (event.type !== 'tool_outcome_committed') return false
      const outcome = event.payload as { toolName: string; isError: boolean }
      return /^(?:mcp__session__)?write$/i.test(outcome.toolName) && outcome.isError === false
    }), 'The runtime must commit the local write')
    return { id, path, events: events.map(event => event.type) }
  }
  let webhookCalls = 0
  const sinkServer = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch() { webhookCalls++; return new Response('local fixture') } })
  try {
    // Keep the saved 08:40 actions, with an impossible calendar date so CI can only start them manually.
    const rule = { id: scheduleId, name: '每日双联知识推送 8:40', cron: '40 8 31 2 *', timezone: 'Asia/Shanghai',
      permissionMode: 'allow-all', actions: [{ type: 'prompt', prompt: 'DAY81_SCHEDULE：模拟 Day 81 推送，只写入本地测试收件箱。', model: 'fixture' }] }
    writeFileSync(join(fixture.root, 'day81-script.cjs'), "require('node:fs').writeFileSync('day81-script-result.txt','local only')")
    const localRule = { id: 'local-actions', matcher: '^fixture-label$', actions: [
      { type: 'script', script: 'day81-script.cjs', runtime: 'node' },
      { type: 'webhook', method: 'POST', url: sinkServer.url.href },
    ] }
    writeFileSync(join(fixture.root, 'automations.json'), JSON.stringify({ automations: {
      SchedulerTick: [rule, { ...rule, id: 'paused', enabled: false }], LabelRemove: [localRule],
    } }))
    call('assistant_inspect', () => ({ id: 'automations.schedule' }))
    await fixture.sendMain(goal)
    await fixture.sendMain(correction)
    for (let i = 0; i < 2; i++) call('assistant_configure', () => ({ id: 'automations.run', value: { id: scheduleId } }))
    await fixture.sendMain('？')
    const manualCalls = (await transcript()).filter(m => m.toolName?.endsWith('assistant_configure'))
    assert.equal(manualCalls.length, 2)
    assert(manualCalls.every(m => !m.isError && m.toolResult?.includes('sessionId')), JSON.stringify(manualCalls.map(m => m.toolResult)))
    const history = readFileSync(historyPath, 'utf8').trim().split('\n').map(line => JSON.parse(line)).filter(row => row.id === scheduleId)
    assert.equal(history.length, 1)
    assert.equal(history[0].ok, true)
    assert(manualCalls.every(m => m.toolResult!.includes(history[0].sessionId)))
    const scheduled = await proof(history[0].sessionId)
    await fixture.manager.flushAllSessions()
    const header = JSON.parse(readFileSync(join(fixture.root, 'sessions', scheduled.id, 'session.jsonl'), 'utf8').split('\n')[0]!)
    assert.equal(header.triggeredBy.automationId, scheduleId)
    assert.equal((await cards()).length, 0)

    await fixture.restart()
    call('assistant_configure', () => ({ id: 'automations.run', value: { id: scheduleId } }))
    await fixture.sendMain('？')
    const replay = (await transcript()).findLast(m => m.toolName?.endsWith('assistant_configure'))
    assert(replay?.toolResult?.includes(scheduled.id) && !replay.isError, 'A repeated nudge after restart must return the original receipt')
    assert.equal(readFileSync(historyPath, 'utf8').trim().split('\n').map(line => JSON.parse(line)).filter(row => row.id === scheduleId).length, 1)

    call('assistant_configure', () => ({ id: 'automations.run', value: { id: 'local-actions' } }))
    await fixture.sendMain('手动运行本地测试规则。')
    const local = (await transcript()).findLast(m => m.toolName?.endsWith('assistant_configure'))
    assert(local && !local.isError, local?.toolResult)
    assert.equal(webhookCalls, 1)
    assert.equal(readFileSync(join(fixture.root, 'day81-script-result.txt'), 'utf8'), 'local only')
    call('assistant_configure', () => ({ id: 'automations.run', value: { id: 'paused' } }))
    final = ''
    await fixture.sendMain('试运行已暂停的测试规则。')
    const paused = (await transcript()).findLast(m => m.toolName?.endsWith('assistant_configure'))
    assert(paused?.isError && paused.toolResult?.includes('disabled'))
    run.json('day81-evidence.json', { history, scheduled, webhookCalls, delivery: JSON.parse(delivery) })
    run.complete(['saved-schedule-launched-once', 'restart-replays-original-session', 'local-script-and-webhook', 'paused-rule-rejected'],
      ['Deterministic local outbox and loopback provider.'])
  } finally { sinkServer.stop(true); await fixture.close() }
})
