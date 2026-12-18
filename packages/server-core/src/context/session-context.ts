import { isDirectUserSource, isPrivateResidentReview } from '../sessions/input-contracts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Message, RequestContextSnapshot } from '@phaneris/core/types'
import type { DurableCanonicalModelContext, DurableModelPrepareRequest, DurableModelOutcomeRequest, DurableToolPrepareRequest } from '@phaneris/shared/durable-runtime/types'
import { durableToolOperationId } from '@phaneris/shared/durable-runtime/identity'
import type { ResidentDependencies, ResidentSegment, ResidentInboxEvent } from '@phaneris/session-tools-core/resident-context-contracts'
import { ContextMetadataStore } from './metadata-store'
import { assembleContext } from './assembler'
import { getSourceReader } from './source-reader'
import { visibleSpeaker, foregroundText } from '../sessions/conversation-files'

export interface ResidentMaterialRefresh { id: string; originalInputId: string; inputId?: string; attempts: number; nextAt: number }
function snapshotMetadata(snapshot?: RequestContextSnapshot): RequestContextSnapshot | undefined {
  // Runtime owns the complete request evidence. Views retain sizes, hashes and
  // identities without copying every tool description on each projection write.
  return snapshot ? { ...snapshot, tools: snapshot.tools.map(({ description: _description, ...tool }) => tool) } : undefined
}
export function uniqueDependencies(d: ResidentDependencies): ResidentDependencies {
  const sources = new Map<string, ResidentDependencies['sources'][number]>()
  for (const source of d.sources) {
    const key = JSON.stringify([source.sessionId, source.messageId, source.contentHash, source.readPurpose, source.materialMode ?? 'content'])
    const ranges = [...sources.get(key)?.ranges ?? [], ...source.ranges ?? []]
    sources.set(key, { ...source, ...(ranges.length ? { ranges: [...new Map(ranges.map(range => [JSON.stringify(range), range])).values()] } : {}) })
  }
  return { sources: [...sources.values()],
    knowledge: [...new Map((d.knowledge ?? []).map(r => [JSON.stringify(r), r])).values()] }
}

/** Host-owned transcript visibility, source checks and business call admission. */
export class SessionContext extends ContextMetadataStore {
  async warm(messages: readonly Message[], inputId: string): Promise<void> {
    const input = messages.find(m => m.id === inputId)
    if (input) await getSourceReader(this.workspace.rootPath).warm([this.sessionId])
  }
  recordNativeRequest(request: DurableModelPrepareRequest, cursor: number, inputMessageId: string, dependencies: ResidentDependencies, reading?: ResidentSegment['reading'], configRevision?: string) {
    if (request.purpose) return
    const prior = this.segmentForRun(request.runOperationId)
    const view: ResidentSegment = prior ?? { id: randomUUID(), runOperationId: request.runOperationId, inputMessageId, createdAt: Date.now(), cursor,
      generationFloor: cursor, memoryVersion: this.memory.contextVersion(), dependencies, selectedInputs: [inputMessageId], omittedItems: 0, eventIds: [], requests: [] }
    view.cursor = cursor; view.dependencies = uniqueDependencies(dependencies); view.reading = reading
    view.requests.push({ providerRequestId: request.providerRequestId, requestHash: request.canonicalRequestHash, dependencies: structuredClone(view.dependencies),
      configRevision, snapshot: snapshotMetadata(request.contextSnapshot), disposition: 'entered' })
    this.db.transaction(() => { this.saveSegment(view); this.savePointer({ ...this.pointer(), activeSegmentId: view.id }) })()
  }
  prepare(canonical: DurableCanonicalModelContext, messages: readonly Message[], runOperationId: string, inputMessageId: string, events: ResidentInboxEvent[] = []): DurableCanonicalModelContext {
    return this.memory.withSourceSnapshot(() => {
      const inputIndex = messages.findIndex(m => m.id === inputMessageId)
      const input = messages[inputIndex]
      if (!input) throw new Error('Current input is missing from the committed transcript')
      const projectId = input.projectScope?.projectId ?? null
      const foreground = !input.hidden && isDirectUserSource(input.inputSource) && input.role === 'user'
      const prior = this.segmentForRun(runOperationId)
      const dependencies: ResidentDependencies = { sources: [] }
      const items: DurableCanonicalModelContext['items'] = []
      const current = this.memory.readSource({sessionId:this.sessionId,messageId:input.id,readPurpose:'historical'})
      dependencies.sources.push({sessionId:this.sessionId,messageId:input.id,readPurpose:'historical',contentHash:current.contentHash,projectId})
      const boundary = this.pointer().resetAfter
      const start = boundary ? messages.findIndex(m=>m.id===boundary) : -1
      const missing: string[] = []
      if (foreground && (!boundary || start >= 0)) {
        const byId = new Map(messages.map(m => [m.id,m]))
        const visible = new Set<string>()
        for (let index = start + 1; index < inputIndex; index++) {
          const m = messages[index]!
          const speaker = visibleSpeaker(m,m.role)
          if (!speaker || isPrivateResidentReview(m.inputSource)) continue
          const owner = m.commission ? byId.get(m.commission.inputId) : m
          if ((owner?.projectScope?.projectId ?? null) !== projectId) continue
          const ref = {sessionId:this.sessionId,messageId:m.id,readPurpose:'historical' as const}
          try {
            if (m.commission && (!owner || this.memory.isSourceSuppressed({...ref,messageId:owner.id}))) continue
            const source = this.memory.readSource(ref)
            const content = foregroundText(m, visible, true)
            visible.add(m.id)
            if (!content) continue
            dependencies.sources.push({...ref,contentHash:source.contentHash,materialMode:'content'})
            const key = 'mainline:' + m.id
            items.push({kind:speaker==='user'?'user':'assistant',eventId:key,operationId:source.contentHash,seq:index+1,content})
          } catch { missing.push(m.id) }
        }
      }
      const observedDependencies = prior?.observedDependencies
      const segment: ResidentSegment = {
        id: prior?.id ?? randomUUID(), runOperationId, inputMessageId, createdAt:prior?.createdAt ?? Date.now(),
        cursor:canonical.cursor,generationFloor:prior?.generationFloor ?? canonical.cursor,
        memoryVersion:this.memory.contextVersion(),observedDependencies,
        dependencies:uniqueDependencies({...observedDependencies,sources:[...dependencies.sources,...observedDependencies?.sources ?? []]}),
        selectedInputs:items.map(item=>item.eventId.slice('mainline:'.length)),omittedItems:missing.length,eventIds:events.map(e=>e.eventId),requests:prior?.requests??[],
      }
      this.db.transaction(()=>{
        this.saveSegment(segment)
        if(foreground)this.savePointer({...this.pointer(),activeSegmentId:segment.id})
      })()
      const contextText = [foreground ? 'Conversation: conversations://' + this.sessionId + '.md. Published deliveries are historical results.' : '',
        missing.length ? 'Some prior sources are unavailable. Do not infer missing content.' : '',
      ].filter(Boolean).join('\n')
      return {cursor:canonical.cursor,items,fenced:true,resident:{segmentId:segment.id,contextText,
        ...(foreground?{conversationScope:JSON.stringify([this.sessionId,projectId,boundary??null])}:{})}}
    })
  }
  prepareDiagnostic(canonical: DurableCanonicalModelContext, runOperationId: string, inputMessageId: string, reason: string, foreground = true): DurableCanonicalModelContext {
    const prior = this.segmentForRun(runOperationId)
    const segment: ResidentSegment = { id: prior?.id ?? randomUUID(), runOperationId, inputMessageId, createdAt: prior?.createdAt ?? Date.now(),
      cursor: canonical.cursor, generationFloor: prior?.generationFloor ?? canonical.cursor, memoryVersion: this.memory.contextVersion(),
      dependencies: { sources: [] }, selectedInputs: [], omittedItems: canonical.items.length,
      eventIds: [], requests: prior?.requests ?? [], diagnostic: { code: 'source_unavailable', message: reason } }
    this.saveSegment(segment)
    if (foreground) this.savePointer({ ...this.pointer(), activeSegmentId: segment.id })
    return assembleContext({ strategy: 'foreground', canonical, segmentId: segment.id,
      contextText: JSON.stringify({ currentInputId: inputMessageId, diagnostic: segment.diagnostic, instruction: 'Explain the missing sources. Do not act on unavailable information.' }) })!
  }
  track(dependencies: Partial<ResidentDependencies>, runOperationId?: string): void {
    const active = runOperationId ? this.segmentForRun(runOperationId) : this.get().activeSegment
    if (!active) return
    const merge = (base: ResidentDependencies) => uniqueDependencies({ sources: [...base.sources, ...dependencies.sources ?? []],
      knowledge: [...base.knowledge ?? [], ...dependencies.knowledge ?? []] })
    this.saveSegment({ ...active, dependencies: merge(active.dependencies), observedDependencies: merge(active.observedDependencies ?? { sources: [] }) })
  }
  valid(segment: ResidentSegment): boolean { return this.memory.dependenciesValid(segment.dependencies) }
  assertRequest(request: DurableModelPrepareRequest): void {
    const segment = request.purpose ? this.segmentForView(request.residentContext?.segmentId) : this.segmentForRun(request.runOperationId)
    if (!segment || (!request.purpose && request.residentContext?.segmentId !== segment.id)) throw new Error('context_view_missing: Request does not match its committed view')
    if (!this.memory.dependenciesValid(segment.dependencies)) throw new Error('context_source_unavailable: A request source was changed, withdrawn or forgotten; read current sources and rebuild')
  }
  entered(request: DurableModelPrepareRequest, modelOperationId?: string): void {
    if (request.residentContext) this.db.prepare('INSERT OR IGNORE INTO context_model_views VALUES(?,?,?)').run(this.sessionId, request.providerRequestId, request.residentContext.segmentId)
    if (request.purpose) return
    const segment = this.segmentForRun(request.runOperationId)!
    segment.requests.push({ providerRequestId: request.providerRequestId, modelOperationId, requestHash: request.canonicalRequestHash,
      dependencies: structuredClone(segment.dependencies), snapshot: snapshotMetadata(request.residentContext?.snapshot), disposition: 'entered' })
    this.saveSegment(segment)
  }
  outcome(request: DurableModelOutcomeRequest): boolean {
    const view = request.purpose ? this.db.prepare('SELECT view_id FROM context_model_views WHERE session_id=? AND provider_request_id=?')
      .get(this.sessionId, request.providerRequestId) as { view_id: string } | undefined : undefined
    const segment = request.purpose ? this.segmentForView(view?.view_id) : this.segmentForRun(request.runOperationId)
    const actual = segment?.requests.find(r => r.providerRequestId === request.providerRequestId)
    return !!segment && (actual ? this.memory.dependenciesValid(actual.dependencies) : this.valid(segment))
  }
  committed(request: DurableModelOutcomeRequest, valid: boolean, invalidation?: import('@phaneris/core/types').SessionDelegationInput['invalidation']): void {
    const segment = this.segmentForRun(request.runOperationId), item = segment?.requests.find(r => r.providerRequestId === request.providerRequestId)
    if (segment && item) {
      item.disposition = valid ? 'committed' : 'stale'
      if (!valid) item.invalidation = invalidation
      const calls = z.array(z.union([z.object({ type: z.literal('toolCall'), id: z.string(), name: z.string() }).passthrough(),
        z.object({ type: z.enum(['text', 'thinking', 'image']) }).passthrough()])).safeParse(request.content)
      item.calls = valid && calls.success ? calls.data.flatMap(call => call.type === 'toolCall' ? [{ id: call.id, name: call.name }] : []) : []
      this.saveSegment(segment)
    }
  }
  assertBusinessTool(request: DurableToolPrepareRequest, currentInputId = this.get().activeSegment?.inputMessageId): void {
    const name = request.toolName.replace(/^mcp__session__/, '')
    const action = (request.args.command as { action?: string } | undefined)?.action
    if (!(name === 'assistant_coordinate' && action === 'intake') && !(name === 'assistant_worker_control' && ['resume', 'retry', 'message', 'configure'].includes(String(action)))) return
    const segment = this.segmentForRun(request.runOperationId)
    if (!segment || segment.inputMessageId !== currentInputId) throw new Error('work_input_conflict: A newer input owns the foreground; inspect current requirements')
    const producer = segment.requests.find(item => item.modelOperationId === request.toolBatchId)
    if (!producer || producer.disposition !== 'committed' || !producer.calls?.some(call => call.id === request.providerToolCallId && call.name.replace(/^mcp__session__/, '') === name)) {
      throw new Error('Business calls require their committed producer request')
    }
    if (!this.memory.dependenciesValid(producer.dependencies)) throw new Error('context_source_unavailable: Re-read current sources before dispatch')
    this.db.prepare('INSERT OR IGNORE INTO work_admissions VALUES(?,?,?)').run(durableToolOperationId(request.runOperationId, request.providerToolCallId), request.runOperationId, producer.providerRequestId)
  }
  private admittedRequest(operationId: string) {
    const admission = this.db.prepare('SELECT run_id,provider_request_id FROM work_admissions WHERE operation_id=?').get(operationId) as { run_id: string; provider_request_id: string } | undefined
    const segment = admission && this.segmentForRun(admission.run_id), producer = segment && segment.requests.find(item => item.providerRequestId === admission!.provider_request_id)
    if (!admission || !segment || !producer) throw new Error('No current Host admission for this business operation')
    if (producer.disposition !== 'committed' || !this.memory.dependenciesValid(producer.dependencies)) {
      throw new Error('context_source_unavailable: Re-read current materials before dispatch')
    }
    return { producer, inputId: segment.inputMessageId }
  }
  admittedScope(operationId: string) {
    return { inputId: this.admittedRequest(operationId).inputId }
  }
  /** Derived supplements are invalidated with their producer's sources.
   * These are verification references, never text to copy into the worker. */
  controlEvidence(operationId: string): ResidentDependencies {
    return this.admittedRequest(operationId).producer.dependencies
  }
  requestRefresh(originalInputId: string): void {
    this.db.prepare(`INSERT INTO material_refresh VALUES(?,?,'pending',NULL,0,?) ON CONFLICT(session_id,original_input) DO UPDATE SET state='pending',next_at=excluded.next_at
      WHERE material_refresh.attempts<2 AND material_refresh.state NOT IN ('pending','running','cancelled')`).run(this.sessionId, originalInputId, Date.now() + 100)
  }
  pendingRefresh(): ResidentMaterialRefresh | undefined {
    const row = this.db.prepare("SELECT * FROM material_refresh WHERE session_id=? AND state='pending' ORDER BY next_at LIMIT 1").get(this.sessionId) as { original_input: string; input_id: string | null; attempts: number; next_at: number } | undefined
    return row ? { id: row.original_input, originalInputId: row.original_input, inputId: row.input_id ?? undefined, attempts: row.attempts, nextAt: row.next_at } : undefined
  }
  claimRefresh(job: ResidentMaterialRefresh): string | undefined {
    return this.db.transaction(() => { const pending = this.pendingRefresh(); if (!pending || pending.id !== job.id || pending.attempts >= 2 || pending.nextAt > Date.now()) return
      const inputId = `resident-refresh:${job.originalInputId}:${pending.attempts + 1}`
      this.db.prepare("UPDATE material_refresh SET state='running',input_id=?,attempts=attempts+1 WHERE session_id=? AND original_input=?").run(inputId, this.sessionId, job.originalInputId); return inputId })()
  }
  finishRefresh(inputId: string, complete: boolean): void { this.db.prepare(`UPDATE material_refresh SET state=CASE WHEN ? THEN 'done' WHEN attempts>=2 THEN 'attention' ELSE 'pending' END,next_at=? WHERE session_id=? AND input_id=? AND state IN ('running','pending')`).run(complete ? 1 : 0, Date.now() + 1000, this.sessionId, inputId) }
  cancelRefresh(): void { this.db.prepare("UPDATE material_refresh SET state='cancelled' WHERE session_id=? AND state IN ('running','pending')").run(this.sessionId) }
}
