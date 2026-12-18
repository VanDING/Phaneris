import assert from 'node:assert/strict'
import { verificationWorkflow } from './verification-artifacts'
import { createResidentTaskHost, fixtureToolDiscovery, seedHostTask, taskModelResponse } from './fixtures/resident-task-host'
import { RESIDENT_ROLE_PROMPT, isResidentAssistantToolAllowed } from '../../packages/shared/src/agent/resident-role'
import type { AssistantCoordinate } from '@phaneris/session-tools-core/task-delegation-contracts'

await verificationWorkflow('assistant-task-switchover', async run => {
  const calls: AssistantCoordinate[] = []
  // Simulate an upgraded installation carrying an obsolete environment preference.
  const previous = process.env.PHANERIS_ASSISTANT_COORDINATION
  process.env.PHANERIS_ASSISTANT_COORDINATION = 'legacy'
  const host = await createResidentTaskHost(run.directory, body => {
    const direct = !!body.tools?.some(tool => tool.function.name === 'tool_search')
    const search = direct && calls.length ? fixtureToolDiscovery(body,'mcp__session__assistant_coordinate') : undefined
    if (search) return taskModelResponse(body, '', search)
    const next = direct && calls.shift()
    return taskModelResponse(body,'委托已登记。',next ? {name:'mcp__session__assistant_coordinate',args:{command:next}} : undefined)
  })
  try {
    const { getSessionToolProxyDefs } = await import('../../packages/shared/src/agent/backend/pi/session-tool-defs')
    const tools = getSessionToolProxyDefs(host.root,'resident_assistant').map(t => t.name)
    assert(tools.includes('mcp__session__assistant_coordinate'))
    assert(!tools.includes('mcp__session__task_create'))
    assert(!isResidentAssistantToolAllowed('resident_assistant','mcp__session__task_create'))
    assert(RESIDENT_ROLE_PROMPT.includes('mcp__session__assistant_coordinate'))

    const oldInstruction='原有包装单保留纸张要求。'
    await host.sendMain(oldInstruction)
    const original=(await host.manager.getSession(host.assistant.id))!.messages.findLast(m=>m.role==='user' && m.content===oldInstruction)!
    const prior=await seedHostTask(host.workspace,original.id,{
      requestId:'saved-packlist',goalTitle:'整理旧包装单',title:'原包装单',requirements:[{scope:'task',statement:'保留纸张要求'}],
      acceptance:['可供打包人员使用'],
    })
    const intake: AssistantCoordinate = {action:'intake',goal:'准备仓库交接单',items:[
      {kind:'work',title:'仓库交接单',instructions:'得到仓库名后填写交接单。',acceptance:['写明仓库名'],answers:[1]},
      {kind:'clarify',purpose:'使用哪一座仓库？',forWork:['仓库交接单']},
    ]}
    calls.push(intake,intake)
    await host.sendMain('准备仓库交接单，等我确认仓库名后再开始。')
    const state=() => host.manager.getAssistantTasks(host.workspace.id,{limit:30})
    const before=await state()
    assert.equal(before.total,2)
    const current=before.items.find(t=>t.task.title==='仓库交接单')!
    assert.equal(current.definitionVersion,1)
    assert.equal(current.assignments.length,0)
    process.env.PHANERIS_ASSISTANT_COORDINATION='shadow'
    await host.restart()
    const after=await state()
    assert.deepEqual(after.items.map(t=>t.task.id).sort(),before.items.map(t=>t.task.id).sort())
    assert.equal(after.items.find(t=>t.task.id===prior.task.id)?.changes[0]?.inputMessageId,original.id)
    calls.push({action:'intake',goalId:prior.goal.id,goal:prior.goal.title,items:[
      {kind:'change',taskId:prior.task.id,instructions:'原纸张要求继续生效，补入一项印刷日期。'},
    ]})
    await host.sendMain('原包装单补一项印刷日期。')
    const amended=(await state()).items.find(t=>t.task.id===prior.task.id)!
    assert.equal(amended.definitionVersion,prior.definitionVersion+1)
    assert.equal(amended.changes[0]?.inputMessageId,original.id)
    assert.equal((await state()).total,2)
    run.json('cutover.json',{writer:'assistant_coordinate',oldWriterAdvertised:false,initialTask:prior.task.id,
      currentTask:current.task.id,originalInput:original.id,restoredVersion:prior.definitionVersion,amendedVersion:amended.definitionVersion})
    run.complete(['default-catalog-has-one-task-admission','obsolete-legacy-setting-cannot-open-a-second-writer',
      'same-input-replay-creates-one-task','obsolete-shadow-setting-cannot-disable-admission-after-restart',
      'existing-task-amended-in-place-with-original-authority'],['Loopback provider and temporary workspace'])
  } finally {
    if (previous===undefined) delete process.env.PHANERIS_ASSISTANT_COORDINATION
    else process.env.PHANERIS_ASSISTANT_COORDINATION=previous
    await host.close()
  }
})
