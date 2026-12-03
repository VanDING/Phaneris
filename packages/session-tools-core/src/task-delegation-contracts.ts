import { z } from 'zod'
import type { AssistantDelegationReceipt } from './delegation-contracts'
import type { TaskOutputReference } from './task-result-contracts'

/**
 * Portable delegation-task contract shared by the Host and the model tools.
 *
 * The Assistant states business meaning here: what the user wants, what changed,
 * what remains authorized, what to verify. Identity, version numbering,
 * authorization resolution, idempotency and receipts belong to the Host. No field
 * in this contract asks the model to restate a goal verbatim, carry a message
 * hash, or hand-manage an execution sequence.
 */
const id = z.string().min(1).max(200)
const statement = z.string().min(1).max(24000)

const shortText = z.string().trim().min(1).max(2000)
const outcome = z.string().trim().min(1).max(200)
const commissionItem = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('work'), title: outcome, instructions: statement, acceptance: z.array(shortText).min(1).max(32),
    after: z.array(outcome).max(32).optional().describe('Earlier deliverable titles in this request or existing Task IDs.'),
    additionalTo:z.array(id).max(32).optional().describe('When an existing deliverable has the same prerequisites, identify it only if the user asked for another distinct deliverable alongside it.'),
    personalReview: z.boolean().optional(), skillSlugs: z.array(id).max(32).optional(),
    sources: z.array(id).max(32).optional().describe('Authorized workspace sources needed for this assignment.'),
    attachmentIds: z.array(id).max(16).optional().describe('In a multi-part commission select only the supplied files this Worker needs.'),
    answers: z.array(z.number().int().positive()).max(32).optional().describe('Numbers of user clarifications applicable to this part of a multi-part commission.'),
    learnedMethods: z.array(z.object({ id, revision: z.number().int().positive(), reason: shortText })).max(8).optional() }).strict(),
  z.object({ kind: z.literal('change'), taskId: id, instructions: statement.describe('Only the new requirements that the current user instruction assigns to this specific Task. Previously agreed work stays in force.'),
    supersedes: id.optional(), acceptance: z.array(shortText).min(1).max(32).optional() }).strict(),
  z.object({ kind: z.literal('keep'), taskId: id }).strict().describe('The user wants this Task to carry on in its original version. A separate change to the combined output or another Task leaves this Task untouched.'),
  z.object({ kind: z.literal('control'), taskId:id, action:z.enum(['pause','resume','terminate']), reason:shortText }).strict(),
  z.object({ kind: z.literal('native'), capability: id, value: z.unknown(), purpose: shortText }).strict(),
  z.object({ kind: z.literal('reply'), purpose: shortText,
    evidenceTerms:z.array(z.string().trim().min(1).max(160)).min(1).max(12).optional()
      .describe('Known names, values or identifiers the user must receive in this reply. Include only facts grounded in available evidence.') }).strict(),
  z.object({ kind: z.literal('clarify'), purpose: shortText,
    blockAllBecause: shortText.optional().describe('When holding several independent deliverables, identify the business decision needed by every part. A single requested deliverable may wait for its own required input.'),
    forWork: z.array(outcome).max(32).optional()
    .describe('Titles of work items waiting for this business decision. Other items may start immediately.') }).strict(),
])
export const CommissionIntakeSchema = z.object({ action: z.literal('intake'), goal: outcome,
  goalId: id.optional().describe('Existing Goal when extending it.'),
  items: z.array(commissionItem).min(1).max(32) }).strict()
export type CommissionIntake = z.infer<typeof CommissionIntakeSchema>
export type CommissionItem = CommissionIntake['items'][number]
export const AssistantCoordinateSchema = z.discriminatedUnion('action', [
  CommissionIntakeSchema,
  z.object({action:z.literal('resolve'), inputId:id, source:z.enum(['original','current']),
    quote:shortText.describe('Words from the original instruction or latest direct user reply that actually settle the open decision.')}).strict(),
  z.object({ action: z.literal('inspect'), taskId: id.optional().describe('Omit for the single result in the current delivery.') }).strict(),
  z.object({ action: z.literal('review'), taskId: id.optional().describe('Omit for the single result in the current delivery.'), verdict: z.enum(['accepted','rework','needs_user']),
    evidence: z.array(shortText).min(1).max(32).describe('Assessment in order of the acceptance criteria shown by inspect.'),
    reason: shortText, goalAssessment: shortText.optional().describe('Combined assessment of the Goal when all its deliverables and current obligations are accounted for.') }).strict(),
  z.object({ action: z.literal('goal'), goalId: id, assessment: shortText.optional().describe('Provide only after comparing combined deliverables to the original purpose.') }).strict(),
  z.object({ action: z.literal('reconcile'), inputId: id, position: z.number().int().nonnegative() }).strict(),
])
export type AssistantCoordinate = z.infer<typeof AssistantCoordinateSchema>
export interface CommissionDisposition {
  inputId: string
  position: number
  goalId: string
  taskId?: string
  kind: CommissionItem['kind']
  purpose: string
  state: 'pending' | 'awaiting_answer' | 'running' | 'recorded' | 'done' | 'unknown' | 'blocked'
  evidence?: string
}

/** How long a requirement statement keeps applying. */
export const REQUIREMENT_SCOPES = ['invocation', 'task', 'goal', 'standing'] as const
export type RequirementScope = (typeof REQUIREMENT_SCOPES)[number]

export const RequirementInputSchema = z.object({
  /** Existing requirement id this statement corrects; omit for a new one. */
  supersedes: id.optional(),
  statement,
  scope: z.enum(REQUIREMENT_SCOPES),
  /** Verbatim user clause this statement was read from, when one exists. */
  quote: z.string().trim().min(1).max(6000).optional(),
  sourceMessageId: id.optional().describe('For an earlier user requirement, cite its original direct user message together with its exact quote.'),
}).strict().refine(input => !input.sourceMessageId || !!input.quote, 'sourceMessageId requires an exact user quote')
export type RequirementInput = z.infer<typeof RequirementInputSchema>

export const DelegationTaskCreateSchema = z.object({
  requestId: id.describe('Stable identity for this delegation intent. Reuse unchanged on retry.'),
  goalTitle: z.string().min(1).max(300).optional().describe('Title of a new Goal. Omit when attaching to an existing Goal.'),
  goalId: id.optional().describe('Existing Goal ID from task_create. Use the same Goal ID for related deliverable Tasks.'),
  successCriteria: z.array(z.string().min(1).max(2000)).max(32).optional().describe('Success criteria for a new Goal.'),
  title: z.string().min(1).max(300).describe('This independently acceptable result.'),
  scopeIn: z.array(z.string().min(1).max(2000)).max(32).optional().describe('Explicitly included content.'),
  scopeOut: z.array(z.string().min(1).max(2000)).max(32).optional().describe('Content the user excluded or must not be touched.'),
  requirements: z.array(RequirementInputSchema).max(64).optional().describe('What must hold for this result, each with its own scope.'),
  acceptance: z.array(z.string().min(1).max(2000)).max(32).optional().describe('Task-level acceptance conditions. Required before dispatch even when Goal successCriteria is present.'),
  deliverable: z.string().max(2000).optional().describe('Required form of the result, e.g. a self-contained HTML file.'),
  dependsOn: z.array(id).max(32).optional().describe('Tasks whose accepted result this one consumes.'),
}).strict().refine(input => !!input.goalTitle !== !!input.goalId, 'Provide a new goalTitle or an existing goalId')
  .refine(input => !input.goalId || input.successCriteria === undefined, 'Provide successCriteria only when creating a Goal')
export type DelegationTaskCreate = z.infer<typeof DelegationTaskCreateSchema>

export const DelegationTaskAmendSchema = z.object({
  requestId: id.describe('Stable identity for this change. Reuse unchanged on retry.'),
  taskId: id,
  requirements: z.array(RequirementInputSchema).max(64).optional().describe('Statements to add, or corrections via supersedes.'),
  acceptance: z.array(z.string().trim().min(1).max(2000)).min(1).max(32).optional().describe('Replace the Task acceptance criteria. Use this field to repair no_acceptance_criterion on the original Task.'),
  withdraw: z.array(id).max(64).optional().describe('Existing requirement ids this input withdraws.'),
  keep: z.array(id).max(64).optional().describe('Existing requirement ids this input explicitly leaves in force.'),
  dependsOn: z.array(id).max(32).optional().describe('Replace this Task’s prerequisite list. Use the Task IDs whose accepted results the next execution needs.'),
  reason: z.string().max(4000).optional(),
}).strict()
export type DelegationTaskAmend = z.infer<typeof DelegationTaskAmendSchema>

export const DelegationTaskQuerySchema = z.object({
  taskId: id.optional(),
  goalId: id.optional(),
  limit: z.number().int().min(1).max(50).optional(),
  checkReady: z.boolean().optional().describe('Also check execution preconditions for the named task. This never dispatches.'),
}).strict()
export type DelegationTaskQuery = z.infer<typeof DelegationTaskQuerySchema>

export const DelegationTaskControlSchema = z.object({
  requestId: id.describe('Stable identity for this control intent. Reuse unchanged on retry.'),
  taskIds: z.array(id).min(1).max(64).optional(),
  scope: z.literal('assistant').optional().describe('Terminate all currently open resident Assistant Tasks in this workspace. Omit taskIds.'),
  action: z.enum(['pause', 'resume', 'terminate']).describe('pause freezes new admission and is resumable; terminate closes admission and retries permanently.'),
  reason: z.string().max(2000).optional(),
}).strict().refine(input => input.scope ? !input.taskIds && input.action === 'terminate' : !!input.taskIds,
  'Provide taskIds, or scope=assistant with action=terminate')
export type DelegationTaskControl = z.infer<typeof DelegationTaskControlSchema>

export const DelegationTaskVerifySchema = z.object({
  requestId: id.describe('Stable identity for this review. Reuse unchanged on retry.'),
  taskId: id,
  expectedDefinitionVersion: z.number().int().positive().optional().describe('The Task definition version actually reviewed.'),
  expectedResult: z.object({ assignmentId: id, manifestRevision: z.number().int().positive() }).strict().optional()
    .describe('The exact Assignment and output manifest displayed when reviewing a Worker result.'),
  results: z.array(z.object({ criterionId: id, outcome: z.enum(['met', 'gap', 'undecided']),
    evidence: z.string().max(4000).optional() }).strict()).max(32).optional(),
  verdict: z.enum(['accepted', 'rework', 'needs_user']).describe('needs_user preserves the decision for the user instead of closing it.'),
  reason: z.string().max(4000).optional(),
}).strict()
export type DelegationTaskVerify = z.infer<typeof DelegationTaskVerifySchema>

export const DelegationTaskRetryDeliverySchema = z.object({ taskId: id, eventId: z.string().min(1).max(500), requestId: id }).strict()
export type DelegationTaskRetryDelivery = z.infer<typeof DelegationTaskRetryDeliverySchema>

/** Only an explicit control changes this record; execution and readiness never do. */
export type TaskControlAction = 'pause' | 'resume' | 'terminate'

export interface GoalView {
  id: string
  title: string
  successCriteria: string[]
  createdAt: number
  updatedAt: number
}

export interface AcceptanceCriterionView { id: string; statement: string }

export interface RequirementView {
  id: string
  taskId: string
  /** Per-requirement citation version; corrections append, never overwrite. */
  version: number
  statement: string
  scope: RequirementScope
  state: 'active' | 'superseded' | 'withdrawn'
  supersedes?: string
  supersededBy?: string
  quote?: string
  /** Trusted input that produced this version. */
  inputMessageId?: string
  createdAt: number
}

/** One trusted input's effect on a task definition. */
export interface ChangeView {
  id: string
  taskId: string
  requestId: string
  inputMessageId?: string
  reason?: string
  items: Array<{ requirementId: string; action: 'added' | 'replaced' | 'withdrawn' | 'kept'; version: number }>
  dependencies?: { before: string[]; after: string[] }
  acceptance?: { before: TaskRecordView['acceptance']; after: TaskRecordView['acceptance'] }
  /** Definition version this change produced. */
  producedVersion: number
  createdAt: number
}

export type AssignmentState = 'admitted' | 'queued' | 'running' | 'stopping' | 'stopped' | 'completed' | 'failed' | 'cancelled'

export interface AssignmentResultView {
  definitionVersion: number
  manifestRevision: number
  source: { messageId: string; sessionId: string }
  outputs: TaskOutputReference[]
}

export interface TaskResultNotificationView {
  eventId: string
  phase: 'pending' | 'delivering' | 'waiting' | 'delivered' | 'exhausted'
  attempts: number
  lastAttemptAt?: number
  nextAttemptAt?: number
  error?: string
}

export interface AssignmentView {
  learnedMethods?: Array<{ id: string; revision: number; reason: string; name?: string }>
  id: string
  taskId: string
  /** Definition version this assignment was admitted under. */
  definitionVersion: number
  /** Requirements admitted with it; later versions never apply silently. */
  requirementIds: string[]
  state: AssignmentState
  sessionId?: string
  inputMessageId?: string
  /** Host delegation receipt id once execution was handed to a Session. */
  delegationId?: string
  dispatchRequestId?: string
  /** Older direct dispatch callers can accept results recovered from the Worker Session. */
  requiresReportedResult?: boolean
  workerState?: AssistantDelegationReceipt['state']
  result?: AssignmentResultView
  resultNotification?: TaskResultNotificationView
  waitingFor?: AssistantDelegationReceipt['waitingFor']
  recoveryRequired?: boolean
  /** Latest delivery/consumption fact for a newer definition version. */
  definitionDelivery?: { version: number; phase: 'pending' | 'staged' | 'queued' | 'delivered' | 'consumed' | 'blocked'; at: number
    commandId?: string; input?: { sessionId: string; messageId: string }; error?: string }
  error?: string
  createdAt: number
  updatedAt: number
}

export interface ReadyView {
  taskId: string
  definitionVersion: number
  ready: boolean
  /** Concrete missing preconditions when `ready` is false. */
  missing: string[]
  /** Authority facts the check relied on. */
  authority: string[]
  checkedAt: number
}

export interface VerificationView {
  id: string
  taskId: string
  definitionVersion: number
  assignmentId?: string
  result?: AssignmentResultView
  verdict: 'accepted' | 'rework' | 'needs_user'
  results: Array<{ criterionId: string; outcome: 'met' | 'gap' | 'undecided'; evidence?: string }>
  reason?: string
  createdAt: number
}

export interface TaskRecordView {
  origin?: 'worker_dispatch' | 'historical_worker'
  id: string
  goalId: string
  title: string
  scopeIn: string[]
  scopeOut: string[]
  acceptance: AcceptanceCriterionView[]
  deliverable?: string
  dependsOn: string[]
  /** Monotonic per-task counter bumped only by a committed Change. */
  definitionVersion: number
  createdAt: number
  updatedAt: number
}

/**
 * Derived from persisted facts, never stored. Definition, execution and
 * acceptance progress are separate axes: "version 3 recorded while version 2 is
 * still executing" is a legal state and must not collapse into one label.
 */
export const TASK_STAGES = ['intake', 'ready', 'queued', 'running', 'stopping', 'paused', 'candidate_result', 'needs_user', 'accepted', 'rework', 'failed', 'cancelled'] as const
export type TaskStage = (typeof TASK_STAGES)[number]

export interface TaskProjectionView {
  task: TaskRecordView
  goal: GoalView
  requirements: RequirementView[]
  activeRequirements: RequirementView[]
  changes: ChangeView[]
  assignments: AssignmentView[]
  ready?: ReadyView
  control?: { taskId: string; action: TaskControlAction; at: number; requestId?: string; reason?: string; actor?: 'user' | 'assistant' }
  verification?: VerificationView
  stage: TaskStage
  /** Last progress statement observed in the currently executing assignment. */
  currentProgress?: string
  /** Newest recorded definition version. */
  definitionVersion: number
  /** Newest definition version an assignment actually consumed. */
  executedVersion?: number
  /** True when a newer definition exists that no assignment consumed yet. */
  definitionAheadOfExecution: boolean
}

export interface TaskPageView {
  goals?: Array<{ id: string; title: string; outstanding: CommissionDisposition[]; assessment?: string; ready: boolean }>
  observedAt: number
  items: TaskProjectionView[]
  counts: Partial<Record<TaskStage, number>>
  total: number
}

export interface TaskControlReceipt {
  taskId: string
  action: TaskControlAction
  previousAction?: TaskControlAction
  assignments?: Array<{ assignmentId: string; delegationId?: string; state: AssignmentState; recoveryRequired?: boolean; error?: string }>
}
export interface TaskControlResult { receipts: TaskControlReceipt[]; scope?: 'assistant'; capturedAt?: number }

/**
 * Dispatch request for one ready definition.
 *
 * The execution settings and any target Session are execution choices, not
 * requirements; the pinned goal quote can only come from a recorded
 * requirement, so a dispatch can never widen what the user authorized.
 */
export const DelegationTaskDispatchSchema = z.object({
  requestId: id.describe('Stable identity for this dispatch. Reuse unchanged on retry.'),
  expectedDefinitionVersion: z.number().int().positive().optional(),
  /** Present when continuing an already reviewed result within its own grant. */
  continuationOf: id.optional(),
  config: z.object({
    llmConnection: id.optional(), model: id.optional(),
    thinkingLevel: z.enum(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']).optional(),
    permissionMode: z.enum(['safe', 'ask', 'guarded', 'allow-all']).optional(),
    projectId: id.optional(), workingDirectory: z.string().min(1).max(4096).optional(),
  }).strict().default({}),
  targetSessionId: id.optional().describe('Continue an idle ordinary Session instead of creating one.'),
  goalQuote: z.string().min(1).max(6000).optional()
    .describe('Only used when it already exists as a recorded requirement quote.'),
}).strict()
export type DelegationTaskDispatch = z.infer<typeof DelegationTaskDispatchSchema>
