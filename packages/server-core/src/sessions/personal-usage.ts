import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { join, normalize } from 'node:path'
import { z } from 'zod'
import type { AssistantMetrics, PiUsage, StoredMessage, Workspace } from '@phaneris/core/types'
import { readAssistantTiming } from '@phaneris/core/utils'
import { decisionOutcome } from '@phaneris/shared/decisions/session'
import type { RuntimeEvent } from '@phaneris/shared/durable-runtime'
import {
  personalUsageSnapshotSchema, type PersonalUsagePeriod, type PersonalUsageReport,
  type PersonalUsageSnapshot, type PersonalUsageTotals,
} from '@phaneris/shared/protocol'
import { sessionDirectoryEntries, type SessionHeader } from '@phaneris/shared/sessions'
import { atomicWriteFileSync } from '@phaneris/shared/utils/files'
import { indexSessionDecisionPoints } from '../decisions/session-report'
import type { RuntimeUsageRow } from '../durable-runtime/index'

type UsageTrace = {
  time: number
  model?: string
  provider?: string
  countsAsRequest: boolean
  usage?: Partial<PiUsage>
  cost?: number
  metrics?: AssistantMetrics
  window?: number
}
type ToolTrace = { time: number; name: string; failed: boolean }
type DecisionTrace = { time: number; outcome: ReturnType<typeof decisionOutcome> }
type Totals = PersonalUsageTotals
const emptyTotals = (): Totals => ({ attempts: 0, requests: 0, metered: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, priced: 0 })
const valid = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0
const dateKey = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map(n => String(n).padStart(2, '0')).join('-')

function addUsage(totals: Totals, trace: UsageTrace) {
  totals.attempts++
  if (trace.countsAsRequest) totals.requests++
  if (trace.usage) {
    totals.metered++
    totals.input += trace.usage.input ?? 0
    totals.output += trace.usage.output ?? 0
    totals.cacheRead += trace.usage.cacheRead ?? 0
    totals.cacheWrite += trace.usage.cacheWrite ?? 0
  }
  if (valid(trace.cost)) {
    totals.cost += trace.cost
    totals.priced++
  }
}
const tokenCount = (value: Totals) => value.input + value.output + value.cacheRead + value.cacheWrite

function newPeriod() {
  const totals = emptyTotals()
  const models = new Map<string, Totals & { model?: string; provider?: string }>()
  const tools = new Map<string, { name: string; calls: number; failures: number }>()
  const days = new Map<string, Totals>()
  const workspaces = new Map<string, { name: string; sessions: number }>()
  const hours = Array<number>(84).fill(0)
  const context = [0, 0, 0, 0]
  const decisions = { changed: 0, unchanged: 0, fallback: 0, discarded: 0, unconfirmed: 0 }
  const times: number[] = [], sessionSamples: number[] = []
  let rated = 0, generation = 0, generated = 0, sessions = 0
  let firstTime = Infinity
  return {
    add(workspace: Workspace, requests: UsageTrace[], calls: ToolTrace[], outcomes: DecisionTrace[]) {
      if (!requests.length && !calls.length && !outcomes.length) return
      sessions++
      const group = workspaces.get(workspace.id) ?? { name: workspace.name, sessions: 0 }
      group.sessions++
      workspaces.set(workspace.id, group)
      const session = emptyTotals()
      for (const trace of requests) {
        firstTime = Math.min(firstTime, trace.time)
        const date = new Date(trace.time)
        const key = dateKey(date)
        const daily = days.get(key) ?? emptyTotals()
        addUsage(daily, trace)
        days.set(key, daily)
        const modelKey = JSON.stringify([trace.provider, trace.model])
        const model = models.get(modelKey) ?? { ...emptyTotals(), provider: trace.provider, model: trace.model }
        addUsage(model, trace)
        models.set(modelKey, model)
        addUsage(totals, trace)
        addUsage(session, trace)
        if (!trace.countsAsRequest) continue
        const hour = ((date.getDay() + 6) % 7) * 12 + Math.floor(date.getHours() / 2)
        hours[hour] = hours[hour]! + 1
        const usage = trace.usage
        if (valid(trace.window) && trace.window > 0 && valid(usage?.input)) {
          const ratio = (usage.input + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0)) / trace.window
          const bin = Math.min(3, Math.floor(4 * ratio))
          context[bin] = context[bin]! + 1
        }
        const timing = readAssistantTiming(trace.metrics)
        if (timing.ttftMs !== null) times.push(timing.ttftMs)
        if (timing.tokensPerSecond !== null && timing.generationMs !== null) {
          rated++
          generation += timing.generationMs
          generated += timing.tokensPerSecond * timing.generationMs / 1000
        }
      }
      if (session.metered) sessionSamples.push(tokenCount(session))
      for (const call of calls) {
        firstTime = Math.min(firstTime, call.time)
        const total = tools.get(call.name) ?? { name: call.name, calls: 0, failures: 0 }
        total.calls++
        if (call.failed) total.failures++
        tools.set(call.name, total)
      }
      for (const item of outcomes) {
        firstTime = Math.min(firstTime, item.time)
        decisions[item.outcome]++
      }
    },
    result(): PersonalUsagePeriod {
      sessionSamples.sort((a, b) => a - b)
      times.sort((a, b) => a - b)
      const percentile = (values: number[], p: number) => values[Math.ceil(values.length * p) - 1]
      const bins = [0, 0, 0, 0, 0, 0]
      const cutoffs = [500, 1000, 2000, 3000, 5000, Infinity]
      for (const value of times) {
        const index = cutoffs.findIndex(limit => value < limit)
        bins[index] = bins[index]! + 1
      }
      return {
        firstDate: firstTime !== Infinity ? dateKey(new Date(firstTime)) : undefined,
        days: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, row]) => ({
          date, tokens: tokenCount(row), requests: row.requests, cost: row.cost, priced: row.priced, metered: row.metered,
        })),
        totals, sessions, hours, context, decisions,
        models: [...models.values()].sort((a, b) => tokenCount(b) - tokenCount(a) || b.cost - a.cost),
        workspaces: [...workspaces.values()].sort((a, b) => b.sessions - a.sessions),
        tools: [...tools.values()].sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name)),
        sessionTokens: sessionSamples.length ? {
          min: sessionSamples[0]!, p25: percentile(sessionSamples, .25)!, p50: percentile(sessionSamples, .5)!,
          p75: percentile(sessionSamples, .75)!, max: sessionSamples.at(-1)!,
          mean: sessionSamples.reduce((sum, value) => sum + value, 0) / sessionSamples.length, samples: sessionSamples.length,
        } : null,
        timing: { p50: percentile(times, .5) ?? null, p95: percentile(times, .95) ?? null, bins, rated, rate: rated ? generated * 1000 / generation : null },
      }
    },
  }
}

// Read one transcript at a time. Snapshot references replace tools/prompts only,
// so usage, timing and recorded capacity can be read without expanding them.
async function* lines(file: string) {
  let rest = ''
  for await (const chunk of createReadStream(file, { encoding: 'utf8' })) {
    const parts = (rest + chunk).split('\n')
    rest = parts.pop()!
    yield* parts
  }
  if (rest) yield rest
}

type LedgerPayload = {
  kind?: string; usage?: PiUsage; assistantMetrics?: AssistantMetrics
  metering?: { status?: string; inputKnown?: boolean; outputKnown?: boolean }; costSource?: string
}

async function readSession(file: string, ledger: RuntimeUsageRow[]) {
  const requests = new Map<string, UsageTrace>(), tools = new Map<string, ToolTrace>()
  const byOperation = new Map<string, UsageTrace[]>()
  const notDispatched = new Set<string>()
  for (const row of ledger) {
    const payload = row.payload as LedgerPayload | undefined
    if (payload?.metering?.status === 'not_dispatched') {
      notDispatched.add(row.usageId)
      continue
    }
    const usage = payload?.usage
    const input = payload?.metering?.inputKnown === false ? undefined : row.inputTokens ?? usage?.input
    const output = payload?.metering?.outputKnown === false ? undefined : row.outputTokens ?? usage?.output
    const trace: UsageTrace = {
      time: row.createdAt, model: row.model, provider: row.provider,
      countsAsRequest: payload?.kind === 'model_attempt' || (payload?.kind === undefined && row.usageId.startsWith('model:')),
      usage: valid(input) || valid(output) ? {
        input: valid(input) ? input : undefined,
        output: valid(output) ? output : undefined,
        cacheRead: valid(input) && valid(usage?.cacheRead) ? usage.cacheRead : undefined,
        cacheWrite: valid(input) && valid(usage?.cacheWrite) ? usage.cacheWrite : undefined,
      } : undefined,
      cost: row.costUsd ?? (payload?.metering || payload?.costSource === 'unknown' ? undefined : usage?.cost?.total),
      metrics: payload?.assistantMetrics,
    }
    requests.set(row.usageId, trace)
    if (trace.countsAsRequest) {
      const matching = byOperation.get(row.operationId) ?? []
      matching.push(trace)
      byOperation.set(row.operationId, matching)
    }
  }
  let header: SessionHeader | undefined
  let inherited = false, partial = false
  const matched = new Set<UsageTrace>()
  for await (const line of lines(file)) {
    if (!line.trim()) continue
    if (!header) {
      header = JSON.parse(line) as SessionHeader
      if (!header?.id) throw new Error('Missing session header')
      inherited = Boolean(header.branchFromMessageId)
      continue
    }
    let message: StoredMessage
    try { message = JSON.parse(line) as StoredMessage }
    catch { partial = true; continue }
    if (!message?.id || !message.type) { partial = true; continue }
    if (inherited) {
      if (message.id !== header.branchFromMessageId && (message.timestamp ?? 0) >= header.createdAt) inherited = false
      else { if (message.id === header.branchFromMessageId) inherited = false; continue }
    }
    if (!valid(message.timestamp) || message.timestamp === 0) continue
    if (message.type === 'tool' && message.toolName) {
      const id = message.durableOperationId?.startsWith('toolop_') ? message.durableOperationId : message.toolUseId ?? message.id
      const previous = tools.get(id)
      const failed = Boolean(message.isError || message.toolStatus === 'error')
      if (previous) previous.failed ||= failed
      else tools.set(id, { time: message.timestamp, name: message.toolName, failed })
    }
    if (message.type !== 'assistant' || (message.requestSeq === undefined && !message.usage && !message.assistantMetrics)) continue
    const usageId = message.durableOperationId && message.requestSeq !== undefined
      ? `model:${message.durableOperationId}:${message.requestSeq}` : undefined
    if (usageId && notDispatched.has(usageId)) continue
    const trace = (usageId ? requests.get(usageId) : undefined)
      ?? byOperation.get(message.durableOperationId ?? '')?.find(candidate => !matched.has(candidate)
        && candidate.metrics?.stepStartTime != null && candidate.metrics.stepStartTime === message.assistantMetrics?.stepStartTime)
    const snapshot = message.contextSnapshot
    if (trace) {
      matched.add(trace)
      trace.window ??= snapshot?.capacity?.windowTokens
      trace.model ??= snapshot?.model
      trace.provider ??= snapshot?.provider
      trace.metrics ??= message.assistantMetrics
      continue
    }
    const usage = message.assistantMetrics?.usageProvided === false ? undefined : message.usage
    requests.set(usageId ?? `message:${message.id}`, {
      time: message.timestamp, provider: snapshot?.provider, model: snapshot?.model, countsAsRequest: true,
      usage, cost: usage && (message.assistantMetrics?.usageProvided || usage.cost?.total > 0) ? usage.cost?.total : undefined,
      metrics: message.assistantMetrics, window: snapshot?.capacity?.windowTokens,
    })
  }
  if (!header) throw new Error('Empty session file')
  return { requests: [...requests.values()], tools: [...tools.values()], partial }
}

type SessionUsage = Awaited<ReturnType<typeof readSession>>
export type PersonalUsageCache = Map<string, { revision: string; contribution: SessionUsage }>
const fileRevision = (info: BigIntStats) => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join('/')

export async function readPersonalUsage(
  workspaces: Workspace[],
  ledgerFor: (root: string) => RuntimeUsageRow[],
  decisionsFor: (root: string, sessionId: string) => RuntimeEvent[],
  cache?: PersonalUsageCache,
): Promise<PersonalUsageReport> {
  const all = newPeriod(), recent = newPeriod()
  const now = new Date()
  const since = new Date(now)
  since.setHours(0, 0, 0, 0)
  since.setDate(since.getDate() - 29)
  const inRange = (item: { time: number }) => item.time >= since.getTime() && item.time <= now.getTime()
  let incomplete = false
  const roots = new Set<string>()
  const retained = new Set<string>()
  let cacheInputBytes = 0
  for (const workspace of workspaces) {
    if (workspace.remoteServer) continue
    const root = normalize(workspace.rootPath)
    if (roots.has(root)) continue
    roots.add(root)
    let entries: ReturnType<typeof sessionDirectoryEntries>
    try { entries = sessionDirectoryEntries(root) }
    catch { incomplete = true; continue }
    const usageBySession = new Map<string, RuntimeUsageRow[]>()
    try {
      for (const row of ledgerFor(root)) {
        const rows = usageBySession.get(row.sessionId) ?? []
        rows.push(row)
        usageBySession.set(row.sessionId, rows)
      }
    } catch { incomplete = true }
    for (const entry of entries) {
      const file = join(entry.path, 'session.jsonl')
      const info = await stat(file, { bigint: true, throwIfNoEntry: false }).catch(() => { incomplete = true; return undefined })
      if (!info?.isFile()) continue
      const ledger = usageBySession.get(entry.id) ?? []
      const generation = fileRevision(info)
      const ledgerHash = createHash('sha256')
      let inputBytes = Number(info.size)
      if (cache) for (const row of ledger) {
        const json = JSON.stringify(row)
        ledgerHash.update(json).update('\n')
        inputBytes += Buffer.byteLength(json)
      }
      const revision = generation + ':' + ledgerHash.digest('hex')
      const cached = cache?.get(file)
      const hit = cached?.revision === revision
      const session = hit ? cached.contribution : await readSession(file, ledger).catch(() => undefined)
      if (!session) { incomplete = true; continue }
      // Cache derived traces only. Decide time windows and read decision facts
      // afresh on every request. A changing or partially read file is retried.
      if (cache && !session.partial && retained.size < 1024 && cacheInputBytes + inputBytes <= 64 * 1024 * 1024) {
        const current = hit ? info : await stat(file, { bigint: true }).catch(() => undefined)
        if (current && fileRevision(current) === generation) {
          cache.set(file, { revision, contribution: session })
          retained.add(file)
          cacheInputBytes += inputBytes
        }
      }
      const decisions: DecisionTrace[] = []
      try {
        const { points } = indexSessionDecisionPoints(entry.id, decisionsFor(root, entry.id))
        for (const item of points.values()) decisions.push({ time: item.startedAt, outcome: decisionOutcome(item) })
      } catch { incomplete = true }
      incomplete ||= session.partial
      all.add(workspace, session.requests, session.tools, decisions)
      recent.add(workspace, session.requests.filter(inRange), session.tools.filter(inRange), decisions.filter(inRange))
    }
  }
  if (cache) for (const file of cache.keys()) if (!retained.has(file)) cache.delete(file)
  return { today: dateKey(now), all: all.result(), recent: recent.result(), incomplete }
}

const savedReportSchema = z.object({ version: z.literal(1), scope: z.string(), snapshot: personalUsageSnapshotSchema })
type SavedReport = z.infer<typeof savedReportSchema>

function reportScope(parts: unknown[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

/** Cache aggregates in the app data root and reuse transcript contributions during refreshes. */
export function createPersonalUsageReader(cacheFile: string) {
  const contributions: PersonalUsageCache = new Map()
  const pending = new Map<string, Promise<PersonalUsageSnapshot>>()
  let stored: Promise<SavedReport | undefined> | undefined
  let currentScope: string

  return async (
    workspaces: Workspace[],
    ledgerFor: Parameters<typeof readPersonalUsage>[1],
    decisionsFor: Parameters<typeof readPersonalUsage>[2],
    refresh = false,
  ): Promise<PersonalUsageSnapshot> => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const roots = workspaces.filter(workspace => !workspace.remoteServer)
      .map(({ id, name, rootPath }) => [id, name, normalize(rootPath)])
    const scope = reportScope([zone, roots])
    currentScope = scope
    stored ??= readFile(cacheFile, 'utf8').then(contents => savedReportSchema.safeParse(JSON.parse(contents)).data)
      .catch(() => undefined)
    const saved = await stored
    // Reuse reports written with a date in the key, including across midnight.
    // Freshness is checked after the renderer has received the cached report.
    if (!refresh && saved && (saved.scope === scope || saved.scope === reportScope([zone, saved.snapshot.report.today, roots]))) {
      return saved.snapshot
    }
    const existing = pending.get(scope)
    if (existing) return existing

    const computedAt = Date.now()
    const result = readPersonalUsage(workspaces, ledgerFor, decisionsFor, contributions).then(report => {
      const snapshot = { computedAt, report }
      if (currentScope === scope) {
        const entry = { version: 1, scope, snapshot } satisfies SavedReport
        stored = Promise.resolve(entry)
        try {
          atomicWriteFileSync(cacheFile, JSON.stringify(entry), { mode: 0o600 })
        } catch (error) {
          console.warn('[personal-usage] Could not save usage snapshot', error)
        }
      }
      return snapshot
    }).finally(() => pending.delete(scope))
    pending.set(scope, result)
    return result
  }
}
