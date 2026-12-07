import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { matchesCron, scheduledMinutes, type AutomationMatcher, type OccurrenceActionReceipt, type ScheduledEffect, type ScheduleOccurrences } from '@phaneris/shared/automations'
import { canonicalJson } from '@phaneris/shared/durable-runtime/identity'
import { openSqliteDatabase } from '../runtime/sqlite'

const minute = 60_000
const digest = (value: unknown) => createHash('sha256').update(canonicalJson(value)).digest('hex')
type Rule = AutomationMatcher & { id: string; cron: string }
type ScheduleTrigger = 'scheduled' | 'manual'
type Slot = { id: string; rule_id: string; due: number; revision: string; state: string; trigger: ScheduleTrigger | null }
type Step = { position: number; kind: string; state: string; receipt: string | null; target: string | null; content_revision: string | null }
const isScheduled = (rule: AutomationMatcher): rule is Rule => !!rule.id && !!rule.cron
const zone = (rule: Rule) => rule.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
const version = (rule: Rule) => digest([rule, zone(rule)])
const minuteOf = (now: number) => Math.floor(now / minute) * minute

/** Reconstruct only the exact effect requested by an already-claimed native input. */
export function readOccurrenceReceipt(root: string, ruleId: string, inputKey: string, due?: number): OccurrenceActionReceipt[] | undefined {
  const path = join(root,'automation-occurrences.db')
  if (!existsSync(path)) return
  const db = openSqliteDatabase(path)
  try {
    const owner = db.prepare('SELECT workspace FROM schedule_owner WHERE id=1').get() as {workspace:string}|undefined
    if (!owner) return
    const id = digest([owner.workspace,ruleId,due === undefined ? 'additional' : 'scheduled',due ?? inputKey])
    const slot = db.prepare('SELECT state FROM occurrences WHERE id=? AND rule_id=?').get(id,ruleId) as {state:string}|undefined
    if (!slot || slot.state !== 'settled') return
    const steps = db.prepare('SELECT state,receipt FROM occurrence_steps WHERE slot=? ORDER BY position').all(id) as Step[]
    if (!steps.length || steps.some(step => step.state !== 'done' || !step.receipt)) return
    return steps.map(step => JSON.parse(step.receipt!))
  } finally { db.close() }
}

/** One business identity per workspace, rule and UTC scheduled minute. Persist only
 * fingerprints of rule contents. Live configuration remains the authority for sending. */
export class AutomationOccurrences implements ScheduleOccurrences {
  private readonly db
  private readonly ticks = new Set<Promise<void>>()
  private readonly active = new Map<string, Promise<OccurrenceActionReceipt[]>>()
  constructor(root: string, private readonly workspaceId: string) {
    this.db = openSqliteDatabase(join(root, 'automation-occurrences.db'))
    this.db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS schedule_owner (id INTEGER PRIMARY KEY, workspace TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS schedule_cursors (id TEXT PRIMARY KEY, revision TEXT NOT NULL, enabled INTEGER NOT NULL, effective INTEGER NOT NULL, cursor INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS occurrences (id TEXT PRIMARY KEY, rule_id TEXT NOT NULL, due INTEGER NOT NULL, revision TEXT NOT NULL, timezone TEXT NOT NULL, state TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS occurrence_rule ON occurrences(rule_id,due);
      CREATE INDEX IF NOT EXISTS occurrence_open ON occurrences(state) WHERE state='ready';
      CREATE TABLE IF NOT EXISTS occurrence_steps (slot TEXT NOT NULL, position INTEGER NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL, receipt TEXT, target TEXT, content_revision TEXT, PRIMARY KEY(slot,position));`)
    // Older candidate databases retain all previously observed effects.
    const columns = (table: string) => new Set((this.db.prepare('PRAGMA table_info('+table+')').all() as {name:string}[]).map(row => row.name))
    const slotColumns = columns('occurrences')
    if (!slotColumns.has('next_check')) this.db.exec('ALTER TABLE occurrences ADD COLUMN next_check INTEGER NOT NULL DEFAULT 0')
    if (!slotColumns.has('trigger')) this.db.exec('ALTER TABLE occurrences ADD COLUMN trigger TEXT')
    const stepColumns = columns('occurrence_steps')
    if (!stepColumns.has('target')) this.db.exec('ALTER TABLE occurrence_steps ADD COLUMN target TEXT')
    if (!stepColumns.has('effect_id')) this.db.exec('ALTER TABLE occurrence_steps ADD COLUMN effect_id TEXT')
    this.db.exec('CREATE UNIQUE INDEX IF NOT EXISTS schedule_effect_id ON occurrence_steps(effect_id)')
    if (!stepColumns.has('content_revision')) this.db.exec('ALTER TABLE occurrence_steps ADD COLUMN content_revision TEXT')
    this.db.exec('CREATE INDEX IF NOT EXISTS occurrence_next ON occurrences(state,next_check,due)')
    this.db.prepare('INSERT OR IGNORE INTO schedule_owner VALUES(1,?)').run(workspaceId)
    if ((this.db.prepare('SELECT workspace FROM schedule_owner WHERE id=1').get() as {workspace:string}).workspace !== workspaceId) {
      this.db.close(); throw new Error('Schedule records belong to another workspace')
    }
  }

  synchronize(rules: AutomationMatcher[], now: number) {
    const scheduled = rules.filter(isScheduled)
    const ids = scheduled.map(rule => rule.id)
    this.db.transaction(() => {
      this.db.prepare('UPDATE schedule_cursors SET enabled=0 WHERE enabled=1 AND id NOT IN (SELECT value FROM json_each(?))').run(JSON.stringify(ids))
      for (const rule of scheduled) {
        const enabled = Number(rule.enabled !== false && ids.indexOf(rule.id) === ids.lastIndexOf(rule.id))
        const at = minuteOf(now)
        this.db.prepare(`INSERT INTO schedule_cursors VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,
          enabled=excluded.enabled,effective=excluded.effective,cursor=excluded.cursor WHERE revision!=excluded.revision OR enabled!=excluded.enabled`)
          .run(rule.id,version(rule),enabled,at,at-minute)
      }
      this.db.exec(`UPDATE occurrences SET state='withdrawn' WHERE state IN ('ready','awaiting','uncertain') AND NOT EXISTS
        (SELECT 1 FROM schedule_cursors c WHERE c.id=occurrences.rule_id AND c.enabled=1 AND c.revision=occurrences.revision)`)
    })()
  }

  private create(id: string, rule: Rule, due: number, state: string, trigger: ScheduleTrigger) {
    const revision = version(rule)
    if (this.db.prepare('INSERT OR IGNORE INTO occurrences (id,rule_id,due,revision,timezone,state,trigger) VALUES(?,?,?,?,?,?,?)').run(id,rule.id,due,revision,zone(rule),state,trigger).changes) {
      const insert = this.db.prepare("INSERT INTO occurrence_steps(slot,position,kind,state,target,content_revision,effect_id) VALUES(?,?,?,'pending',?,?,?)")
      rule.actions.forEach((action,index) => {
        const target = action.type === 'message' ? JSON.stringify({platform:action.platform,accountId:action.accountId,bindingId:action.bindingId,channelId:action.channelId,...(action.file ? {artifactId:action.file.artifactId,filename:action.file.filename} : {})})
          : action.type === 'webhook' ? digest(action.url) : null
        const contentRevision = action.type === 'message' ? action.file?.revision ?? digest(action.text) : digest(action)
        insert.run(id,index,action.type,target,contentRevision,digest([id,index,revision]))
      })
    }
  }

  private slotId(rule: Rule, due: number) { return digest([this.workspaceId, rule.id, 'scheduled', due]) }

  tick(rules: AutomationMatcher[], now: number, execute: ScheduledEffect) {
    const batch = this.runTick(rules,now,execute).finally(() => this.ticks.delete(batch))
    this.ticks.add(batch)
    return batch
  }

  private async runTick(rules: AutomationMatcher[], now: number, execute: ScheduledEffect) {
    const at = minuteOf(now)
    const scheduled = rules.filter(isScheduled)
    this.db.transaction(() => {
      for (const rule of scheduled) {
        const cursor = this.db.prepare('SELECT cursor FROM schedule_cursors WHERE id=? AND revision=? AND enabled=1').get(rule.id,version(rule)) as {cursor:number} | null
        if (!cursor || cursor.cursor >= at) continue
        const policy = rule.missedRuns
        const window = policy && policy.mode !== 'skip' ? policy.windowMinutes * minute : 0
        const after = Math.max(cursor.cursor,at-window-minute)
        let through = at, count = 0
        for (const due of scheduledMinutes(rule.cron,zone(rule),after,at)) {
          this.create(this.slotId(rule,due),rule,due,due < at && policy?.mode === 'ask' ? 'awaiting' : 'ready','scheduled')
          if (++count === 128) { through = due; break }
        }
        this.db.prepare('UPDATE schedule_cursors SET cursor=? WHERE id=?').run(through,rule.id)
      }
    })()
    const rows = this.db.prepare("SELECT * FROM occurrences WHERE state IN ('ready','uncertain') AND next_check<=? ORDER BY next_check,due,rowid LIMIT 128").all(now) as Slot[]
    for (const row of rows) {
      const rule = scheduled.find(candidate => candidate.id === row.rule_id && version(candidate) === row.revision)
      if (rule) await this.execute(row.id,rule,execute,now)
    }
  }

  async run(matcher: AutomationMatcher, due: number, execute: ScheduledEffect, now: number) {
    if (!isScheduled(matcher) || !Number.isSafeInteger(due) || minuteOf(due) !== due || due > now) throw new Error('Select a past or current scheduled UTC minute')
    const id = this.slotId(matcher,due)
    this.db.transaction(() => {
      const prior = this.db.prepare('SELECT state FROM occurrences WHERE id=?').get(id) as {state:string}|undefined
      if (prior && prior.state !== 'awaiting') return
      const cursor = this.db.prepare('SELECT effective FROM schedule_cursors WHERE id=? AND revision=? AND enabled=1').get(matcher.id,version(matcher)) as {effective:number}|undefined
      if (!cursor || due < cursor.effective || !matchesCron(matcher.cron,zone(matcher),new Date(due))) throw new Error('No confirmed active revision covers the selected schedule time')
      this.create(id,matcher,due,'ready','manual')
      this.db.prepare("UPDATE occurrences SET state='ready', trigger='manual' WHERE id=? AND state='awaiting'").run(id)
    })()
    return this.execute(id,matcher,execute,now)
  }

  async runAdditional(matcher: AutomationMatcher, inputKey: string, execute: ScheduledEffect, now: number) {
    if (matcher.enabled === false) throw new Error('Automation is disabled')
    if (!isScheduled(matcher)) throw new Error('Select a scheduled rule')
    const id = digest([this.workspaceId,matcher.id,'additional',inputKey])
    this.db.transaction(() => {
      if (!this.db.prepare('SELECT 1 FROM schedule_cursors WHERE id=? AND revision=? AND enabled=1').get(matcher.id,version(matcher))) throw new Error('Schedule revision is inactive')
      this.create(id,matcher,now,'ready','manual')
    })()
    return this.execute(id,matcher,execute,now)
  }

  private execute(id: string, rule: Rule, perform: ScheduledEffect, now: number) {
    const running = this.active.get(id)
    if (running) return running
    const result = Promise.resolve().then(() => this.executeSteps(id,rule,perform,now)).finally(() => this.active.delete(id))
    this.active.set(id,result)
    return result
  }

  private async executeSteps(id: string, rule: Rule, perform: ScheduledEffect, now: number) {
    const slot = this.db.prepare('SELECT * FROM occurrences WHERE id=?').get(id) as Slot
    // Existing ledgers used different identities for scheduled and additional runs.
    const trigger = slot.trigger ?? (id === this.slotId(rule, slot.due) ? 'scheduled' : 'manual')
    const steps = this.db.prepare('SELECT position,kind,state,receipt FROM occurrence_steps WHERE slot=? ORDER BY position').all(id) as Step[]
    const receipts: OccurrenceActionReceipt[] = []
    for (const step of steps) {
      const effectId = digest([id,step.position,slot.revision])
      const previous = step.receipt ? JSON.parse(step.receipt) as OccurrenceActionReceipt : undefined
      if (previous && step.state === 'done') { receipts.push(previous); continue }
      const live = this.db.prepare("SELECT id FROM schedule_cursors WHERE id=? AND enabled=1 AND revision=?").get(rule.id,slot.revision)
      if (!live || slot.revision !== version(rule) || slot.state === 'withdrawn') {
        receipts.push(previous ?? {type:step.kind, deliveryId:effectId, ...(step.state === 'pending' ? {skipped:'Rule changed or was withdrawn'} : {outcome:'unknown'})})
        continue
      }
      const fresh = this.db.prepare("UPDATE occurrence_steps SET state='started' WHERE slot=? AND position=? AND state='pending'").run(id,step.position).changes === 1
      let receipt: OccurrenceActionReceipt
      try {
        receipt = await perform(rule,slot.due,step.position,effectId,!fresh,trigger)
      } catch (error) {
        receipt = {type:step.kind, outcome:'unknown',error:String(error).slice(0,500)}
      }
      if (!fresh && receipt.outcome === 'not_dispatched') receipt = {type:step.kind, outcome:'unknown', error:'An earlier attempt has no confirmed outcome'}
      receipt = {...receipt, deliveryId:effectId}
      const uncertain = receipt.outcome === 'unknown' || receipt.outcome === 'retry_pending'
      this.db.prepare("UPDATE occurrence_steps SET state=?,receipt=? WHERE slot=? AND position=? AND state!='done'")
        .run(receipt.outcome === 'not_dispatched' ? 'pending' : uncertain ? 'unknown' : 'done',JSON.stringify(receipt),id,step.position)
      const stored = this.db.prepare('SELECT receipt FROM occurrence_steps WHERE slot=? AND position=?').get(id,step.position) as {receipt:string}
      receipts.push(JSON.parse(stored.receipt))
    }
    this.db.prepare(`UPDATE occurrences SET state=CASE
        WHEN EXISTS(SELECT 1 FROM occurrence_steps WHERE slot=occurrences.id AND state='pending') THEN 'ready'
        WHEN EXISTS(SELECT 1 FROM occurrence_steps WHERE slot=occurrences.id AND state!='done') THEN 'uncertain'
        ELSE 'settled' END, next_check=? WHERE id=? AND state IN ('ready','uncertain')`).run(now+minute,id)
    return receipts
  }

  permitsRetry(effectId: string) {
    return !!this.db.prepare(`SELECT 1 FROM occurrence_steps s JOIN occurrences o ON o.id=s.slot
      JOIN schedule_cursors c ON c.id=o.rule_id AND c.revision=o.revision AND c.enabled=1
      WHERE s.effect_id=? AND s.state IN ('started','unknown') AND o.state IN ('ready','uncertain')`).get(effectId)
  }

  inspect(ruleId: string) {
    const slots = this.db.prepare('SELECT id,due,timezone,revision,state FROM occurrences WHERE rule_id=? ORDER BY due DESC LIMIT 32').all(ruleId) as Slot[]
    return slots.map(slot => ({...slot,actions:(this.db.prepare('SELECT position,kind,state,receipt,target,content_revision FROM occurrence_steps WHERE slot=? ORDER BY position').all(slot.id) as Step[])
      .map(step => ({...step, target:step.kind === 'message' && step.target ? JSON.parse(step.target) : step.target, receipt:step.receipt ? JSON.parse(step.receipt) : null}))}))
  }

  async drain() { await Promise.allSettled([...this.ticks,...this.active.values()]) }
  close() { this.db.close() }
}
