import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { setSystemTime } from 'bun:test'
import type { AssistantCoordinate } from '@phaneris/session-tools-core/task-delegation-contracts'
import { createResidentTaskHost, taskModelResponse } from './fixtures/resident-task-host'
import { verificationWorkflow } from './verification-artifacts'

// A controlled provider selects public tools. All admissions, permissions, effects
// and readbacks belong to the actual SessionManager, Pi subprocess and workspace.
await verificationWorkflow('assistant-commission-recovery', async run => {
  const commands: Array<{ name: string; args: unknown }> = []
  const coordinate = (command: AssistantCoordinate) => ({ name:'mcp__session__assistant_coordinate', args:{command} })
  let promisedInput = false, repaired = false, rollbackAfterFirst = false
  let expectedDirect = ''
  let semanticReview: 'off' | 'intake' | 'answer' | 'read' | 'assess' | 'finish' = 'off'
  let fileReview: 'off' | 'intake' | 'acknowledge' | 'inspect' | 'review' | 'finish' = 'off'
  let declaredFile = false
  let postReportRequests = 0
  let stagedDocument: 'create' | 'load' | 'submit' | 'reported' = 'create'
  let stagedArtifactId: string | undefined
  let releaseDependent!: () => void
  const inFlight = new Promise<void>(resolve => { releaseDependent=resolve })
  let dependentStarted = false
  let releaseReview!: () => void
  const heldReview = new Promise<void>(resolve => { releaseReview=resolve })
  let reviewingWhileUserSpeaks=false
  const foregroundQuestion='How many vowels are in the word mint?'
  const host = await createResidentTaskHost(run.directory, body => {
    const transcript = JSON.stringify(body.messages)
    if (!transcript.includes('resident_assistant_role')) {
      if (transcript.includes('handover-evidence-probe') && !dependentStarted) {
        dependentStarted=true
        return inFlight.then(() => taskModelResponse(body,'Acknowledged.'))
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
    if (direct.endsWith(foregroundQuestion)) return taskModelResponse(body,'Mint has one vowel.')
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
      return taskModelResponse(body,'',coordinate({action:'intake',goal:'Count acknowledgement',items:[
        {kind:'reply',purpose:'Give the confirmed number of parcels.',evidenceTerms:['eleven parcels']}]}))
    }
    if (semanticReview==='answer') { semanticReview='read'; return taskModelResponse(body,'There are 11 parcels.') }
    if ((semanticReview==='read' || semanticReview==='assess') && transcript.includes('This review grants no new effects.')) {
      const advertised = (body.tools ?? []).map(tool => tool.function.name)
      assert.deepEqual(advertised, ['mcp__session__assistant_coordinate'], 'The review request must advertise only its authorized decision')
      const goalId=read("SELECT goal_id FROM commission_steps WHERE input_id=(SELECT input_id FROM commission_inputs WHERE json_extract(plan,'$.goal')='Count acknowledgement')")[0]!.goal_id!
      if (semanticReview==='read') { semanticReview='assess'; return taskModelResponse(body,'',coordinate({action:'goal',goalId})) }
      assert(transcript.includes('There are 11 parcels.') && transcript.includes('repliesToAssess'))
      semanticReview='finish'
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
    if (rollbackAfterFirst && commands.length===2) {
      rollbackAfterFirst=false
      process.env.PHANERIS_ASSISTANT_COORDINATION='legacy'
    }
    return taskModelResponse(body, 'Acknowledged.', commands.shift())
  }, {defaultCoordination:true})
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
    const {residentCoordinationMode} = await import('../../packages/shared/src/agent/resident-role')
    assert.equal(residentCoordinationMode(),'legacy')
    commands.push(coordinate({action:'intake',goal:'Default gate',items:[{kind:'work',title:'Default gate',instructions:'Write a note.',acceptance:['Note supplied.']}]}))
    await sendMain('通过候选入口建立一个独立备忘。')
    const unconfigured=(await host.manager.getSession(host.assistant.id))!.messages.findLast(m => m.toolName?.endsWith('assistant_coordinate'))
    assert(unconfigured?.isError && (await page()).total===0 && read('SELECT * FROM commission_inputs').length===0)
    ids.push('unconfigured-stays-on-compatible-entry')
    process.env.PHANERIS_ASSISTANT_COORDINATION='active'
    const bad = {action:'intake', goal:'Atomicity', items:[
      {kind:'work', title:'First', instructions:'Make first item.', acceptance:['Item exists.']},
      {kind:'keep',taskId:'absent-task'},
    ]} satisfies AssistantCoordinate
    commands.push(coordinate(bad))
    await sendMain('请建第一项，并保留指定的任务。')
    assert.equal((await page()).total,0)
    assert.equal(read('SELECT * FROM commission_inputs').length,0)
    ids.push('atomic-rollback')
    process.env.PHANERIS_ASSISTANT_COORDINATION='shadow'
    commands.push(coordinate({action:'intake',goal:'Shadow comparison',items:[{kind:'work',title:'Sample',instructions:'Write a note.',acceptance:['A note exists.']}]}))
    await sendMain('先观察这次独立备忘委托的解释。')
    const shadow = (await host.manager.getSession(host.assistant.id))?.messages.findLast(m => m.toolName?.endsWith('assistant_coordinate'))
    assert(shadow && !shadow.isError && shadow.toolResult?.includes('applied'))
    assert.equal(read('SELECT * FROM commission_inputs').length,0)
    assert.equal((await page()).total,0)
    ids.push('shadow-no-domain-writes')
    process.env.PHANERIS_ASSISTANT_COORDINATION='active'
    const rollover = coordinate({action:'intake',goal:'Default intake receipt',items:[
      {kind:'work',title:'Rollover form',instructions:'Complete the form after the venue is known.',acceptance:['Venue supplied.']},
      {kind:'clarify',purpose:'Which venue?',forWork:['Rollover form'],blockAllBecause:'The user explicitly asked the entire form to wait for their venue.'}]})
    rollbackAfterFirst=true
    commands.push(rollover,rollover,{name:'mcp__session__task_create',args:{requestId:'older-writer',goalTitle:'Duplicate',title:'Duplicate'}})
    await sendMain('登记工作单，等我补场地。')
    const history = (await host.manager.getSession(host.assistant.id))!.messages
    const cutoff = history.findLastIndex(m => m.role==='user' && m.content==='登记工作单，等我补场地。')
    const calls = history.slice(cutoff).filter(m => m.role==='tool')
    assert.equal(calls.filter(m => m.toolName?.endsWith('assistant_coordinate') && !m.isError).length,2)
    assert(calls.some(m => m.toolName?.endsWith('task_create') && m.isError))
    assert.equal(read("SELECT * FROM commission_inputs WHERE json_extract(plan,'$.goal')='Default intake receipt'").length,1)
    const rolloverTask=(await page()).items.find(t => t.task.title==='Rollover form')!
    await host.restart()
    commands.push(rollover,{name:'mcp__session__task_amend',args:{requestId:'old-amend',taskId:rolloverTask.task.id,acceptance:['Overwrite pending form.']}},
      {name:'mcp__session__task_create',args:{requestId:'legacy-new-task',goalTitle:'Legacy task',title:'Legacy task'}})
    await sendMain('另建一个工作项，已有工作单的约定保持。')
    const legacyHistory=(await host.manager.getSession(host.assistant.id))!.messages
    const legacyCalls=legacyHistory.slice(legacyHistory.findLastIndex(m => m.role==='user' && m.content==='另建一个工作项，已有工作单的约定保持。'))
    assert(legacyCalls.some(m => m.toolName?.endsWith('assistant_coordinate') && m.isError))
    assert(legacyCalls.some(m => m.toolName?.endsWith('task_amend') && m.isError && m.toolResult?.includes('coordinated Task')))
    assert(legacyCalls.some(m => m.toolName?.endsWith('task_create') && !m.isError))
    assert.equal((await page()).items.find(t => t.task.id===rolloverTask.task.id)?.definitionVersion,rolloverTask.definitionVersion)
    assert.equal((await page()).items.filter(t => t.task.title==='Duplicate').length,0)
    ids.push('active-intake-replay-after-rollback','rollback-rejects-second-writer-and-new-intake')
    process.env.PHANERIS_ASSISTANT_COORDINATION='active'
    await host.restart()
    semanticReview='intake'
    await sendMain('We counted eleven parcels. Tell me how many there are.')
    await host.until(async () => {
      const session=await host.manager.getSession(host.assistant.id)
      return !!(await page()).goals?.find(g => g.title==='Count acknowledgement')?.assessment
        && !session?.isProcessing && !!session?.messages.some(m => m.role==='assistant' && m.content==='Count review completed.')
    })
    assert.equal(read("SELECT pending FROM commission_followups WHERE goal_id IS NOT NULL").length,1)
    ids.push('direct-reply-semantic-review-wakes-without-any-worker')
    await host.manager.setAssistantExecutionMode(host.workspace.id,'allow-all')
    fileReview='intake'
    await host.manager.submitInput(host.assistant.id,{text:'Write a file listing our seven folders, check it and send it here.'},{kind:'direct_user',channel:'host'}).finished
    await host.until(() => reviewingWhileUserSpeaks)
    const foreground=host.manager.submitInput(host.assistant.id,{text:foregroundQuestion,clientInputId:crypto.randomUUID()},{kind:'direct_user',channel:'host'})
    const foregroundReceipt=await foreground.accepted
    await host.until(async () => !!(await host.manager.getSession(host.assistant.id))?.messages.some(m => m.content==='Mint has one vowel.'
      && m.durableOperationId?.startsWith('run_'+foregroundReceipt.messageId+'_')),10000)
    releaseReview()
    await foreground.finished
    await host.until(async () => {
      const session=await host.manager.getSession(host.assistant.id)
      return !session?.isProcessing && !!session?.messages.some(m => m.content==='Review finished.')
    })
    const delivery=(await host.manager.getSession(host.assistant.id))!.messages.find(m => m.id.startsWith('commission-delivery:'))!
    ids.push('foreground-answers-in-its-own-run-while-private-review-is-held-and-original-review-resumes')
    ids.push('private-result-provider-receives-only-inspect-and-review')
    assert.equal(delivery.role,'info')
    assert.equal(postReportRequests,0,'The committed final file and its authored summary complete the Worker turn')
    ids.push('worker-final-report-terminates-with-its-signed-source')
    const inventory=(await page()).items.find(item => item.task.title==='Inventory receipt')!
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
    const pinnedPath=/\]\(<([^>]+)>\)/.exec(delivery.content)?.[1]
    assert(pinnedPath && readFileSync(pinnedPath,'utf8').includes('Seven folders.'))
    await host.restart(() => {
      const db=openSqliteDatabase(path)
      try { db.prepare('UPDATE commission_followups SET pending=1 WHERE id=?').run(delivery.id) } finally { db.close() }
    })
    await page()
    await host.until(() => Number(read('SELECT pending FROM commission_followups WHERE id=?',delivery.id)[0]?.pending)===0)
    assert.equal((await host.manager.getSession(host.assistant.id))!.messages.filter(m => m.id===delivery.id).length,1)
    ids.push('signed-review-publishes-openable-revision-without-a-model-link','recovery-republishes-receipt-at-most-once')
    commands.push(coordinate({action:'intake',goalId:inventory.goal.id,goal:'Prepare the inventory handover',items:[
      {kind:'work',title:'Handover copy',instructions:'Use the accepted inventory for handover-evidence-probe.',acceptance:['Reference the confirmed count.'],after:[inventory.task.id]}]}))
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
    ids.push('in-flight-revision-includes-verified-prerequisite-file-and-source')
    const value = {labelId:'chairs',pattern:'Seats (\\d+)',valueTemplate:'$1',sample:'Seats 37'}
    const planned = {action:'intake', goal:'Save a label and reply',items:[
      {kind:'native', capability:'labels.autoRules', value, purpose:'Append the rule once'},
      {kind:'reply', purpose:'Report in this conversation'},
    ]} satisfies AssistantCoordinate
    const apply = {name:'mcp__session__assistant_configure',args:{id:'labels.autoRules',value}}
    commands.push(coordinate(planned),coordinate(planned),apply,apply)
    await sendMain('追加座位标签的匹配规则并回复，已存在的保留一份。')
    await host.until(() => read("SELECT s.state FROM commission_steps s JOIN commission_inputs i ON i.input_id=s.input_id WHERE s.position=1 AND json_extract(i.plan,'$.goal')='Save a label and reply'")[0]?.state === 'done')
    const steps = read("SELECT s.* FROM commission_steps s JOIN commission_inputs i ON i.input_id=s.input_id WHERE json_extract(i.plan,'$.goal')='Save a label and reply' ORDER BY position")
    assert.deepEqual(steps.map(s => s.state),['done','done'])
    assert.equal(read("SELECT * FROM commission_inputs WHERE json_extract(plan,'$.goal')='Save a label and reply'").length,1)
    const native = steps[0]!
    assert.match(native.evidence,/chairs/)
    ids.push('input-replay','native-receipt-replay','reply-attribution')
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
      {kind:'work',title:'Independent',instructions:'Write a short note now.',acceptance:['Note supplied.']},
      {...waiting,acceptance:[...waiting.acceptance]},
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
    commands.push({name:'mcp__session__ask_user',args:{questions:[{id:'destination',question:'Where should the envelopes go?'}]}},
      coordinate({action:'intake',goal:'Address the envelopes',items:[{kind:'work',title:'Envelope labels',instructions:'Use the confirmed destination.',acceptance:['Confirmed destination appears.']}]}))
    const answering=sendMain('先用提问框问我信封交到哪里，然后替我准备标签。')
    await host.until(() => host.manager.getPendingInputRequests(host.assistant.id).some(req => req.type==='ask_user_request'))
    const question=host.manager.getPendingInputRequests(host.assistant.id).find(req => req.type==='ask_user_request')!
    assert(host.manager.respondToAskUser(host.assistant.id,question.request.requestId,{answers:[{id:'destination',selected:[],custom:'Map Room'}]}))
    await answering
    const addressed=(await page()).items.find(entry => entry.task.title==='Envelope labels')
    assert(addressed?.activeRequirements.some(req => req.statement.includes('Map Room')))
    assert.equal(read('SELECT body FROM commission_answers WHERE request_id=?',question.request.requestId).length,1)
    ids.push('first-dialog-registers-the-real-decision-and-its-answer-before-work')
    const allHeld = coordinate({action:'intake',goal:'Inventory',items:[
      {kind:'work',title:'List',instructions:'List the supplied counts.',acceptance:['Known counts listed.']},
      {kind:'work',title:'Amounts',instructions:'Calculate totals from supplied counts.',acceptance:['Totals listed.']},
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
    await sendMain('Prepare a note with the title coverage-sample.')
    await host.until(() => read("SELECT * FROM commission_inputs WHERE json_extract(plan,'$.goal')='Requested note'").length===1)
    const gapHistory = (await host.manager.getSession(host.assistant.id))!.messages
    const direct = gapHistory.find(m => m.role==='user' && m.content==='Prepare a note with the title coverage-sample.')
    assert(direct && gapHistory.filter(m => m.id==='commission-check:'+direct.id).length===1)
    assert.equal(read("SELECT input_id FROM commission_inputs WHERE json_extract(plan,'$.goal')='Requested note'")[0]?.input_id,direct.id)
    ids.push('unrecorded-promise-reenters-original-user-authority-once')
    const dayOfAdmission = new Date()
    await host.restart(() => setSystemTime(new Date(dayOfAdmission.getTime() + 86_400_000)))
    await page()
    assert.notEqual(new Date().toISOString().slice(0,10),dayOfAdmission.toISOString().slice(0,10))
    assert.equal(read('SELECT state FROM commission_steps WHERE task_id=?',held.task_id!)[0]?.state,'awaiting_answer')
    assert.deepEqual((await host.work(paused.id)).result,beforeFollowup.result)
    ids.push('next-calendar-day-retains-original-authority')
    run.json('verified.json', { cases:ids, retainedTask:held.task_id, unknownAction:native.input_id, goals:(await page()).goals })
    run.complete(ids,['Unscripted language quality is measured in the native desktop workflow.'])
  } finally { releaseReview(); releaseDependent(); setSystemTime(); await host.close() }
})
