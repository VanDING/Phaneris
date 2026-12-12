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
const synthesis = z.boolean().optional().describe('Required with prerequisites. True when the delivered document combines their current findings, false when they are only reference material. Preserve audience restrictions.')
const findings = z.array(z.string().trim().min(1).max(640)).max(32).optional().describe('Short exact excerpts from the current file capturing the outcome of each amended requirement, including its values and qualifications.')
const prerequisites = z.array(outcome).max(32).optional().describe('For every work item in a multi-deliverable intake specify [] when independent or the earlier item titles / Task IDs whose signed results it consumes. Order alone creates no dependency.')
const transcription = z.array(shortText).min(1).max(32).optional().describe('Only literal wording the user designated as the body of this deliverable. Never put the instruction to the author, a label to analyze or a calculation request here. Omit for ordinary fact-grounded work.')
const watchedMaterial = z.discriminatedUnion('kind', [
  z.object({kind:z.literal('task'), id}).strict(),
  z.object({kind:z.literal('artifact'), sessionId:id, name:outcome}).strict(),
  z.object({kind:z.literal('attachment'), sessionId:id, name:outcome}).strict(),
  z.object({kind:z.literal('project_artifacts'), count:z.number().int().min(1).max(32)}).strict(),
])
export type WatchedMaterial = z.infer<typeof watchedMaterial>
const commissionItem = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('work'), title: outcome, instructions: statement, transcription, acceptance: z.array(shortText).min(1).max(32),
    after: prerequisites, synthesis,
    deliverableQuote: shortText.optional().describe('For a new deliverable on an existing Goal, quote the clause asking for that separate output, including who or what it modifies. Adding content to an existing file uses change with its taskId.'),
    additionalTo: z.array(id).max(32).optional().describe('Existing Tasks in this Goal alongside which this distinct output is requested. Use after for an output whose content you need.'),
    personalReview: z.boolean().optional().describe('True only when the user explicitly retains final review of this deliverable. A private audience alone is a delivery constraint.'),
    personalReviewQuote: shortText.optional().describe('Exact words reserving approval or review to the user when personalReview is true.'),
    skillSlugs: z.array(id).max(32).optional(),
    sources: z.array(id).max(32).optional().describe('Authorized workspace sources needed for this assignment.'),
    attachmentIds: z.array(id).max(16).optional().describe('In a multi-part commission select only the supplied files this Worker needs.'),
    answers: z.array(z.number().int().positive()).max(32).optional().describe('Numbers of user clarifications applicable to this part of a multi-part commission.'),
    learnedMethods: z.array(z.object({ id, revision: z.number().int().positive(), reason: shortText })).max(8).optional() }).strict(),
  z.object({ kind: z.literal('change'), taskId: id, instructions: statement.describe('Only the new requirements that the current user instruction assigns to this specific Task. Previously agreed work stays in force.'),
    changeQuote: shortText.optional().describe('Exact later instruction for this same file when the current message also expressly preserves its original definition. Changes to other files cannot override a keep instruction.'),
    supersedes: id.optional(), after: prerequisites.describe('Signed sources to add or retain on this Task. Existing dependencies continue across an amendment.'),
    removeAfter: z.object({ taskIds: z.array(id).min(1).max(32), quote: shortText }).strict().optional().describe('Only when the current user instruction withdraws or replaces sources. Name the existing prerequisite IDs to remove and quote the instruction changing the source scope.'),
    synthesis, transcription: z.array(shortText).max(32).optional().describe('Only replacement body text that the user actually asked to copy. Keep calculation and revision instructions in instructions. An empty list explicitly switches to synthesis.'), acceptance: z.array(shortText).min(1).max(32).optional() }).strict(),
  z.object({ kind: z.literal('keep'), taskId: id }).strict().describe('The user wants this Task to carry on in its original version. A separate change to the combined output or another Task leaves this Task untouched.'),
  z.object({ kind: z.literal('control'), taskId:id, action:z.enum(['pause','resume','terminate']), reason:shortText }).strict(),
  z.object({kind:z.literal('watch'),purpose:shortText,authorizationQuote:shortText,materials:z.array(watchedMaterial).min(1).max(32), expiresAt:z.number().int().positive().optional(),mandateId:id.optional()}).strict(),
  z.object({ kind: z.literal('native'), capability: id, value: z.unknown(), purpose: shortText }).strict(),
  z.object({ kind: z.literal('reply'), purpose: shortText,
    evidenceTerms:z.array(z.string().trim().min(1).max(160)).min(1).max(12).optional()
      .describe('Known names, values or identifiers the user must receive in this reply. Include only facts grounded in available evidence.') }).strict(),
  z.object({ kind: z.literal('clarify'), purpose: shortText,
    afterAnswer: z.number().int().positive().optional().describe('Only for a different missing decision discovered after a prior dialog on the same input. Give the number of that completed answer.'),
    requiredBeforeSources: shortText.optional().describe('Only to interrupt for a dependent deliverable before its prerequisite evidence arrives. Quote the direct user instruction explicitly requiring the decision at that earlier point.'),
    blockAllBecause: shortText.optional().describe('When holding several independent deliverables, identify the business decision needed by every part. A single requested deliverable may wait for its own required input.'),
    forWork: z.array(outcome).max(32).optional()
    .describe('Titles of work items waiting for this business decision. Other items may start immediately.') }).strict(),
])
export const CommissionIntakeSchema = z.object({ action: z.literal('intake'), goal: outcome,
  goalId: id.optional().describe('Existing Goal when extending it.'),
  remainingQuote: shortText.optional().describe('If this same direct input already has receipts, append the omitted obligations by quoting their exact clause. Submit only the missing items and retain the original Goal. Existing effects cannot be replaced.'),
  items: z.array(commissionItem).min(1).max(32) }).strict()
export type CommissionIntake = z.infer<typeof CommissionIntakeSchema>
export type CommissionItem = CommissionIntake['items'][number]
export const AssistantCoordinateSchema = z.discriminatedUnion('action', [
  CommissionIntakeSchema,
  z.object({action:z.literal('cancel_watch'),inputId:id,position:z.number().int().nonnegative()}).strict(),
  z.object({action:z.literal('resolve'), inputId:id, source:z.enum(['original','current']),
    quote:shortText.describe('Words from the original instruction or latest direct user reply that actually settle the open decision.')}).strict(),
  z.object({ action: z.literal('inspect'), taskId: id.optional().describe('Omit for the single result in the current delivery.') }).strict(),
  z.object({ action: z.literal('review'), taskId: id.optional().describe('Omit for the single result in the current delivery.'), verdict: z.enum(['accepted','rework','needs_user']),
    evidence: z.array(shortText).min(1).max(32).describe('Assessment in order of the acceptance criteria shown by inspect.'),
    findings, coverage:z.array(z.union([
      z.object({finding:z.number().int().positive(),passages:z.array(z.string().regex(/^F[1-9]\d*L[1-9]\d*$/)).min(1).max(32)}).strict(),
      z.object({finding:z.number().int().positive(),quote:shortText}).strict(),
    ])).max(64).optional().describe('For each paraphrased signed finding, select supporting passage IDs shown by inspect or quote the exact corresponding destination text.'),
    reason: shortText, goalAssessment: shortText.optional().describe('Combined assessment of the Goal when all its deliverables and current obligations are accounted for.') }).strict(),
  z.object({ action: z.literal('goal'), goalId: id.optional().describe('Omit on a direct user turn to find recent Goals and Tasks in this project. Supply the ID to read or assess a particular Goal.'),
    assessment: shortText.optional().describe('Provide only after comparing combined deliverables to the original purpose.'),
    userReply: shortText.optional().describe('On a background Goal review, supply only an answer, correction or newly confirmed outcome still owed to the user. Include it with the assessment. The Host publishes it once.') }).strict(),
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
  goalId: id.optional().describe('Existing Goal ID from assistant_coordinate or task_query. Use the same Goal ID for related deliverable Tasks.'),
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
  beforeTaskId: id.optional().describe('Continue the task list before the last returned task.'),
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
  findings,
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
    /** Last revision the worker processed before this delivery replaced its receipt. */
    previouslyConsumedVersion?: number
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
  findings?: string[]
  prerequisiteReviews?: Record<string,string>
  failedCheck?: 'transcription' | 'synthesis'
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

export interface AssistantWorkspaceTaskSummary {
  counts: Partial<Record<TaskStage, number>>
  currentWorkerSessionIds: string[]
}

export interface TaskPageView {
  /** All tasks, independent of this page's limit and cursor. Present on the workspace overview. */
  workspaceSummary?: AssistantWorkspaceTaskSummary
  nextBeforeTaskId?: string
  watches?: Array<{ inputId: string; position: number; goalId: string; purpose: string; state: 'active' | 'expired' | 'revoked' | 'delivered'; expiresAt: number | null }>
  goals?: Array<{ id: string; title: string; outstanding: CommissionDisposition[]; assessment?: string; waitingFor?: string; ready: boolean }>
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
