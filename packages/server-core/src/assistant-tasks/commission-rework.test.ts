import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AssistantTaskStore } from './store'

test('repeated review gaps stop dispatch, survive restart and can resume the same task', () => {
  const root = mkdtempSync(join(tmpdir(),'phaneris-repeat-review-'))
  const workspace = {id:'sample',rootPath:root}
  let store = new AssistantTaskStore(workspace)
  try {
    const [step] = store.acceptCommission('input',undefined,{action:'intake',goal:'Return audited counts',items:[
      {kind:'work',title:'Count summary',instructions:'Preserve the audited totals',acceptance:['Confirmed totals match']} ]})
    const taskId = step!.taskId!
    const current = () => store.commissionSteps({taskId})[0]!
    for (let attempt=1; attempt<=3; attempt++) {
      const id = 'worker-'+attempt
      const result={definitionVersion:1,manifestRevision:attempt,source:{sessionId:id,messageId:'result'},outputs:[]}
      store.recordAssignment({id,taskId,definitionVersion:1,requirementIds:[],state:'completed',result,createdAt:attempt,updatedAt:attempt})
      store.moveCommissionStep(current(),'recorded',id)
      const review=store.recordVerification({requestId:'check-'+id,taskId,verdict:'rework',reason:'Missing signed lot count'},1,id,result,'synthesis').verification!
      store.finishRework(current(),review)
      expect(current().state).toBe(attempt<3 ? 'pending' : 'recorded')
    }
    store.close()
    store=new AssistantTaskStore(workspace)
    const goal=store.commissionGoal(step!.goalId)
    expect(goal.ready).toBe(false)
    expect(goal.waitingFor).toContain('Missing signed lot count')
    expect(store.nextCommissionFollowup()?.id).toBe('commission-status:'+goal.waitingReview)
    expect(store.commissionSteps({pending:true})).toHaveLength(0)
    store.resumeReviewWait(taskId)
    expect(current().state).toBe('pending')
    expect(store.commissionGoal(step!.goalId).waitingFor).toBeUndefined()
  } finally { store.close(); rmSync(root,{recursive:true,force:true}) }
})

test('the reviewed result settles an earlier dispatch block, without overriding other obligations', () => {
  const rootPath = mkdtempSync(join(tmpdir(), 'phaneris-review-'))
  const workspace = { id: 'fixture', rootPath }
  let store = new AssistantTaskStore(workspace)
  try {
    const [step] = store.acceptCommission('request', undefined, {
      action: 'intake', goal: 'Publish the brief', items: [
        { kind: 'work', title: 'Brief', instructions: 'Summarize the results', acceptance: ['Totals match'] },
      ],
    })
    const taskId = step!.taskId!
    const goal = () => store.commissionGoal(step!.goalId)
    const result = { definitionVersion: 1, manifestRevision: 2, source: { sessionId: 'worker', messageId: 'final' }, outputs: [] }
    const assignment = { id: 'work', taskId, state: 'completed' as const, result, definitionVersion: 1, requirementIds: [], createdAt: 1, updatedAt: 2 }
    store.recordAssignment(assignment)
    const duplicate = `Error: Task ${taskId} already has an active assignment; amend the Task instead`
    store.moveCommissionStep(step!, 'blocked', duplicate)
    expect(goal().ready).toBe(false)
    store.recordVerification({ requestId: 'earlier', taskId, verdict: 'accepted' }, 1, assignment.id, { ...result, manifestRevision: 1 })
    expect(goal().ready).toBe(false)
    store.recordVerification({ requestId: 'current', taskId, verdict: 'accepted' }, 1, assignment.id, result)
    expect(goal().ready).toBe(true)
    expect(goal().outstanding).toHaveLength(0)
    expect(store.nextCommissionFollowup()?.goalId).toBe(step!.goalId)
    store.close()
    store = new AssistantTaskStore(workspace)
    expect(goal().ready).toBe(true)
    expect(goal().steps[0]?.state).toBe('blocked')
    const blocked = { ...step!, state: 'blocked' as const }
    store.moveCommissionStep(blocked, 'blocked', 'The direct instruction is unavailable or has been forgotten.')
    expect(goal().ready).toBe(false)
    store.moveCommissionStep(blocked, 'blocked', duplicate)
    expect(goal().ready).toBe(true)
    store.amend({ requestId: 'revise', taskId, requirements: [{ scope: 'task', statement: 'Include sources' }] })
    expect(goal().ready).toBe(false)
  } finally {
    store.close()
    rmSync(rootPath, { recursive: true, force: true })
  }
})
