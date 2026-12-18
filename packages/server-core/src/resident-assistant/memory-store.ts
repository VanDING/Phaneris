import { createHash } from 'node:crypto'
import { canonicalJson } from '@phaneris/shared/durable-runtime/identity'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { validateSessionId } from '@phaneris/shared/sessions'
import { type SourceMaterialReference } from '@phaneris/core/types'
import { getSourceReader, type SourceReader } from '../context/source-reader'
import type { MemorySource, MemorySourceResult } from '@phaneris/shared/protocol'
import { openSqliteDatabase, type SqliteDatabase } from '../runtime/sqlite'
import { isDirectUserMessage, historySourceContent, sourceContentHash, sourceContentMatches } from './source-provenance'
import type { MemorySuppressionQuery, MemorySuppressionPage, MemorySuppressionMerge, MemorySuppressionMergeResult } from '@phaneris/session-tools-core/memory-contracts'
import type { ObservationVerifier } from './source-observation'
import { ProjectMemoryService, type ProjectMemoryRequestReceipt } from './project-memory'
import { knowledgeSourceVersion } from '@phaneris/shared/agent/knowledge-materials'
const digest = (text: string) => createHash('sha256').update(text).digest('hex')

export class AssistantMemoryStore {
  readonly projects: ProjectMemoryService
  private readonly db: SqliteDatabase
  private readonly resolvingSources = new Set<string>()
  private readonly sourceSnapshot = new Map<string, ReturnType<SourceReader['read']>>()
  private readonly sourceValidations = new Map<string, MemorySourceResult>()
  private readonly sourceChecks = new Map<string, { version: string; message: import('@phaneris/shared/sessions').StoredMessage; contentHash: string; directUser: boolean; observation?: MemorySourceResult['observation'] }>()
  private snapshotDepth = 0
  private sourceFileLoads = 0
  private sourceCacheHits = 0
  constructor(private readonly workspace: { id: string; rootPath: string }, private readonly verifyObservation?: ObservationVerifier) {
    const root = join(workspace.rootPath, 'assistant', 'memory')
    mkdirSync(root, { recursive: true })
    this.db = openSqliteDatabase(join(root, 'memory.db'))
    this.db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS owner (singleton INTEGER PRIMARY KEY CHECK(singleton=1), workspace_id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS meta (singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL);
      INSERT OR IGNORE INTO meta VALUES (1, 0);
      CREATE TABLE IF NOT EXISTS project_requests(id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,project_id TEXT NOT NULL,entry_id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS suppression_imports(request_id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,result TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS suppression (memory_id TEXT NOT NULL, source_key TEXT NOT NULL, PRIMARY KEY(memory_id, source_key));
      CREATE INDEX IF NOT EXISTS suppression_source ON suppression(source_key);`)
    this.db.exec('CREATE TABLE IF NOT EXISTS derived_sources(source_key TEXT PRIMARY KEY,dependencies TEXT NOT NULL);')
    this.db.prepare('INSERT OR IGNORE INTO owner VALUES (1, ?)').run(workspace.id)
    const owner = this.db.prepare('SELECT workspace_id FROM owner WHERE singleton=1').get() as { workspace_id: string }
    if (owner.workspace_id !== workspace.id) {
      this.db.close()
      throw new Error('Memory database belongs to another workspace')
    }
    this.projects = new ProjectMemoryService(workspace, this)
  }

  close(): void {
    this.db.close()
  }
  /** Request references only: Project text and entry authority remain in MEMORY.md. */
  projectRequest(id: string): ProjectMemoryRequestReceipt | undefined {
    return this.db.prepare('SELECT fingerprint,project_id AS projectId,entry_id AS entryId FROM project_requests WHERE id=?').get(id) as ProjectMemoryRequestReceipt | undefined
  }
  recordProjectRequest(id: string, receipt: ProjectMemoryRequestReceipt): void {
    const previous = this.projectRequest(id)
    if (previous && (previous.fingerprint !== receipt.fingerprint || previous.projectId !== receipt.projectId || previous.entryId !== receipt.entryId)) throw new Error('Project memory request receipt conflict')
    this.db.prepare('INSERT OR IGNORE INTO project_requests VALUES(?,?,?,?)').run(id, receipt.fingerprint, receipt.projectId, receipt.entryId)
  }
  getDiagnostics(): { sourceFileLoads: number; sourceCacheHits: number } { return { sourceFileLoads: this.sourceFileLoads, sourceCacheHits: this.sourceCacheHits } }
  withSourceSnapshot<T>(operation: () => T): T {
    this.snapshotDepth++
    try { return operation() }
    finally { if (--this.snapshotDepth === 0) { this.sourceSnapshot.clear(); this.sourceValidations.clear() } }
  }
  contextVersion(): number { return this.version() }
  registerDerivedSources(sources: MemorySource[], dependencies: import('@phaneris/session-tools-core/resident-context-contracts').ResidentDependencies): void {
    this.db.transaction(() => { for (const source of sources) this.db.prepare('INSERT INTO derived_sources VALUES(?,?) ON CONFLICT(source_key) DO UPDATE SET dependencies=excluded.dependencies').run(this.sourceKey(source), JSON.stringify(dependencies)) })()
  }
  isSourceSuppressed(source: MemorySource): boolean { return this.suppressed(source) }
  dependenciesValid(dependencies: import('@phaneris/session-tools-core/resident-context-contracts').ResidentDependencies): boolean {
    return this.dependencyIssue(dependencies) === undefined
  }
  dependencyIssue(dependencies: import('@phaneris/session-tools-core/resident-context-contracts').ResidentDependencies): string | undefined {
    return this.withSourceSnapshot(() => {
      // Source availability is an I/O boundary: a missing/corrupt source invalidates
      // dependent model material, rather than falling back to a cached excerpt.
      for (const source of dependencies.knowledge ?? []) {
        try { if (knowledgeSourceVersion(this.workspace.rootPath, source.sourceSlug) !== source.version) return `Knowledge source ${source.sourceSlug} version changed` }
        catch { return `Knowledge source ${source.sourceSlug} is unavailable` }
      }
      for (const source of dependencies.sources) {
        try {
        const current = this.readSource({ ...source, expectedContentHash: source.contentHash, readPurpose: source.readPurpose }, true)
        if (source.projectId !== undefined && source.projectId !== (current.projectId ?? null)) return `Source ${source.sessionId}/${source.messageId} project changed`
        if (source.observation && (current.observation?.operationId !== source.observation.operationId || current.observation.runOperationId !== source.observation.runOperationId)) return `Source ${source.sessionId}/${source.messageId} observation changed`
        } catch (error) { return `Source ${source.sessionId}/${source.messageId}: ${error instanceof Error ? error.message : 'unavailable'}` }
      }
      return undefined
    })
  }

  private version(): number {
    return (this.db.prepare('SELECT version FROM meta WHERE singleton=1').get() as { version: number }).version
  }

  hasWithdrawnSource(sessionId: string) {
    return !!this.db.prepare("SELECT 1 FROM suppression WHERE json_extract(source_key, '$[0]')=? LIMIT 1").get(sessionId)
  }

  private sourceKey(source: MemorySource): string { return JSON.stringify([source.sessionId, source.messageId]) }

  private suppressed(source: MemorySource): boolean {
    return !!this.db.prepare('SELECT 1 FROM suppression WHERE source_key=? LIMIT 1').get(this.sourceKey(source))
  }

  exportSuppression(query: MemorySuppressionQuery): MemorySuppressionPage {
    return this.db.transaction(() => {
      const version = this.version(), limit = query.limit ?? 200, offset = query.cursor?.offset ?? 0
      if (query.cursor && (query.cursor.version !== version || query.cursor.limit !== limit)) throw new Error('Suppression cursor version or page size changed; restart export')
      const rows = this.db.prepare('SELECT memory_id,source_key FROM suppression ORDER BY memory_id,source_key LIMIT ? OFFSET ?').all(limit + 1, offset) as Array<{ memory_id: string; source_key: string }>
      return { formatVersion: 1 as const, workspaceId: this.workspace.id, version, entries: rows.slice(0, limit).map(row => {
        const [sessionId, messageId] = JSON.parse(row.source_key) as [string, string]
        return { memoryId: row.memory_id, source: { sessionId, messageId } }
      }), nextCursor: rows.length > limit ? { version, offset: offset + limit, limit } : null }
    })()
  }

  mergeSuppression(command: MemorySuppressionMerge): MemorySuppressionMergeResult {
    if (command.workspaceId !== this.workspace.id) throw new Error('Suppression bundle belongs to another workspace')
    const outcome = this.db.transaction(() => {
      const fingerprint = digest(canonicalJson(command))
      const receipt = this.db.prepare('SELECT fingerprint,result FROM suppression_imports WHERE request_id=?').get(command.requestId) as { fingerprint: string; result: string } | undefined
      if (receipt) {
        if (receipt.fingerprint !== fingerprint) throw new Error('Suppression import request conflict: payload changed')
        return JSON.parse(receipt.result) as MemorySuppressionMergeResult
      }
      let inserted = 0
      const affectedIds = [...new Set(command.entries.map(entry => entry.memoryId))]
      for (const entry of command.entries) inserted += this.db.prepare('INSERT OR IGNORE INTO suppression VALUES(?,?)').run(entry.memoryId, this.sourceKey(entry.source)).changes
      if (inserted) this.db.prepare('UPDATE meta SET version=version+1 WHERE singleton=1').run()
      const result = { version: this.version(), inserted, affectedIds }
      this.db.prepare('INSERT INTO suppression_imports VALUES(?,?,?)').run(command.requestId, fingerprint, JSON.stringify(result))
      return result
    })()
    return outcome
  }

  private historicalDependenciesValid(dependencies: import('@phaneris/session-tools-core/resident-context-contracts').ResidentDependencies): boolean {
    if (dependencies.knowledge?.some(reference => knowledgeSourceVersion(this.workspace.rootPath, reference.sourceSlug) !== reference.version)) return false
    return dependencies.sources.every(reference => {
      try { this.readSource({ ...reference, expectedContentHash: reference.contentHash, readPurpose: 'historical' }, true); return true } catch { return false }
    })
  }
  readHistoricalSources(sessionId: string, references: Array<{ messageId: string; contentHash: string }>): Array<{ source?: MemorySourceResult; unavailable?: string }> {
    return this.withSourceSnapshot(() => references.map(reference => {
      try { return { source: this.readSource({ sessionId, messageId: reference.messageId, expectedContentHash: reference.contentHash, readPurpose: 'historical' }) } }
      catch (error) { return { unavailable: error instanceof Error ? error.message : 'Original source unavailable' } }
    }))
  }
  /** Keep the decoded record local to the caller's synchronous validation scope. */
  readHistoricalRecord(source: MemorySource) {
    return this.withSourceSnapshot(() => {
      const { contentHash } = this.readSource({ ...source, readPurpose: 'historical' })
      const record = this.sourceSnapshot.get(this.sourceKey(source))!
      return { message: record.message, version: record.version, contentHash }
    })
  }
  readSource(source: MemorySource & { expectedContentHash?: string; readPurpose?: 'historical' }, validateOnly = false): MemorySourceResult {
    return this.withSourceSnapshot(() => {
      // Successful graph nodes are reusable only inside this synchronous read
      // boundary. Cache neither failures nor in-progress nodes: cycles must
      // still fail, and the next boundary must observe edits and revocation.
      const validationKey = JSON.stringify([source.sessionId, source.messageId, source.expectedContentHash, source.readPurpose])
      const validated = validateOnly ? this.sourceValidations.get(validationKey) : undefined
      if (validated) { this.sourceCacheHits++; return validated }
      validateSessionId(source.sessionId)
      if (this.suppressed(source)) throw new Error('Source withdrawn')
      const cacheKey = this.sourceKey(source)
      const reader = getSourceReader(this.workspace.rootPath), location = reader.describe(source.sessionId, source.messageId)
      const known = this.sourceChecks.get(cacheKey)
      const checked = validateOnly && known?.version === location.version && (!source.expectedContentHash || source.expectedContentHash === known.contentHash) ? known : undefined
      let original = this.sourceSnapshot.get(cacheKey)
      if (original || checked) this.sourceCacheHits++
      else {
        this.sourceFileLoads++
        original = reader.read(source.sessionId, source.messageId)
        this.sourceSnapshot.set(cacheKey, original)
      }
      const session = original?.header ?? location.header, message = original?.message ?? checked!.message
      if (!message) throw new Error('Memory source message does not exist in this workspace')
      if (message.type === 'tool' && ['pending', 'executing', 'backgrounded'].includes(message.toolStatus ?? '')) throw new Error('source_not_committed: Tool outcome is still in flight; read it after Runtime commits the result')
      const valid = (dependencies: import('@phaneris/session-tools-core/resident-context-contracts').ResidentDependencies) => source.readPurpose === 'historical' ? this.historicalDependenciesValid(dependencies) : this.dependenciesValid(dependencies)
      if (message.delegationInput?.materialDependencies && !valid(message.delegationInput.materialDependencies)) {
        throw new Error('Delegated source is unavailable because its original materials changed or were forgotten')
      }
      if (message.delegationRefresh && !valid(message.delegationRefresh.materialDependencies)) throw new Error('Refreshed delegated source is unavailable because its materials changed or were forgotten')
      const lineage = this.db.prepare('SELECT dependencies FROM derived_sources WHERE source_key=?').get(this.sourceKey(source)) as { dependencies: string } | undefined
      if (lineage) {
        const key = this.sourceKey(source)
        if (this.resolvingSources.has(key)) throw new Error('Derived source dependency cycle is unavailable')
        this.resolvingSources.add(key)
        try {
          if (!valid(JSON.parse(lineage.dependencies))) throw new Error('Derived source is unavailable because its original materials changed or were forgotten')
        } finally { this.resolvingSources.delete(key) }
      } else if (source.readPurpose !== 'historical' && session?.sessionKind === 'resident_assistant' && message.type !== 'user') {
        throw new Error('Historical resident-derived source has no verifiable material lineage and is unavailable for model recall')
      }
      if (message.commission && this.suppressed({sessionId:source.sessionId, messageId:message.commission.inputId})) throw new Error('Commission withdrawn')
      const content = historySourceContent(message)
      const contentHash = checked && !original ? checked.contentHash : sourceContentHash(this.workspace.rootPath, source.sessionId, content)
      if (source.expectedContentHash && source.expectedContentHash !== contentHash && !sourceContentMatches(this.workspace.rootPath, source.sessionId, content, source.expectedContentHash)) throw new Error('Memory source content hash changed; search again before reading')
      const directUser = checked && !original ? checked.directUser : isDirectUserMessage(message)
      if (original) {
        const { id, type, timestamp, projectScope, hidden, inputSource, delegationInput, delegationRefresh, toolStatus, commission } = message
        this.sourceChecks.delete(cacheKey); this.sourceChecks.set(cacheKey, { version: original.version, contentHash, directUser,
          message: { id, type, timestamp, projectScope, hidden, inputSource, delegationInput, delegationRefresh, toolStatus, commission, content: '' } })
        while (this.sourceChecks.size > 4096) this.sourceChecks.delete(this.sourceChecks.keys().next().value!)
      }
      const observation = checked && !original ? checked.observation : message.type === 'tool' && message.toolStatus === 'completed' && !message.isError && message.durableOperationId && message.toolUseId && message.toolName && message.toolInput && message.toolResult
        ? this.verifyObservation?.({ sessionId: source.sessionId, operationId: message.durableOperationId, providerToolCallId: message.toolUseId,
          toolName: message.toolName, toolInput: message.toolInput, toolResult: message.toolResult }) : undefined
      if (original) this.sourceChecks.get(cacheKey)!.observation = observation
      const result = { sessionId: source.sessionId, messageId: source.messageId, content, role: message.type, timestamp: message.timestamp,
        projectId: message.projectScope ? message.projectScope.projectId ?? undefined : session?.projectId,
        directUser, contentHash, observation }
      this.sourceValidations.set(validationKey, result)
      return result
    })
  }
}
