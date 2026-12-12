import type { AssistantWorkspaceTaskSummary, TaskProjectionView, TaskStage } from '@phaneris/session-tools-core/task-delegation-contracts'

const tones = {
  intake: 'idle', ready: 'idle', queued: 'idle', running: 'active', stopping: 'active', paused: 'idle',
  candidate_result: 'needs', needs_user: 'needs', rework: 'needs', failed: 'failed', accepted: 'settled', cancelled: 'settled',
} as const satisfies Record<TaskStage, 'needs' | 'active' | 'idle' | 'failed' | 'settled'>

export function focusToneOf(stage: TaskStage) {
  return tones[stage]
}

export function boardGroup(task: TaskProjectionView) {
  const tone = tones[task.stage]
  if (tone === 'failed' || tone === 'needs' || task.assignments.at(-1)?.resultNotification?.phase === 'exhausted') return 'needs'
  return tone === 'settled' ? 'settled' : 'active'
}

export function workspaceTaskStatus(summary?: AssistantWorkspaceTaskSummary): TaskStage | undefined {
  const stages: TaskStage[] = ['needs_user', 'candidate_result', 'rework', 'running', 'stopping', 'queued', 'paused']
  return stages.find(stage => (summary?.counts[stage] ?? 0) > 0)
}

export type FocusAction = 'start' | 'accept' | 'rework' | 'pause' | 'resume' | 'terminate'

export function actionsFor(projection: TaskProjectionView): readonly FocusAction[] {
  const control = projection.control?.action
  if (control === 'terminate') return []
  if (projection.verification?.verdict === 'accepted') return []
  if (control === 'pause') return projection.stage === 'paused' ? ['resume', 'terminate'] : ['terminate']
  // A result to judge: acceptance replaces the execution controls.
  if (projection.stage === 'candidate_result' || projection.stage === 'rework') return ['accept', 'rework']
  if (projection.stage === 'accepted' || projection.stage === 'cancelled') return []
  if (projection.stage === 'ready') return ['start', 'terminate']
  return ['pause', 'terminate']
}

// Requirement numbers count individual statements. Only changes carry task revisions.
export function pendingEdit(task: TaskProjectionView): string | undefined {
  const { executedVersion } = task
  if (!task.definitionAheadOfExecution || executedVersion === undefined) return
  const pending = task.changes.filter(change => change.producedVersion > executedVersion)
  const active = new Map(task.activeRequirements.map(item => [item.id, item.statement]))
  const before = pending.find(change => change.acceptance)?.acceptance?.before
  for (const change of pending.reverse()) {
    const edit = change.items.findLast(item =>
      (item.action === 'added' || item.action === 'replaced') && active.has(item.requirementId))
    if (edit) return active.get(edit.requirementId)
    if (change.acceptance && before) {
      const added = task.task.acceptance.find(rule => !before.some(old => old.statement === rule.statement))
      if (added) return added.statement
    }
  }
}

export function askedReasonOf(projection: TaskProjectionView): string | undefined {
  if (tones[projection.stage] !== 'needs') return undefined
  const recovery = projection.assignments.findLast(assignment => assignment.recoveryRequired)
  if (recovery?.error) return recovery.error
  const invalidation = projection.verification?.reason
  if (invalidation) return invalidation
  if (projection.ready && !projection.ready.ready && projection.ready.missing.length) {
    return projection.ready.missing.join('；')
  }
  return undefined
}
