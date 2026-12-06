import type { AssignmentView, GoalView, ReadyView, RequirementView, TaskControlAction, TaskProjectionView, TaskStage, VerificationView } from '@phaneris/session-tools-core/task-delegation-contracts'

/**
 * Pure stage derivation. Every branch answers a fact the store already holds;
 * nothing here infers progress the Host cannot show evidence for.
 *
 * Precedence: explicit control and acceptance outrank execution, and execution
 * outranks readiness — a running task must never be reported as "not ready yet",
 * and a terminated task must never appear to be running.
 */
export function deriveStage(input: {
  assignments: readonly AssignmentView[]
  definitionVersion?: number
  control?: { action: TaskControlAction }
  verification?: VerificationView
  ready?: ReadyView
}): TaskStage {
  const { assignments, control, verification } = input
  const active = assignments.filter(assignment => !['completed', 'failed', 'cancelled', 'stopped'].includes(assignment.state))
  if (control?.action === 'terminate') return active.length ? 'stopping' : 'cancelled'
  if (assignments.some(assignment => assignment.recoveryRequired)) return 'needs_user'
  if (verification?.verdict === 'accepted') return 'accepted'
  if (verification?.verdict === 'rework') return 'rework'
  if (verification?.verdict === 'needs_user') return 'needs_user'

  // A pause freezes new admission, so it must be visible even while a run is in
  // flight: reporting 'running' alone would hide that the Host stopped admitting.
  // The in-flight assignment keeps its own state in the assignment list.
  if (control?.action === 'pause') return active.length ? 'stopping' : 'paused'
  if (active.some(assignment => assignment.state === 'stopping')) return 'stopping'
  if (active.some(assignment => assignment.state === 'running')) return 'running'
  if (active.length) return 'queued'

  const finished = assignments.filter(assignment => {
    if (assignment.state !== 'completed' && assignment.state !== 'failed') return false
    const version = assignment.result?.definitionVersion ?? appliedVersion(assignment)
    return input.definitionVersion === undefined || version === input.definitionVersion
  })
  if (finished.some(assignment => assignment.state === 'completed')) return 'candidate_result'
  if (finished.some(assignment => assignment.state === 'failed')) return 'failed'
  return input.ready?.ready ? 'ready' : 'intake'
}

function appliedVersion(assignment: AssignmentView): number {
  return assignment.definitionDelivery?.phase === 'consumed' ? assignment.definitionDelivery.version : assignment.definitionVersion
}

type ProjectionFacts = Omit<TaskProjectionView, 'stage' | 'executedVersion' | 'definitionAheadOfExecution'>

/** Unify every read path (tool, RPC, tests) onto one derivation. */
export function projectTask(facts: ProjectionFacts): TaskProjectionView {
  const verification = facts.verification?.definitionVersion === facts.definitionVersion ? facts.verification : undefined
  const ready = facts.ready?.definitionVersion === facts.definitionVersion ? facts.ready : undefined
  const stage = deriveStage({ assignments: facts.assignments, definitionVersion: facts.definitionVersion, control: facts.control, verification, ready })
  const executedVersion = facts.assignments.reduce<number | undefined>((highest, assignment) => {
    const version = appliedVersion(assignment)
    return highest === undefined || version > highest ? version : highest
  }, undefined)
  return { ...facts, ready, verification, stage, executedVersion,
    definitionAheadOfExecution: executedVersion !== undefined && facts.definitionVersion > executedVersion }
}

export function countStages(projections: readonly TaskProjectionView[]): Partial<Record<TaskStage, number>> {
  const counts: Partial<Record<TaskStage, number>> = {}
  for (const projection of projections) counts[projection.stage] = (counts[projection.stage] ?? 0) + 1
  return counts
}

/** Compile-checked aliases so the domain module reads in its own vocabulary. */
export type ProjectionFactsInput = { goal: GoalView; requirements: RequirementView[]; assignments: AssignmentView[]; verification?: VerificationView; ready?: ReadyView }
