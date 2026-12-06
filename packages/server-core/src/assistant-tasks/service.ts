import { AssistantTaskStore } from './store'
import { checkReady, type ReadyFacts } from './ready'
import { countStages } from './stage'
import { AssistantTaskDispatcher, type TaskDispatchHost } from './dispatch'
import type {
  DelegationTaskAmend, DelegationTaskCreate, DelegationTaskControl, TaskControlResult, TaskPageView, TaskProjectionView, DelegationTaskQuery, DelegationTaskVerify, VerificationView,
} from '@phaneris/session-tools-core/task-delegation-contracts'

interface DefinitionAuthority {
  directUser: boolean
  inputContent?: string
  sources?: ReadonlyMap<string, string>
}

export interface TaskServiceHost {
  /** Current execution facts for the assignment this task would admit. */
  readyFacts(task: TaskProjectionView): Promise<ReadyFacts>
  /** Notify the panel that a task's definition, control or acceptance moved. */
  changed(taskId?: string): void
}

/**
 * Every requirement quote must be an excerpt of the input that defines the work.
 *
 * The Host knows which input it bound to the call, so it can check this; the
 * model cannot, and an invented quote would otherwise be stored as evidence of
 * something the user never asked for. Whitespace is collapsed before comparing:
 * a quote is a verbatim excerpt, not a paraphrase. When the Host supplies no
 * text (an internal caller that already validated), there is nothing to compare.
 */
function assertQuotesFromInput(requirements: readonly { quote?: string; sourceMessageId?: string }[] | undefined, inputContent: string | undefined, sources?: ReadonlyMap<string, string>): void {
  for (const requirement of requirements ?? []) {
    if (!requirement.quote) continue
    const source = requirement.sourceMessageId ? sources?.get(requirement.sourceMessageId) : inputContent
    if (source === undefined && !requirement.sourceMessageId) continue
    if (source?.replace(/\s+/g, ' ').includes(requirement.quote.replace(/\s+/g, ' ').trim())) continue
    throw new Error('task_authority: A requirement quote must be an excerpt of the user input that defines this work')
  }
}

/**
 * Delegation orchestration above the store.
 *
 * The Assistant states meaning; this service binds the trusted input, asks the
 * Host for current execution facts, and records versions, readiness and control
 * receipts. Execution stays in SessionManager and file versions stay in
 * Artifact; this layer only references them.
 */
export class AssistantTaskService {
  readonly store: AssistantTaskStore
  private dispatcher?: AssistantTaskDispatcher
  constructor(readonly workspace: { id: string; rootPath: string }, private readonly host: TaskServiceHost) {
    this.store = new AssistantTaskStore(workspace)
  }

  close(): void { this.store.close() }

  /** Execution adapter is installed by the Host that owns the Session runtime. */
  connect(host: TaskDispatchHost): AssistantTaskDispatcher {
    return this.dispatcher ??= new AssistantTaskDispatcher(this.store, host)
  }

  /**
   * A definition change, with the authority the Host vouches for.
   *
   * `inputContent` is the trusted text of the input being defined around. When
   * the Host supplies it, every requirement quote must be an excerpt of it: a
   * quote the user never wrote would otherwise be stored as evidence of
   * something they did not ask for. `assistant_context.prepare` enforced this
   * for its own requirements, so the delegation path has to hold the same line
   * before the old contract can be retired.
   */
  create(input: DelegationTaskCreate, inputMessageId: string | undefined, authority: DefinitionAuthority): TaskProjectionView {
    if (!authority.directUser) throw new Error('task_authority: only a direct user instruction can define new work')
    assertQuotesFromInput(input.requirements, authority.inputContent, authority.sources)
    const projection = this.store.create(input, inputMessageId)
    this.host.changed(projection.task.id)
    return projection
  }

  amend(input: DelegationTaskAmend, inputMessageId: string | undefined, authority: DefinitionAuthority): TaskProjectionView {
    if (!authority.directUser) throw new Error('task_authority: only a direct user instruction can change requirements')
    assertQuotesFromInput(input.requirements, authority.inputContent, authority.sources)
    const projection = this.store.amend(input, inputMessageId)
    this.host.changed(projection.task.id)
    return projection
  }

  /** Bounded read; `checkReady` additionally persists a precondition record. */
  async query(input: DelegationTaskQuery): Promise<TaskPageView> {
    // The readiness record is a Host fact, so a query that asks for it must
    // compute it against the current version rather than echo a stale verdict.
    if (input.checkReady && input.taskId) {
      const refreshed = await this.refreshReady(input.taskId)
      if (!refreshed) return { observedAt: Date.now(), items: [], counts: {}, total: 0 }
      return { observedAt: Date.now(), items: [refreshed], counts: countStages([refreshed]), total: 1 }
    }
    return this.store.list(input)
  }

  /** Recomputes and persists readiness for one task's current version. */
  async refreshReady(taskId: string): Promise<TaskProjectionView | undefined> {
    const projection = this.store.projection(taskId)
    if (!projection) return undefined
    return this.store.applyReady(checkReady(projection, await this.host.readyFacts(projection)))
  }

  control(input: DelegationTaskControl, actor?: 'user' | 'assistant', instructionAt?: number): TaskControlResult {
    const result = this.store.control(input, actor, instructionAt)
    for (const receipt of result.receipts) this.host.changed(receipt.taskId)
    return result
  }

  changed(taskId?: string) { this.host.changed(taskId) }

  ownWorker(...args: Parameters<AssistantTaskStore['ownWorker']>) {
    const binding = this.store.ownWorker(...args)
    this.host.changed(binding.taskId)
    return binding
  }

  verify(input: DelegationTaskVerify, assignmentId?: string, failedCheck?: VerificationView['failedCheck']): TaskProjectionView {
    const current = this.store.projection(input.taskId)
    if (!current) throw new Error(`Unknown task ${input.taskId}`)
    if (input.expectedDefinitionVersion !== undefined && input.expectedDefinitionVersion !== current.definitionVersion)
      throw new Error('Task definition version changed; refresh before recording the review')
    const latest = current.assignments.at(-1)
    const result = latest?.result?.definitionVersion === current.definitionVersion ? latest.result : undefined
    if (input.expectedResult && (!result || input.expectedResult.assignmentId !== latest?.id || input.expectedResult.manifestRevision !== result.manifestRevision))
      throw new Error('The result revision changed; open the current result before recording the review')
    if (input.verdict === 'accepted' && latest?.dispatchRequestId && latest.requiresReportedResult !== false && (!result || !input.expectedResult))
      throw new Error('Acceptance requires the completed result and its current manifest revision')
    if (input.verdict === 'accepted' && input.expectedDefinitionVersion !== undefined && current.task.acceptance.some(criterion =>
      !input.results?.some(item => item.criterionId === criterion.id && item.outcome === 'met')))
      throw new Error('Confirm each current acceptance criterion before accepting the task')
    const projection = this.store.recordVerification(input, current.definitionVersion, input.expectedResult?.assignmentId ?? assignmentId,
      input.expectedResult ? result : undefined, failedCheck)
    this.host.changed(projection.task.id)
    return projection
  }
}
