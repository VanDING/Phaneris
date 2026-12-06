import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createResidentTaskHost, fixtureToolDiscovery, restorePreCoordinationTask, taskModelResponse } from './fixtures/resident-task-host'
import { verificationWorkflow } from './verification-artifacts'

// Failure cases: a schedule lookup or Task card passes for dispatch; retries start a second
// session; a punctuation follow-up loses the actual instruction; an empty model reply
// hides a rejected Worker; a revision changes the card but never reaches execution.
await verificationWorkflow('assistant-day81-dispatch', async run => {
  const goal = '手动触发今日的双联知识推送任务'
  const correction = '你自己认真看下自动化任务，目前并没有走到Day84'
  const criteria = ['Day 81 的文本和图片顺序已记入本地测试收件箱']
  const scheduleId = 'cb4925'
  const sink = 'day-81-outbox.json'
  const delivery = JSON.stringify({ day: 81, destination: 'local-fixture', messages: ['text', 'image'] })
  const script: Array<() => Promise<{ name: string; args: unknown }>> = []
  const call = (name: string, args: () => unknown) => script.push(async () => ({ name: 'mcp__session__' + name, args: await args() }))
  const admitRun = (id:string) => call('assistant_coordinate',()=>({command:{action:'intake',goal:'Run the saved automation',
    items:[{kind:'native',capability:'automations.run',value:{id},purpose:'Run this automation once'}]}}))
  const starts: Record<string, number> = {}
  let final = '已核对存档，当前最大编号为 Day 80。'
  const fixture = await createResidentTaskHost(run.directory, async body => {
    const content = JSON.stringify(body.messages)
    if (content.includes('resident_assistant_role')) {
      const direct=body.messages.some(m=>typeof m.content==='string' && /"currentInputId":"msg-/.test(m.content))
      const requested=direct && script[0] ? await script[0]() : undefined
      const search=fixtureToolDiscovery(body,requested?.name)
      if (requested && !search) script.shift()
      return taskModelResponse(body,final,search ?? requested)
    }
    const kind = content.includes('DAY81_SCHEDULE') ? 'schedule' : content.includes('DAY81_WORKER') ? 'worker' : ''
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
    admitRun(scheduleId)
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

    admitRun('local-actions')
    call('assistant_configure', () => ({ id: 'automations.run', value: { id: 'local-actions' } }))
    await fixture.sendMain('手动运行本地测试规则。')
    const local = (await transcript()).findLast(m => m.toolName?.endsWith('assistant_configure'))
    assert(local && !local.isError, local?.toolResult)
    assert.equal(webhookCalls, 1)
    assert.equal(readFileSync(join(fixture.root, 'day81-script-result.txt'), 'utf8'), 'local only')
    admitRun('paused')
    call('assistant_configure', () => ({ id: 'automations.run', value: { id: 'paused' } }))
    final = ''
    await fixture.sendMain('试运行已暂停的测试规则。')
    const paused = (await transcript()).findLast(m => m.toolName?.endsWith('assistant_configure'))
    assert(paused?.isError && paused.toolResult?.includes('disabled'))
    final = '已核对存档编号。'

    // Restore the pre-cutover card with its original grant and incomplete acceptance criteria.
    await fixture.sendMain(goal)
    const original = (await transcript()).findLast(m => m.role === 'user' && m.content === goal)!
    await fixture.sendMain(correction)
    let taskId = ''
    const priorInput=(await transcript()).findLast(m=>m.role==='user' && m.content===correction)!
    await restorePreCoordinationTask(fixture.workspace,priorInput.id,{ requestId: 'day81-create', goalTitle: goal, title: 'Day 81 双联知识推送', successCriteria: criteria,
      requirements: [{ scope: 'goal', statement: goal, quote: goal, sourceMessageId: original.id }], deliverable: sink })
    const delegate = () => ({ taskId, requestId: 'day81-dispatch', title: 'Day 81', instructions: 'DAY81_WORKER：用本地测试收件箱交付。', goalQuote: correction,
      acceptanceCriteria: criteria, config: { permissionMode: 'allow-all' } })
    call('assistant_delegate', async () => {
      taskId = (await cards())[0]!.task.id
      return { ...delegate(), context: { branchIds: ['day81-not-admitted'] }, goalQuote: goal }
    })
    call('assistant_delegate', delegate)
    call('task_amend', () => ({ requestId: 'empty-quote', taskId, requirements: [{ scope: 'task', statement: criteria[0], quote: '' }] }))
    call('task_amend', () => ({ requestId: 'wrong-source', taskId, requirements: [{ scope: 'task', statement: criteria[0], quote: correction, sourceMessageId: original.id }] }))
    call('task_query', () => ({ taskId, checkReady: true }))
    call('assistant_delegate', delegate)
    final = ''
    await fixture.sendMain('？')
    const rejected = (await cards())[0]!
    assert.equal(rejected.assignments.length, 0)
    assert.equal(rejected.definitionVersion, 1)
    assert.deepEqual(rejected.ready?.missing, ['no_acceptance_criterion'])
    assert.equal(starts.worker, undefined)
    const failed = await transcript()
    const attempts = failed.filter(m => m.isError && m.toolName?.endsWith('assistant_delegate'))
    assert.equal(attempts.length, 3)
    assert.equal(failed.filter(m => m.isError && m.toolName?.endsWith('task_amend')).length, 2)
    assert(attempts[0]?.toolResult?.includes('context_task_scope_conflict'))
    assert(attempts.slice(1).every(m => m.toolResult?.includes('no_acceptance_criterion')))
    assert(failed.some(m => !m.isIntermediate && !m.hidden && m.content?.includes('未派发') && m.content.includes('验收')))
    await fixture.restart()
    assert((await transcript()).some(m => m.content?.includes('未派发') && m.content.includes('验收')), 'Persisted refusal after restart')
    call('task_amend', () => ({ requestId: 'day81-repair', taskId, acceptance: criteria,
      requirements: [{ scope: 'task', statement: '按实际归档计算 Day 81', quote: correction }] }))
    call('assistant_delegate', () => ({ ...delegate(), goalQuote: goal }))
    final = '请查看宿主派工回执。'
    await fixture.sendMain('？')
    const repaired = (await cards())[0]!
    assert.equal(repaired.task.id, taskId)
    assert.equal(repaired.definitionVersion, 2)
    assert.deepEqual(repaired.task.acceptance.map(item => item.statement), criteria)
    assert.equal(repaired.assignments.length, 1)
    const inputs = (await transcript()).filter(m => m.role === 'user')
    assert.equal(repaired.activeRequirements.find(item => item.quote === goal)?.inputMessageId, original.id)
    assert.equal(repaired.changes[0]?.inputMessageId, inputs.findLast(m => m.content === correction)?.id)
    assert.equal(repaired.changes.at(-1)?.inputMessageId, inputs.findLast(m => m.content === correction)?.id)
    const assignment = repaired.assignments[0]!
    assert.equal(assignment.definitionVersion, 2)
    await fixture.until(async () => !!(await fixture.work(assignment.delegationId!))?.sessionId)
    const receipt = await fixture.work(assignment.delegationId!)
    assert.equal(receipt.taskBinding?.assignmentId, assignment.id)
    const worker = await proof(receipt.sessionId!)
    await fixture.until(async () => (await fixture.work(receipt.id)).state === 'result_ready')
    const finished = await fixture.work(receipt.id)
    assert.equal(receipt.originMessageId, original.id)
    const activity = (await transcript()).map(({ id, role, content, toolName, toolStatus, toolResult, isIntermediate }) =>
      ({ id, role, content, toolName, toolStatus, toolResult, isIntermediate }))
    run.json('day81-evidence.json', { activity, rejected, repaired, admission: receipt, receipt: finished, history, scheduled, worker, delivery: JSON.parse(delivery) })
    run.complete(['saved-schedule-launched-once', 'restart-replays-original-session', 'local-script-and-webhook', 'paused-rule-rejected', 'refusal-visible-with-zero-workers', 'original-task-revised-and-worker-started'],
      ['Deterministic loopback provider and local file outbox; no external messaging or paid inference.'])
  } finally { sinkServer.stop(true); await fixture.close() }
})
