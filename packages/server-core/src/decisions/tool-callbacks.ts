/** Explicit decide tool, with short-lived credential resolution for batches. */

import type { DecisionToolCallbacks, DecisionToolRequest, DecisionToolResult } from '@phaneris/session-tools-core'
import {
  resolveDecisionClient,
  toDecisionFailure,
  type DecisionClientResolution,
  type DecisionRequest,
  type ResolveDecisionClientOptions,
} from '@phaneris/shared/decisions'

export interface DecisionToolCallbacksDeps {
  sessionId: string
  log?: (message: string) => void
  /** Injectable for tests; defaults to the shared resolver. */
  resolveClient?: (options: ResolveDecisionClientOptions) => Promise<DecisionClientResolution>
  /** How long one resolution (settings + key) is reused across calls. */
  resolutionTtlMs?: number
  readImage?: (id: string, revision?: string) => Promise<NonNullable<DecisionRequest['images']>[number]>
  /** Injectable clock for tests. */
  now?: () => number
}

/** Long enough to cover a batch, short enough that a Settings toggle applies within a second. */
export const DECISION_RESOLUTION_TTL_MS = 1_000

export function buildDecisionToolCallbacks(deps: DecisionToolCallbacksDeps): DecisionToolCallbacks {
  const resolveClient = deps.resolveClient ?? resolveDecisionClient
  const ttlMs = deps.resolutionTtlMs ?? DECISION_RESOLUTION_TTL_MS
  const now = deps.now ?? (() => Date.now())

  let cached: { at: number; promise: Promise<DecisionClientResolution> } | null = null
  const resolveCached = (): Promise<DecisionClientResolution> => {
    if (cached && now() - cached.at < ttlMs) return cached.promise
    const promise = resolveClient({ sessionId: deps.sessionId })
    cached = { at: now(), promise }
    // Never cache a rejected resolution
    promise.catch(() => { if (cached?.promise === promise) cached = null })
    return promise
  }

  return {
    async decide(request: DecisionToolRequest): Promise<DecisionToolResult> {
      let resolution: DecisionClientResolution
      try {
        resolution = await resolveCached()
      } catch (error) {
        // Fail closed even when settings/credential access itself blows up.
        const failure = toDecisionFailure(error)
        deps.log?.(`[decide] resolver failed: ${failure.message}`)
        return { ok: false, error: failure }
      }
      if (!resolution.ok) {
        deps.log?.(`[decide] unavailable: ${resolution.failure.kind} — ${resolution.failure.message}`)
        return { ok: false, error: resolution.failure }
      }

      const { client } = resolution.value
      // The tool schema is a looser mirror of the shared types; the client
      // validates the request before anything leaves the process.
      const decisionRequest: DecisionRequest = {
        state: request.state,
        questions: request.questions as DecisionRequest['questions'],
        deadlineMs: request.deadlineMs,
      }
      try {
        if (request.imageArtifactId) {
          if (!deps.readImage) throw new Error('Session image Artifacts are unavailable in this context')
          decisionRequest.images = [await deps.readImage(request.imageArtifactId, request.imageRevision)]
        }
        const result = await client.decide(decisionRequest)
        return {
          ok: true,
          model: result.model,
          answers: result.answers,
          usage: result.usage,
          latencyMs: result.latencyMs,
          truncated: result.state.truncated,
        }
      } catch (error) {
        const failure = toDecisionFailure(error)
        deps.log?.(`[decide] failed: ${failure.kind} — ${failure.message}`)
        return { ok: false, error: failure }
      }
    },
  }
}
