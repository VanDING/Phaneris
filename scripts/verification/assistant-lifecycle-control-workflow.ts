import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdirSync, renameSync } from 'node:fs'
import { Database } from 'bun:sqlite'
import { nextFixtureTool, createResidentTaskHost, taskModelResponse } from './fixtures/resident-task-host'
import { verificationWorkflow } from './verification-artifacts'

await verificationWorkflow('assistant-lifecycle-control', async run => {
  let oldStarts = 0
  const releaseFollowUp = Promise.withResolvers<void>()
  const commands: Array<{ name: string; args: unknown }> = []
  const fixture = await createResidentTaskHost(run.directory, async body => {
    const context = JSON.stringify(body.messages)
    if (context.includes('resident_assistant_role')) return taskModelResponse(body, 'ack', body.tools?.some(tool => tool.function.name === 'tool_search') ? nextFixtureTool(body,commands) : undefined)
    if (context.includes('LEGACY_WORK_SENTINEL')) oldStarts++
    if (context.includes('ACTIVE_FOLLOWUP_MARKER')) await releaseFollowUp.promise
    if (context.includes('EMPTY_RESULT_MARKER')) return taskModelResponse(body, '')
    return taskModelResponse(body, 'done')
  })
  try {
    const { AssistantTaskStore } = await import('../../packages/server-core/src/assistant-tasks/store')
    const sharedDirectory = join(run.directory, 'shared-output')
    mkdirSync(sharedDirectory)
    const shared = { config: { permissionMode: 'allow-all' as const, workingDirectory: sharedDirectory }, fileScope: { read: [], write: ['report.html'] } }
    const old = await fixture.dispatch('legacy-run', { ...shared, startPaused: true, instructions: 'LEGACY_WORK_SENTINEL' })
    const command = { requestId: 'cancel-current-batch', scope: 'assistant', action: 'terminate' } as const
    await fixture.restart(() => {
      const db = new Database(join(fixture.root, 'assistant', 'foreground', 'delegations.db'))
      db.query("UPDATE work SET body=json_set(json_remove(body,'$.taskBinding'),'$.state','accepted') WHERE id=?").run(old.id)
      db.close()
      const file = join(fixture.root, 'assistant', 'foreground', 'tasks.db')
      renameSync(file, file + '.before-fixture-downgrade')
      const definitions = new AssistantTaskStore(fixture.workspace)
      try {
        for (let i = 0; i < 65; i++) definitions.create({ requestId: 'fixture-' + i, title: 'Pending ' + i, goalTitle: 'Goal ' + i })
      } finally { definitions.close() }
    })
    const historical = await fixture.work(old.id)
    assert(historical.taskBinding, 'Every historical active receipt needs a control owner before queue recovery')
    assert.equal(historical.state, 'paused')
    commands.push({ name: 'mcp__session__task_control', args: command })
    await fixture.sendMain('取消助手当前所有任务')
    assert.equal((await fixture.work(old.id)).state, 'cancelled')
    // Simulate an interrupted cross-store delivery. The Task journal already
    // closed admission, while the Worker journal still says it can start.
    await fixture.restart(() => {
      const db = new Database(join(fixture.root, 'assistant', 'foreground', 'delegations.db'))
      db.query("UPDATE work SET body=json_set(body,'$.state','accepted') WHERE id=?").run(old.id)
      db.close()
    })
    assert.equal((await fixture.work(old.id)).state, 'cancelled')
    await fixture.sendMain(fixture.goal)
    const fresh = await fixture.dispatch('new-run', shared)
    assert(fresh.taskBinding)
    const replay = await fixture.client.invoke('residentAssistant:tasksControl', 'alpha', command)
    assert.equal(replay.receipts.length, 66)
    assert(replay.receipts.some(item => item.taskId === historical.taskBinding!.taskId))
    assert(replay.receipts.some(item => item.assignments?.some(assignment => assignment.delegationId === old.id)))
    assert(!replay.receipts.some(item => item.taskId === fresh.taskBinding!.taskId))
    await fixture.until(async () => (await fixture.work(fresh.id)).state === 'result_ready')
    const follow = fixture.manager.submitInput(fresh.sessionId!, { text: 'ACTIVE_FOLLOWUP_MARKER' }, { kind: 'direct_user', channel: 'host' })
    await follow.accepted
    await fixture.until(async () => !!(await fixture.page()).items.find(item => item.id === fresh.id)?.runtime?.followUp?.isProcessing)
    const active = (await fixture.page()).items.find(item => item.id === fresh.id)!
    assert.equal(active.runtime?.isProcessing, false)
    assert.equal(active.runtime?.followUp?.inputMessageId, (await fixture.work(fresh.id)).execution?.followUp?.inputMessageId)
    releaseFollowUp.resolve()
    await follow.finished
    const empty = await fixture.dispatch('empty-worker', { instructions: 'EMPTY_RESULT_MARKER' })
    await fixture.until(async () => (await fixture.work(empty.id)).state === 'needs_attention')
    assert.equal((await fixture.work(empty.id)).result, undefined)
    const { cleanupModeState } = await import('@phaneris/shared/agent')
    cleanupModeState(fixture.assistant.id)
    const config = { permissionMode: 'allow-all', workingDirectory: 'none' } as const
    const restored = await fixture.dispatch('persisted-ceiling', { startPaused: true, config })
    assert.equal(restored.effectiveConfig?.permissionMode, 'allow-all')
    await fixture.client.invoke('residentAssistant:executionMode', 'alpha', 'safe')
    const tightened = await fixture.dispatch('tightened-ceiling', { startPaused: true, config })
    assert.equal(tightened.effectiveConfig?.permissionMode, 'safe')
    assert.equal(oldStarts, 0)
    run.json('control-evidence.json', { historical, replay, fresh: await fixture.work(fresh.id), active, empty: await fixture.work(empty.id), oldStarts,
      permissions: [restored.effectiveConfig?.permissionMode, tightened.effectiveConfig?.permissionMode] })
    run.complete(['historical-admission-fenced', 'assistant-cancel-survives-interrupted-delivery', 'receipts-identify-historical-worker',
      'command-replay-preserves-new-work', 'snapshot-exceeds-64-named-targets', 'active-human-followup-visible-in-list',
      'empty-stop-needs-attention', 'permission-survives-cache-eviction-and-honors-tightening'])
  } finally { releaseFollowUp.resolve(); await fixture.close() }
})
