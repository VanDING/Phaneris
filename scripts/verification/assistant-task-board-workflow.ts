import assert from 'node:assert/strict'
import { verificationWorkflow } from './verification-artifacts'
import { actionsFor, boardGroup, pendingEdit, workspaceTaskStatus } from '../../apps/electron/src/renderer/components/resident-assistant/focus-board'
import { AssistantTaskStore } from '../../packages/server-core/src/assistant-tasks/store'
import type { TaskProjectionView, TaskStage } from '@phaneris/session-tools-core/task-delegation-contracts'

function projection(stage: TaskStage, extra: Partial<TaskProjectionView> = {}): TaskProjectionView {
  return {
    task: { id: 't', goalId: 'g', title: 'Report', scopeIn: [], scopeOut: [], acceptance: [], dependsOn: [], definitionVersion: 1, createdAt: 1, updatedAt: 1 },
    goal: { id: 'g', title: 'Report', successCriteria: [], createdAt: 1, updatedAt: 1 },
    requirements: [], activeRequirements: [], changes: [], assignments: [],
    stage, definitionVersion: 1, definitionAheadOfExecution: false, ...extra,
  }
}

await verificationWorkflow('assistant-task-board', async run => {
  const scenes: string[] = []
  assert.equal(workspaceTaskStatus({ counts: { running: 3, needs_user: 1 }, currentWorkerSessionIds: [] }), 'needs_user')
  assert.equal(workspaceTaskStatus({ counts: { accepted: 2, cancelled: 1 }, currentWorkerSessionIds: [] }), undefined)
  assert.equal(boardGroup(projection('failed')), 'needs')
  assert.equal(boardGroup(projection('running')), 'active')
  scenes.push('F01-board-groups-work-by-attention')

  const terminated = projection('cancelled', { control: { taskId: 't', action: 'terminate', at: 1 } })
  assert.deepEqual(actionsFor(terminated), [])
  assert.equal(boardGroup(terminated), 'settled')
  scenes.push('F02-terminated-work-offers-no-action')

  assert.deepEqual(actionsFor(projection('candidate_result')), ['accept', 'rework'])
  assert.deepEqual(actionsFor(projection('running')), ['pause', 'terminate'])
  assert(!actionsFor(projection('queued')).includes('accept'))
  assert.deepEqual(actionsFor(projection('accepted')), [])
  scenes.push('F03-actions-follow-the-recorded-stage')

  const control = { taskId: 't', action: 'pause', at: 1 } as const
  assert.deepEqual(actionsFor(projection('paused', { control })), ['resume', 'terminate'])
  assert.deepEqual(actionsFor(projection('stopping', { control })), ['terminate'])
  scenes.push('F04-pause-and-resume-are-one-state')

  const store = new AssistantTaskStore({ id: 'board', rootPath: run.directory })
  try {
    const first = store.create({ requestId: 'create', goalTitle: 'Report', title: 'Scope',
      requirements: ['Short', 'Source notes'].map(statement => ({ scope: 'task', statement })) })
    const taskId = first.task.id
    const worker = { id: 'worker', taskId, state: 'running' as const, definitionVersion: 1,
      requirementIds: first.activeRequirements.map(r => r.id), createdAt: 1, updatedAt: 1 }
    store.recordAssignment(worker)
    const criteria = store.amend({ requestId: 'review', taskId, acceptance: ['Check totals'] })
    assert.equal(pendingEdit(criteria), 'Check totals')
    const updated = store.amend({ requestId: 'update', taskId, requirements: [{ scope: 'task', statement: 'New budget' }] })
    assert.equal(pendingEdit(updated), 'New budget')
    const withdrawn = store.amend({ requestId: 'withdraw', taskId, withdraw: [updated.activeRequirements.at(-1)!.id] })
    assert.equal(pendingEdit(withdrawn), 'Check totals')
    scenes.push('F05-only-outstanding-active-changes-appear')

    store.recordAssignment({ ...worker, definitionDelivery: { version: 4, phase: 'consumed', at: 2 } })
    const final = store.amend({ requestId: 'final', taskId, requirements: [{ scope: 'task', statement: 'Include receipts' }] })
    assert.equal(pendingEdit(final), 'Include receipts')
    store.recordAssignment({ ...worker, definitionDelivery: { version: 5, phase: 'queued', at: 3 } })
    assert.equal(store.projection(taskId)!.executedVersion, 4)
    assert.equal(pendingEdit(store.projection(taskId)!), 'Include receipts')
    scenes.push('F07-queuing-an-edit-retains-the-last-consumed-revision')
    store.recordAssignment({ ...worker, state: 'completed', result: { definitionVersion: 5, manifestRevision: 1,
      source: { sessionId: 'worker', messageId: 'report' }, outputs: [] } })
    const result = store.projection(taskId)!
    assert.equal(result.stage, 'candidate_result')
    assert.equal(result.executedVersion, 5)
    assert.equal(result.definitionAheadOfExecution, false)
    assert.equal(pendingEdit(result), undefined)
    scenes.push('F06-revised-result-agrees-with-execution')
    run.json('board-evidence.json', { scenes, versions: result.changes.map(c => c.producedVersion), executed: result.executedVersion })
  } finally {
    store.close()
  }
  run.complete(scenes, ['Electron rendering', 'Real model producing the delegations'])
  console.log(JSON.stringify({ passed: scenes.length, output: run.directory }))
})
