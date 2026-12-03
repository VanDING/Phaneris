/** Exercise decision settings, credential selection, SDK transports, accounting and compatibility over HTTP. */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { getBuiltinClassifierModels } from '@earendil-works/pi-ai/providers/all'
import { normalizeDecisionLayerSettings } from '../../packages/shared/src/decisions/settings'
import { resolveDecisionClient } from '../../packages/shared/src/decisions/resolve'
import { DECISION_PROVIDER_PRESETS } from '../../packages/shared/src/decisions/providers'
import { getPiClassifierModels } from '../../packages/shared/src/decisions/pi-classifier'
import type { DecisionRequest } from '../../packages/shared/src/decisions/types'
import { registerDecisionAccountingHost } from '../../packages/shared/src/decisions/accounting'

let calls = 0, accounted = 0, status = 200
let onPending: (() => void) | undefined
let received: Record<string, any> = {}
const api = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
  calls++
  received = await request.json() as typeof received
  assert.equal(request.headers.get('authorization'), 'Bearer fixture')
  if (onPending) {
    onPending()
    return new Promise<Response>(resolve => {
      request.signal.addEventListener('abort', () => resolve(new Response(null, { status: 204 })), { once: true })
    })
  }
  if (status !== 200) return new Response('rate limited', { status })
  const answers = Object.fromEntries(Object.entries(received.questions).map(([key, q]: [string, any]) => [key,
    q.type === 'score' ? { type: 'score', score: 0.75, confidence: 0.8, probabilities: { 0: 0.25, 1: 0.75 } }
    : q.type === 'noul' ? { type: 'noul', noul: 0.9 }
    : { type: 'choice', choice: 'a', confidence: 0.9, probabilities: { a: 0.9, b: 0.1 } }]))
  return Response.json({ model: 'served-model', id: 'fixture-id', answers, usage: { input_tokens: 8, output_tokens: 2, cost_usd: 0 } })
} })
const release = registerDecisionAccountingHost(() => async (_request, run) => { accounted++; return run() })
const records: unknown[] = []
const request: DecisionRequest = { state: { text: 'fixture' }, questions: {
  verdict: { type: 'noul', instructions: 'Check' }, option: { type: 'choice', instructions: 'Select', criteria: { a: 'first', b: 'second' } },
} }
try {
  for (const provider of ['opencode-go', 'opencode', 'baseten'] as const) {
    const catalogue = getBuiltinClassifierModels(provider)
    assert.deepEqual(getPiClassifierModels(provider).map(model => model.id).sort(), catalogue.map(model => model.id).sort())
    const settings = normalizeDecisionLayerSettings({ provider, enabled: true, deadlineMs: 10_000 })
    if (provider === 'baseten') {
      const before = calls
      const unselected = await resolveDecisionClient({ settings, apiKeyOverride: 'fixture' })
      assert(!unselected.ok && unselected.failure.kind === 'unconfigured')
      assert.equal(calls, before)
      settings.model = 'decision-models/baseten-bison-latest'
    }
    const resolution = await resolveDecisionClient({ settings, credentialManager: {
      async getDecisionApiKey(id) { assert.equal(id, provider); return 'fixture' },
      async getLlmApiKey() { throw Error('Unexpected credential source') },
    }, fetch: Object.assign(async (url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const expected = catalogue.find(entry => entry.id === JSON.parse(String(init?.body)).model)!
      assert.equal(String(url), new URL('systemone', expected.baseUrl + '/').href)
      return fetch(api.url, init)
    }, fetch) })
    assert(resolution.ok)
    const { client } = resolution.value
    assert.equal(client.model, settings.model ?? DECISION_PROVIDER_PRESETS[provider].defaultModel)
    for (const model of catalogue) {
      const result = await client.decide({ ...request, model: model.id })
      assert.deepEqual(received.questions.verdict.criteria, { true: 'Yes', false: 'No' })
      assert.deepEqual(result.answers.verdict, { type: 'noul', noul: 0.9 })
      assert.deepEqual(result.answers.option, { type: 'choice', choice: 'a', confidence: 0.9, probabilities: { a: 0.9, b: 0.1 } })
      assert.equal(result.usage.inputTokens, 8); assert.equal(result.usage.costUsd, 0)
      assert.equal(result.usage.costSource, 'provider_reported')
      assert.equal(result.model, 'served-model'); assert(result.modelReported); assert.equal(result.responseId, 'fixture-id')
    }
    const before = calls
    const scored = await client.decide({ state: ['legacy'], questions: { score: { type: 'score', instructions: 'rate', criteria: ['low', 'high'] } } })
    assert.equal(calls, before + 1); assert.deepEqual(received.state, ['legacy'])
    assert(scored.answers.score?.type === 'score'); assert.deepEqual(scored.answers.score.probabilities, { 0: 0.25, 1: 0.75 })
    status = 429
    await assert.rejects(client.decide(request), { kind: 'rate_limited', status: 429 })
    status = 200
    assert.equal(calls, before + 2, 'a failure must never cause a second paid request')
    await assert.rejects(client.decide({ ...request, model: 'not-in-catalogue' }), { kind: 'invalid_request' })
    assert.equal(calls, before + 2)
    const abort = new AbortController()
    const dispatched = new Promise<void>(resolve => { onPending = resolve })
    const cancellation = client.decide(request, abort.signal)
    const rejected = assert.rejects(cancellation, { kind: 'cancelled' })
    await Promise.race([dispatched, cancellation])
    abort.abort()
    await rejected
    onPending = undefined
    assert.equal(calls, before + 3, 'cancelling an in-flight SDK request must not replay it')
    records.push({ provider, nativeModels: catalogue.map(model => model.id), directScore: true, noReplay: true, cancelled: true })
  }
  assert.equal(accounted, calls + 3, 'one accounting boundary per attempt, including pre-dispatch model rejections')
} finally {
  release(); api.stop(true)
  const file = resolve(process.argv[2] ?? resolve(import.meta.dir, '../../.cache/capability-integration/classifier-comparison.json'))
  mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify({ records, calls, accounted }, null, 2))
  console.log(file)
}
