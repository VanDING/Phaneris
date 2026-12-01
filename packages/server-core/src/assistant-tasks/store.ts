import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import type { AssistantDelegationReceipt, AssistantDispatch, AssistantTaskBinding } from '@phaneris/session-tools-core/delegation-contracts'
import { canonicalJson } from '@phaneris/shared/durable-runtime/identity'
import type {
  DelegationTaskAmend, AssignmentResultView, AssignmentView, ChangeView, DelegationTaskCreate, GoalView, ReadyView, RequirementInput, RequirementView,
  TaskControlAction, DelegationTaskControl, TaskControlResult, TaskPageView, TaskProjectionView, DelegationTaskQuery, TaskRecordView,
  DelegationTaskVerify, VerificationView,
} from '@phaneris/session-tools-core/task-delegation-contracts'
import { countStages, projectTask } from './stage'
import type { ApprovalInput, ApprovalRecord, MandateInput, MandateRecord } from './authority'
import { openSqliteDatabase, type SqliteDatabase } from '../runtime/sqlite'

import { readAssistantMemoryPolicy } from '@phaneris/shared/workspaces'

export interface TaskLearningEvent {
  id: string
  taskId: string
  sessionId: string | null
  messageId: string
  definitionVersion: number
  kind: 'correction' | 'review'
}
const SCHEMA_VERSION = 5

/**
 * The single writer of delegation definitions in a workspace.
 *
 * Identity, definition versions, requirement history, assignment admission,
 * control receipts and verification decisions all commit here, so a crash can
 * never leave two of them disagreeing. Execution facts stay in the Runtime and
 * file versions stay in Artifact; this store only references them.
 */
export class AssistantTaskStore {
  private readonly db: SqliteDatabase
  private writing = false
  constructor(readonly workspace: { id: string; rootPath: string }) {
    const path = join(workspace.rootPath, 'assistant', 'tasks.db')
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    this.db = openSqliteDatabase(path)
    try {
      this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000')
      this.migrate()
      const owner = this.db.prepare('SELECT workspace_id FROM owner WHERE singleton=1').get() as { workspace_id: string } | undefined
      if (!owner) this.db.prepare('INSERT INTO owner (singleton, workspace_id) VALUES (1, ?)').run(workspace.id)
      else if (owner.workspace_id !== workspace.id) throw new Error('Assistant task database belongs to another workspace')
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  private migrate(): void {
    const current = (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    if (current > SCHEMA_VERSION) throw new Error(`Assistant task schema ${current} is newer than supported ${SCHEMA_VERSION}`)
    if (current >= SCHEMA_VERSION) return
    if (current === 0) this.db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS owner (singleton INTEGER PRIMARY KEY, workspace_id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS goals (id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, goal_id TEXT NOT NULL, definition_version INTEGER NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS requirements (id TEXT PRIMARY KEY, task_id TEXT NOT NULL, version INTEGER NOT NULL, state TEXT NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS changes (id TEXT PRIMARY KEY, task_id TEXT NOT NULL, request_id TEXT NOT NULL UNIQUE, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS assignments (id TEXT PRIMARY KEY, task_id TEXT NOT NULL, state TEXT NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS ready (task_id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS controls (task_id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS verifications (id TEXT PRIMARY KEY, task_id TEXT NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS requests (request_id TEXT PRIMARY KEY, kind TEXT NOT NULL, result TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS mandates (id TEXT PRIMARY KEY, action TEXT NOT NULL, target TEXT NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS approvals (id TEXT PRIMARY KEY, action TEXT NOT NULL, target TEXT NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS mandates_action_target ON mandates (action, target);
      CREATE INDEX IF NOT EXISTS approvals_action_target ON approvals (action, target);
      CREATE INDEX IF NOT EXISTS requirements_task ON requirements (task_id, version);
      CREATE INDEX IF NOT EXISTS changes_task ON changes (task_id);
      CREATE INDEX IF NOT EXISTS assignments_task ON assignments (task_id);
      CREATE INDEX IF NOT EXISTS verifications_task ON verifications (task_id);
      PRAGMA user_version=1;
      COMMIT;`)
    // v2 · record which trusted input produced a request, so one input cannot
    // define the same kind of work twice under a fresh request id.
    if (current < 2) this.db.exec(`BEGIN IMMEDIATE;
      ALTER TABLE requests ADD COLUMN input_message_id TEXT;
      CREATE INDEX IF NOT EXISTS requests_input_kind ON requests (input_message_id, kind);
      PRAGMA user_version=2;
      COMMIT;`)
    if (current < 3) this.db.exec(`BEGIN IMMEDIATE;
      ALTER TABLE requests ADD COLUMN intent_key TEXT NOT NULL DEFAULT '';
      UPDATE requests SET intent_key=json_extract(result,'$.task.id') WHERE kind='amend';
      CREATE INDEX IF NOT EXISTS requests_input_intent ON requests(input_message_id, kind, intent_key);
      CREATE INDEX IF NOT EXISTS tasks_goal ON tasks(goal_id);
      PRAGMA user_version=3;
      COMMIT;`)
    if (current < 4) this.db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE learning_events (id TEXT PRIMARY KEY, body TEXT NOT NULL, next_at INTEGER NOT NULL);
      CREATE INDEX learning_events_pending ON learning_events(next_at);
      PRAGMA user_version=4;
      COMMIT;`)
    if (current < 5) this.db.exec(`BEGIN IMMEDIATE;
      ALTER TABLE learning_events ADD COLUMN failures INTEGER NOT NULL DEFAULT 0;
      PRAGMA user_version=5;
      COMMIT;`)
  }

  private recordLearningEvent(event: TaskLearningEvent): void {
    if (readAssistantMemoryPolicy(this.workspace).learning === 'automatic')
      this.db.prepare('INSERT INTO learning_events(id,body,next_at) VALUES(?,?,?)').run(event.id, JSON.stringify(event), Date.now())
  }

  nextLearningEventAt(): number | undefined {
    const row = this.db.prepare('SELECT MIN(next_at) AS due FROM learning_events WHERE failures<3').get() as {due: number | null}
    return row.due ?? undefined
  }

  pendingLearningEvents(): TaskLearningEvent[] {
    const rows = this.db.prepare('SELECT body FROM learning_events WHERE failures<3 AND next_at<=? ORDER BY next_at,rowid LIMIT 32').all(Date.now()) as {body: string}[]
    return rows.map(row => JSON.parse(row.body) as TaskLearningEvent)
  }

  settleLearningEvent(id: string, retry = false): void {
    if (retry) this.db.prepare('UPDATE learning_events SET failures=failures+1, next_at=? WHERE id=?').run(Date.now() + 60000, id)
    else this.db.prepare('DELETE FROM learning_events WHERE id=?').run(id)
  }

  verificationForAssignment(id: string): VerificationView | undefined {
    const row = this.db.prepare("SELECT body FROM verifications WHERE json_extract(body,'$.assignmentId')=? ORDER BY rowid DESC LIMIT 1").get(id) as { body: string } | undefined
    return row ? JSON.parse(row.body) as VerificationView : undefined
  }

  verification(id: string): VerificationView | undefined { return this.body<VerificationView>('verifications', id) }

  close(): void { this.db.close() }

  /**
   * The same trusted request id returns its original result.
   *
   * A request id alone is not enough: a model that retries with a fresh id
   * would create a second Task from one user input, which the user never asked
   * for. The idempotency key is therefore the trusted input plus the semantic
   * action it performs, and a replay under a new request id returns the
   * original result rather than producing another one.
   */
  private replay<T>(requestId: string, kind: string, inputMessageId: string | undefined, produce: () => T, intentKey = ''): T {
    const prior = this.db.prepare('SELECT kind, result, intent_key FROM requests WHERE request_id=?').get(requestId) as { kind: string; result: string; intent_key: string } | undefined
    if (prior) {
      if (prior.kind !== kind) throw new Error(`Request id ${requestId} was already used for a ${prior.kind} change`)
      if (prior.intent_key !== intentKey) throw new Error(`Request id ${requestId} was already used for a different target`)
      return JSON.parse(prior.result) as T
    }
    if (inputMessageId) {
      const sameInput = this.db.prepare('SELECT result FROM requests WHERE input_message_id=? AND kind=? AND intent_key=?')
        .get(inputMessageId, kind, intentKey) as { result: string } | undefined
      if (sameInput) return JSON.parse(sameInput.result) as T
    }
    return produce()
  }

  private transaction<T>(fn: () => T): T {
    // Synchronous nested definition/control operations join the owner's commit.
    if (this.writing) return fn()
    this.db.exec('BEGIN IMMEDIATE')
    this.writing = true
    try { const result = fn(); this.db.exec('COMMIT'); return result }
    catch (error) { try { this.db.exec('ROLLBACK') } catch { /* preserve the original failure */ } throw error }
    finally { this.writing = false }
  }

  private body<T>(table: string, id: string, column = 'id'): T | undefined {
    const row = this.db.prepare(`SELECT body FROM ${table} WHERE ${column}=?`).get(id) as { body: string } | undefined
    return row ? JSON.parse(row.body) as T : undefined
  }
  private bodies<T>(table: string, taskId: string, order = 'rowid'): T[] {
    return (this.db.prepare(`SELECT body FROM ${table} WHERE task_id=? ORDER BY ${order}`).all(taskId) as Array<{ body: string }>)
      .map(row => JSON.parse(row.body) as T)
  }

  /** Latest decision wins for display; the table keeps every earlier review. */
  private latestVerification(taskId: string): VerificationView | undefined {
    const row = this.db.prepare('SELECT body FROM verifications WHERE task_id=? ORDER BY rowid DESC LIMIT 1').get(taskId) as { body: string } | undefined
    return row ? JSON.parse(row.body) as VerificationView : undefined
  }

  createdTaskIds(inputMessageId: string): string[] {
    const rows = this.db.prepare("SELECT json_extract(result,'$.task.id') AS id FROM requests WHERE input_message_id=? AND kind='create' AND intent_key NOT LIKE 'dispatch:%'")
      .all(inputMessageId) as Array<{ id: string }>
    return rows.map(row => row.id)
  }

  admissionControl(taskId: string): TaskControlAction | 'missing' | undefined {
    const row = this.db.prepare("SELECT json_extract(c.body,'$.action') AS action FROM tasks t LEFT JOIN controls c ON c.task_id=t.id WHERE t.id=?")
      .get(taskId) as { action: TaskControlAction | null } | undefined
    return row ? row.action ?? undefined : 'missing'
  }

  pendingDispatches(): AssignmentView[] {
    return (this.db.prepare("SELECT body FROM assignments WHERE state='admitted' AND json_extract(body,'$.dispatchRequestId') IS NOT NULL").all() as Array<{ body: string }>)
      .map(row => JSON.parse(row.body) as AssignmentView)
  }

  /** Commit a dispatch's Task, Assignment and any historical hold together,
   * before the separate Worker journal can create a Session or submit input. */
  ownWorker(receipt: Pick<AssistantDelegationReceipt, 'requestId' | 'originMessageId' | 'fingerprint' | 'createdAt'>,
    title: string, request?: AssistantDispatch, historicalId?: string): AssistantTaskBinding {
    return this.transaction(() => {
      const key = createHash('sha256').update(receipt.requestId).digest('hex')
      const known = historicalId ? this.assignmentForDelegation(historicalId) : undefined
      const owner = known && this.admissionControl(known.taskId) !== 'missing' ? known : undefined
      const definition = owner ? this.assertProjection(owner.taskId) : this.create({
        requestId: 'worker-owner:' + key, goalTitle: title, title,
        requirements: request?.goalQuote ? [{ statement: request.title, scope: 'task', quote: request.goalQuote }] : [],
        acceptance: request?.acceptanceCriteria,
      }, receipt.originMessageId, { ...receipt, historical: !!historicalId })
      const taskId = definition.task.id
      const assignmentId = owner?.id ?? 'asg-' + key
      if (!this.body<AssignmentView>('assignments', assignmentId)) this.recordAssignment({
        id: assignmentId, taskId, dispatchRequestId: receipt.requestId, delegationId: historicalId,
        definitionVersion: definition.definitionVersion, state: 'admitted',
        requirementIds: definition.activeRequirements.map(item => item.id), createdAt: receipt.createdAt, updatedAt: Date.now(),
      })
      if (historicalId && !this.admissionControl(taskId)) this.control({ requestId: 'legacy-hold:' + key,
        taskIds: [taskId], action: 'pause', reason: 'Historical Worker receipt recovered without a Task binding; review before resuming.' })
      return { taskId, assignmentId, definitionVersion: owner?.definitionVersion ?? definition.definitionVersion }
    })
  }

  projection(taskId: string): TaskProjectionView | undefined {
    const task = this.body<TaskRecordView>('tasks', taskId)
    const goal = task && this.body<GoalView>('goals', task.goalId)
    if (!task || !goal) return undefined
    const requirements = this.bodies<RequirementView>('requirements', taskId, 'version')
    return projectTask({ task, goal, requirements, activeRequirements: requirements.filter(item => item.state === 'active'),
      changes: this.bodies<ChangeView>('changes', taskId), assignments: this.bodies<AssignmentView>('assignments', taskId),
      ready: this.body<ReadyView>('ready', taskId, 'task_id'),
      control: this.body<NonNullable<TaskProjectionView['control']>>('controls', taskId, 'task_id'),
      verification: this.latestVerification(taskId), definitionVersion: task.definitionVersion })
  }

  private assertProjection(taskId: string): TaskProjectionView {
    const projection = this.projection(taskId)
    if (!projection) throw new Error(`Task ${taskId} vanished while committing`)
    return projection
  }

  list(input: DelegationTaskQuery & { taskIds?: readonly string[] }): TaskPageView {
    // A single-task read must address exactly that record; falling back to the
    // full list here would make the query cost scale with workspace history.
    const single = input.taskId ?? input.taskIds?.length === 1 ? input.taskId ?? input.taskIds?.[0] : undefined
    const rows = (single
      ? this.db.prepare('SELECT id FROM tasks WHERE id=?').all(single)
      : input.taskIds?.length
        ? this.db.prepare(`SELECT id FROM tasks WHERE id IN (${input.taskIds.map(() => '?').join(',')}) ORDER BY rowid DESC`).all(...input.taskIds)
        : input.goalId
          ? this.db.prepare('SELECT id FROM tasks WHERE goal_id=? ORDER BY rowid DESC LIMIT ?').all(input.goalId, input.limit ?? 50)
          : this.db.prepare('SELECT id FROM tasks ORDER BY rowid DESC LIMIT ?').all(input.limit ?? 50)) as Array<{ id: string }>
    const items = rows.map(row => this.projection(row.id)).filter((item): item is TaskProjectionView => !!item)
    return { observedAt: Date.now(), items, counts: countStages(items), total: items.length }
  }

  recentlyUserControlledTaskIds(limit: number): string[] {
    return (this.db.prepare("SELECT task_id FROM controls WHERE json_extract(body, '$.actor')='user' ORDER BY json_extract(body, '$.at') DESC LIMIT ?")
      .all(limit) as Array<{ task_id: string }>).map(row => row.task_id)
  }

  /**
   * Commits a Goal, a Task, its first requirement versions and the Change that
   * produced them, in one transaction. An unclear target must be resolved before
   * this is called; nothing here invents a task out of a greeting.
   */
  create(input: DelegationTaskCreate, inputMessageId?: string, dispatch?: { fingerprint: string; createdAt: number; historical?: boolean }): TaskProjectionView {
    const intentKey = dispatch ? 'dispatch:' + dispatch.fingerprint : input.goalId ? canonicalJson([input.goalId, input.title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()]) : ''
    return this.replay(input.requestId, 'create', inputMessageId, () => this.transaction(() => {
      if (!!input.goalTitle === !!input.goalId) throw new Error('Provide a new goalTitle or an existing goalId')
      const now = dispatch?.createdAt ?? Date.now(), goalId = input.goalId ?? `goal-${randomUUID()}`, taskId = `task-${randomUUID()}`
      for (const dependency of input.dependsOn ?? []) if (!this.body<TaskRecordView>('tasks', dependency)) throw new Error(`Unknown dependency task ${dependency}`)
      if (input.goalId) {
        if (!this.body<GoalView>('goals', goalId)) throw new Error(`Unknown Goal ${goalId}`)
      } else {
        const goal: GoalView = { id: goalId, title: input.goalTitle!, successCriteria: input.successCriteria ?? [], createdAt: now, updatedAt: now }
        this.db.prepare('INSERT INTO goals (id, body) VALUES (?, ?)').run(goalId, JSON.stringify(goal))
      }
      const task: TaskRecordView = { id: taskId, goalId, title: input.title, scopeIn: input.scopeIn ?? [], scopeOut: input.scopeOut ?? [],
        origin: dispatch ? dispatch.historical ? 'historical_worker' : 'worker_dispatch' : undefined,
        acceptance: (input.acceptance ?? []).map((statement, index) => ({ id: `ac-${index + 1}`, statement })),
        deliverable: input.deliverable, dependsOn: input.dependsOn ?? [], definitionVersion: 1, createdAt: now, updatedAt: now }
      this.db.prepare('INSERT INTO tasks (id, goal_id, definition_version, body) VALUES (?, ?, 1, ?)').run(taskId, goalId, JSON.stringify(task))
      const items: ChangeView['items'] = []
      this.writeRequirements(taskId, input.requirements ?? [], inputMessageId, now, items)
      const change: ChangeView = { id: `chg-${randomUUID()}`, taskId, requestId: input.requestId,
        inputMessageId, items, producedVersion: 1, createdAt: now }
      this.db.prepare('INSERT INTO changes (id, task_id, request_id, body) VALUES (?, ?, ?, ?)').run(change.id, taskId, input.requestId, JSON.stringify(change))
      const projection = this.assertProjection(taskId)
      this.db.prepare('INSERT INTO requests (request_id, kind, result, input_message_id, intent_key) VALUES (?, ?, ?, ?, ?)')
        .run(input.requestId, 'create', JSON.stringify(projection), inputMessageId ?? null, intentKey)
      return projection
    }), intentKey)
  }

  /** Versions requirements and prerequisites together. */
  amend(input: DelegationTaskAmend, inputMessageId?: string): TaskProjectionView {
    const intentKey = input.acceptance ? canonicalJson([input.taskId, input.acceptance]) : input.taskId
    return this.replay(input.requestId, 'amend', inputMessageId, () => this.transaction(() => {
      const task = this.body<TaskRecordView>('tasks', input.taskId)
      if (!task) throw new Error(`Unknown task ${input.taskId}`)
      if (this.body<{ action: TaskControlAction }>('controls', input.taskId, 'task_id')?.action === 'terminate')
        throw new Error('A terminated task cannot change requirements')
      const dependsOn = input.dependsOn === undefined ? task.dependsOn : [...new Set(input.dependsOn)]
      const dependencies = dependsOn.length !== task.dependsOn.length || dependsOn.some(id => !task.dependsOn.includes(id))
        ? { before: task.dependsOn, after: dependsOn } : undefined
      if (dependencies) {
        const outstanding = this.bodies<AssignmentView>('assignments', task.id).some(assignment =>
          assignment.recoveryRequired || ['admitted', 'queued', 'running', 'stopping', 'stopped'].includes(assignment.state))
        if (outstanding) throw new Error('Settle the current Assignment before changing the Task prerequisites')
        const pending = [...dependsOn], checked = new Set<string>()
        while (pending.length) {
          const id = pending.pop()!
          if (id === task.id) throw new Error(`Task prerequisite cycle includes ${task.id}`)
          if (checked.has(id)) continue
          checked.add(id)
          const prerequisite = this.body<TaskRecordView>('tasks', id)
          if (!prerequisite) throw new Error(`Unknown dependency task ${id}`)
          pending.push(...prerequisite.dependsOn)
        }
      }
      const now = Date.now(), items: ChangeView['items'] = [], existing = this.bodies<RequirementView>('requirements', input.taskId, 'version')
      const active = (requirementId: string): RequirementView => {
        const requirement = existing.find(item => item.id === requirementId)
        if (!requirement) throw new Error(`Unknown requirement ${requirementId}`)
        if (requirement.state !== 'active') throw new Error(`Requirement ${requirementId} is already ${requirement.state}`)
        return requirement
      }
      for (const requirementId of input.keep ?? []) items.push({ requirementId: active(requirementId).id, action: 'kept', version: active(requirementId).version })
      for (const requirementId of input.withdraw ?? []) {
        const requirement = active(requirementId)
        this.writeRequirementState(requirement, 'withdrawn')
        items.push({ requirementId, action: 'withdrawn', version: requirement.version })
      }
      this.writeRequirements(input.taskId, input.requirements ?? [], inputMessageId, now, items)
      const acceptance = input.acceptance && (input.acceptance.length !== task.acceptance.length
        || input.acceptance.some((statement, index) => statement !== task.acceptance[index]?.statement))
        ? { before: task.acceptance, after: input.acceptance.map((statement, index) => ({ id: `ac-v${task.definitionVersion + 1}-${index + 1}`, statement })) } : undefined
      if (!items.length && !dependencies && !acceptance) throw new Error('A task change must update acceptance, prerequisites or requirements')
      const version = task.definitionVersion + 1
      this.db.prepare('UPDATE tasks SET definition_version=?, body=? WHERE id=?')
        .run(version, JSON.stringify({ ...task, acceptance: acceptance?.after ?? task.acceptance, dependsOn: dependencies?.after ?? task.dependsOn, definitionVersion: version, updatedAt: now }), task.id)
      const change: ChangeView = { id: `chg-${randomUUID()}`, taskId: task.id, requestId: input.requestId, inputMessageId,
        reason: input.reason, items, dependencies, acceptance, producedVersion: version, createdAt: now }
      this.db.prepare('INSERT INTO changes (id, task_id, request_id, body) VALUES (?, ?, ?, ?)').run(change.id, change.taskId, change.requestId, JSON.stringify(change))
      if (inputMessageId && (acceptance || items.some(item => item.action !== 'kept')))
        this.recordLearningEvent({ id: change.id, kind: 'correction', taskId: task.id, definitionVersion: version, sessionId: null, messageId: inputMessageId })
      const projection = this.assertProjection(task.id)
      this.db.prepare('INSERT INTO requests (request_id, kind, result, input_message_id, intent_key) VALUES (?, ?, ?, ?, ?)')
        .run(input.requestId, 'amend', JSON.stringify(projection), inputMessageId ?? null, intentKey)
      return projection
    }), intentKey)
  }

  private writeRequirementState(requirement: RequirementView, state: RequirementView['state'], supersededBy?: string): void {
    const updated: RequirementView = { ...requirement, state, ...(supersededBy ? { supersededBy } : {}) }
    this.db.prepare('UPDATE requirements SET state=?, body=? WHERE id=?').run(state, JSON.stringify(updated), requirement.id)
  }

  private writeRequirements(taskId: string, inputs: readonly RequirementInput[], inputMessageId: string | undefined, now: number, items: ChangeView['items']): void {
    let version = this.bodies<RequirementView>('requirements', taskId).reduce((highest, item) => Math.max(highest, item.version), 0)
    for (const input of inputs) {
      const replacement = input.supersedes ? this.bodies<RequirementView>('requirements', taskId).find(item => item.id === input.supersedes) : undefined
      if (input.supersedes && !replacement) throw new Error(`Unknown requirement ${input.supersedes}`)
      if (replacement && replacement.state !== 'active') throw new Error(`Requirement ${input.supersedes} is already ${replacement.state}`)
      const requirement: RequirementView = { id: `req-${randomUUID()}`, taskId, version: ++version, statement: input.statement,
        scope: input.scope, state: 'active', supersedes: replacement?.id, quote: input.quote, inputMessageId: input.sourceMessageId ?? inputMessageId, createdAt: now }
      this.db.prepare('INSERT INTO requirements (id, task_id, version, state, body) VALUES (?, ?, ?, ?, ?)')
        .run(requirement.id, taskId, requirement.version, 'active', JSON.stringify(requirement))
      if (replacement) this.writeRequirementState(replacement, 'superseded', requirement.id)
      items.push({ requirementId: requirement.id, action: replacement ? 'replaced' : 'added', version: requirement.version })
    }
  }

  /** Persists a precondition record and returns the projection that reflects it. */
  applyReady(check: ReadyView): TaskProjectionView {
    this.recordReady(check)
    return this.assertProjection(check.taskId)
  }

  /** Records a precondition check outcome; never dispatches and never edits a definition. */
  private recordReady(check: ReadyView): ReadyView {
    this.db.prepare('INSERT INTO ready (task_id, body) VALUES (?, ?) ON CONFLICT(task_id) DO UPDATE SET body=?')
      .run(check.taskId, JSON.stringify(check), JSON.stringify(check))
    return check
  }

  /** One durable control receipt per task; latest wins, idempotent by request id. */
  control(input: DelegationTaskControl, actor?: 'user' | 'assistant', instructionAt?: number): TaskControlResult {
    const intentKey = input.scope ? 'terminate:assistant' : ''
    const outcome = this.replay<TaskControlResult>(input.requestId, 'control', undefined, () => this.transaction(() => {
      const receipts: TaskControlResult['receipts'] = []
      // Select inside the same write transaction as the receipts. A replay
      // uses the original target set even if later work has arrived.
      const targets = input.scope === 'assistant' ? (this.db.prepare(`
        SELECT t.id FROM tasks t LEFT JOIN controls c ON c.task_id=t.id
        LEFT JOIN verifications v ON v.rowid=(SELECT rowid FROM verifications WHERE task_id=t.id ORDER BY rowid DESC LIMIT 1)
        WHERE (json_extract(c.body,'$.action') IS NOT 'terminate' OR EXISTS (
          SELECT 1 FROM assignments a WHERE a.task_id=t.id AND (a.state IN ('admitted','queued','running','stopping','stopped')
            OR json_extract(a.body,'$.recoveryRequired')=1)))
          AND (json_extract(v.body,'$.verdict') IS NOT 'accepted' OR json_extract(v.body,'$.definitionVersion') IS NOT t.definition_version)
          AND (? IS NULL OR (json_extract(t.body,'$.createdAt')<=?
            AND (json_extract(c.body,'$.actor') IS NOT 'user' OR json_extract(c.body,'$.at')<?)))
        ORDER BY t.rowid`).all(instructionAt ?? null, instructionAt ?? null, instructionAt ?? null) as Array<{ id: string }>).map(row => row.id) : input.taskIds!
      for (const taskId of new Set(targets)) {
        if (!this.body<TaskRecordView>('tasks', taskId)) {
          const owner = this.assignmentForDelegation(taskId)
          throw new Error(owner ? `Worker receipt ${taskId} belongs to Task ${owner.taskId}; use that Task ID` : `Unknown task ${taskId}`)
        }
        const previous = this.body<{ action: TaskControlAction }>('controls', taskId, 'task_id')?.action
        if (previous === 'terminate' && input.action !== 'terminate') throw new Error(`Task ${taskId} is terminated; it cannot be paused or resumed`)
        const record = { taskId, action: input.action, requestId: input.requestId, at: Date.now(), reason: input.reason, actor }
        this.db.prepare('INSERT INTO controls (task_id, body) VALUES (?, ?) ON CONFLICT(task_id) DO UPDATE SET body=?').run(taskId, JSON.stringify(record), JSON.stringify(record))
        receipts.push({ taskId, action: input.action, previousAction: previous })
      }
      const result: TaskControlResult = input.scope ? { receipts, scope: input.scope, capturedAt: Date.now() } : { receipts }
      this.db.prepare('INSERT INTO requests (request_id, kind, result, input_message_id, intent_key) VALUES (?, ?, ?, NULL, ?)').run(input.requestId, 'control', JSON.stringify(result), intentKey)
      return result
    }), intentKey)
    if (input.taskIds) {
      const targets = new Set(input.taskIds)
      if (targets.size !== outcome.receipts.length || outcome.receipts.some(item => !targets.has(item.taskId) || item.action !== input.action))
        throw new Error('Task control request ID already belongs to a different action or target')
    }
    return outcome
  }

  recordAssignment(assignment: AssignmentView): AssignmentView {
    this.db.prepare('INSERT INTO assignments (id, task_id, state, body) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET state=?, body=?')
      .run(assignment.id, assignment.taskId, assignment.state, JSON.stringify(assignment), assignment.state, JSON.stringify(assignment))
    return assignment
  }

  /** The one assignment bound to a runtime delegation receipt. */
  assignmentForDelegation(delegationId: string): AssignmentView | undefined {
    const rows = this.db.prepare('SELECT body FROM assignments WHERE json_extract(body, \'$.delegationId\')=?').all(delegationId) as Array<{ body: string }>
    return rows.length ? JSON.parse(rows[0]!.body) as AssignmentView : undefined
  }

  recordVerification(input: DelegationTaskVerify, definitionVersion: number, assignmentId?: string, result?: AssignmentResultView): TaskProjectionView {
    return this.replay(input.requestId, 'verify', undefined, () => this.transaction(() => {
      if (!this.body<TaskRecordView>('tasks', input.taskId)) throw new Error(`Unknown task ${input.taskId}`)
      const record: VerificationView = { id: `ver-${randomUUID()}`, taskId: input.taskId, definitionVersion, assignmentId, result,
        verdict: input.verdict, results: input.results ?? [], reason: input.reason, createdAt: Date.now() }
      this.db.prepare('INSERT INTO verifications (id, task_id, body) VALUES (?, ?, ?)').run(record.id, record.taskId, JSON.stringify(record))
      if (result && record.results.some(item => item.evidence?.trim()))
        this.recordLearningEvent({ id: record.id, kind: 'review', taskId: input.taskId, definitionVersion, ...result.source })
      const projection = this.assertProjection(input.taskId)
      this.db.prepare('INSERT INTO requests (request_id, kind, result, input_message_id) VALUES (?, ?, ?, NULL)').run(input.requestId, 'verify', JSON.stringify(projection))
      return projection
    }))
  }

  /** Digest of one task's current definition, for CAS and evidence. */
  digest(taskId: string): string {
    const projection = this.projection(taskId)
    if (!projection) throw new Error(`Unknown task ${taskId}`)
    return canonicalJson({ version: projection.task.definitionVersion,
      requirements: projection.activeRequirements.map(item => [item.id, item.version]) })
  }

  /** Records a mandate granted by a trusted input; standing mandates keep applying. */
  grantMandate(input: MandateInput, inputMessageId?: string): MandateRecord {
    return this.replay(input.requestId, 'mandate', undefined, () => this.transaction(() => {
      if (input.scope === 'standing' && !input.quote)
        throw new Error('A standing mandate needs the user statement that granted it')
      const record: MandateRecord = { id: `man-${randomUUID()}`, action: input.action, target: input.target, scope: input.scope,
        quote: input.quote, expiresAt: input.expiresAt, inputMessageId, createdAt: Date.now() }
      this.db.prepare('INSERT INTO mandates (id, action, target, body) VALUES (?, ?, ?, ?)')
        .run(record.id, record.action, record.target, JSON.stringify(record))
      this.db.prepare('INSERT INTO requests (request_id, kind, result, input_message_id) VALUES (?, ?, ?, NULL)').run(input.requestId, 'mandate', JSON.stringify(record))
      return record
    }))
  }

  mandates(): MandateRecord[] {
    return (this.db.prepare('SELECT body FROM mandates ORDER BY rowid').all() as Array<{ body: string }>)
      .map(row => JSON.parse(row.body) as MandateRecord)
  }

  revokeMandate(id: string, reason: string): MandateRecord {
    const row = this.db.prepare('SELECT body FROM mandates WHERE id=?').get(id) as { body: string } | undefined
    if (!row) throw new Error(`Unknown mandate ${id}`)
    const revoked: MandateRecord = { ...JSON.parse(row.body) as MandateRecord, revokedAt: Date.now() }
    this.db.prepare('UPDATE mandates SET body=? WHERE id=?').run(JSON.stringify(revoked), id)
    this.db.prepare('INSERT INTO requests (request_id, kind, result, input_message_id) VALUES (?, ?, ?, NULL)').run(`revoke:${id}:${revoked.revokedAt}`, 'mandate', JSON.stringify(revoked))
    return revoked
  }

  /**
   * Records an approval bound to the exact effect shown. A later change to the
   * effect invalidates it, so an old card can never authorize new content.
   */
  recordApproval(input: ApprovalInput): ApprovalRecord {
    return this.replay(input.requestId, 'approval', undefined, () => this.transaction(() => {
      const record: ApprovalRecord = { id: `apr-${randomUUID()}`, mandateId: input.mandateId, action: input.action,
        effect: input.effect, decision: input.decision, reason: input.reason, createdAt: Date.now() }
      this.db.prepare('INSERT INTO approvals (id, action, target, body) VALUES (?, ?, ?, ?)')
        .run(record.id, record.action, record.effect.target, JSON.stringify(record))
      // Any earlier approval for the same action+target that covered a different
      // effect is now stale: the user was shown something else.
      for (const prior of this.approvals()) {
        if (prior.id === record.id || prior.invalidatedAt || prior.decision !== 'approved') continue
        if (prior.action !== record.action || prior.effect.target !== record.effect.target) continue
        if (prior.effect.digest === record.effect.digest) continue
        const invalidated: ApprovalRecord = { ...prior, invalidatedAt: Date.now(), invalidatedReason: 'A newer effect was decided for this target' }
        this.db.prepare('UPDATE approvals SET body=? WHERE id=?').run(JSON.stringify(invalidated), prior.id)
      }
      this.db.prepare('INSERT INTO requests (request_id, kind, result, input_message_id) VALUES (?, ?, ?, NULL)').run(input.requestId, 'approval', JSON.stringify(record))
      return record
    }))
  }

  approvals(): ApprovalRecord[] {
    return (this.db.prepare('SELECT body FROM approvals ORDER BY rowid').all() as Array<{ body: string }>)
      .map(row => JSON.parse(row.body) as ApprovalRecord)
  }
}
