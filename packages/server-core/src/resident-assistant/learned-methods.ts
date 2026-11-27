import { existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { forgetMethodSkill, methodSkillPath, publishMethodSkill, readMethodHash, skillContentHash } from '@phaneris/shared/skills'
import { assertAssistantMemoryLearning, readAssistantMemoryPolicy } from '@phaneris/shared/workspaces'
import type { MethodProposal } from '@phaneris/session-tools-core/method-contracts'
import type { MemorySource, MemorySourceResult } from '@phaneris/session-tools-core/memory-contracts'
import type { SessionExecutionConfig } from '@phaneris/core/types'
import type { TaskProjectionView } from '@phaneris/session-tools-core/task-delegation-contracts'
import type { SqliteDatabase } from '../runtime/sqlite'
import { lexicalScore } from './memory-lexical'

type State = 'candidate' | 'publishing' | 'active' | 'disabled' | 'superseded' | 'forgotten'
interface MethodRow {
  id: string
  revision: number
  state: State
  project: string
  slug: string
  draft: string
  source: string
  path: string
  hash: string
  grant: string | null
}
interface Evidence extends MemorySource {
  contentHash: string
  taskId: string
  version: number
  changeId: string
  quote: string
  result?: { assignmentId: string; manifestRevision: number }
}
type Selection = NonNullable<SessionExecutionConfig['learnedMethods']>[number]
export class LearnedMethods {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly workspace: { id: string; rootPath: string },
    private readonly source: (ref: MemorySource & { expectedContentHash?: string }) => MemorySourceResult,
    private readonly standingGrant?: (id: string, target: string) => boolean,
  ) {
    db.exec(`CREATE TABLE IF NOT EXISTS learned_methods(
      id TEXT NOT NULL, revision INTEGER NOT NULL, state TEXT NOT NULL, project TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
      draft TEXT NOT NULL, source TEXT NOT NULL, path TEXT NOT NULL, hash TEXT NOT NULL, grant TEXT, PRIMARY KEY(id,revision));
      CREATE INDEX IF NOT EXISTS methods_scope ON learned_methods(project,state);
      CREATE TABLE IF NOT EXISTS method_uses(assignment TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,task TEXT NOT NULL,
        version INTEGER NOT NULL,reason TEXT NOT NULL, PRIMARY KEY(assignment,id));
      CREATE TABLE IF NOT EXISTS method_deliveries(assignment TEXT NOT NULL,id TEXT NOT NULL,request TEXT NOT NULL,
        coverage TEXT NOT NULL,hash TEXT NOT NULL, PRIMARY KEY(assignment,id,request))`)
    const columns = db.prepare('PRAGMA table_info(method_deliveries)').all() as { name: string }[]
    if (!columns.some((column) => column.name === 'chars'))
      db.transaction(() => {
        db.exec('ALTER TABLE method_deliveries ADD COLUMN chars INTEGER')
        db.exec('ALTER TABLE method_deliveries ADD COLUMN prefix_hash TEXT')
      })()
  }

  private row(id: string, revision?: number) {
    const row = (
      revision === undefined
        ? this.db.prepare('SELECT * FROM learned_methods WHERE id=? ORDER BY revision DESC LIMIT 1').get(id)
        : this.db.prepare('SELECT * FROM learned_methods WHERE id=? AND revision=?').get(id, revision)
    ) as MethodRow | undefined
    if (!row) throw new Error('Unknown learning method or revision')
    return row
  }

  list(projectId?: string, state?: State) {
    const rows = this.db
      .prepare(
        `SELECT * FROM learned_methods WHERE project IN ('',?) AND state<>'forgotten'
      AND (? IS NULL OR state=?) ORDER BY rowid DESC LIMIT 50`,
      )
      .all(projectId ?? '', state ?? null, state ?? null) as MethodRow[]
    return {
      items: rows.flatMap((row) => {
        try {
          this.checkSource(row)
          return [this.view(row)]
        } catch {
          return []
        }
      }),
    }
  }

  grantTarget(id: string) {
    return 'learned-methods:' + (this.row(id).project || 'workspace')
  }

  assertScope(id: string, projectId?: string) {
    const scope = this.row(id).project
    if (scope && scope !== projectId) throw new Error('Method is outside the current project')
  }

  private view(row: MethodRow) {
    const { name, applies, excludes } = JSON.parse(row.draft) as MethodProposal
    return {
      id: row.id,
      revision: row.revision,
      state: row.state,
      slug: row.slug,
      projectId: row.project || undefined,
      name,
      applies,
      excludes,
      path: row.path,
      hash: row.hash,
    }
  }

  references(config: SessionExecutionConfig) {
    return (config.learnedMethods ?? []).map((ref) => {
      const { sessionId, messageId, contentHash } = this.checkSource(this.row(ref.id, ref.revision))
      return { sessionId, messageId, contentHash }
    })
  }

  // Suppression is permanent. Commit redaction before cleaning owned files so
  // startup can finish file cleanup after a crash. External edits are preserved.
  redactSuppressed() {
    if (!this.db.prepare('SELECT 1 FROM suppression LIMIT 1').get()) return
    this.db.exec(`WITH RECURSIVE withdrawn(key) AS (
      SELECT source_key FROM suppression
      UNION SELECT d.source_key FROM derived_sources d, json_each(d.dependencies,'$.memories') m
        JOIN suppression s ON s.memory_id=json_extract(m.value,'$.id')
      UNION SELECT d.source_key FROM derived_sources d, json_each(d.dependencies,'$.sources') r
        JOIN withdrawn w ON w.key=json_array(json_extract(r.value,'$.sessionId'),json_extract(r.value,'$.messageId'))
    ) UPDATE learned_methods SET state='forgotten', draft='{}', source=json_remove(source,'$.quote')
      WHERE state<>'forgotten' AND json_array(json_extract(source,'$.sessionId'),json_extract(source,'$.messageId')) IN (SELECT key FROM withdrawn);
      UPDATE method_uses SET reason='' WHERE reason<>'' AND EXISTS (
        SELECT 1 FROM learned_methods m WHERE m.id=method_uses.id AND m.revision=method_uses.revision AND m.state='forgotten'
      )`)
  }

  cleanForgottenFiles() {
    const rows = this.db.prepare("SELECT * FROM learned_methods WHERE state='forgotten' AND grant IS NOT NULL").all() as MethodRow[]
    for (const row of rows) {
      try {
        forgetMethodSkill(row.path, row.hash)
      } catch {
        // Keep the cleanup intent on inaccessible or replaced directories.
        // Other workspace memories remain available; startup retries this file.
        continue
      }
      this.db.prepare('UPDATE learned_methods SET grant=NULL WHERE id=? AND revision=?').run(row.id, row.revision)
    }
  }

  private checkSource(row: MethodRow) {
    const ref = JSON.parse(row.source) as Evidence
    const current = this.source({ sessionId: ref.sessionId, messageId: ref.messageId, expectedContentHash: ref.contentHash })
    if ((current.projectId ?? '') !== row.project) throw new Error('Learning source scope changed')
    return ref
  }

  propose(command: MethodProposal, source: MemorySourceResult, task: TaskProjectionView, authority: 'automatic' | 'user_request') {
    assertAssistantMemoryLearning(readAssistantMemoryPolicy(this.workspace), authority)
    const change = task.changes.find(item => item.inputMessageId === source.messageId && item.producedVersion > 1 && item.items.some(edit => edit.action !== 'kept'))
    const review = task.verification
    const reviewed = review?.result?.source
    const fromReview =
      reviewed?.sessionId === source.sessionId &&
      reviewed.messageId === source.messageId &&
      !!review?.results.some((item) => item.evidence?.includes(command.quote))
    if (!(change && source.directUser && source.content.includes(command.quote)) && !fromReview)
      throw new Error('The proposed method needs an exact Task correction or a version-bound review with evidence')
    const original = change
      ? task.assignments.filter((a) => a.definitionVersion < change.producedVersion && a.result).at(-1)
      : task.assignments.find((a) => a.id === review?.assignmentId)
    const ref: Evidence = {
      taskId: task.task.id,
      version: change?.producedVersion ?? review!.definitionVersion,
      changeId: change?.id ?? review!.id,
      sessionId: source.sessionId,
      messageId: source.messageId,
      contentHash: source.contentHash,
      quote: command.quote,
      ...(original?.result ? { result: { assignmentId: original.id, manifestRevision: original.result.manifestRevision } } : {}),
    }
    if (command.methodId) {
      if (!command.expectedRevision) throw new Error('An amendment requires the expected revision')
      const previous = this.row(command.methodId, command.expectedRevision)
      if (previous.project !== (source.projectId ?? '') || previous.state === 'forgotten') throw new Error('Invalid method amendment scope')
    }
    const id =
      command.methodId ??
      createHash('sha256')
        .update(JSON.stringify([this.workspace.id, task.task.id, ref.changeId, source.sessionId, source.messageId]))
        .digest('hex')
        .slice(0, 32)
    const { name, applies, excludes, body } = command
    const draft = JSON.stringify({ name, applies, excludes, body })
    return this.db.transaction(() => {
      const prior = this.db.prepare('SELECT * FROM learned_methods WHERE id=? ORDER BY revision DESC LIMIT 1').get(id) as
        | MethodRow
        | undefined
      if (prior?.draft === draft && prior.source === JSON.stringify(ref)) return this.view(prior)
      if (prior?.revision !== command.expectedRevision) throw new Error('Refresh the method revision before proposing a change')
      const revision = (prior?.revision ?? 0) + 1,
        slug = 'learned-' + id + '-r' + revision
      const path = methodSkillPath(this.workspace.rootPath, source.projectId, slug)
      const hash = skillContentHash(this.text(draft))
      this.db
        .prepare('INSERT INTO learned_methods VALUES(?,?,?,?,?,?,?,?,?,NULL)')
        .run(id, revision, 'candidate', source.projectId ?? '', slug, draft, JSON.stringify(ref), path, hash)
      return this.view(this.row(id, revision))
    })()
  }

  private text(draft: string) {
    const { name, applies, excludes, body } = JSON.parse(draft) as MethodProposal
    return [
      '---',
      'name: ' + JSON.stringify(name),
      'description: ' + JSON.stringify(applies),
      '---',
      '',
      '# ' + name,
      '',
      applies,
      '',
      excludes,
      '',
      body,
      '',
    ].join('\n')
  }

  publish(id: string, revision: number, grant: string) {
    const row = this.row(id, revision)
    this.checkSource(row)
    if (this.row(id).revision !== revision && !['disabled', 'superseded', 'active'].includes(row.state))
      throw new Error('A newer method revision is available')
    const path = methodSkillPath(this.workspace.rootPath, row.project || undefined, row.slug)
    if (path !== row.path) throw new Error('Method project path changed')
    if (row.state === 'active') {
      this.checkSkill({ ...row, grant })
      this.db.prepare('UPDATE learned_methods SET grant=? WHERE id=? AND revision=?').run(grant, id, revision)
      return this.view(row)
    }
    const resume = row.state === 'publishing' || (!!row.grant && existsSync(path))
    if (!resume && existsSync(path)) throw new Error('Managed skill conflicts with an existing file')
    this.db.prepare("UPDATE learned_methods SET state='publishing',grant=? WHERE id=? AND revision=?").run(grant, id, revision)
    publishMethodSkill(path, this.text(row.draft), resume)
    this.checkSkill({ ...row, grant })
    this.db.transaction(() => {
      this.db.prepare("UPDATE learned_methods SET state='superseded' WHERE id=? AND state='active' AND revision<>?").run(id, revision)
      this.db.prepare("UPDATE learned_methods SET state='active' WHERE id=? AND revision=?").run(id, revision)
    })()
    return this.view(this.row(id, revision))
  }

  recover() {
    for (const row of this.db.prepare("SELECT * FROM learned_methods WHERE state='publishing'").all() as MethodRow[]) {
      try {
        if (!row.grant) continue
        if (row.grant.startsWith('man-')) {
          if (!this.standingGrant?.(row.grant, this.grantTarget(row.id))) continue
        } else {
          const authorization = this.source(JSON.parse(row.grant) as MemorySource & { expectedContentHash: string })
          if (!authorization.directUser) continue
        }
        this.publish(row.id, row.revision, row.grant)
      } catch {
        /* Keep the intent inspectable; never replace a conflicting file. */
      }
    }
  }

  disable(id: string, revision: number) {
    const row = this.row(id, revision)
    if (!['active', 'publishing', 'disabled'].includes(row.state)) throw new Error('Refresh the active revision before disabling it')
    this.db.prepare("UPDATE learned_methods SET state='disabled' WHERE id=? AND revision=?").run(id, revision)
    return this.view(this.row(id, revision))
  }

  private checkSkill(row: MethodRow) {
    if (row.grant?.startsWith('man-') && !this.standingGrant?.(row.grant, this.grantTarget(row.id)))
      throw new Error('Method publication mandate was withdrawn')
    if (readMethodHash(row.path) !== row.hash) throw new Error('Managed skill is missing or has changed')
  }

  search(query: string, projectId?: string) {
    const policy = readAssistantMemoryPolicy(this.workspace)
    if (!policy.valid || !policy.use) return { items: [], reason: 'memory_use_disabled' }
    const rows = this.db
      .prepare("SELECT * FROM learned_methods WHERE state='active' AND project IN ('',?)")
      .all(projectId ?? '') as MethodRow[]
    const ranked = rows
      .flatMap((row) => {
        const item = this.view(row)
        const score = lexicalScore(item.name + ' ' + item.applies, query)
        if (!score || query.includes(item.excludes)) return []
        try {
          this.checkSource(row)
          this.checkSkill(row)
        } catch {
          return []
        }
        return [{ item, score }]
      })
      .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id))
    return { items: ranked.slice(0, 12).map((entry) => entry.item), reason: ranked.length ? 'matched' : 'no_applicable_method' }
  }

  validate(config: SessionExecutionConfig, projectId?: string) {
    const refs = config.learnedMethods ?? []
    const rows = refs.map((ref) => this.row(ref.id, ref.revision))
    if (new Set(refs.map((ref) => ref.id)).size !== refs.length) throw new Error('Duplicate method binding')
    for (const slug of config.skillSlugs ?? []) {
      if (/^learned-[a-f0-9]{32}-r\d+$/.test(slug) && !rows.some((row) => row.slug === slug))
        throw new Error('Worker selection of a learned method requires its explicit revision and reason')
    }
    for (const row of rows) {
      const policy = readAssistantMemoryPolicy(this.workspace)
      if (
        !policy.valid ||
        !policy.use ||
        row.state !== 'active' ||
        (row.project && projectId !== row.project) ||
        !config.skillSlugs?.includes(row.slug)
      )
        throw new Error('Learning method is disabled, out of scope, or not explicitly selected')
      this.checkSource(row)
      this.checkSkill(row)
    }
    return rows.map((row) => this.view(row))
  }

  bind(assignment: string, task: string, version: number, selections: Selection[]) {
    this.db.transaction(() => {
      for (const ref of selections) {
        const previous = this.db.prepare('SELECT revision,reason FROM method_uses WHERE assignment=? AND id=?').get(assignment, ref.id) as
          | { revision: number; reason: string }
          | undefined
        if (previous?.reason === '' && this.row(ref.id, ref.revision).state === 'forgotten') continue
        if (previous && (previous.revision !== ref.revision || previous.reason !== ref.reason))
          throw new Error('Method selection changed on retry')
        if (previous) continue
        this.db
          .prepare('INSERT OR IGNORE INTO method_uses VALUES(?,?,?,?,?,?)')
          .run(assignment, ref.id, ref.revision, task, version, ref.reason)
      }
    })()
  }

  private delivered(
    assignment: string,
    request: string,
    skill: { slug: string; hash: string; coverage: string; chars: number; prefixHash: string },
  ) {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO method_deliveries(assignment,id,request,coverage,hash,chars,prefix_hash) SELECT u.assignment,u.id,?,?,m.hash,?,? FROM method_uses u
      JOIN learned_methods m ON m.id=u.id AND m.revision=u.revision WHERE u.assignment=? AND m.slug=? AND m.hash=?`,
      )
      .run(request, skill.coverage, skill.chars, skill.prefixHash, assignment, skill.slug, skill.hash)
  }

  inspect(
    id: string,
    task: (id: string) => TaskProjectionView | undefined,
    facts: (sessionId: string) => readonly import('@phaneris/shared/durable-runtime/types').RuntimeEvent[],
    revision?: number,
    verification?: (assignment: string) => TaskProjectionView['verification'],
  ) {
    const row = this.row(id, revision)
    const uses = this.db
      .prepare(
        'SELECT assignment AS assignmentId,task AS taskId,id,revision,version,reason FROM method_uses WHERE id=? ORDER BY rowid DESC LIMIT 50',
      )
      .all(id) as Array<{ assignmentId: string; taskId: string; revision: number }>
    let source: Evidence
    try {
      source = this.checkSource(row)
    } catch {
      return {
        id,
        state: 'source_unavailable',
        cleanupPending: row.state === 'forgotten' && !!row.grant,
        uses: uses.map(({ assignmentId, taskId, revision }) => ({ assignmentId, taskId, revision })),
      }
    }
    return {
      ...this.view(row),
      source,
      draft: JSON.parse(row.draft) as MethodProposal,
      revisions: this.db.prepare('SELECT revision,state,hash FROM learned_methods WHERE id=? ORDER BY revision DESC').all(id),
      uses: uses.map((use) => {
        const projection = task(use.taskId),
          assignment = projection?.assignments.find((item) => item.id === use.assignmentId)
        if (assignment?.sessionId && assignment.inputMessageId) {
          const version = this.row(id, use.revision),
            original = this.text(version.draft)
          for (const fact of facts(assignment.sessionId)) {
            if (fact.type !== 'model_outcome_committed') continue
            const outcome = fact.payload as import('@phaneris/shared/durable-runtime/types').DurableModelOutcomeRequest
            if (
              outcome.contextDisposition === 'stale' ||
              ['aborted', 'error'].includes(outcome.stopReason) ||
              !outcome.consumedInputIds?.includes(assignment.inputMessageId)
            )
              continue
            for (const payload of outcome.requestObservation?.payloads ?? [])
              for (const observed of payload.methods ?? []) {
                if (
                  observed.chars > 0 &&
                  observed.chars <= original.length &&
                  (observed.coverage !== 'full' || observed.chars === original.length) &&
                  observed.slug === version.slug &&
                  observed.hash === version.hash &&
                  observed.prefixHash === skillContentHash(original.slice(0, observed.chars))
                )
                  this.delivered(assignment.id, outcome.providerRequestId, observed)
              }
          }
        }
        const deliveries = this.db
          .prepare('SELECT request,coverage,hash,chars,prefix_hash AS prefixHash FROM method_deliveries WHERE assignment=? AND id=?')
          .all(use.assignmentId, id)
        return {
          ...use,
          deliveries,
          result: assignment?.result,
          verification:
            verification?.(use.assignmentId) ??
            (projection?.verification?.assignmentId === use.assignmentId ? projection.verification : undefined),
        }
      }),
    }
  }
}
