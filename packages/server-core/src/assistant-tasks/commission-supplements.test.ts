import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CommissionIntake } from '@phaneris/session-tools-core/task-delegation-contracts'
import { AssistantTaskStore } from './store'

test('a named keep rejects the complete speculative amendment before any Task changes and only binds that input', () => {
  const root=mkdtempSync(join(tmpdir(),'phaneris-kept-definition-'))
  const workspace={id:'printshop',rootPath:root}
  let store=new AssistantTaskStore(workspace)
  const work=(title:string)=>({kind:'work' as const,title,instructions:'Prepare '+title,acceptance:['A completed file.'],after:[] as string[]})
  try {
    const [press,packing,final]=store.acceptCommission('commission','job',{action:'intake',goal:'Shift handover',items:[
      work('P2印前样张'),work('P3 Packing list'),{...work('Shift handover'),after:['P2印前样张','P3 Packing list'],synthesis:true}]})
    const goalId=final!.goalId, p=press!.taskId!, k=packing!.taskId!, end=final!.taskId!
    const edit=(taskId:string,instructions:string)=>({kind:'change' as const,taskId,instructions})
    const receipt=(id:string,words:string,items:CommissionIntake['items'])=>store.acceptCommission(id,'job',{action:'intake',goal:'Shift handover',goalId,items},undefined,undefined,words)
    const message='Keep P2 as planned. Add a sample count to P3. Update the handover.'
    expect(()=>receipt('correction',message,[edit(k,'Add count'),edit(end,'Update handover'),edit(p,'Add the sample count to both')])).toThrow('The user kept')
    expect(store.commissionSteps({inputId:'correction'})).toHaveLength(0)
    expect([p,k,end].map(id=>store.projection(id)!.definitionVersion)).toEqual([1,1,1])
    expect(()=>receipt('correction',message,[{kind:'keep',taskId:p},{kind:'keep',taskId:k},edit(end,'Add the count only to the handover')])).toThrow('assigned this change')
    expect(store.commissionSteps({inputId:'correction'})).toHaveLength(0)
    expect([p,k,end].map(id=>store.projection(id)!.definitionVersion)).toEqual([1,1,1])
    const correct=[{kind:'keep' as const,taskId:p},edit(k,'Add count'),edit(end,'Update the handover')]
    receipt('correction',message,correct)
    store.close();store=new AssistantTaskStore(workspace)
    expect(receipt('correction',message,correct)).toHaveLength(3)
    expect([p,k,end].map(id=>store.projection(id)!.definitionVersion)).toEqual([1,2,2])
    expect(()=>receipt('conflict','Update P2.',[{kind:'keep',taskId:p},edit(p,'New dimensions')])).toThrow('both keep and change')
    expect(()=>receipt('exception','Keep P2 unchanged. Actually update the P2 title.',[edit(p,'Rename it')])).toThrow('changeQuote')
    receipt('exception','Keep P2 unchanged. Actually update the P2 title.',[{...edit(p,'Rename it'),changeQuote:'update the P2 title'}])
    receipt('later','Now update P2 dimensions.',[edit(p,'New dimensions')])
    expect(store.projection(p)!.definitionVersion).toBe(3)
  } finally {store.close();rmSync(root,{recursive:true,force:true})}
})

test('later instructions revise the original file and edit a dependency graph by explicit additions and withdrawals', () => {
  const root = mkdtempSync(join(tmpdir(), 'phaneris-revised-sources-'))
  const workspace = {id:'museum', rootPath:root}
  let store = new AssistantTaskStore(workspace)
  const work = (title:string) => ({kind:'work' as const, title, instructions:'Prepare '+title, acceptance:['An openable '+title], after:[] as string[]})
  try {
    const [catalog, log, guide] = store.acceptCommission('initial','site',{action:'intake',goal:'Exhibit materials',items:[
      work('Catalog'), work('Condition log'), {...work('Guide'), after:['Catalog','Condition log'], synthesis:true},
    ]})
    const goalId = guide!.goalId, catalogId = catalog!.taskId!, logId = log!.taskId!, guideId = guide!.taskId!
    const amend = (input:string, text:string, items:CommissionIntake['items']) => store.acceptCommission(input,'site',
      {action:'intake',goal:'Exhibit materials',goalId,items},undefined,undefined,text)
    const note = 'Add a humidity reading to the condition log. Keep the guide in sync.'
    const changed = {kind:'change' as const,taskId:guideId,instructions:'Include the new reading.',after:['Condition log'],synthesis:true}
    const clone = {...work('Humidity reading'), instructions:'Append the measurement to '+logId}
    expect(() => amend('revision',note,[changed,clone])).toThrow(/use change with its taskId/i)
    expect(() => amend('revision',note,[changed,{...clone,instructions:'Add the measurement.'}])).toThrow(/deliverableQuote/)
    expect(() => amend('revision',note,[changed,{...clone,instructions:'Add the measurement.',deliverableQuote:'Make another file.'}])).toThrow(/deliverableQuote/)
    expect(() => amend('revision',note,[changed,{...clone,instructions:'Add the measurement.',deliverableQuote:'a humidity reading'}])).toThrow(/original taskId/)
    expect(store.commissionSteps({inputId:'revision'})).toHaveLength(0)
    expect(store.projection(guideId)!.definitionVersion).toBe(1)
    const update = [{kind:'change' as const,taskId:logId,instructions:'Append the humidity measurement.'},changed]
    amend('revision',note,update)
    store.close()
    store = new AssistantTaskStore(workspace)
    expect(amend('revision',note,update)).toHaveLength(2)
    expect(store.projection(logId)!.definitionVersion).toBe(2)
    expect(store.projection(catalogId)!.definitionVersion).toBe(1)
    expect(store.projection(guideId)!.task.dependsOn).toEqual([catalogId,logId])
    const request = 'Also prepare a separate object card from the condition log.'
    const card = {...work('Object card'), after:[logId], synthesis:false, instructions:'Read '+logId, deliverableQuote:'a separate object card'}
    const extraId = amend('companion',request,[card])[0]!.taskId!
    const replace = 'Stop using the catalog in the guide. Use the object card instead.'
    const withoutCatalog = {...changed, after:[extraId], removeAfter:{taskIds:[catalogId],quote:'Stop using the catalog'}}
    expect(() => amend('new-scope',note,[withoutCatalog])).toThrow(/removeAfter/)
    expect(() => amend('new-scope',replace,[{...withoutCatalog,removeAfter:{taskIds:[extraId],quote:'Stop using the catalog'}}])).toThrow(/removeAfter/)
    expect(store.projection(guideId)!.task.dependsOn).toEqual([catalogId,logId])
    amend('new-scope',replace,[withoutCatalog])
    expect(store.projection(guideId)!.task.dependsOn).toEqual([logId,extraId])
  } finally {store.close();rmSync(root,{recursive:true,force:true})}
})

test('a foreground native receipt and the actual published response have independent evidence', () => {
  const root=mkdtempSync(join(tmpdir(),'phaneris-native-reply-'))
  const store=new AssistantTaskStore({id:'sample',rootPath:root})
  const plan: CommissionIntake = {action:'intake',goal:'Save lighting settings',items:[
    {kind:'native',capability:'lighting.timer',purpose:'Save the lighting timer.',value:{hour:7}}]}
  try {
    const [effect,reply]=store.acceptCommission('lighting','gallery',plan,undefined,undefined,'Set the timer and show me the resulting levels.')
    expect(reply!.kind).toBe('reply')
    expect(store.acceptCommission('lighting','gallery',plan)).toHaveLength(2)
    store.settleNative(effect!,'done','Timer saved.')
    expect(store.commissionGoal(effect!.goalId).ready).toBe(false)
    store.finishReplies('lighting','private-result','Unrelated notification.',false)
    expect(store.commissionSteps({inputId:'lighting'})[1]!.state).toBe('pending')
    store.finishReplies('lighting','actual-reply','Both panels now read 8 lux.')
    expect(store.commissionSteps({inputId:'lighting'})[1]!.evidence).toBe('actual-reply')
    expect(() => store.assessCommissionGoal(effect!.goalId,'Complete.',[])).toThrow()
    expect(store.assessCommissionGoal(effect!.goalId,'Checked the saved timer and the shown readings.',['actual-reply']).ready).toBe(true)
    const [quiet]=store.acceptCommission('quiet','gallery',plan,undefined,undefined,'Save the timer silently.')
    store.settleNative(quiet!,'done','Saved.')
    store.finishReplies('quiet',undefined)
    expect(store.commissionGoal(quiet!.goalId).ready).toBe(true)
  } finally {store.close();rmSync(root,{recursive:true,force:true})}
})

test('private delivery and personal sign-off produce different durable completion policies', () => {
  const root=mkdtempSync(join(tmpdir(),'phaneris-signoff-'))
  const store=new AssistantTaskStore({id:'sample',rootPath:root})
  const draft={kind:'work' as const,title:'Lighting plan',instructions:'Prepare a lighting plan.',acceptance:['Lighting plan supplied.']}
  const intake=(personalReviewQuote?:string) => ({action:'intake' as const,goal:'Lighting',items:[{...draft,personalReview:true,personalReviewQuote}]})
  try {
    const privateRequest='Prepare a lighting plan, only show it to me.'
    expect(() => store.acceptCommission('private','site',intake('only show it to me'),undefined,undefined,privateRequest)).toThrow('personal review gate')
    expect(store.commissionSteps({inputId:'private'})).toEqual([])
    expect(store.acceptCommission('private','site',{action:'intake',goal:'Lighting',items:[draft]},undefined,undefined,privateRequest)).toHaveLength(1)
    const userRequest='Prepare a lighting plan, wait for my sign-off before completion.'
    const command=intake('wait for my sign-off')
    expect(store.acceptCommission('reserved','site',command,undefined,undefined,userRequest)).toHaveLength(1)
    expect(store.acceptCommission('reserved','site',command)).toHaveLength(1)
    store.acceptCommission('answer','site',{action:'intake',goal:'Lighting approval',items:[{kind:'clarify',purpose:'Who gives final approval?'}]})
    store.recordClarification('answer','user-answer','I want to review this myself.')
    const approved=store.acceptCommission('answer','site',intake('I want to review'),undefined,undefined,'Prepare the plan.').at(-1)!
    expect(approved.item.kind==='work' && approved.item.personalReview).toBe(true)
  } finally {store.close();rmSync(root,{recursive:true,force:true})}
})

test('on-demand discovery returns only the current project, including work without a Task', () => {
  const root=mkdtempSync(join(tmpdir(),'phaneris-goals-'))
  const store=new AssistantTaskStore({id:'sample',rootPath:root})
  try {
    const [work]=store.acceptCommission('site-input','site',{action:'intake',goal:'New exhibit',items:[
      {kind:'work',title:'Panel text',instructions:'Write a short caption.',acceptance:['Caption supplied.']}]})
    const [setting]=store.acceptCommission('office-input','office',{action:'intake',goal:'Adjust the clock',items:[
      {kind:'native',capability:'automation',value:{id:'bell'},purpose:'Change bell time'}]})
    store.acceptCommission('reply-only','site',{action:'intake',goal:'Give a count',items:[{kind:'reply',purpose:'State the count.'}]})
    expect(store.hasCommissionWork('site-input')).toBe(true)
    expect(store.hasCommissionWork('reply-only')).toBe(false)
    expect(store.recentCommissionReferences('office')).toEqual([{goalId:setting!.goalId,goal:'Adjust the clock',taskId:null,title:null}])
    expect(store.recentCommissionReferences('site').map(ref => ref.taskId)).toContain(work!.taskId!)
    expect(store.recentCommissionReferences(undefined)).toEqual([])
  } finally {store.close();rmSync(root,{recursive:true,force:true})}
})

test('an omitted clause extends the original intake without changing an existing native effect, project or owner', () => {
  const root = mkdtempSync(join(tmpdir(),'phaneris-supplement-'))
  const instruction = 'Keep task A, update rule Two and show me its effective date.'
  const store = new AssistantTaskStore({id:'sample',rootPath:root})
  try {
    const native = {kind:'native',capability:'automation',value:{id:'one',time:8},purpose:'Recorded scheduled action'} as const
    const initial: CommissionIntake = {action:'intake',goal:'Schedule changes',items:[native]}
    const record = store.acceptCommission('input','project',initial)[0]!
    const add = (plan: CommissionIntake,project='project') => store.acceptCommission('input',project,plan,undefined,undefined,instruction)
    const quote='update rule Two'
    const item={...native,value:{id:'two',time:9},purpose:'Update the other rule'}
    const plan: CommissionIntake={...initial,remainingQuote:quote,items:[item]}
    expect(() => add({...plan,remainingQuote:'another instruction'})).toThrow()
    expect(() => add(plan,'other')).toThrow()
    expect(() => add({...plan,goalId:'unrelated'})).toThrow()
    expect(() => add({...plan,items:[{...item,value:{id:'one',time:10}}]})).toThrow()
    expect(store.commissionSteps({inputId:'input'})).toHaveLength(1)
    const updated=add(plan)
    expect(updated).toHaveLength(2)
    expect(updated[0]).toEqual(record)
    expect(updated[1]!.goalId).toBe(record.goalId)
    expect(add(plan)).toEqual(updated)
    expect(() => add({...plan,items:[{...item,value:{id:'three',time:9}}]})).toThrow()
    expect(() => add({...plan,remainingQuote:'rule Two',items:[{kind:'reply',purpose:'Reword the existing clause'}]})).toThrow()
    expect(add({...initial,remainingQuote:'show me its effective date',items:[{kind:'reply',purpose:'Report the effective date'}]})).toHaveLength(3)
    expect(store.commissionSteps({inputId:'input'})[0]).toEqual(record)
  } finally { store.close(); rmSync(root,{recursive:true,force:true}) }
})
test('a dependent analysis cannot interrupt on its own assumptions before its source has produced evidence', () => {
  const root=mkdtempSync(join(tmpdir(),'phaneris-dependent-decision-'))
  const store=new AssistantTaskStore({id:'lab',rootPath:root})
  const source={kind:'work' as const,title:'Measurements',instructions:'Record the measurements.',acceptance:['Measurements recorded.'],after:[]}
  const analysis={...source,title:'Chart',instructions:'Compare recorded readings, keeping source units.',after:['Measurements'],synthesis:true}
  const decision={kind:'clarify' as const,purpose:'Which scale should the chart use?',forWork:[analysis.title]}
  const text='Record the readings and compare them. Mark unknowns.'
  const admit = (id:string, original:string,requiredBeforeSources?:string) => store.acceptCommission(id,undefined,{
    action:'intake',goal:'Compare readings',items:[source,analysis,{...decision,requiredBeforeSources}],
  },undefined,undefined,original)
  try {
    expect(() => store.acceptCommission('one',undefined,{action:'intake',goal:'Readings',items:[source,analysis,{...decision,forWork:[]}]})).toThrow(/forWork/)
    expect(() => admit('one',text)).toThrow(/prerequisite results/)
    expect(() => admit('one',text,'Mark unknowns.')).toThrow(/prerequisite results/)
    expect(store.commissionSteps({inputId:'one'})).toHaveLength(0)
    const valid=store.acceptCommission('one',undefined,{action:'intake',goal:'Compare readings',items:[source,analysis]})
    expect(valid).toHaveLength(2)
    expect(store.projection(valid[1]!.taskId!)?.task.dependsOn).toEqual([valid[0]!.taskId!])
    const explicit=admit('two','Ask me which scale to use before beginning the graph.','Ask me which scale to use')
    expect(explicit.map(step=>step.state)).toEqual(['pending','awaiting_answer','pending'])
  } finally {store.close(); rmSync(root,{recursive:true,force:true})}
})

test('a dialog resumes its bound Tasks exactly once across restart, even when the model renames the deliverable', () => {
  const root = mkdtempSync(join(tmpdir(), 'phaneris-bound-answer-'))
  const workspace = {id:'packing', rootPath:root}
  const instruction = 'Prepare the packing list after I choose the carrier. Also make a separate invoice.'
  let store = new AssistantTaskStore(workspace)
  const work = {kind:'work' as const, title:'Packing list', instructions:'List each parcel.', acceptance:['Parcel list with carrier.']}
  const plan: CommissionIntake = {action:'intake', goal:'Shipping documents', items:[
    work, {kind:'clarify',purpose:'Which carrier?',forWork:[work.title]},
  ]}
  const add = (proposal: CommissionIntake) => store.acceptCommission('request',undefined,proposal,undefined,undefined,instruction)
  try {
    const [waiting] = add(plan)
    expect(waiting!.state).toBe('awaiting_answer')
    store.recordClarification('request','dialog','Use the rail carrier.')
    store.close()
    store = new AssistantTaskStore(workspace)
    store.recordClarification('request','dialog','Use the rail carrier.')
    const replay = { ...work, title:'Packing list for the rail carrier', answers:[1] }
    expect(() => add({...plan, items:[replay]})).toThrow(/already applied/)
    expect(() => add({...plan, remainingQuote:'Prepare the packing list',items:[replay]})).toThrow(/additionalTo/)
    const resumed = add(plan)
    expect(resumed).toHaveLength(2)
    expect(resumed[0]).toMatchObject({taskId:waiting!.taskId,state:'pending'})
    const invoice = { ...work, title:'Invoice', additionalTo:[waiting!.taskId!],instructions:'Make a separate invoice.',acceptance:['An invoice is supplied.'] }
    const extra = {...plan, remainingQuote:'make a separate invoice',items:[invoice]}
    const receipts = add(extra)
    expect(receipts).toHaveLength(3)
    expect(receipts[2]!.taskId).not.toBe(waiting!.taskId)
    expect(add(extra)).toEqual(receipts)
  } finally { store.close(); rmSync(root,{recursive:true,force:true}) }
})
