import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { setSystemTime } from 'bun:test'
import type { ToolDispatchIntent, ToolOutcome } from '@phaneris/shared/durable-runtime/types'
import type { AssistantCoordinate } from '@phaneris/session-tools-core/task-delegation-contracts'
import { createResidentTaskHost, taskModelResponse } from './fixtures/resident-task-host'
import { verificationWorkflow } from './verification-artifacts'

// A controlled provider selects public tools. All admissions, permissions, effects
// and readbacks belong to the actual SessionManager, Pi subprocess and workspace.
await verificationWorkflow('assistant-commission-recovery', async run => {
  const commands: Array<{ name: string; args: unknown }> = []
  const coordinate = (command: AssistantCoordinate) => ({ name:'mcp__session__assistant_coordinate', args:{command} })
  let promisedInput = false, repaired = false
  let expectedDirect = ''
  let semanticReview: 'off' | 'intake' | 'answer' | 'read' | 'assess' | 'finish' = 'off'
  let missingCount = false
  let fileReview: 'off' | 'intake' | 'acknowledge' | 'inspect' | 'review' | 'finish' = 'off'
  let reviewBudgetProbe = false
  let probeTaskId = ''
  let probeDocumentSent = false
  let probeModelCalls = 0
  let declaredFile = false
  let postReportRequests = 0
  let stagedDocument: 'create' | 'load' | 'submit' | 'reported' = 'create'
  let stagedArtifactId: string | undefined
  let releaseDependent!: () => void
  const inFlight = new Promise<void>(resolve => { releaseDependent=resolve })
  let dependentStarted = false
  let routeQuestionRaised = false
  let releaseReview!: () => void
  const heldReview = new Promise<void>(resolve => { releaseReview=resolve })
  let reviewingWhileUserSpeaks=false
  const foregroundQuestion='换个话题，八边形有几条边？'
  const farewellRequest='停用每天 8:40 的双联知识推送，拟一段有西西弗斯隐喻的简短告别词，等我确认再发。'
  const farewellDraft='8:40 的双联知识推送已停用。\n\n双联知识推送到这里就结束了。愿西西弗斯推过的石头，成为后来人脚下的路。等你确认后再发。'
  const farewellCancel='不发了，就这样'
  let farewellFollowup: Array<{role:string; content?:unknown}> = []
  let farewellReview: 'read' | 'assess' | 'finish' = 'read'
  const farewellGoal = '停用推送并拟告别词'
  const closeDiscussion = '这件事聊到这里，先收尾吧。'
  const shelfSummary = 'The east cabinet has seven usable shelves.'
  const decisionReason = 'Choose whether to reserve a shelf for incoming parcels.'
  let textReview: {title:string; verdict:'accepted'|'needs_user'; reported?:boolean; inspected?:boolean; reviewed?:boolean} | undefined
  const host = await createResidentTaskHost(run.directory, body => {
    const transcript = JSON.stringify(body.messages)
    if (!transcript.includes('resident_assistant_role')) {
      if (textReview && !textReview.reported && transcript.includes('cabinet-text-result:'+textReview.title)) {
        textReview.reported = true
        return taskModelResponse(body,'',{name:'mcp__session__report_task_result',args:{
          requestId:'cabinet-text-result',summary:shelfSummary,outputs:[],
        }})
      }
      if (reviewBudgetProbe && !probeDocumentSent && transcript.includes('review-budget-marker')) {
        probeTaskId = read("SELECT id FROM tasks WHERE json_extract(body,'$.title')='Shelf record'")[0]!.id!
        probeDocumentSent = true
        return taskModelResponse(body,'',{name:'mcp__session__report_task_result',args:{requestId:'review-probe-file',
          summary:'Verified shelf number.',outputs:[{key:'shelf',role:'final',document:{filename:'shelf.md',content:'Shelf fourteen.'}}]}})
      }
      if (transcript.includes('handover-evidence-probe') && !dependentStarted) {
        dependentStarted=true
        return inFlight.then(() => taskModelResponse(body,'',{name:'mcp__session__ask_user',args:{questions:[{id:'handover',question:'Which shift receives this copy?'}]}}))
      }
      if (transcript.includes('route-question-probe') && !routeQuestionRaised) {
        routeQuestionRaised=true
        return taskModelResponse(body,'',{name:'mcp__session__ask_user',args:{questions:[{id:'route',question:'Which entrance should the route use?'}]}})
      }
      if (fileReview!=='off' && transcript.includes('delivery-proof-file') && !declaredFile) {
        if (stagedDocument==='create') {
          stagedDocument='load'
          return taskModelResponse(body,'',{name:'mcp__session__artifact_create',args:{kind:'document',sourcePath:'inventory-draft.md',initialText:'Seven folders.'}})
        }
        if (stagedDocument==='load') {
          const result=body.messages.findLast(m => m.role==='tool')?.content
          const id=typeof result==='string' && /"artifactId"\s*:\s*"([^"]+)"/.exec(result)?.[1]
          assert(id,'The Worker can reference the Artifact from its own tool receipt')
          stagedArtifactId=id
          stagedDocument='submit'
          return taskModelResponse(body,'',{name:'tool_search',args:{query:'mcp__session__artifact_submit'}})
        }
        if (stagedDocument==='submit') {
          stagedDocument='reported'
          return taskModelResponse(body,'',{name:'mcp__session__artifact_submit',args:{artifactId:stagedArtifactId}})
        }
        declaredFile=true
        return taskModelResponse(body,'',{name:'mcp__session__report_task_result',args:{requestId:'file-report',
          summary:'Confirmed inventory file.',outputs:[{key:'note',role:'final',document:{filename:'inventory.md',content:'# Confirmed inventory\nSeven folders.'}}]}})
      }
      if (declaredFile && transcript.includes('delivery-proof-file') && fileReview!=='off') postReportRequests++
      return taskModelResponse(body,'Acknowledged.')
    }
    const users=body.messages.filter(m => m.role==='user').map(m => typeof m.content==='string' ? m.content
      : Array.isArray(m.content) ? m.content.map(p => p.text ?? '').join('\n') : '')
    const direct=users.findLast(t => !t.startsWith('<resident_context_segment>') && !t.startsWith('Host-scoped memory maintenance.')) ?? ''
    if (direct.endsWith(farewellRequest)) return taskModelResponse(body,farewellDraft,commands.shift())
    if (direct.endsWith(farewellCancel)) {
      farewellFollowup = body.messages
      return taskModelResponse(body,'好，告别词不发了。8:40 的双联知识推送已经停用。')
    }
    if (direct.endsWith(closeDiscussion)) return taskModelResponse(body,'明白，我会把这条线收尾。')
    if (direct.includes('previous reply promised action') && direct.includes(closeDiscussion)) {
      return taskModelResponse(body,'复查结束，这句只是结束讨论。')
    }
    if (textReview?.reported && transcript.includes('<task_results_to_review>')) {
      const taskId = read("SELECT id FROM tasks WHERE json_extract(body,'$.title')=?",textReview.title)[0]!.id!
      if (transcript.includes(taskId) && !textReview.reviewed) {
        if (!textReview.inspected) {
          textReview.inspected = true
          return taskModelResponse(body,'',coordinate({action:'inspect',taskId}))
        }
        textReview.reviewed = true
        const accepted = textReview.verdict === 'accepted'
        return taskModelResponse(body,'',coordinate({action:'review',taskId,verdict:textReview.verdict,
          evidence:[accepted ? shelfSummary : decisionReason],reason:accepted ? 'Shelf count verified.' : decisionReason}))
      }
    }
    if (direct.includes('This review grants no new effects.') && direct.includes(farewellRequest)) {
      const goalId = read("SELECT goal_id FROM commission_steps JOIN commission_inputs USING(input_id) WHERE json_extract(plan,'$.goal')=? LIMIT 1",farewellGoal)[0]!.goal_id!
      if (farewellReview === 'read') { farewellReview = 'assess'; return taskModelResponse(body,'',coordinate({action:'goal',goalId})) }
      if (farewellReview === 'assess') {
        const result = JSON.stringify(body.messages.findLast(message => message.role === 'tool')?.content)
        assert(result.includes('repliesToAssess') && result.includes('西西弗斯推过的石头') && result.includes('enabled'))
        farewellReview = 'finish'
        return taskModelResponse(body,'',coordinate({action:'goal',goalId,assessment:'已核实推送已停用，告别词草稿已在对话中给出。'}))
      }
      return taskModelResponse(body,'内部验收完成。')
    }
    if (direct.endsWith(foregroundQuestion)) {
      const packet = users.findLast(message => message.includes('<resident_context_segment>') && message.includes('<resident_capabilities>'))
      assert(packet, 'The direct input carries its current Host context')
      assert(!packet.includes('<prior_task_references>') && !packet.includes('<resident_tasks>') && !packet.includes('<recent_commissions>'))
      assert(!transcript.includes('Inventory receipt') && !transcript.includes('delivery-proof-file') && !transcript.includes('task_results_to_review'),
        'The foreground does not inherit the task plan, Worker material or private review input')
      assert(transcript.includes('Write a file listing our seven folders') && transcript.includes('Work admitted.')
        && transcript.includes('ordinary conversation uses the checkword tallow'),'The two visible exchanges stay available, including an intake acknowledgement')
      return taskModelResponse(body,'八条边。')
    }
    if (reviewBudgetProbe && probeTaskId && users.some(text => text.includes('<task_results_to_review>') && text.includes(probeTaskId)) && body.tools?.length===1 &&
      body.tools[0]!.function.name==='mcp__session__assistant_coordinate' && JSON.stringify(body.tools[0]!.function.parameters).includes('"review"')) {
      probeModelCalls++
      if (probeModelCalls<=3) return taskModelResponse(body,'',coordinate({action:'review',taskId:probeTaskId,
        verdict:'accepted',evidence:['One criterion','An extra criterion'],reason:'Mismatched criterion evidence'}))
      return taskModelResponse(body,'The review remains open.')
    }
    if (fileReview==='intake') {
      fileReview='acknowledge'
      return taskModelResponse(body,'',coordinate({action:'intake',goal:'Hand back the inventory',items:[
        {kind:'work',title:'Inventory receipt',instructions:'Write delivery-proof-file with seven folders.',acceptance:['Seven folders listed.']}]}))
    }
    if (fileReview==='acknowledge') { fileReview='inspect'; return taskModelResponse(body,'Work admitted.') }
    if ((fileReview==='inspect' || fileReview==='review') && transcript.includes('task_results_to_review')) {
      const available=(body.tools ?? []).map(tool => tool.function.name)
      assert.deepEqual(available,['mcp__session__assistant_coordinate'],'A private result notification can inspect and review only its own batch')
      const schema=JSON.stringify(body.tools![0]!.function.parameters)
      assert(schema.includes('"inspect"') && schema.includes('"review"') && !schema.includes('"intake"') && !schema.includes('"goal"'))
      assert(schema.includes('"findings"') && schema.includes('"coverage"'), 'Private review retains the same evidence contract as the Host')
      if (!reviewingWhileUserSpeaks) {
        reviewingWhileUserSpeaks=true
        return heldReview.then(() => taskModelResponse(body,'The original review is pending.'))
      }
      if (fileReview==='inspect') { fileReview='review'; return taskModelResponse(body,'',coordinate({action:'inspect'})) }
      fileReview='finish'
      return taskModelResponse(body,'',coordinate({action:'review',verdict:'accepted',evidence:['Read seven folders in inventory.md.'],reason:'Inventory confirmed.'}))
    }
    if (fileReview==='finish') { fileReview='off'; return taskModelResponse(body,'Review finished.') }
    if (semanticReview==='intake') {
      semanticReview='answer'
      return taskModelResponse(body,'',coordinate({action:'intake',goal:missingCount ? 'Count correction' : 'Count acknowledgement',items:[
        {kind:'reply',purpose:'Give the confirmed number of parcels.',evidenceTerms:['eleven parcels']}]}))
    }
    if (semanticReview==='answer') { semanticReview='read'; return taskModelResponse(body,missingCount ? 'The parcels were counted.' : 'There are 11 parcels.') }
    if ((semanticReview==='read' || semanticReview==='assess') && transcript.includes('This review grants no new effects.')) {
      const advertised = (body.tools ?? []).map(tool => tool.function.name)
      assert.deepEqual(advertised, ['mcp__session__assistant_coordinate'], 'The review request must advertise only its authorized decision')
      const decision = body.tools![0]!.function.parameters as {properties:{command:{required:string[]}}}
      assert(decision.properties.command.required.includes('goalId'),'A private review can read only its named Goal')
      const goalId=read("SELECT goal_id FROM commission_steps WHERE input_id=(SELECT input_id FROM commission_inputs WHERE json_extract(plan,'$.goal')=?)",
        missingCount ? 'Count correction' : 'Count acknowledgement')[0]!.goal_id!
      if (semanticReview==='read') { semanticReview='assess'; return taskModelResponse(body,'',coordinate({action:'goal',goalId})) }
      assert(transcript.includes(missingCount ? 'The parcels were counted.' : 'There are 11 parcels.') && transcript.includes('repliesToAssess'))
      semanticReview='finish'
      if (missingCount) return taskModelResponse(body,'',coordinate({action:'goal',goalId,assessment:'The earlier answer omitted the verified count.',userReply:'There are eleven parcels.'}))
      return taskModelResponse(body,'',coordinate({action:'goal',goalId,assessment:'The published answer gives the confirmed count of 11 parcels.'}))
    }
    if (semanticReview==='finish') { semanticReview='off'; return taskModelResponse(body,'Count review completed.') }
    if (transcript.includes('coverage-sample') && !promisedInput) {
      promisedInput=true
      return taskModelResponse(body,"I'll prepare the file.")
    }
    if (transcript.includes('previous reply promised action') && !repaired) {
      repaired=true
      return taskModelResponse(body,'',coordinate({action:'intake',goal:'Requested note',items:[
        {kind:'work',title:'Requested note',instructions:'Prepare the requested note.',acceptance:['The note is supplied.']}] }))
    }
    if (!expectedDirect || !direct.endsWith(expectedDirect)) return taskModelResponse(body,'Acknowledged.')
    return taskModelResponse(body, 'Acknowledged.', commands.shift())
  })
  const { openSqliteDatabase } = await import('../../packages/server-core/src/runtime/sqlite')
  const path = join(host.root, 'assistant', 'tasks.db')
  const labels = join(host.root, 'labels')
  mkdirSync(labels, {recursive:true})
  writeFileSync(join(labels,'config.json'), JSON.stringify({version:1,labels:[{id:'chairs', name:'Chairs',color:'info',valueType:'number'}]}))
  const read = (query: string, ...args: string[]) => {
    const db = openSqliteDatabase(path)
    try { return db.prepare(query).all(...args) as Array<Record<string,string>> } finally { db.close() }
  }
  const page = () => host.manager.getAssistantTasks(host.workspace.id, {limit:50})
  const sendMain=(text:string) => { expectedDirect=text; return host.sendMain(text) }
  const waiting = {kind:'work', title:'Waiting', instructions:'Wait for the venue.', acceptance:['Venue is identified.']} as const
  const ids: string[] = []
  try {
    const {RESIDENT_TOOL_NAMES} = await import('@phaneris/session-tools-core/assistant-capabilities')
    assert(RESIDENT_TOOL_NAMES.some(name => name === 'assistant_coordinate'))
    assert(!RESIDENT_TOOL_NAMES.map(String).includes('task_create'))
    const bad = {action:'intake', goal:'Atomicity', items:[
      {kind:'work', title:'First', instructions:'Make first item.', acceptance:['Item exists.']},
      {kind:'keep',taskId:'absent-task'},
    ]} satisfies AssistantCoordinate
    commands.push(coordinate(bad))
    await sendMain('请建第一项，并保留指定的任务。')
    assert.equal((await page()).total,0)
    assert.equal(read('SELECT * FROM commission_inputs').length,0)
    ids.push('atomic-rollback')
    commands.push(coordinate({action:'intake',goal:'Missing prerequisites',items:[
      {kind:'work',title:'Prepare a source',instructions:'Write a source.',acceptance:['A source exists.']},
      {kind:'work',title:'Use the source',instructions:'Summarize the first source.',acceptance:['The original source is cited.']}]}))
    await sendMain('Prepare a source and then a separate summary based on that source.')
    assert.equal(read("SELECT * FROM commission_inputs WHERE json_extract(plan,'$.goal')='Missing prerequisites'").length,0)
    assert((await host.manager.getSession(host.assistant.id))!.messages.some(m => m.isError && m.toolResult?.includes('Declare after')))
    ids.push('multi-deliverable-input-needs-an-explicit-dependency-decision-before-dispatch')
    const rollover = coordinate({action:'intake',goal:'Default intake receipt',items:[
      {kind:'work',title:'Rollover form',instructions:'Complete the form after the venue is known.',acceptance:['Venue supplied.'],answers:[1]},
      {kind:'clarify',purpose:'Which venue?',forWork:['Rollover form'],blockAllBecause:'The user explicitly asked the entire form to wait for their venue.'}]})
    commands.push(rollover,rollover)
    await sendMain('登记工作单，等我补场地。')
    const history = (await host.manager.getSession(host.assistant.id))!.messages
    const cutoff = history.findLastIndex(m => m.role==='user' && m.content==='登记工作单，等我补场地。')
    const calls = history.slice(cutoff).filter(m => m.role==='tool')
    assert.equal(calls.filter(m => m.toolName?.endsWith('assistant_coordinate') && !m.isError).length,2)
    assert.equal(read("SELECT * FROM commission_inputs WHERE json_extract(plan,'$.goal')='Default intake receipt'").length,1)
    const rolloverTask=(await page()).items.find(t => t.task.title==='Rollover form')!
    await host.restart()
    commands.push(coordinate({action:'intake',goal:'Default intake receipt',goalId:rolloverTask.goal.id,
      items:[{kind:'keep',taskId:rolloverTask.task.id}]}))
    await sendMain('已有工作单的约定保持。')
    const restored=(await page()).items.find(t => t.task.id===rolloverTask.task.id)!
    assert.equal(restored.definitionVersion,rolloverTask.definitionVersion)
    assert.equal((await page()).items.filter(t => t.task.title==='Rollover form').length,1)
    ids.push('unconfigured-intake-records-once','restart-preserves-the-original-task-with-a-single-writer')
    semanticReview='intake'
    await sendMain('We counted eleven parcels. Tell me how many there are.')
    await host.until(async () => {
      const session=await host.manager.getSession(host.assistant.id)
      return !!(await page()).goals?.find(g => g.title==='Count acknowledgement')?.assessment
        && !session?.isProcessing && !!session?.messages.some(m => m.role==='assistant' && m.hidden && m.content==='Count review completed.')
    })
    assert.equal(read("SELECT pending FROM commission_followups WHERE goal_id IS NOT NULL").length,1)
    ids.push('direct-reply-semantic-review-wakes-without-any-worker')
    await host.manager.setAssistantExecutionMode(host.workspace.id,'allow-all')
    await sendMain('Our ordinary conversation uses the checkword tallow.')
    fileReview='intake'
    await host.manager.submitInput(host.assistant.id,{text:'Write a file listing our seven folders, check it and send it here.'},{kind:'direct_user',channel:'host'}).finished
    await host.until(() => reviewingWhileUserSpeaks)
    const foreground=host.manager.submitInput(host.assistant.id,{text:foregroundQuestion,clientInputId:crypto.randomUUID()},{kind:'direct_user',channel:'host'})
    const foregroundReceipt=await foreground.accepted
    await host.until(async () => !!(await host.manager.getSession(host.assistant.id))?.messages.some(m => m.content==='八条边。'
      && m.durableOperationId?.startsWith('run_'+foregroundReceipt.messageId+'_')),10000)
    releaseReview()
    await foreground.finished
    await host.until(async () => {
      const session=await host.manager.getSession(host.assistant.id)
      return !session?.isProcessing && !!session?.messages.some(m => m.hidden && m.content==='Review finished.')
    })
    const transcript = (await host.manager.getSession(host.assistant.id))!.messages
    const acknowledgement = transcript.find(message => message.content === 'Work admitted.')
    assert(acknowledgement?.role === 'assistant' && !acknowledgement.isIntermediate && acknowledgement.assistantTaskDispatches)
    assert.deepEqual(acknowledgement.assistantTaskDispatches.map(task => task.title), ['Inventory receipt'])
    const [handoff] = acknowledgement.assistantTaskDispatches
    assert(handoff)
    const received = (await host.manager.getSession(handoff.sessionId))?.messages.find(message => message.id === handoff.inputMessageId)
    assert.equal(received?.inputSource?.kind, 'delegation')
    assert.equal(received?.delegationInput?.dispatchBrief?.dispatchedAt, handoff.dispatchedAt)
    assert.equal(received?.delegationInput?.dispatchBrief?.goal, 'Hand back the inventory')
    assert(received?.content.includes('Write delivery-proof-file with seven folders.'))
    assert.equal(transcript.find(message => message.content === '八条边。')?.assistantTaskDispatches, undefined)
    ids.push('confirmed-worker-handoff-follows-its-own-final-response-with-an-attributed-worker-input')
    const deliveries=transcript.filter(m => m.id.startsWith('commission-delivery:') && m.commission?.outputs?.some(output => output.title.includes('inventory.md')))
    ids.push('foreground-answers-in-its-own-run-while-private-review-is-held-and-original-review-resumes')
    ids.push('new-topic-can-use-public-history-without-inheriting-the-prior-task-or-review')
    ids.push('private-result-provider-receives-only-inspect-and-review')
    assert.deepEqual(deliveries.map(m => m.role),['info'])
    const delivery=deliveries[0]!
    assert.equal(postReportRequests,0,'The committed final file and its authored summary complete the Worker turn')
    ids.push('worker-final-report-terminates-with-its-signed-source')

    writeFileSync(join(host.root,'automations.json'),JSON.stringify({automations:{SchedulerTick:[{
      id:'farewell-schedule',name:'双联知识推送',cron:'40 8 * * *',timezone:'Asia/Shanghai',enabled:true,
      actions:[{type:'prompt',prompt:'Synthetic schedule for the conversation test.'}],
    }]}}))
    const stopSchedule={id:'farewell-schedule',enabled:false}
    commands.push(coordinate({action:'intake',goal:farewellGoal,items:[
      {kind:'native',capability:'automations.schedule',value:stopSchedule,purpose:'停用 8:40 的双联知识推送'},
      {kind:'reply',purpose:'给出告别词草稿，等用户确认后再发'},
    ]}),{name:'mcp__session__assistant_configure',args:{id:'automations.schedule',value:stopSchedule}})
    await sendMain(farewellRequest)
    await host.until(async () => {
      const session=await host.manager.getSession(host.assistant.id)
      return !session?.isProcessing && !!session?.messages.some(message => message.hidden && message.content==='内部验收完成。')
    })
    const closedGoal=(await page()).goals?.find(goal => goal.title===farewellGoal)
    assert(closedGoal?.assessment)
    assert(!(await host.manager.getSession(host.assistant.id))?.messages.some(message => message.id.startsWith('commission-delivery:'+closedGoal.id)))
    assert.equal(JSON.parse(readFileSync(join(host.root,'automations.json'),'utf8')).automations.SchedulerTick[0].enabled,false)
    ids.push('verified-native-action-with-a-visible-reply-settles-without-a-second-message')

    // Older builds omitted this exchange from the mainline pointer. A restart
    // must recover it from the original transcript even without those references.
    await host.restart(() => {
      const db = openSqliteDatabase(join(host.root,'context.db'))
      try { db.prepare("UPDATE pointers SET body=json_remove(body,'$.recentMainline') WHERE session_id=?").run(host.assistant.id) }
      finally { db.close() }
      const tasksDb = openSqliteDatabase(path)
      try { tasksDb.exec('ALTER TABLE commission_assessments DROP COLUMN user_reply; PRAGMA user_version=9') }
      finally { tasksDb.close() }
    })
    assert.equal((await page()).goals?.find(goal => goal.id===closedGoal.id)?.assessment,closedGoal.assessment)
    await sendMain(farewellCancel)
    assert(farewellFollowup.some(message => message.role==='user' && JSON.stringify(message.content).includes(farewellRequest)),
      'An immediate follow-up retains the previous direct instruction even when it changed product state')
    assert(farewellFollowup.some(message => message.role==='assistant' && JSON.stringify(message.content).includes(JSON.stringify(farewellDraft).slice(1,-1))),
      'An immediate follow-up sees the actual draft that the user just read')
    const followupContext=JSON.stringify(farewellFollowup)
    assert(followupContext.includes('<recent_product_receipts>') && /enabled\\*":false/.test(followupContext),
      'The follow-up receives the saved disabled state')
    assert(!followupContext.includes('内部验收完成。'))
    ids.push('mixed-native-and-draft-turn-stays-in-recent-dialogue')

    missingCount=true
    semanticReview='intake'
    await sendMain('The count is eleven parcels. Tell me the exact number.')
    await host.until(async () => {
      const session=await host.manager.getSession(host.assistant.id)
      return !session?.isProcessing && !!session?.messages.some(message => message.id.startsWith('commission-delivery:') && message.content==='There are eleven parcels.')
    })
    await host.restart()
    const restoredTranscript = (await host.manager.getSession(host.assistant.id))!.messages
    assert.deepEqual(restoredTranscript.find(message => message.id === acknowledgement.id)?.assistantTaskDispatches,
      acknowledgement.assistantTaskDispatches)
    const restoredInput = (await host.manager.getSession(handoff.sessionId))?.messages.find(message => message.id === handoff.inputMessageId)
    assert.deepEqual(restoredInput?.delegationInput?.dispatchBrief, received?.delegationInput?.dispatchBrief)
    ids.push('dispatch-receipt-and-worker-brief-survive-restart')
    const corrections=restoredTranscript.filter(m => !m.hidden && m.content==='There are eleven parcels.')
    assert.deepEqual(corrections.map(m => m.role),['info'])
    ids.push('a-missing-answer-is-published-once-from-the-saved-assessment')

    await sendMain(closeDiscussion)
    await host.until(async () => (await host.manager.getSession(host.assistant.id))!.messages.some(message =>
      message.hidden && message.content==='复查结束，这句只是结束讨论。'))
    const closure = (await host.manager.getSession(host.assistant.id))!.messages
    const closureIndex = closure.findIndex(message => message.role==='user' && message.content===closeDiscussion)
    assert.deepEqual(closure.slice(closureIndex+1).filter(message => !message.hidden && message.role==='assistant').map(message => message.content),
      ['明白，我会把这条线收尾。'])
    ids.push('a-promise-check-without-new-work-stays-out-of-the-conversation')

    for (const result of [{title:'Cabinet count',verdict:'accepted'}, {title:'Cabinet reservation',verdict:'needs_user'}] as const) {
      textReview = { ...result }
      commands.push(coordinate({action:'intake',goal:result.title,items:[{kind:'work',title:result.title,
        instructions:'cabinet-text-result:'+result.title,acceptance:['The result accounts for the shelves available.']}]}))
      const request = 'Please verify the '+result.title.toLowerCase()+' and report back.'
      await sendMain(request)
      const accepted = result.verdict === 'accepted'
      const notices = async () => {
        const messages=(await host.manager.getSession(host.assistant.id))!.messages
        const start=messages.findIndex(message => message.role==='user' && message.content===request)
        return messages.slice(start+1).filter(message => message.id.startsWith(accepted ? 'commission-delivery:' : 'commission-status:')
          && message.content.includes(accepted ? shelfSummary : decisionReason))
      }
      await host.until(async () => (await notices()).length===1 && !(await host.manager.getSession(host.assistant.id))?.isProcessing)
      textReview = undefined
    }
    ids.push('accepted-text-and-required-user-decisions-each-have-one-notification')

    const inventory=(await page()).items.find(item => item.task.title==='Inventory receipt')!
    commands.push(coordinate({action:'goal'}),{name:'mcp__session__task_query',args:{taskId:inventory.task.id}})
    await sendMain('What is the current status of the inventory receipt?')
    const directory=(await host.manager.getSession(host.assistant.id))!.messages.findLast(m => m.toolName?.endsWith('assistant_coordinate'))
    assert(directory && !directory.isError && directory.toolResult?.includes('Inventory receipt') && directory.toolResult.includes(inventory.task.id))
    const status=(await host.manager.getSession(host.assistant.id))!.messages.findLast(m => m.toolName?.endsWith('task_query'))
    assert(status && !status.isError && status.toolResult?.includes(inventory.task.id) && status.toolResult.includes(inventory.stage))
    const worker=(await host.manager.getSession(inventory.assignments[0]!.sessionId!))!
    const events=host.durableRuntime.queries.events(host.root,{sessionId:worker.id})
    const submitted=events.findLastIndex(event => event.type==='tool_outcome_committed'
      && (event.payload as {toolName?:string}).toolName?.endsWith('artifact_submit'))
    assert(submitted>=0)
    const {recoveredWorkerFiles}=await import('../../packages/server-core/src/resident-assistant/delegation-refresh')
    const recovered=await recoveredWorkerFiles(events.slice(0,submitted+1),worker.messages)
    assert(recovered?.deliverablesOnly && recovered.artifacts.length===1 && recovered.artifacts[0]!.revision)
    assert.equal(await recoveredWorkerFiles(events.slice(0,submitted),worker.messages),undefined)
    ids.push('committed-artifact-submit-can-finish-without-replay-and-missing-receipt-stays-uncertain')
    const failedEdit=events[submitted]!
    const outcome=failedEdit.payload as ToolOutcome
    const dispatch=events.find(event => event.type==='tool_dispatch_committed' && (event.payload as ToolDispatchIntent).operationId===outcome.operationId)!
    assert(dispatch)
    const locked=[dispatch,{...failedEdit,payload:{...outcome,isError:true}}]
    const safe=await recoveredWorkerFiles(locked,worker.messages)
    assert(safe?.deliverablesOnly && safe.files.length===0 && safe.artifacts.length===0)
    assert.equal(await recoveredWorkerFiles([dispatch],worker.messages),undefined)
    ids.push('settled-local-edit-error-can-only-report-and-unsettled-edit-cannot-replay')
    const pinned = delivery.commission?.outputs?.[0]
    assert(pinned)
    const { getArtifact } = await import('../../packages/shared/src/artifacts')
    const pinnedPath = getArtifact({ workspaceRootPath: host.root }, pinned.artifactId, pinned.revision, pinned.sessionId).activePath
    assert(pinnedPath && readFileSync(pinnedPath,'utf8').includes('Seven folders.'))
    const originalEvent=inventory.assignments[0]!.delegationId+':result_ready:'+inventory.verification!.result!.source.messageId
    const retiredEvent=inventory.assignments[0]!.delegationId+':result_ready:earlier-file'
    const inboxPath=join(host.root,'assistant','delegations.db')
    await host.restart(() => {
      const db=openSqliteDatabase(path)
      try { db.prepare('UPDATE commission_followups SET pending=1 WHERE id=?').run(delivery.id) } finally { db.close() }
      const inbox=openSqliteDatabase(inboxPath)
      try {
        const entry=inbox.prepare('SELECT body FROM inbox_events WHERE event_id=?').get(originalEvent) as {body:string}
        const source=JSON.parse(entry.body)
        inbox.prepare("UPDATE inbox_consumption SET phase='pending' WHERE event_id=?").run(originalEvent)
        inbox.prepare('INSERT INTO inbox_events(event_id,body) VALUES(?,?)').run(retiredEvent,
          JSON.stringify({...source,eventId:retiredEvent,result:{...source.result,messageId:'earlier-file'}}))
      } finally { inbox.close() }
    })
    await page()
    await host.until(() => Number(read('SELECT pending FROM commission_followups WHERE id=?',delivery.id)[0]?.pending)===0)
    assert.equal((await host.manager.getSession(host.assistant.id))!.messages.filter(m => m.id===delivery.id).length,1)
    ids.push('signed-review-publishes-openable-revision-without-a-model-link','recovery-republishes-receipt-at-most-once')
    await host.until(() => {
      const inbox=openSqliteDatabase(inboxPath)
      try {
        return (inbox.prepare("SELECT COUNT(*) AS n FROM inbox_consumption WHERE event_id IN (?,?) AND phase='delivered' AND run_id=event_id").get(originalEvent,retiredEvent) as {n:number}).n===2
      } finally { inbox.close() }
    })
    assert.equal((await page()).items.find(t => t.task.id===inventory.task.id)?.verification?.id,inventory.verification!.id)
    ids.push('duplicate-and-superseded-result-consumed-without-a-new-review-or-signature')
    commands.push(coordinate({action:'intake',goalId:inventory.goal.id,goal:'Prepare the inventory handover',items:[
      {kind:'work',title:'Handover copy',deliverableQuote:'prepare a handover copy for the next shift',instructions:'Use the accepted inventory for handover-evidence-probe.',acceptance:['Reference the confirmed count.'],after:[inventory.task.id],synthesis:false}]}))
    await sendMain('Use the signed inventory to prepare a handover copy for the next shift.')
    await host.until(() => dependentStarted)
    const dependent=(await page()).items.find(t => t.task.title==='Handover copy')!
    const recipient=dependent.assignments[0]!.sessionId!
    commands.push(coordinate({action:'intake',goalId:inventory.goal.id,goal:'Update the inventory handover',items:[
      {kind:'change',taskId:dependent.task.id,instructions:'Add a note for the evening shift.'}]}))
    await sendMain('Add a note for the evening shift to the same handover copy.')
    const stagedRevision=async () => (await host.manager.getSession(recipient))?.messages.find(m => m.id.startsWith('worker-control:task-revision:'))
    await host.until(async () => !!await stagedRevision())
    const revised=(await stagedRevision())!
    const payload=JSON.parse(/<task_revision_materials>\s*(.*?)\s*<\/task_revision_materials>/s.exec(revised.content)![1]!)
    const proof=inventory.verification!.result!
    const copy=payload.acceptedPrerequisites[0].outputs.find((o: {pinnedPath:string}) => resolve(o.pinnedPath)===resolve(pinnedPath))
    assert(copy && copy.revision===proof.outputs.find(o => o.artifactId===copy.artifactId)?.revision && copy.content.includes('Seven folders.'))
    assert(revised.delegationInput?.materialDependencies?.sources.some(s => s.sessionId===proof.source.sessionId && s.messageId===proof.source.messageId && /^[a-f0-9]{64}$/.test(s.contentHash)))
    assert.equal((await page()).items.find(t => t.task.id===dependent.task.id)?.definitionVersion,dependent.definitionVersion+1)
    releaseDependent()
    const questionSuperseded = async (sessionId:string) => (await host.manager.getSession(sessionId))!.messages.some(m =>
      m.toolName?.endsWith('ask_user') && m.toolResult?.includes('The Host retired this question'))
    await host.until(() => questionSuperseded(recipient))
    assert(!host.manager.getPendingInputRequests(recipient).some(r => r.type==='ask_user_request'))
    ids.push('in-flight-revision-includes-verified-prerequisite-file-and-source','late-worker-question-yields-to-already-admitted-revision')
    commands.push(coordinate({action:'intake',goal:'Draw a delivery route',items:[
      {kind:'work',title:'Route diagram',instructions:'Draw a diagram for route-question-probe.',acceptance:['Diagram uses the named entrance.']}]}))
    await sendMain('Make an arrival diagram for the loading bay.')
    await host.until(async () => !!(await page()).items.find(t => t.task.title==='Route diagram')?.assignments[0]?.sessionId)
    const route=(await page()).items.find(t => t.task.title==='Route diagram')!
    const routeSession=route.assignments[0]!.sessionId!
    await host.until(() => host.manager.getPendingInputRequests(routeSession).some(r => r.type==='ask_user_request'))
    const workerQuestion=host.manager.getPendingInputRequests(routeSession).find(r=>r.type==='ask_user_request')!
    commands.push(coordinate({action:'intake',goalId:route.goal.id,goal:'Draw a delivery route',items:[
      {kind:'change',taskId:route.task.id,instructions:'The user specified the north entrance.'}]}))
    await sendMain('For the same route diagram use the north entrance.')
    await host.until(() => questionSuperseded(routeSession))
    await host.until(async () => (await page()).items.find(t => t.task.id===route.task.id)?.assignments[0]?.definitionDelivery?.phase==='consumed')
    assert(!host.manager.getPendingInputRequests(routeSession).some(r=>r.type==='ask_user_request'))
    assert.equal(host.manager.respondToAskUser(routeSession,workerQuestion.request.requestId,{answers:[{id:'route',selected:[],custom:'South'}]}),false)
    assert.equal((await page()).items.find(t=>t.task.id===route.task.id)!.assignments.length,1)
    ids.push('earlier-worker-question-yields-to-consumed-definition-without-a-user-answer')
    const value = {labelId:'chairs',pattern:'Seats (\\d+)',valueTemplate:'$1',sample:'Seats 37'}
    const planned = {action:'intake', goal:'Save a label and reply',items:[
      {kind:'native', capability:'labels.autoRules', value, purpose:'Append the rule once'},
      {kind:'reply', purpose:'Report in this conversation'},
    ]} satisfies AssistantCoordinate
    const apply = {name:'mcp__session__assistant_configure',args:{id:'labels.autoRules',value}}
    const invalidNative: AssistantCoordinate = {...planned,items:[{...planned.items[0]!,kind:'native',
      capability:'labels.autoRules',purpose:'Append the rule once',value:{...value,unexpectedField:true}},planned.items[1]!]}
    commands.push(coordinate(invalidNative),coordinate(planned),coordinate(planned),apply,apply)
    await sendMain('追加座位标签的匹配规则并回复，已存在的保留一份。')
    await host.until(() => read("SELECT s.state FROM commission_steps s JOIN commission_inputs i ON i.input_id=s.input_id WHERE s.position=1 AND json_extract(i.plan,'$.goal')='Save a label and reply'")[0]?.state === 'done')
    const steps = read("SELECT s.* FROM commission_steps s JOIN commission_inputs i ON i.input_id=s.input_id WHERE json_extract(i.plan,'$.goal')='Save a label and reply' ORDER BY position")
    assert.deepEqual(steps.map(s => s.state),['done','done'])
    assert.equal(read("SELECT * FROM commission_inputs WHERE json_extract(plan,'$.goal')='Save a label and reply'").length,1)
    const native = steps[0]!
    assert.match(native.evidence,/chairs/)
    const nativeCalls=(await host.manager.getSession(host.assistant.id))!.messages
    assert(nativeCalls.some(m => m.isError && m.toolResult?.includes('Invalid value for labels.autoRules before execution')))
    assert.equal(read("SELECT * FROM commission_inputs WHERE plan LIKE '%unexpectedField%'").length,0)
    ids.push('input-replay','native-receipt-replay','reply-attribution','invalid-native-value-corrected-on-original-input-before-effects')
    const remainingQuote='add the pallet count rule'
    const request='Acknowledge this request and add the pallet count rule.'
    const supplementValue={...value,pattern:'Pallet (\\d+)',sample:'Pallet 17'}
    const missingItem={kind:'native',capability:'labels.autoRules',purpose:'Append the pallet count rule',value:supplementValue} as const
    const supplement={action:'intake',goal:'Warehouse count',items:[missingItem],remainingQuote} satisfies AssistantCoordinate
    commands.push(coordinate({action:'intake',goal:'Warehouse count',items:[{kind:'reply',purpose:'Acknowledge the request'}]}),
      coordinate({...supplement,remainingQuote:'not in the user request'}),coordinate(supplement),coordinate(supplement),
      {name:'mcp__session__assistant_configure',args:{id:'labels.autoRules',value:supplementValue}})
    await sendMain(request)
    const supplementRows=() => read("SELECT s.* FROM commission_steps s JOIN commission_inputs i ON i.input_id=s.input_id WHERE json_extract(i.plan,'$.goal')='Warehouse count' ORDER BY position")
    await host.until(() => supplementRows().length===2 && supplementRows()[1]!.state==='done')
    const original=supplementRows()
    assert.deepEqual(original.map(row=>row.position),[0,1])
    assert.equal(original[0]!.goal_id,original[1]!.goal_id)
    const supplementLog=JSON.parse(read("SELECT plan FROM commission_inputs WHERE input_id=?",original[0]!.input_id!)[0]!.plan!)
    assert.deepEqual(supplementLog.supplements,[{quote:remainingQuote,position:1,count:1}])
    assert.equal((JSON.parse(readFileSync(join(labels,'config.json'),'utf8')).labels[0].autoRules as {pattern:string}[]).filter(rule=>rule.pattern===supplementValue.pattern).length,1)
    ids.push('partial-intake-appends-only-a-grounded-missing-clause-and-replay-preserves-original-effects')
    const intent = {text:'回我同一个登记号。',clientInputId:crypto.randomUUID()}
    expectedDirect=intent.text
    const origin = {kind:'direct_user',channel:'host'} as const
    commands.push(coordinate({action:'intake',goal:'One client input',items:[{kind:'reply',purpose:'Return one acknowledgement.'}]}))
    const concurrent = [host.manager.submitInput(host.assistant.id,intent,origin),host.manager.submitInput(host.assistant.id,intent,origin)]
    await Promise.all(concurrent.map(turn => turn.finished))
    assert.equal((await host.manager.getSession(host.assistant.id))?.messages.filter(m => m.role==='user' && m.content===intent.text).length,1)
    assert.equal(read("SELECT * FROM commission_inputs WHERE json_extract(plan,'$.goal')='One client input'").length,1)
    ids.push('concurrent-client-delivery-admitted-once')

    const independent = {action:'intake',goal:'Prepare a note and a venue-dependent sheet',items:[
      {kind:'work',title:'Independent',instructions:'Write a short note now.',acceptance:['Note supplied.'],after:[]},
      {...waiting,acceptance:[...waiting.acceptance],after:[]},
      {kind:'clarify',purpose:'Where shall the sheet send attendees?',forWork:['Waiting']},
    ]} satisfies AssistantCoordinate
    commands.push(coordinate(independent))
    await sendMain('请立即做独立备忘，另一张表等场地决定后再做。')
    const entries = (await page()).items
    assert(entries.find(t => t.task.title === 'Independent')?.assignments.length)
    assert.equal(entries.find(t => t.task.title === 'Waiting')?.assignments.length,0)
    const held = read("SELECT * FROM commission_steps WHERE state='awaiting_answer' AND task_id=?",entries.find(t => t.task.title === 'Waiting')!.task.id)[0]!
    assert(held)
    ids.push('partial-clarification')
    const lighting='Show me the lighting preview in this chat. Only show it to me.'
    commands.push(coordinate({action:'intake',goal:'Private lighting preview',items:[
      {kind:'work',title:'Lighting sign-off',instructions:'Prepare lighting preview.',acceptance:['Preview readable.'],personalReview:true,personalReviewQuote:'Only show it to me.'}]}),
      coordinate({action:'intake',goal:'Private lighting preview',items:[{kind:'reply',purpose:'Give the requested private preview.'}]}))
    await sendMain(lighting)
    const lightingPlan=JSON.parse(read("SELECT plan FROM commission_inputs WHERE json_extract(plan,'$.goal')='Private lighting preview'")[0]!.plan!)
    assert.deepEqual(lightingPlan.items.map((item:{kind:string}) => item.kind),['reply'])
    assert((await host.manager.getSession(host.assistant.id))!.messages.some(m => m.isError && m.toolResult?.includes('personal review gate needs the exact')))
    assert(!(await page()).items.some(item => item.task.title==='Lighting sign-off'))
    ids.push('a-private-audience-does-not-create-a-personal-signoff-task')
    const fallback='Use the two supplied readings, mark missing data and tell me whether the comparisons can run together.'
    commands.push({name:'mcp__session__ask_user',args:{requestedByUser:fallback,questions:[{id:'scope',question:'Should I use just the supplied readings?'}]}},
      coordinate({action:'intake',goal:'Compare readings',items:[{kind:'work',title:'Meter comparison',instructions:fallback,acceptance:['Uses the supplied facts.']}]}))
    await sendMain(fallback)
    const fallbackMessages=(await host.manager.getSession(host.assistant.id))!.messages
    const fallbackCalls=fallbackMessages.slice(fallbackMessages.findLastIndex(m => m.role==='user' && m.content===fallback))
    assert(fallbackCalls.some(m => m.toolName?.endsWith('ask_user') && m.isError && m.toolResult?.includes('quoted words must direct you to ask')))
    assert(!(await host.manager.getPendingInputRequests(host.assistant.id)).some(request => request.type==='ask_user_request'))
    assert((await page()).items.some(t => t.task.title==='Meter comparison' && t.assignments.length))
    ids.push('quoted-source-and-missing-data-policy-cannot-authorize-an-unsolicited-dialog')
    commands.push({name:'mcp__session__ask_user',args:{questions:[{id:'destination',question:'Where should the envelopes go?'}]}},
      coordinate({action:'intake',goal:'Address the envelopes',items:[{kind:'clarify',purpose:'The delivery address just received.',forWork:['Envelope labels']},
        {kind:'work',title:'Envelope labels',instructions:'Use the confirmed destination.',acceptance:['Confirmed destination appears.'],answers:[1]}]}),
      coordinate({action:'intake',goal:'Address the envelopes',items:[{kind:'work',title:'Envelope labels',instructions:'Use the confirmed destination.',acceptance:['Confirmed destination appears.'],answers:[1]}]}))
    const answering=sendMain('先用提问框问我信封交到哪里，然后替我准备标签。')
    await host.until(() => host.manager.getPendingInputRequests(host.assistant.id).some(req => req.type==='ask_user_request'))
    const question=host.manager.getPendingInputRequests(host.assistant.id).find(req => req.type==='ask_user_request')!
    assert(host.manager.respondToAskUser(host.assistant.id,question.request.requestId,{answers:[{id:'destination',selected:[],custom:'Map Room'}]}))
    await answering
    const addressed=(await page()).items.find(entry => entry.task.title==='Envelope labels')
    assert(addressed && addressed.activeRequirements.some(req => req.statement.includes('Map Room')))
    assert.equal(read('SELECT body FROM commission_answers WHERE request_id=?',question.request.requestId).length,1)
    assert((await host.manager.getSession(host.assistant.id))!.messages.some(m => m.isError && m.toolResult?.includes('original dialog is already answered')))
    assert.equal(read("SELECT * FROM commission_steps WHERE task_id=? AND state='awaiting_answer'",addressed.task.id).length,0)
    ids.push('first-dialog-registers-the-real-decision-and-its-answer-before-work','completed-dialog-cannot-reopen-by-rephrasing-it','future-answer-only-attaches-after-the-user-responds')
    const customsForm={kind:'work' as const,title:'Customs form',instructions:'Prepare the form with the confirmed carrier.',acceptance:['The carrier is named.']}
    commands.push(coordinate({action:'intake',goal:'Prepare a customs form',items:[customsForm]}),
      coordinate({action:'intake',goal:'Prepare a customs form',items:[customsForm,
      {kind:'clarify',purpose:'Which carrier?',forWork:[customsForm.title]}]}),
      {name:'mcp__session__ask_user',args:{questions:[{id:'carrier',question:'Which carrier should the customs form name?'}]}})
    const pendingForm = sendMain('Prepare a customs form. Ask me for its carrier first.')
    await host.until(() => host.manager.getPendingInputRequests(host.assistant.id).some(req => req.type==='ask_user_request'))
    const formQuestion=host.manager.getPendingInputRequests(host.assistant.id).find(req => req.type==='ask_user_request')!
    assert((await host.manager.getSession(host.assistant.id))!.messages.some(message => message.isError && message.toolResult?.includes('explicitly requires a decision before work')))
    const heldForm=(await page()).items.find(task => task.task.title===customsForm.title)!
    assert.equal(heldForm.assignments.length,0)
    ids.push('explicit-first-decision-cannot-race-a-worker-dispatch')
    const formInput=read("SELECT input_id FROM commission_inputs WHERE json_extract(plan,'$.goal')='Prepare a customs form'")[0]!.input_id!
    commands.push(coordinate({action:'resolve',inputId:formInput,source:'current',quote:'Rail freight'}),
      coordinate({action:'intake',goal:'Prepare a customs form',items:[{...customsForm,title:'Customs form for rail freight',answers:[1]}]}))
    assert(host.manager.respondToAskUser(host.assistant.id,formQuestion.request.requestId,{answers:[{id:'carrier',selected:[],custom:'Rail freight'}]}))
    await pendingForm
    await host.until(async () => (await page()).items.some(t => t.task.title===customsForm.title && t.assignments.length===1))
    const forms=(await page()).items.filter(t => t.goal.title==='Prepare a customs form')
    assert.equal(forms.length,1)
    assert.equal(forms[0]!.activeRequirements.filter(req => req.statement.includes('Rail freight')).length,1)
    const formTools=(await host.manager.getSession(host.assistant.id))!.messages.filter(m => m.toolName?.endsWith('assistant_coordinate'))
    assert(formTools.some(m => !m.isError && (m.toolInput as {command?:{inputId?:string}})?.command?.inputId===formInput))
    assert(formTools.some(m => m.isError && m.toolResult?.includes('already applied the answer')))
    ids.push('dialog-receipt-replay-resumes-one-existing-task-despite-a-new-title')
    const allHeld = coordinate({action:'intake',goal:'Inventory',items:[
      {kind:'work',title:'List',instructions:'List the supplied counts.',acceptance:['Known counts listed.'],after:[]},
      {kind:'work',title:'Amounts',instructions:'Calculate totals from supplied counts.',acceptance:['Totals listed.'],after:['List'],synthesis:false},
      {kind:'clarify',purpose:'Do we need another inventory file?',forWork:['List','Amounts']}]})
    commands.push(allHeld)
    await sendMain('库存只按已给数字做清单，缺的标明。')
    assert.equal(read("SELECT * FROM commission_inputs WHERE json_extract(plan,'$.goal')='Inventory'").length,0)
    const pendingInput=read("SELECT input_id FROM commission_inputs WHERE json_extract(plan,'$.goal')='Default intake receipt'")[0]!.input_id!
    commands.push(coordinate({action:'resolve',inputId:pendingInput,source:'current',quote:'东区办公室'}))
    await sendMain('之前工作单的地点就定东区办公室，继续。')
    const released=(await page()).items.find(t => t.task.id===rolloverTask.task.id)!
    assert(released.activeRequirements.some(r => r.statement==='东区办公室') && released.assignments.length)
    ids.push('all-work-hold-needs-a-business-reason','later-chat-answer-releases-only-its-own-work')
    const unchanged = entries.find(t => t.task.title==='Independent')!
    commands.push(coordinate({action:'intake',goal:'Continue original work',goalId:unchanged.goal.id,items:[
      {kind:'change',taskId:unchanged.task.id,instructions:'Replace the original scope.'},
      {...waiting,acceptance:[...waiting.acceptance]},
    ]}))
    await sendMain('保持独立备忘不变，补充另一张工作单。')
    const preserved = (await page()).items.find(t => t.task.id===unchanged.task.id)!
    assert.equal(preserved.definitionVersion,unchanged.definitionVersion)
    assert.equal((await page()).items.filter(t => t.task.title===waiting.title).length,1)
    ids.push('overlapping-deliverable-rolls-back-whole-amendment')
    commands.push(coordinate({action:'intake',goal:'Known references in a reply',
      items:[{kind:'reply',purpose:'Return the reference supplied by the user.',evidenceTerms:['QZ-215']}]}))
    await sendMain('回复里请附上编号 QZ-215。')
    await host.until(async () => {
      const missing = (await page()).goals?.find(g => g.title==='Known references in a reply')
      return !!missing && !missing.ready && missing.outstanding.some(s => s.kind === 'reply' && s.state === 'recorded')
    })
    ids.push('empty-acknowledgement-does-not-deliver-known-facts')

    await host.restart(() => {
      // Simulate a process exit after a native effect, before its receipt commit.
      const db = openSqliteDatabase(path)
      try { db.prepare("UPDATE commission_steps SET state='running',evidence=NULL WHERE input_id=? AND position=0").run(native.input_id!) }
      finally { db.close() }
    })
    await page()
    assert.equal(read('SELECT state FROM commission_steps WHERE input_id=? AND position=0',native.input_id!)[0]?.state,'unknown')
    assert.equal(read('SELECT state FROM commission_steps WHERE task_id=?',held.task_id!)[0]?.state,'awaiting_answer')
    const blocked = (await page()).goals?.find(g => g.id === native.goal_id)
    assert(blocked && !blocked.ready && blocked.outstanding.some(s => s.state === 'unknown'))
    ids.push('lost-native-receipt','restart-preserves-decision')
    commands.push(coordinate(planned),apply)
    await sendMain('检查并执行座位规则这项要求。')
    assert.equal(Number(read("SELECT COUNT(*) AS n FROM commission_steps WHERE state='unknown'")[0]?.n),1)
    const beforeReadback = readFileSync(join(labels,'config.json'),'utf8')
    const reconcile = coordinate({action:'reconcile',inputId:native.input_id!,position:0})
    const {createProject} = await import('@phaneris/shared/projects')
    const other = createProject(host.root,{name:'另一项目'})
    await host.manager.setSessionProjectId(host.assistant.id,other.id)
    commands.push(reconcile)
    await sendMain('核对另一项目先前的座位规则。')
    assert.equal(read('SELECT state FROM commission_steps WHERE input_id=? AND position=0',native.input_id!)[0]?.state,'unknown')
    await host.manager.setSessionProjectId(host.assistant.id,null)
    commands.push(reconcile)
    await sendMain('回到原项目，核对已经保存的座位规则。')
    await host.until(() => read('SELECT state FROM commission_steps WHERE input_id=? AND position=0',native.input_id!)[0]?.state==='done')
    assert.equal(readFileSync(join(labels,'config.json'),'utf8'),beforeReadback)
    ids.push('duplicate-uncertain-action-held','cross-project-reconciliation-denied','owner-readback-without-reexecution')
    // The isolated receiver accepts each POST but deliberately loses the acknowledgement.
    // Two new direct inputs naming the same slot must reach its owner even with an unsettled prior receipt.
    const posts: string[]=[]
    const receiver=Bun.serve({hostname:'127.0.0.1',port:0,fetch(request) {
      posts.push(request.method)
      return new Response('acknowledgement lost',{status:503})
    }})
    try {
      const now=new Date()
      setSystemTime(now)
      const due=new Date(Math.floor(now.getTime()/60000)*60000).toISOString()
      const id='1a4f0c'
      const rule={id,name:'Isolated archive feed',cron:now.getUTCMinutes()+' '+now.getUTCHours()+' * * *',timezone:'UTC',
        actions:[{type:'webhook',method:'POST',url:receiver.url.href,retryPolicy:'never'}]}
      writeFileSync(join(host.root,'automations.json'),JSON.stringify({automations:{SchedulerTick:[rule]}}))
      const applyRun=async (text:string,value:{id:string;scheduledAt?:string;separateRequest?:string}) => {
        commands.push(coordinate({action:'intake',goal:text,items:[{kind:'native',capability:'automations.run',value,purpose:text}]}),
          {name:'mcp__session__assistant_configure',args:{id:'automations.run',value}})
        await sendMain(text)
        const ownReceipt=async () => {
          const messages=(await host.manager.getSession(host.assistant.id))!.messages
          const input=messages.findLast(m => m.role==='user' && m.content===text)
          const turns=new Set(messages.filter(m => input && m.role==='assistant' && m.durableOperationId?.startsWith('run_'+input.id+'_'))
            .map(m => m.turnId?.split('__m')[0]).filter(Boolean))
          return messages.findLast(m => turns.has(m.turnId) && m.toolName?.endsWith('assistant_configure') && m.toolInput?.id==='automations.run' && typeof m.toolResult==='string' && m.toolResult.length>0)
        }
        await host.until(async () => !!await ownReceipt())
        return (await ownReceipt())!
      }
      const first=await applyRun('Make up this scheduled archive edition.',{id,scheduledAt:due})
      assert(!first.isError && first.toolResult?.includes('review_required'),first.toolResult)
      const again=await applyRun('Check and finish the very same scheduled edition.',{id,scheduledAt:due})
      assert(!again.isError && again.toolResult?.includes('review_required'),again.toolResult)
      assert.equal(posts.length,1)
      const vague=await applyRun('Handle the earlier archive run.',{id})
      assert(vague.isError && vague.toolResult?.includes('unsettled receipt'))
      const invented=await applyRun('Check that archive request.',{id,separateRequest:'Send an extra copy'})
      assert(invented.isError && invented.toolResult?.includes('absent'))
      const separate='Send an additional independent copy of the archive.'
      const extra=await applyRun(separate,{id,separateRequest:separate})
      assert(!extra.isError && extra.toolResult?.includes('review_required'),extra.toolResult)
      assert.equal(posts.length,2)
      ids.push('same-uncertain-occurrence-reaches-owner-with-no-second-post','additional-effect-needs-current-separate-authority')
    } finally { receiver.stop(true); setSystemTime() }
    const workerGoal = '给新同事准备一份带教提纲。'
    await sendMain(workerGoal)
    const paused = await host.dispatch('training-user-continue',{title:'带教提纲',goalQuote:workerGoal,startPaused:true})
    assert(paused.sessionId && paused.state==='paused')
    await host.manager.submitInput(paused.sessionId,{text:'继续',clientInputId:crypto.randomUUID()},origin).finished
    await host.until(async () => (await host.work(paused.id)).state==='result_ready')
    const beforeFollowup = await host.work(paused.id)
    const continuation = (await host.manager.getSession(paused.sessionId))?.messages.find(m => m.role==='user' && m.content==='继续')
    assert(continuation?.inputSource?.kind==='runtime_continuation' && continuation.inputSource.inputMessageIds.includes(paused.inputMessageId!))
    await host.manager.submitInput(paused.sessionId,{text:'另问一件事，八边形有几条边？',clientInputId:crypto.randomUUID()},origin).finished
    const afterFollowup = await host.work(paused.id)
    assert.deepEqual(afterFollowup.result,beforeFollowup.result)
    assert.equal(afterFollowup.taskBinding?.assignmentId,paused.taskBinding?.assignmentId)
    const ordinary = (await host.manager.getSession(paused.sessionId))?.messages.findLast(m => m.role==='user')
    assert.equal(ordinary?.inputSource?.kind,'direct_user')
    ids.push('bare-resume-keeps-worker-owner','unrelated-followup-cannot-replace-task-result')

    // An idle Pi driver releases its mode cache. Reusing its Session must consult
    // the current host configuration at planning, admission and execution.
    const {cleanupModeState,getPermissionModeDiagnostics}=await import('@phaneris/shared/agent')
    const target=await host.manager.createSession(host.workspace.id,{name:'Reuse a printing Session',llmConnection:'fixture',model:'fixture',thinkingLevel:'off',permissionMode:'allow-all',workingDirectory:'none'})
    cleanupModeState(target.id)
    assert.equal(getPermissionModeDiagnostics(target.id).permissionMode,'ask')
    const reuse={targetSessionId:target.id,goalQuote:workerGoal,config:{}}
    const reopened=await host.dispatch('reopen-idle-worker',reuse)
    assert.equal(reopened.effectiveConfig?.permissionMode,'allow-all')
    await host.until(async () => (await host.work(reopened.id)).state==='result_ready')
    host.manager.setSessionPermissionMode(target.id,'safe')
    cleanupModeState(target.id)
    await assert.rejects(host.dispatch('reject-wider-worker',{...reuse,config:{permissionMode:'allow-all'}}),/Worker configuration changed: permissionMode/)
    const restricted=await host.dispatch('reopen-restricted-worker',reuse)
    assert.equal(restricted.effectiveConfig?.permissionMode,'safe')
    await host.until(async () => (await host.work(restricted.id)).state==='result_ready')
    ids.push('disposed-worker-mode-restored-from-host-on-reuse','real-worker-mode-tightening-survives-driver-disposal')

    reviewBudgetProbe = true
    commands.push(coordinate({action:'intake',goal:'Return the shelf record',items:[{kind:'work',title:'Shelf record',
      instructions:'Write review-budget-marker on shelf fourteen.',acceptance:['Shelf number is present.']}]}))
    await sendMain('Record shelf fourteen and return the verified file.')
    let firstReviewRun = ''
    await host.until(async () => {
      const shelf=(await page()).items.find(t => t.task.title==='Shelf record')
      const delegation=shelf?.assignments[0]?.delegationId
      if (!delegation) return false
      const events=host.durableRuntime.queries.events(host.root,{sessionId:host.assistant.id})
      firstReviewRun=events.find(event => event.type==='model_dispatch_committed' && event.operationId.startsWith('run_resident-event:'+delegation+':result_ready:'))?.operationId ?? ''
      return !!firstReviewRun && events.some(event => event.operationId===firstReviewRun && event.type==='operation_terminal')
    })
    const privateEvents=host.durableRuntime.queries.events(host.root,{operationId:firstReviewRun})
    assert.equal(privateEvents.filter(event => event.type==='tool_outcome_committed' && (event.payload as ToolOutcome).isError).length,3)
    assert.equal(privateEvents.filter(event => event.type==='model_dispatch_committed').length,3,'Context refresh must not erase three rejected host receipts')
    assert.equal((await page()).items.find(t => t.task.title==='Shelf record')?.verification,undefined)
    ids.push('private-review-stops-before-fourth-provider-dispatch-across-canonical-context-refresh')
    reviewBudgetProbe = false

    await sendMain('Prepare a note with the title coverage-sample.')
    await host.until(() => read("SELECT * FROM commission_inputs WHERE json_extract(plan,'$.goal')='Requested note'").length===1)
    const gapHistory = (await host.manager.getSession(host.assistant.id))!.messages
    const direct = gapHistory.find(m => m.role==='user' && m.content==='Prepare a note with the title coverage-sample.')
    assert(direct && gapHistory.filter(m => m.id==='commission-check:'+direct.id).length===1)
    assert.equal(read("SELECT input_id FROM commission_inputs WHERE json_extract(plan,'$.goal')='Requested note'")[0]?.input_id,direct.id)
    ids.push('unrecorded-promise-reenters-original-user-authority-once')
    // A project condition survives restart, reads actual published revisions, and delivers once to its original chat.
    const {RPC_CHANNELS} = await import('@phaneris/shared/protocol')
    const watched = createProject(host.root,{name:'Material follow-up fixture'})
    const watchedSession = await host.manager.createSession(host.workspace.id,{projectId:watched.id})
    const unrelatedSession = await host.manager.createSession(host.workspace.id,{projectId:other.id})
    await host.manager.setSessionProjectId(host.assistant.id,watched.id)
    const register = async (id:string,name:string) => {
      const folder = join(host.root,'sessions',id)
      const sourcePath = join(folder,name)
      writeFileSync(sourcePath,name+' original material')
      return host.client.invoke(RPC_CHANNELS.artifacts.REGISTER_CURRENT,host.workspace.id,{sessionId:id,sourcePath,kind:'text'})
    }
    const draft=await host.client.invoke(RPC_CHANNELS.artifacts.CREATE,host.workspace.id,{sessionId:watchedSession.id,kind:'document',
      sourcePath:join(host.root,'sessions',watchedSession.id,'soil.md'),initialText:'Original sample note.'})
    const watchText = 'Only tell me when two new project files are available.'
    const watchPlan = (text:string,count:number) => coordinate({action:'intake',goal:'Wait for project material',items:[{kind:'watch',purpose:text,authorizationQuote:text,materials:[{kind:'project_artifacts',count}]}]})
    commands.push(watchPlan(watchText,2))
    await sendMain(watchText)
    const admittedWatch = read("SELECT input_id FROM commission_watches WHERE state='active'")[0]
    assert(admittedWatch,'The normal assistant tool records the watch')
    const notification = 'commission-watch:'+admittedWatch.input_id+':0'
    const notices = async () => (await host.manager.getSession(host.assistant.id))!.messages.filter(m => m.id === notification)
    await host.client.invoke(RPC_CHANNELS.artifacts.SUBMIT,host.workspace.id,draft.artifact.id,draft.artifact.draftRevision ?? undefined,draft.artifact.lease?.id)
    await register(unrelatedSession.id,'unrelated.md')
    await host.restart()
    assert.equal((await notices()).length,0)
    await host.manager.setSessionProjectId(host.assistant.id,other.id)
    await register(watchedSession.id,'light.md')
    await host.until(async () => (await notices()).length === 1)
    const note = (await notices())[0]!
    assert.equal(note.projectScope?.projectId,watched.id)
    assert(note.content.includes('soil.md') && note.content.includes('light.md') && !note.content.includes('unrelated.md'))
    await register(watchedSession.id,'light.md')
    await host.restart()
    assert.equal((await notices()).length,1)
    ids.push('material-watch-restart-project-and-current-revisions','material-watch-one-original-conversation-receipt')
    await host.manager.setSessionProjectId(host.assistant.id,watched.id)
    const stopText = 'Watch for one new project material until I stop it.'
    commands.push(watchPlan(stopText,1))
    await sendMain(stopText)
    const cancel = read("SELECT input_id FROM commission_watches WHERE state='active'")[0]!
    commands.push(coordinate({action:'cancel_watch',inputId:cancel.input_id!,position:0}))
    await sendMain('Stop watching for that file now.')
    await register(watchedSession.id,'later.md')
    assert.equal(read('SELECT state FROM commission_watches WHERE input_id=?',cancel.input_id!)[0]?.state,'revoked')
    assert(!(await host.manager.getSession(host.assistant.id))!.messages.some(m => m.id==='commission-watch:'+cancel.input_id+':0'))
    ids.push('material-watch-revocation-before-publication','material-created-earlier-becomes-eligible-on-publication')
    const expires='Watch this project for a new document for the next hour.'
    commands.push(coordinate({action:'intake',goal:expires,items:[{kind:'watch',purpose:expires,authorizationQuote:expires,
      materials:[{kind:'project_artifacts',count:1}],expiresAt:Date.now()+3_600_000}]}))
    await sendMain(expires)
    const expiring=read("SELECT input_id FROM commission_watches WHERE state='active'")[0]!.input_id!
    await host.manager.setSessionProjectId(host.assistant.id,null)
    const dayOfAdmission = new Date()
    await host.restart(() => setSystemTime(new Date(dayOfAdmission.getTime() + 86_400_000)))
    await page()
    assert.notEqual(new Date().toISOString().slice(0,10),dayOfAdmission.toISOString().slice(0,10))
    await host.until(() => read('SELECT state FROM commission_watches WHERE input_id=?',expiring)[0]?.state==='expired')
    assert(!(await host.manager.getSession(host.assistant.id))!.messages.some(m => m.id==='commission-watch:'+expiring+':0'))
    ids.push('expired-watch-stays-silent-after-host-wakes')
    assert.equal(read('SELECT state FROM commission_steps WHERE task_id=?',held.task_id!)[0]?.state,'awaiting_answer')
    assert.deepEqual((await host.work(paused.id)).result,beforeFollowup.result)
    ids.push('next-calendar-day-retains-original-authority')

    run.json('verified.json', { cases:ids, retainedTask:held.task_id, unknownAction:native.input_id, goals:(await page()).goals })
    run.complete(ids,['Unscripted language quality is measured in the native desktop workflow.'])
  } finally { releaseReview(); releaseDependent(); setSystemTime(); await host.close() }
})
