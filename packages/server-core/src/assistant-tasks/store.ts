import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { createHash, randomUUID } from 'node:crypto'
import type { AssistantDelegationReceipt, AssistantDispatch, AssistantTaskBinding } from '@phaneris/session-tools-core/delegation-contracts'
import { canonicalJson } from '@phaneris/shared/durable-runtime/identity'
import type {
  DelegationTaskAmend, AssignmentResultView, AssignmentView, ChangeView, DelegationTaskCreate, GoalView, ReadyView, RequirementInput, RequirementView,
  TaskControlAction, DelegationTaskControl, TaskControlResult, TaskPageView, TaskProjectionView, DelegationTaskQuery, TaskRecordView,
  DelegationTaskVerify, VerificationView, CommissionIntake, CommissionItem, CommissionDisposition, AssistantWorkspaceTaskSummary,
} from '@phaneris/session-tools-core/task-delegation-contracts'
import { consumedRevision, countStages, deriveStage, projectTask } from './stage'
import { activeAssignmentConflict } from './dispatch'
import { checkPreservedOutput, requiredSourceChanges, sourceForNewOutput } from './commission-revision'
import { reviewSynthesis, type CheckedText, type SynthesisCoverage } from './synthesis'
import { decisionBeforeWork, requiresEarlyDecision, reservesPersonalReview } from '../resident-assistant/clarification'
import type { ApprovalInput, ApprovalRecord, MandateInput, MandateRecord } from './authority'
import { openSqliteDatabase, sqliteChangeToken, type SqliteDatabase } from '../runtime/sqlite'

import { readAssistantMemoryPolicy } from '@phaneris/shared/workspaces'

export interface TaskLearningEvent {
  id: string
  taskId: string
  sessionId: string | null
  messageId: string
  definitionVersion: number
  kind: 'correction' | 'review'
}
interface MaterialWatchRow { inputId: string; position: number; projectId: string; since: number; nextAt: number; item: Extract<CommissionItem,{kind:'watch'}> }
const SCHEMA_VERSION = 10

// A rejected duplicate dispatch can outlive the work it tried to start.
// Keep the attempt in history. Unknown failures must still block review.
function reviewedStep(step: CommissionDisposition, task: TaskProjectionView): boolean {
  if (task.stage !== 'accepted') return false
  if (step.state === 'recorded') return true
  if (step.state !== 'blocked' || (step.kind !== 'work' && step.kind !== 'change')) return false
  if (step.evidence !== `Error: ${activeAssignmentConflict(task.task.id)}` ||
      !task.changes.some(change => change.inputMessageId === step.inputId)) return false
  const latest = task.assignments.at(-1)
  return latest?.state === 'completed' && latest.id === task.verification?.assignmentId
    && latest.result?.definitionVersion === task.definitionVersion
    && isDeepStrictEqual(latest.result, task.verification.result)
}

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
    if (current < 6) this.db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE commission_inputs(input_id TEXT PRIMARY KEY, project_id TEXT, plan TEXT NOT NULL);
      CREATE INDEX commission_project ON commission_inputs(project_id);
      CREATE TABLE commission_steps(input_id TEXT NOT NULL, position INTEGER NOT NULL, goal_id TEXT NOT NULL, task_id TEXT,
        state TEXT NOT NULL, evidence TEXT, PRIMARY KEY(input_id, position));
      CREATE INDEX commission_goal ON commission_steps(goal_id);
      CREATE INDEX commission_dispatch ON commission_steps(state,task_id);
      CREATE INDEX commission_task ON commission_steps(task_id);
      CREATE TABLE commission_answers(input_id TEXT NOT NULL, request_id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE INDEX commission_answers_input ON commission_answers(input_id);
      CREATE TABLE commission_assessments(goal_id TEXT PRIMARY KEY, signature TEXT NOT NULL, assessment TEXT NOT NULL);
      PRAGMA user_version=6;
      COMMIT;`)
    if (current < 7) this.db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE commission_followups(id TEXT PRIMARY KEY, input_id TEXT NOT NULL, goal_id TEXT, pending INTEGER NOT NULL, attempt INTEGER NOT NULL);
      CREATE INDEX commission_followups_pending ON commission_followups(pending) WHERE pending=1;
      PRAGMA user_version=7;
      COMMIT;`)
    if (current < 8) this.db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE commission_watches(input_id TEXT NOT NULL, position INTEGER NOT NULL, project_id TEXT NOT NULL, since INTEGER NOT NULL, next_at INTEGER NOT NULL, state TEXT NOT NULL,
        PRIMARY KEY(input_id,position));
      CREATE INDEX due_material_watches ON commission_watches(next_at) WHERE state='active';
      CREATE TABLE commission_stalls(id TEXT PRIMARY KEY, reason TEXT NOT NULL);
      PRAGMA user_version=8;
      COMMIT;`)
    if (current < 9) this.db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE synthesis_coverage(task_id TEXT NOT NULL, signature TEXT NOT NULL, evidence TEXT NOT NULL,
        PRIMARY KEY(task_id,signature));
      PRAGMA user_version=9;
      COMMIT;`)
    if (current < 10) this.db.exec(`BEGIN IMMEDIATE;
      ALTER TABLE commission_assessments ADD COLUMN user_reply TEXT;
      PRAGMA user_version=10;
      COMMIT;`)
  }

  synthesisCoverage(taskId: string, pin: object): SynthesisCoverage[] {
    const row = this.db.prepare('SELECT evidence FROM synthesis_coverage WHERE task_id=? AND signature=?')
      .get(taskId,canonicalJson(pin)) as {evidence:string} | undefined
    return row ? JSON.parse(row.evidence) : []
  }

  checkSynthesis(taskId: string, pin: object, findings: string[], files: CheckedText[], submitted: SynthesisCoverage[] = []) {
    return this.transaction(() => {
      const saved = this.synthesisCoverage(taskId,pin)
      const {confirmed,gap} = reviewSynthesis(findings,files,submitted,saved)
      if (canonicalJson(confirmed)!==canonicalJson(saved)) this.db.prepare(`INSERT INTO synthesis_coverage VALUES(?,?,?)
        ON CONFLICT(task_id,signature) DO UPDATE SET evidence=excluded.evidence`).run(taskId,canonicalJson(pin),JSON.stringify(confirmed))
      return gap
    })
  }

  pendingWatches(now = Date.now()): MaterialWatchRow[] {
    const rows = this.db.prepare(`SELECT w.input_id AS inputId,w.position,w.since,w.project_id AS projectId,w.next_at AS nextAt,
      json_extract(i.plan,'$.items['||w.position||']') AS spec FROM commission_watches w JOIN commission_inputs i ON i.input_id=w.input_id
      WHERE w.state='active' AND w.next_at<=? ORDER BY w.next_at,w.rowid LIMIT 32`).all(now) as Array<Omit<MaterialWatchRow,'item'> & {spec:string}>
    return rows.map(({spec,...row}) => ({...row,item:JSON.parse(spec)}))
  }

  nextWatchAt(): number | undefined {
    return (this.db.prepare("SELECT MIN(next_at) AS due FROM commission_watches WHERE state='active'").get() as {due:number|null}).due ?? undefined
  }

  wakeWatches(projectId: string) {
    this.db.prepare("UPDATE commission_watches SET next_at=0 WHERE project_id=? AND state='active' AND next_at>0").run(projectId)
  }

  wakeStalledDeliveries(projectId?: string) {
    this.db.prepare(`UPDATE commission_followups SET pending=1 WHERE pending=0 AND id IN (
      SELECT s.id FROM commission_stalls s JOIN commission_followups f ON f.id=s.id
      JOIN commission_inputs i ON i.input_id=f.input_id WHERE s.id LIKE 'commission-delivery:%' AND i.project_id IS ?)`).run(projectId ?? null)
  }

  deferWatch(inputId: string, position: number, nextAt: number) {
    this.db.prepare("UPDATE commission_watches SET next_at=? WHERE input_id=? AND position=? AND state='active'").run(nextAt,inputId,position)
  }

  watchActive(inputId: string, position: number, checkedAt?: number) {
    const row = this.db.prepare("SELECT next_at FROM commission_watches WHERE input_id=? AND position=? AND state='active'").get(inputId,position) as {next_at:number}|undefined
    return !!row && (checkedAt === undefined || row.next_at === checkedAt)
  }

  endWatch(inputId: string, position: number, state: 'delivered'|'revoked'|'expired', evidence?: string): boolean {
    return this.transaction(() => {
      if (!this.db.prepare("UPDATE commission_watches SET state=? WHERE input_id=? AND position=? AND state='active'").run(state,inputId,position).changes) return false
      const step = this.commissionSteps({inputId}).find(item => item.position===position && item.kind==='watch')!
      this.moveCommissionStep(step,state==='delivered' ? 'done' : 'blocked',evidence ?? state)
      if (state==='delivered') {
        const goal = this.commissionGoal(step.goalId)
        if (goal.ready && goal.steps.every(part => part.kind === 'watch')) this.commissionGoal(step.goalId,'Requested material condition satisfied and delivered.')
        else this.queueReadyGoal(step.goalId)
      }
      return true
    })
  }

  stallFollowup(id: string, reason: string) {
    this.transaction(() => {
      this.db.prepare('INSERT OR REPLACE INTO commission_stalls VALUES(?,?)').run(id,reason)
      this.finishCommissionFollowup(id)
    })
  }

  queueCommissionFollowup(inputId: string, goal?: {id: string; signature: string}): void {
    const id = goal ? 'commission-review:' + goal.id + ':' + goal.signature : 'commission-check:' + inputId
    this.db.prepare('INSERT OR IGNORE INTO commission_followups VALUES(?,?,?,1,0)').run(id,inputId,goal?.id ?? null)
  }

  nextCommissionFollowup() {
    return this.db.prepare('SELECT id,input_id AS inputId,goal_id AS goalId,attempt FROM commission_followups WHERE pending=1 ORDER BY rowid LIMIT 1').get() as
      {id:string; inputId:string; goalId:string|null; attempt:number} | undefined
  }

  finishCommissionDelivery(id: string): void {
    this.transaction(() => {
      this.db.prepare('DELETE FROM commission_stalls WHERE id=?').run(id)
      this.finishCommissionFollowup(id)
    })
  }

  finishCommissionFollowup(id: string, retry = false): void {
    this.db.prepare('UPDATE commission_followups SET pending=?,attempt=attempt+1 WHERE id=? AND pending=1').run(retry ? 1 : 0,id)
  }

  recordWorkQuestion(inputId: string, purpose: string): void {
    this.transaction(() => {
      const steps=this.commissionSteps({inputId})
      if (steps.some(s => s.kind==='clarify')) return
      const work=steps.filter(s => s.item.kind==='work')
      if (work.length!==1 || steps.some(s => !['work','reply'].includes(s.kind))) throw new Error('Name the specific work waiting for this decision.')
      const target=work[0]!
      const item:CommissionItem={kind:'clarify',purpose,forWork:[target.purpose]}
      this.db.prepare("UPDATE commission_inputs SET plan=json_insert(plan,'$.items[#]',json(?)) WHERE input_id=?").run(JSON.stringify(item),inputId)
      this.db.prepare("INSERT INTO commission_steps VALUES(?,?,?,NULL,'pending',NULL)").run(inputId,steps.length,target.goalId)
      if (target.state==='pending') this.moveCommissionStep(target,'awaiting_answer')
    })
  }

  recordClarification(inputId: string, requestId: string, answer: string, sourceMessageId = requestId): void {
    this.transaction(() => {
      if (!this.db.prepare('INSERT OR IGNORE INTO commission_answers VALUES(?,?,?)').run(inputId, requestId, answer).changes) return
      const steps = this.commissionSteps({inputId})
      const waiting = steps.find(s => s.kind === 'clarify' && s.state === 'pending')
      if (!waiting || waiting.item.kind!=='clarify') return
      this.moveCommissionStep(waiting, 'done', requestId)
      let position=steps.length
      for (const step of steps) {
        const alreadyStarted = step.kind==='work' && ['running','recorded'].includes(step.state) && waiting.item.forWork?.includes(step.purpose)
        if ((!alreadyStarted && step.state !== 'awaiting_answer') || !step.taskId) continue
        this.amend({ requestId: 'answer:' + requestId + ':' + step.position, taskId: step.taskId,
          requirements: [{ scope:'task', statement:answer, sourceMessageId, quote:answer }] }, sourceMessageId)
        if (alreadyStarted) {
          const item:CommissionItem={kind:'change',taskId:step.taskId,instructions:answer}
          this.db.prepare("UPDATE commission_inputs SET plan=json_insert(plan,'$.items[#]',json(?)) WHERE input_id=?").run(JSON.stringify(item),inputId)
          this.db.prepare("INSERT INTO commission_steps VALUES(?,?,?,?,'pending',NULL)").run(inputId,position++,step.goalId,step.taskId)
        } else this.moveCommissionStep(step, 'pending')
      }
    })
  }

  clarifications(inputId: string): Array<{ request_id: string; body: string }> {
    return this.db.prepare('SELECT request_id,body FROM commission_answers WHERE input_id=? ORDER BY rowid').all(inputId) as Array<{ request_id: string; body: string }>
  }

  recoverNativeClaims(): void {
    this.db.prepare(`UPDATE commission_steps SET state='unknown', evidence='No receipt was committed before the Host stopped'
      WHERE state='running' AND task_id IS NULL`).run()
  }

  /** Native effects and dialogs can remain open without a Task in the board's task page. */
  openCommissionGoalsWithoutTask(projectId: string | undefined, limit: number): string[] {
    const rows = this.db.prepare(`SELECT s.goal_id AS id FROM commission_steps s
      JOIN commission_inputs i ON i.input_id=s.input_id
      WHERE s.task_id IS NULL AND s.state IN ('pending','running','recorded','unknown','blocked','awaiting_answer')
      AND i.project_id IS ? GROUP BY s.goal_id
      ORDER BY MAX(CASE WHEN s.state IN ('unknown','blocked') THEN 1 ELSE 0 END) DESC, MAX(s.rowid) DESC LIMIT ?`)
      .all(projectId ?? null,limit) as Array<{id:string}>
    return rows.map(row => row.id)
  }

  recentCommissions(projectId: string | undefined, limit = 4): CommissionDisposition[] {
    const rows = this.db.prepare('SELECT input_id FROM commission_inputs WHERE project_id IS ? ORDER BY rowid DESC LIMIT ?').all(projectId ?? null,limit) as Array<{input_id:string}>
    return rows.flatMap(row => this.commissionSteps({inputId:row.input_id}).map(({item: _item,...step}) => ({
      ...step, purpose: step.purpose.slice(0,240), evidence: step.evidence?.slice(0,240) })))
  }

  hasCommissionWork(inputId: string): boolean {
    return !!this.db.prepare(`SELECT 1 FROM commission_inputs i,json_each(i.plan,'$.items') item
      WHERE i.input_id=? AND json_extract(item.value,'$.kind')!='reply' LIMIT 1`).get(inputId)
  }

  recentCommissionReferences(projectId: string | undefined, limit = 24) {
    return this.db.prepare(`SELECT s.goal_id AS goalId,substr(json_extract(g.body,'$.title'),1,200) AS goal,
      t.id AS taskId,substr(json_extract(t.body,'$.title'),1,160) AS title
      FROM commission_inputs i JOIN commission_steps s ON s.input_id=i.input_id JOIN goals g ON g.id=s.goal_id
      LEFT JOIN tasks t ON t.id=s.task_id
      WHERE i.project_id IS ? GROUP BY s.goal_id,s.task_id ORDER BY MAX(s.rowid) DESC LIMIT ?`)
      .all(projectId ?? null,limit) as {goalId:string;goal:string;taskId:string|null;title:string|null}[]
  }

  assertGoalScope(goalId: string, projectId: string | undefined, ownsLegacyInput: (id: string) => boolean): void {
    const bound = this.db.prepare(`SELECT i.project_id FROM commission_steps s JOIN commission_inputs i ON i.input_id=s.input_id
      WHERE s.goal_id=? LIMIT 1`).get(goalId) as { project_id: string | null } | undefined
    if (bound && bound.project_id === (projectId ?? null)) return
    if (!bound) {
      const origins = this.db.prepare(`SELECT json_extract(c.body,'$.inputMessageId') AS id FROM tasks t
        JOIN changes c ON c.rowid=(SELECT MIN(rowid) FROM changes WHERE task_id=t.id) WHERE t.goal_id=?`).all(goalId) as { id: string }[]
      if (origins.length && origins.every(row => ownsLegacyInput(row.id))) return
    }
    throw new Error('Goal is unavailable in the current project')
  }

  /** Freeze all semantic decisions and their dispatch intents in the same transaction. */
  acceptCommission(inputId: string, projectId: string | undefined, plan: CommissionIntake, ownsLegacyInput: (id: string) => boolean = () => false, instructionAt?: number, directText?: string) {
    return this.transaction(() => {
      const prior = this.db.prepare('SELECT plan, project_id FROM commission_inputs WHERE input_id=?').get(inputId) as { plan: string; project_id: string | null } | undefined
      const frozen = prior ? this.commissionSteps({ inputId }) : []
      // A foreground native effect has two observable outcomes: the executor's receipt
      // and whatever the Assistant actually returned to the user in this same turn.
      const foregroundReplyPosition = !prior && directText && plan.items.every(item => item.kind==='native') ? plan.items.length : undefined
      if (foregroundReplyPosition !== undefined) plan = {...plan,items:[...plan.items,
        {kind:'reply',purpose:'Check the actual foreground response against the original instruction and the product receipts.'}]}
      let additions = plan.items
      if (prior) {
        if (prior.project_id !== (projectId ?? null)) throw new Error('Input belongs to another project')
        const admitted = new Set(frozen.map(step => canonicalJson(step.item)))
        additions = plan.items.filter(item => !admitted.has(canonicalJson(item)))
        if (!additions.length) return frozen
        const saved = JSON.parse(prior.plan) as CommissionIntake & { supplements?: { quote: string; position: number; count?: number }[] }
        const lastAnswer = frozen.findLast(step => step.kind === 'clarify' && step.state === 'done')
        const answered = lastAnswer && this.db.prepare('SELECT request_id FROM commission_answers WHERE request_id=? AND input_id=?').get(lastAnswer.evidence ?? '', inputId)
        // A dialog may precede intake, or amend Tasks already admitted. Only the
        // former needs new work after the answer. Consult durable amendment
        // receipts so rewording the title or restarting cannot reopen admission.
        if (lastAnswer?.evidence && additions.some(item => item.kind === 'work')) {
          const answerId = lastAnswer.evidence.replace(/^applied:/u, '')
          const bound = this.db.prepare(`SELECT DISTINCT s.task_id AS taskId FROM commission_steps s
            JOIN changes c ON c.task_id=s.task_id AND c.request_id=('answer:' || ? || ':' || s.position)
            WHERE s.input_id=?`).all(answerId,inputId) as {taskId:string}[]
          if (bound.length && additions.some(item => item.kind === 'work' &&
            (!plan.remainingQuote || !bound.some(task => item.additionalTo?.includes(task.taskId))))) {
            throw new Error('The Host already applied the answer to these existing Tasks: '+bound.map(task => task.taskId).join(', ')+
              '. They continue under their original IDs. For a separately requested deliverable, supply its remainingQuote and use additionalTo to identify the existing work.')
          }
        }
        if (frozen.some(step => step.kind === 'work' && additions.some(item => item.kind === 'work' && item.title === step.purpose)))
          throw new Error('Existing work already has a receipt. Submit only the omitted item with remainingQuote or use a later direct request to change the work.')
        if (plan.remainingQuote) {
          const quote = plan.remainingQuote
          const start = directText?.indexOf(quote) ?? -1
          if (!directText || start < 0 || plan.goalId && !frozen.some(step => step.goalId === plan.goalId))
            throw new Error('Supplement the original Goal with only missing items and their exact authorizing clause from this same direct input.')
          if (saved.supplements?.some(item => {
            const previous = directText.indexOf(item.quote)
            return previous >= 0 && start < previous + item.quote.length && previous < start + quote.length
          })) throw new Error('This clause already has a disposition. Read its original receipts.')
          for (const item of additions) {
            if ('taskId' in item && !frozen.some(step => step.goalId === this.assertProjection(item.taskId).goal.id))
              throw new Error('The referenced Task is outside the original Goal.')
            if (item.kind === 'clarify' || ('taskId' in item && frozen.some(step => step.taskId === item.taskId)))
              throw new Error('A supplement cannot change an existing Task or reopen a user decision. Read the original receipt.')
            if (item.kind === 'native' && frozen.some(step => {
              if (step.item.kind !== 'native' || step.item.capability !== item.capability) return false
              const previous = step.item.value as {id?:unknown} | null
              const next = item.value as {id?:unknown} | null
              return typeof previous?.id !== 'string' || typeof next?.id !== 'string' || previous.id === next.id
            })) throw new Error('A native action for this target already has a disposition. Reconcile its original receipt before any later direct change.')
          }
          saved.supplements = [...(saved.supplements ?? []), {quote,position:frozen.length,count:additions.length}]
        } else if (answered && lastAnswer) {
          const recordedAnswers = this.clarifications(inputId)
          if (additions.some(item => item.kind === 'clarify' && item.afterAnswer !== recordedAnswers.length))
            throw new Error('The original dialog is already answered: ' + JSON.stringify(recordedAnswers.map((answer,i) => ({number:i+1,answer:answer.body}))) +
              '. Omit the completed clarification and submit its work with the applicable answers. Only a genuinely different missing decision uses afterAnswer with the latest answer number.')
          this.db.prepare("UPDATE commission_steps SET evidence=? WHERE input_id=? AND position=?").run('applied:' + lastAnswer.evidence, inputId, lastAnswer.position)
        } else {
          throw new Error('This input already has receipts. To complete an omitted obligation, submit intake again with only the missing item and remainingQuote copied exactly from the user. Preserve all earlier work.')
        }
        if (saved.items.length + additions.length > 32 + Number('foregroundReplyPosition' in saved)) throw new Error('Too many items for this input')
        this.db.prepare('UPDATE commission_inputs SET plan=? WHERE input_id=?').run(JSON.stringify({ ...saved, items: [...saved.items, ...additions] }), inputId)
      } else {
        if (plan.remainingQuote) throw new Error('A supplement needs an existing intake. Submit the full first disposition.')
        this.db.prepare('INSERT INTO commission_inputs VALUES(?,?,?)').run(inputId, projectId ?? null, JSON.stringify({...plan,foregroundReplyPosition}))
      }
      const citedGoals = new Set(plan.items.flatMap(item => 'taskId' in item ? [this.assertProjection(item.taskId).goal.id] : []))
      if (plan.goalId) citedGoals.add(plan.goalId)
      for (const id of citedGoals) this.assertGoalScope(id, projectId, ownsLegacyInput)
      let goalId = plan.goalId ?? frozen[0]?.goalId ?? (citedGoals.size === 1 ? [...citedGoals][0] : undefined)
      if (!goalId && additions.some(item => !('taskId' in item))) {
        goalId = 'goal-' + randomUUID()
        const now = Date.now()
        const goal: GoalView = { id: goalId, title: plan.goal, successCriteria: [plan.goal], createdAt: now, updatedAt: now }
        this.db.prepare('INSERT INTO goals VALUES(?,?)').run(goalId, JSON.stringify(goal))
      }
      const existingGoals = new Set(citedGoals)
      if (prior && goalId) existingGoals.add(goalId)
      const tasksByGoal = new Map<string,TaskRecordView[]>()
      for (const id of existingGoals) {
        const rows = this.db.prepare('SELECT body FROM tasks WHERE goal_id=?').all(id) as {body:string}[]
        tasksByGoal.set(id,rows.map(row => JSON.parse(row.body)))
      }
      const existingWork = tasksByGoal.get(goalId ?? '') ?? []
      const keptIds = new Set([...frozen.map(step=>step.item),...additions].flatMap(item => item.kind==='keep' ? [item.taskId] : []))
      const titles = new Map(frozen.flatMap(step => step.item.kind === 'work' && step.taskId ? [[step.item.title, step.taskId] as const] : []))
      const answers = this.clarifications(inputId)
      const uniqueEffects = new Set<string>()
      for (const item of [...frozen.map(step => step.item), ...additions]) {
        const key = item.kind === 'native' ? canonicalJson([item.kind, item.capability, item.value])
          : item.kind === 'change' || item.kind === 'control' ? canonicalJson([item.kind, item.taskId]) : undefined
        if (!key) continue
        if (uniqueEffects.has(key)) throw new Error('Combine repeated changes to the same target in one disposition.')
        uniqueEffects.add(key)
      }
      const single = plan.items.filter(item => item.kind === 'work').length === 1
      const clarifications = additions.filter(item => item.kind === 'clarify')
      if (clarifications.length > 1) throw new Error('Group outstanding business decisions into one clarification dialog and list the affected work titles.')
      const clarify = clarifications[0]
      if (clarify?.forWork?.some(title => !additions.some(item => item.kind === 'work' && item.title === title))) throw new Error('Unknown work title for clarification')
      const workItems = additions.filter(item => item.kind === 'work')
      if (workItems.length && !clarify && !answers.length && directText) {
        const firstDecision = decisionBeforeWork(directText)
        if (firstDecision) throw new Error('The user explicitly requires a decision before work: "'+firstDecision+'". Open ask_user now, or include clarify with forWork naming the affected deliverables in this same intake. Independent work may start. No work from this proposal was dispatched.')
      }
      if (workItems.length > 1 && workItems.some(item => item.after === undefined))
        throw new Error('Declare after on every work item in a multi-deliverable request: [] for an independent file, or the exact earlier titles / Task IDs for the accepted results needed to make it. No workers were started.')
      if (additions.some(item => (item.kind === 'work' || item.kind === 'change') && item.after?.length && item.synthesis === undefined))
        throw new Error('For a deliverable with prerequisites specify synthesis:true when it combines their findings, or false when they are reference material only.')
      const dependenciesFor = (keys?: string[]) => keys?.map(key => {
        const local = titles.get(key)
        if (local) return local
        const named = existingWork.filter(task => task.title === key)
        if (named.length === 1) return named[0]!.id
        if (named.length) throw new Error('Several Tasks on this Goal share the prerequisite title "'+key+'". Use one of their IDs: '+named.map(task => task.id).join(', '))
        const dependency = this.projection(key)
        if (!dependency) throw new Error('Unknown prerequisite "'+key+'". Use an earlier work item title from this plan, a title from this Goal, or a scoped Task ID.')
        this.assertGoalScope(dependency.goal.id,projectId,ownsLegacyInput)
        return key
      })
      if (clarify) {
        if (workItems.length && !clarify.forWork?.length && (workItems.length>1 || clarify.forWork !== undefined))
          throw new Error('Name the deliverables that actually depend on this decision in forWork. Keep independent work moving.')
        const affected = workItems.filter(item => clarify.forWork?.includes(item.title) ?? single)
        const waitsForSources = affected.length > 0 && affected.every(item => item.after?.some(key =>
          workItems.some(source => source.title===key) || this.projection(titles.get(key) ?? key)?.stage!=='accepted'))
        if (waitsForSources && !requiresEarlyDecision(directText ?? '',clarify.requiredBeforeSources)) {
          throw new Error('These deliverables already wait for prerequisite results. A proposed assumption is not a current blocker. Resubmit the work graph without this clarification. Instruct the dependent work to keep source units, apply the user’s stated fallback or mark unresolved facts, and surface any genuine remaining decision after it has read its signed sources. Only when the user explicitly requires an earlier decision, put their exact instruction in requiredBeforeSources. No part of this plan was applied.')
        }
      }
      if (clarify && !clarify.blockAllBecause && workItems.length > 1 && workItems.every(item => clarify.forWork?.includes(item.title)))
        throw new Error('This disposition would stop every independent deliverable. If the user supplied a fallback for missing information, proceed with eligible work. If every deliverable genuinely requires this decision, retain the clarification and explain why in blockAllBecause.')
      for (const [index, item] of additions.entries()) {
        const position = frozen.length + index
        const requestId = 'intake:' + inputId + ':' + position
        let taskId: string | undefined, owner = goalId
        if (item.kind === 'work') {
          if (titles.has(item.title)) throw new Error('Give independently deliverable work distinct titles')
          const existing = existingWork.find(task => task.title === item.title)
          if (existing) throw new Error('This Goal already owns "' + item.title + '" as ' + existing.id
            + '. Resubmit the complete disposition with change for only the new requirements on that Task and keep for Tasks continuing as before. No part of this proposal was written.')
          const dependencies = dependenciesFor(item.after)
          if (item.additionalTo?.some(id => !existingWork.some(task => task.id === id)))
            throw new Error('additionalTo must identify existing Tasks belonging to this Goal.')
          const description = [item.title, item.instructions, ...item.acceptance].join('\n')
          const unbound = existingWork.find(task => description.includes(task.id)
            && !dependencies?.includes(task.id) && !item.additionalTo?.includes(task.id))
          if (unbound) throw new Error('The proposed new work cites existing Task "' + unbound.title + '" (' + unbound.id +
            ') in its text without a disposition. To revise that file, use change with its taskId. A separately requested output needs deliverableQuote and after for its source, or additionalTo for an independent companion. No work was created.')
          if (existingWork.length && (!prior || plan.remainingQuote)) {
            const quote = item.deliverableQuote ?? plan.remainingQuote
            if (!quote || !directText?.includes(quote))
              throw new Error('A new Task on this existing Goal needs deliverableQuote copied from the current user request for a distinct output. Adding a section, example or requirement to an existing deliverable uses change with its original taskId. Read the Goal for the IDs. No work was created.')
            sourceForNewOutput(directText,quote,existingWork)
          }
          if (dependencies?.length && goalId && citedGoals.has(goalId)) {
            const overlap = existingWork.find(task => task.dependsOn.length === dependencies.length && task.dependsOn.every(id => dependencies.includes(id))
              && !item.additionalTo?.includes(task.id) && ![...titles.values()].includes(task.id))
            if (overlap) throw new Error('Existing deliverable "' + overlap.title + '" (' + overlap.id
              + ') already uses these prerequisites. Apply its new requirements with change. For an explicitly additional output use additionalTo with its ID.')
          }
          const awaitingThisDialog = clarify && (clarify.forWork?.includes(item.title) ?? single)
          const selected = item.answers?.flatMap(index => {
            if (answers[index-1]) return [answers[index-1]!]
            // The current dialog's future answer will be attached by recordClarification.
            if (awaitingThisDialog && index === answers.length+1) return []
            throw new Error('Unknown clarification number for this work')
          }) ?? (single ? answers : [])
          if (item.personalReview && ![directText ?? '',...selected.map(answer => answer.body)].some(text => reservesPersonalReview(text,item.personalReviewQuote)))
            throw new Error('A personal review gate needs the exact user instruction reserving approval in personalReviewQuote. A private preview can be completed in conversation with reply and the native preview capability. If the user entrusted you with checking the work, use assistant review. If their decision is unclear, register a scoped clarification. Resubmit the intake with its actual delivery and approval terms.')
          const definition = this.create({ goalId, title: item.title, requestId, acceptance: item.acceptance,
            requirements: [{ statement: item.instructions, scope: 'task' }, ...selected.map(a => ({
              statement: a.body, scope: 'task' as const, sourceMessageId: a.request_id, quote: a.body }))],
            dependsOn: dependencies }, inputId)
          taskId = definition.task.id
          titles.set(item.title, taskId)
        } else if ('taskId' in item) {
          taskId = item.taskId
          const target = this.assertProjection(taskId)
          owner = target.goal.id
          if (item.kind === 'change') {
            if (keptIds.has(taskId)) throw new Error('The same direct input cannot both keep and change the whole Task '+taskId+'. Submit keep for the original version, or only the authorized change for a partial revision.')
            if (directText) checkPreservedOutput(directText,tasksByGoal.get(owner) ?? [target.task],target.task,item.changeQuote)
            const added = dependenciesFor(item.after) ?? []
            const removed = item.removeAfter?.taskIds ?? []
            if (item.removeAfter && (!directText?.includes(item.removeAfter.quote) ||
                removed.some(id => !target.task.dependsOn.includes(id) || added.includes(id))))
              throw new Error('removeAfter needs current prerequisites, separate from the retained or added sources, and the exact user instruction authorizing their removal.')
            const dependsOn = [...new Set([...target.task.dependsOn.filter(id => !removed.includes(id)), ...added])]
            this.amend({ requestId, taskId, requirements: [{ statement: item.instructions, scope: 'task', supersedes: item.supersedes }], acceptance: item.acceptance, dependsOn }, inputId)
          }
          if (item.kind === 'control') this.control({ requestId, taskIds:[taskId], action:item.action, reason:item.reason }, 'assistant', instructionAt)
        }
        if (!owner) throw new Error('Missing Goal for this item')
        if (item.kind === 'watch') {
          if (!projectId || item.expiresAt !== undefined && item.expiresAt <= Date.now()) throw new Error('Select an active project and a future expiry for this watch')
          if (new Set(item.materials.map(selector => canonicalJson(selector))).size !== item.materials.length) throw new Error('Select distinct material conditions')
          for (const selector of item.materials) if (selector.kind === 'task') this.assertGoalScope(this.assertProjection(selector.id).goal.id,projectId,ownsLegacyInput)
          this.db.prepare("INSERT INTO commission_watches VALUES(?,?,?,?,0,'active')").run(inputId,position,projectId,instructionAt ?? Date.now())
        }
        const waitsForAnswer = item.kind === 'work' && clarify && (clarify.forWork?.includes(item.title) ?? single)
        const state = item.kind === 'keep' ? 'done' : waitsForAnswer ? 'awaiting_answer' : 'pending'
        this.db.prepare('INSERT INTO commission_steps VALUES(?,?,?,?,?,NULL)').run(inputId, position, owner, taskId ?? null, state)
      }
      const steps = this.commissionSteps({ inputId })
      if (directText && additions.some(item => ['work','change','keep'].includes(item.kind))) {
        for (const [goal,known] of tasksByGoal) {
          const changed = new Set(steps.filter(step => step.goalId===goal && step.kind==='change').map(step => step.taskId))
          for (const [required,clause] of requiredSourceChanges(directText,known)) {
            if (!changed.has(required)) throw new Error('The user assigned this change to "'+known.find(task=>task.id===required)!.title+
              '" ('+required+'): "'+clause+'". Include '+JSON.stringify({kind:'change',taskId:required,instructions:clause})+
              ' on the original Task. A keep, a new file or a change to a dependent summary does not fulfil that source edit. Resubmit the complete plan. No part of this proposal was written.')
          }
        }
      }
      return steps
    })
  }

  commissionSteps(filter: {inputId: string} | {goalId: string} | {taskId: string} | {pending: true}): Array<CommissionDisposition & { item: CommissionItem }> {
    const where = 'inputId' in filter ? 's.input_id=?' : 'goalId' in filter ? 's.goal_id=?' : 'taskId' in filter ? 's.task_id=?' : `s.state IN ('pending','running') AND s.task_id IS NOT NULL
      AND (json_extract(i.plan,'$.items['||s.position||'].kind')='control' OR (
      NOT EXISTS(SELECT 1 FROM commission_steps held WHERE held.task_id=s.task_id AND held.state='awaiting_answer')
      AND
      NOT EXISTS(SELECT 1 FROM controls c WHERE c.task_id=s.task_id AND json_extract(c.body,'$.action') IN ('pause','terminate'))
      AND NOT EXISTS(SELECT 1 FROM tasks t, json_each(t.body,'$.dependsOn') d JOIN tasks parent ON parent.id=d.value
        WHERE t.id=s.task_id AND NOT EXISTS(SELECT 1 FROM verifications v WHERE v.rowid=(SELECT MAX(rowid) FROM verifications WHERE task_id=parent.id)
        AND json_extract(v.body,'$.verdict')='accepted' AND json_extract(v.body,'$.definitionVersion')=parent.definition_version))))`
    const args = 'inputId' in filter ? [filter.inputId] : 'goalId' in filter ? [filter.goalId] : 'taskId' in filter ? [filter.taskId] : []
    const rows = this.db.prepare(`SELECT s.input_id AS inputId,s.position,s.goal_id AS goalId,s.task_id AS taskId,s.state,s.evidence,
      json_extract(i.plan,'$.items['||s.position||']') AS spec FROM commission_steps s JOIN commission_inputs i ON i.input_id=s.input_id
      WHERE ${where} ORDER BY s.rowid ${'pending' in filter ? 'LIMIT 64' : ''}`).all(...args) as Array<Omit<CommissionDisposition,'kind'|'purpose'> & { spec: string }>
    return rows.map(({spec,...row}) => {
      const item: CommissionItem = JSON.parse(spec)
      return { ...row, item, kind: item.kind, purpose: item.kind === 'work' ? item.title : item.kind === 'change' ? item.instructions : item.kind === 'keep' ? item.taskId : item.kind === 'control' ? item.reason : item.purpose }
    })
  }

  moveCommissionStep(step: Pick<CommissionDisposition,'inputId'|'position'|'state'>, state: CommissionDisposition['state'], evidence?: string): boolean {
    return this.db.prepare('UPDATE commission_steps SET state=?,evidence=? WHERE input_id=? AND position=? AND state=?')
      .run(state, evidence ?? null, step.inputId, step.position, step.state).changes === 1
  }

  finishReplies(inputId: string, messageId: string | undefined, answer?: string, settledForeground = true): void {
    this.transaction(() => {
      const steps = this.commissionSteps({inputId})
      if (!steps.length) return
      const tracked = this.db.prepare("SELECT json_extract(plan,'$.foregroundReplyPosition') AS position FROM commission_inputs WHERE input_id=?")
        .get(inputId) as {position:number|null}
      const observed = steps.find(step => step.position===tracked.position && step.kind==='reply')
      if (!messageId || !answer?.trim()) {
        // An action-only instruction may settle without a visible answer. The
        // reviewer still sees this fact alongside the original request and effect.
        if (settledForeground && observed?.state==='pending' && this.moveCommissionStep(observed,'done','No user-visible reply in the completed foreground turn'))
          this.queueReadyGoal(observed.goalId)
        return
      }
      const normalize = (text:string) => text.normalize('NFKC').toLocaleLowerCase().replace(/[\s,，]/gu,'')
      const delivered = normalize(answer)
      for (const step of steps) if (step.item.kind === 'reply' && (step.state === 'pending' || step.state === 'recorded')) {
        if (step===observed && !settledForeground) continue
        const needsReview = step===observed || step.item.evidenceTerms?.some(term => !delivered.includes(normalize(term)))
        if (needsReview && step.state==='recorded') continue
        this.moveCommissionStep(step,needsReview ? 'recorded' : 'done',messageId)
      }
      for (const id of new Set(steps.map(step => step.goalId))) {
        if (steps.some(step => step.taskId || step.kind === 'native')) { this.queueReadyGoal(id); continue }
        const current = this.commissionGoal(id)
        if (!current.tasks.length && current.ready && !current.assessment) this.commissionGoal(id, answer.slice(0,2000))
        else if (!current.tasks.length && !current.assessment && current.outstanding.length
          && current.outstanding.every(s => s.kind==='reply' && s.state==='recorded')) {
          this.queueCommissionFollowup(inputId,{id,signature:current.signature})
        }
      }
    })
  }

  combinesFindings(taskId: string): boolean {
    const item = this.commissionSteps({taskId}).map(step => step.item).findLast(item =>
      (item.kind === 'work' || item.kind === 'change') && item.synthesis !== undefined)
    return (item?.kind === 'work' || item?.kind === 'change') && item.synthesis === true
  }

  transcription(taskId: string): string[] | undefined {
    const item = this.commissionSteps({ taskId }).map(step => step.item).findLast(item =>
      (item.kind === 'work' || item.kind === 'change') && item.transcription !== undefined)
    return (item?.kind === 'work' || item?.kind === 'change') && item.transcription?.length ? item.transcription : undefined
  }

  queueReadyGoal(goalId: string): void {
    const goal = this.commissionGoal(goalId)
    if (goal.assessment || !goal.steps.length) return
    if (goal.ready || (goal.tasks.every(task => task.stage === 'accepted') && goal.outstanding.length > 0 &&
      goal.outstanding.every(step => step.kind === 'reply' && step.state === 'recorded'))) {
      this.queueCommissionFollowup(goal.steps[0]!.inputId, { id: goalId, signature: goal.signature })
    }
  }

  settleNative(step: Pick<CommissionDisposition,'inputId'|'position'|'state'|'goalId'>, state: CommissionDisposition['state'], evidence: string) {
    return this.transaction(() => {
      if (!this.moveCommissionStep(step,state,evidence)) return false
      if (state === 'done') this.queueReadyGoal(step.goalId)
      return true
    })
  }

  unresolvedNative(capability: string) {
    const inputs = this.db.prepare(`SELECT DISTINCT s.input_id AS id FROM commission_steps s JOIN commission_inputs i ON i.input_id=s.input_id
      WHERE s.state IN ('running','unknown') AND s.task_id IS NULL AND json_extract(i.plan,'$.items['||s.position||'].capability')=?`).all(capability) as {id:string}[]
    return inputs.flatMap(row => this.commissionSteps({inputId:row.id})).filter(step => step.item.kind === 'native' && step.item.capability === capability && ['running','unknown'].includes(step.state))
  }

  commissionGoal(goalId: string, assessment?: string, userReply?: string) {
    const goal = this.body<GoalView>('goals', goalId)
    if (!goal) throw new Error('Unknown Goal')
    const tasks = (this.db.prepare('SELECT id FROM tasks WHERE goal_id=? ORDER BY rowid').all(goalId) as Array<{id:string}>)
      .map(row => this.assertProjection(row.id))
    const steps = this.commissionSteps({ goalId }).map(({ item: _item, ...step }) => step)
    const withdrawn = new Set(tasks.filter(t => t.stage === 'cancelled' && t.control?.action === 'terminate').map(t => t.task.id))
    const byId = new Map(tasks.map(task => [task.task.id, task]))
    const outstanding = steps.filter(step => {
      if (step.state === 'done') return false
      const task = step.taskId && byId.get(step.taskId)
      if (!task) return true
      if (withdrawn.has(task.task.id) && ['work','change','keep'].includes(step.kind)) return false
      return !reviewedStep(step, task)
    })
    const signature = createHash('sha256').update(canonicalJson([steps, tasks.map(t => [t.task.id,t.definitionVersion,t.verification?.id ?? null,t.stage])])).digest('hex')
    const ready = !outstanding.length && (!tasks.length || withdrawn.size < tasks.length)
      && tasks.every(t => t.stage === 'accepted' || withdrawn.has(t.task.id))
    if (assessment) {
      if (!ready) throw new Error('Required obligations or current Task reviews are still outstanding')
      this.transaction(() => {
        this.db.prepare(`INSERT INTO commission_assessments(goal_id,signature,assessment,user_reply) VALUES(?,?,?,?)
          ON CONFLICT(goal_id) DO UPDATE SET signature=excluded.signature,assessment=excluded.assessment,
          user_reply=coalesce(CASE WHEN commission_assessments.signature=excluded.signature THEN commission_assessments.user_reply END, excluded.user_reply)`)
          .run(goalId, signature, assessment, userReply ?? null)
        const hasDeliverable = tasks.some(({verification}) => verification?.verdict === 'accepted' && verification.result
          && (!verification.result.outputs.length || verification.result.outputs.some(output => output.role === 'final' && !output.hidden)))
        if (steps.length && (userReply || steps.some(step => step.kind === 'native') || hasDeliverable)) {
          this.db.prepare('INSERT OR IGNORE INTO commission_followups VALUES(?,?,?,1,0)')
            .run('commission-delivery:'+goalId+':'+signature,steps[0]!.inputId,goalId)
        }
      })
    }
    const review = this.db.prepare('SELECT assessment,user_reply FROM commission_assessments WHERE goal_id=? AND signature=?').get(goalId,signature) as {assessment:string;user_reply:string|null}|undefined
    const waitId = (review ? 'commission-delivery:' : 'commission-review:')+goalId+':'+signature
    const stalled = this.db.prepare('SELECT reason FROM commission_stalls WHERE id=?').get(waitId) as {reason:string}|undefined
    const waitingReviews = tasks.flatMap(task => {
      const verification = task.verification
      if (!verification) return []
      const needsDecision = task.stage === 'needs_user' && verification.verdict === 'needs_user'
      const step = steps.find(step => step.taskId === task.task.id && (needsDecision
        || task.stage === 'rework' && step.state === 'recorded' && step.evidence === 'review-wait:'+verification.id))
      if (!step) return []
      const status = needsDecision ? '需要你决定。' : '多次返工后仍未通过验收。可补充材料、修订要求或明确继续。'
      return [{ id: verification.id, inputId: step.inputId, reason: [task.task.title, status, verification.reason].filter(Boolean).join(' ') }]
    })
    const waitingFor = stalled?.reason ?? waitingReviews[0]?.reason
    return { goal, signature, ...(waitingFor ? {waitingFor} : {}),
      ...(waitingReviews.length ? {waitingReview:waitingReviews[0]!.id,waitingReviews} : {}),
      steps, tasks: tasks.map(t => ({id:t.task.id,title:t.task.title,stage:t.stage,verification:t.verification?.reason})), outstanding, ready,
      assessment: review?.assessment, ...(review?.user_reply ? {userReply:review.user_reply} : {}) }
  }

  assessCommissionGoal(goalId:string, assessment:string, reviewedReplies:readonly string[], userReply?: string) {
    return this.transaction(() => {
      for (const step of this.commissionSteps({goalId})) if (step.kind==='reply' && step.state==='recorded'
        && step.evidence && reviewedReplies.includes(step.evidence)) this.moveCommissionStep(step,'done',step.evidence)
      return this.commissionGoal(goalId,assessment,userReply)
    })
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
    const single = input.taskId ?? (input.taskIds?.length === 1 ? input.taskIds[0] : undefined)
    const limit = input.limit ?? 50
    const clauses: string[] = [], args: string[] = []
    if (input.goalId) { clauses.push('goal_id=?'); args.push(input.goalId) }
    if (input.beforeTaskId) { clauses.push('rowid < (SELECT rowid FROM tasks WHERE id=?)'); args.push(input.beforeTaskId) }
    const rows = (single
      ? this.db.prepare('SELECT id FROM tasks WHERE id=?').all(single)
      : input.taskIds?.length
        ? this.db.prepare(`SELECT id FROM tasks WHERE id IN (${input.taskIds.map(() => '?').join(',')}) ORDER BY rowid DESC`).all(...input.taskIds)
        : this.db.prepare(`SELECT id FROM tasks ${clauses.length ? 'WHERE ' + clauses.join(' AND ') : ''}
            ORDER BY rowid DESC LIMIT ?`).all(...args, limit + 1)) as Array<{ id: string }>
    const more = !single && !input.taskIds?.length && rows.length > limit
    const items = (more ? rows.slice(0, limit) : rows).map(row => this.projection(row.id)).filter((item): item is TaskProjectionView => !!item)
    return { observedAt: Date.now(), items, counts: countStages(items), total: items.length,
      ...(more ? { nextBeforeTaskId: rows[limit - 1]!.id } : {}) }
  }

  workspaceProjectionRevision(): string { return sqliteChangeToken(this.db) }

  workspaceAssignments(): AssignmentView[] {
    return (this.db.prepare('SELECT body FROM assignments ORDER BY rowid').all() as Array<{ body: string }>)
      .map(row => JSON.parse(row.body) as AssignmentView)
  }

  /** Aggregate using the same stage derivation as each task row, without loading its transcript or requirements. */
  workspaceTaskSummary(assignments = this.workspaceAssignments()): AssistantWorkspaceTaskSummary {
    const byTask = new Map<string, AssignmentView[]>()
    for (const assignment of assignments) {
      const items = byTask.get(assignment.taskId)
      if (items) items.push(assignment)
      else byTask.set(assignment.taskId, [assignment])
    }

    const rows = this.db.prepare(`SELECT t.id, t.definition_version AS version, r.body AS ready, c.body AS control,
      (SELECT v.body FROM verifications v WHERE v.task_id=t.id ORDER BY v.rowid DESC LIMIT 1) AS verification
      FROM tasks t JOIN goals g ON g.id=t.goal_id
      LEFT JOIN ready r ON r.task_id=t.id LEFT JOIN controls c ON c.task_id=t.id`).all() as Array<{
        id: string; version: number; ready: string | null; control: string | null; verification: string | null
      }>
    const counts: AssistantWorkspaceTaskSummary['counts'] = {}
    const sessionIds = new Set<string>()
    for (const row of rows) {
      const assigned = byTask.get(row.id) ?? []
      const stage = deriveStage({
        assignments: assigned,
        definitionVersion: row.version,
        ready: row.ready ? JSON.parse(row.ready) as ReadyView : undefined,
        control: row.control ? JSON.parse(row.control) as { action: TaskControlAction } : undefined,
        verification: row.verification ? JSON.parse(row.verification) as VerificationView : undefined,
      })
      counts[stage] = (counts[stage] ?? 0) + 1
      if (stage === 'accepted' || stage === 'cancelled') continue
      for (const assignment of assigned) {
        if (assignment.sessionId && (assignment.recoveryRequired || ['admitted', 'queued', 'running', 'stopping'].includes(assignment.state))) {
          sessionIds.add(assignment.sessionId)
        }
      }
    }
    return { counts, currentWorkerSessionIds: [...sessionIds] }
  }

  panelWatches(): NonNullable<TaskPageView['watches']> {
    return this.db.prepare(`SELECT w.input_id AS inputId, w.position, s.goal_id AS goalId, w.state,
      json_extract(i.plan,'$.items['||w.position||'].purpose') AS purpose,
      json_extract(i.plan,'$.items['||w.position||'].expiresAt') AS expiresAt
      FROM commission_watches w JOIN commission_inputs i ON i.input_id=w.input_id
      JOIN commission_steps s ON s.input_id=w.input_id AND s.position=w.position
      ORDER BY w.rowid DESC`).all() as NonNullable<TaskPageView['watches']>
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
    const delivery = assignment.definitionDelivery
    if (delivery && delivery.phase !== 'consumed' && delivery.previouslyConsumedVersion === undefined) {
      const previous = this.body<AssignmentView>('assignments', assignment.id)?.definitionDelivery
      const version = consumedRevision(previous)
      if (version !== undefined) assignment = { ...assignment, definitionDelivery: { ...delivery, previouslyConsumedVersion: version } }
    }
    this.db.prepare('INSERT INTO assignments (id, task_id, state, body) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET state=?, body=?')
      .run(assignment.id, assignment.taskId, assignment.state, JSON.stringify(assignment), assignment.state, JSON.stringify(assignment))
    return assignment
  }

  /** The one assignment bound to a runtime delegation receipt. */
  assignmentForDelegation(delegationId: string): AssignmentView | undefined {
    const rows = this.db.prepare('SELECT body FROM assignments WHERE json_extract(body, \'$.delegationId\')=?').all(delegationId) as Array<{ body: string }>
    return rows.length ? JSON.parse(rows[0]!.body) as AssignmentView : undefined
  }

  prerequisiteReviews(taskId: string): Record<string,string> | undefined {
    if (!this.combinesFindings(taskId)) return
    const task = this.body<TaskRecordView>('tasks',taskId)
    return Object.fromEntries((task?.dependsOn ?? []).map(id => [id,this.assertProjection(id).verification?.id ?? '']))
  }

  private reopenSupersededSyntheses(source: VerificationView) {
    const consumers = this.db.prepare("SELECT t.id FROM tasks t JOIN json_each(t.body,'$.dependsOn') d ON d.value=?").all(source.taskId) as {id:string}[]
    for (const {id} of consumers) {
      const task = this.assertProjection(id), previous = task.verification
      if (task.stage === 'rework' && previous?.prerequisiteReviews && previous.prerequisiteReviews[source.taskId] !== source.id) {
        this.resumeReviewWait(id)
        continue
      }
      if (task.stage !== 'accepted' || !previous?.result || !previous.assignmentId || !previous.prerequisiteReviews ||
        previous.prerequisiteReviews[source.taskId] === source.id) continue
      const step = this.commissionSteps({taskId:id}).findLast(row => ['work','change'].includes(row.kind) && reviewedStep(row, task))
      if (!step) continue
      const reason = 'A signed prerequisite has a new revision. Use its current accepted findings and return the updated synthesis.'
      const refresh = this.recordVerification({requestId:'synthesis-refresh:'+previous.id+':'+source.id,taskId:id,
        verdict:'rework',reason,results:task.task.acceptance.map(criterion => ({criterionId:criterion.id,outcome:'gap',evidence:reason}))},
        task.definitionVersion,previous.assignmentId,previous.result)
      if (refresh.verification) this.moveCommissionStep(step,'pending',refresh.verification.id)
    }
  }

  finishRework(step: CommissionDisposition, review: VerificationView): void {
    this.transaction(() => {
      const wait = this.repeatedRework(review)
      if (!this.moveCommissionStep(step,wait ? 'recorded' : 'pending',(wait ? 'review-wait:' : '')+review.id)) return
      if (wait) this.db.prepare('INSERT OR IGNORE INTO commission_followups VALUES(?,?,?,1,0)').run('commission-status:'+review.id,step.inputId,step.goalId)
    })
  }

  private repeatedRework(review: VerificationView): boolean {
    const rows = this.db.prepare("SELECT body FROM verifications WHERE task_id=? AND json_extract(body,'$.definitionVersion')=? ORDER BY rowid DESC LIMIT 6").all(review.taskId,review.definitionVersion) as {body:string}[]
    const previous = rows.map(row => JSON.parse(row.body) as VerificationView)
    if (previous[0]?.id !== review.id || previous.length < 2) return false
    const revisions = (entry: VerificationView) => entry.result?.outputs.filter(file => file.role === 'final' && !file.hidden).map(file => file.revision).sort() ?? []
    const sameInputs = (entry: VerificationView) => entry.verdict === 'rework' && canonicalJson(entry.prerequisiteReviews ?? {}) === canonicalJson(review.prerequisiteReviews ?? {})
    const current = revisions(review)
    if (current.length && sameInputs(previous[1]!) && canonicalJson(current) === canonicalJson(revisions(previous[1]!))) return true
    if (previous.length >= 3 && review.failedCheck && previous.slice(0,3).every(entry =>
      sameInputs(entry) && entry.failedCheck === review.failedCheck && entry.reason === review.reason)) return true
    return previous.length === 6 && previous.every(sameInputs)
  }

  resumeReviewWait(taskId: string): void {
    const task = this.assertProjection(taskId)
    const review = task.verification
    if (task.stage !== 'rework' || !review) return
    for (const step of this.commissionSteps({taskId})) {
      if (step.state === 'recorded' && step.evidence === 'review-wait:'+review.id) this.moveCommissionStep(step,'pending',review.id)
    }
  }

  recordVerification(input: DelegationTaskVerify, definitionVersion: number, assignmentId?: string, result?: AssignmentResultView, failedCheck?: VerificationView['failedCheck']): TaskProjectionView {
    return this.replay(input.requestId, 'verify', undefined, () => this.transaction(() => {
      if (!this.body<TaskRecordView>('tasks', input.taskId)) throw new Error(`Unknown task ${input.taskId}`)
      const record: VerificationView = { id: `ver-${randomUUID()}`, taskId: input.taskId, definitionVersion, assignmentId, result,
        verdict: input.verdict, results: input.results ?? [],
        ...(input.verdict !== 'needs_user' ? {prerequisiteReviews:this.prerequisiteReviews(input.taskId)} : {}), ...(failedCheck ? {failedCheck} : {}), ...(input.findings?.length ? {findings:input.findings} : {}), reason: input.reason, createdAt: Date.now() }
      this.db.prepare('INSERT INTO verifications (id, task_id, body) VALUES (?, ?, ?)').run(record.id, record.taskId, JSON.stringify(record))
      if (record.verdict === 'accepted') this.reopenSupersededSyntheses(record)
      if (result && record.results.some(item => item.evidence?.trim()))
        this.recordLearningEvent({ id: record.id, kind: 'review', taskId: input.taskId, definitionVersion, ...result.source })
      const projection = this.assertProjection(input.taskId)
      if (record.verdict === 'accepted' && this.commissionSteps({taskId:input.taskId}).length) this.queueReadyGoal(projection.goal.id)
      if (record.verdict === 'needs_user' && projection.stage === 'needs_user') {
        const step = this.commissionSteps({taskId:input.taskId})[0]
        if (step) this.db.prepare('INSERT OR IGNORE INTO commission_followups VALUES(?,?,?,1,0)')
          .run('commission-status:'+record.id,step.inputId,step.goalId)
      }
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
