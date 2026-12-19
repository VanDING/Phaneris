/** Real SessionManager/SQLite + a held decision endpoint; never calls a paid provider. */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { verificationWorkflow } from './verification-artifacts'
import type { SessionInputIntent, InputOrigin } from '../../packages/server-core/src/sessions/input-contracts'

await verificationWorkflow('harness-input-continuity', async evidence => {
  const config = join(evidence.directory, 'config'), rootPath = join(evidence.directory, 'workspace')
  mkdirSync(config, { recursive: true })
  mkdirSync(join(rootPath, 'skills', 'research'), { recursive: true })
  writeFileSync(join(rootPath, 'skills', 'research', 'SKILL.md'), '---\nname: research\ndescription: Research reports\n---\nRead evidence.')
  process.env.PHANERIS_CONFIG_DIR = config
  process.env.NODE_ENV = 'test'
let requests = 0
const api = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch() {
  requests++
  return new Response('Unexpected classification', { status: 500 })
} })
  const workspace = { id: 'continuity', name: 'Continuity', rootPath, createdAt: 1 }
  writeFileSync(join(workspace.rootPath, 'config.json'), JSON.stringify({ ...workspace }))
  writeFileSync(join(config, 'config.json'), JSON.stringify({ workspaces: [workspace], activeWorkspaceId: workspace.id,
    llmConnections: [{ slug: 'steer-fixture', name: 'Steer fixture', providerType: 'pi_compat', authType: 'api_key', createdAt: 1, midStreamBehavior: 'steer' },
      { slug: 'queue-fixture', name: 'Queue fixture', providerType: 'pi_compat', authType: 'api_key', createdAt: 1, midStreamBehavior: 'queue' }],
    decisionLayer: { enabled: true, provider: 'custom', baseUrl: api.url.href, model: 'fixture',
      features: { suggestions: true, adaptiveThinking: false, midTurnMessages: true, largeResults: true, turnOutcome: true } } }))
  const { SessionManager, createManagedSession } = await import('../../packages/server-core/src/sessions/SessionManager')
  const { createSession } = await import('../../packages/shared/src/sessions/storage')
  const { buildHandoffSeed } = await import('../../packages/shared/src/agent/context-policy')
  const manager = new SessionManager() as any
  const session = await createSession(rootPath, { name: 'Continuity fixture' })
  const managed = createManagedSession(session, workspace as never, { messagesLoaded: true }) as any
  manager.registerManagedSession(managed)
  const events: any[] = []
  manager.eventSink = (_channel: unknown, _target: unknown, event: any) => events.push(event)
  const handle = manager.durableRuntime.execution.begin({ sessionId: session.id, workspaceRootPath: rootPath })
  manager.durableRuntime.execution.accept(handle, { operationId: 'continuity-run', userMessageId: 'original', userMessage: 'Research the report' })
  managed.messages.push({ id: 'original', role: 'user', content: 'Research the report', timestamp: 1 })
  const checks: string[] = []
  try {
    const correction = 'Keep chapter three. Only change the conclusion.'
    const { PiRuntimeDriver } = await import('../../packages/server-core/src/runtime-adapters/pi-driver')
    const steered: string[] = []
    manager.durableRuntime.execution.installDriver(session.id, new PiRuntimeDriver({ canSteerNow: () => true,
      isCompactionInFlight: () => false, redirectConfirmed: async (message: string) => { steered.push(message); return { disposition: 'handled' } },
      forceAbort: () => {}, dispose: () => {}, destroy: () => {} } as never))
    await manager.submitInput(session.id, { text: correction }, { kind: 'direct_user', channel: 'host' }).finished
    assert.deepEqual(steered, [correction], 'Configured steering must bypass the enabled legacy classifier')
    assert.equal(requests, 0)
    managed.llmConnection = 'queue-fixture'
    await manager.submitInput(session.id, { text: 'A separate queued request' }, { kind: 'direct_user', channel: 'host' }).finished
    assert.equal(steered.length, 1)
    assert.equal(managed.messages.at(-1).isQueued, true)
    assert.equal(requests, 0)
    checks.push('HC09 real host preserves steer/queue preference while legacy classification is enabled')
    const approval = 'Plan approved: original immutable scope hash ABC.'
    const seed = buildHandoffSeed({ document: 'Generated narrative', rootSessionId: session.id, previousSessionId: session.id,
      sessionPath: join(rootPath, 'sessions', session.id, 'session.jsonl'), documentPath: 'handoff.md', handoffsPath: rootPath,
      lateMessages: [correction], continuity: { task: { description: 'Research report', acceptanceCriteria: 'Check citations' },
        messages: [{ id: 'approval', content: approval }, { id: 'late', content: correction }] } })
    assert(seed.includes(correction) && seed.includes(approval) && seed.includes('Check citations'))
    assert(seed.indexOf(correction) < seed.indexOf('Generated narrative'))
    checks.push('HC12 host continuity preserves original corrections, scope and task criteria')
    managed.description = 'Keep the original research goal'
    managed.acceptanceCriteria = 'Verify every citation'
    managed.progress = 40
    managed.messages.push({ id: 'correction', role: 'user', content: correction, timestamp: 2, isQueued: true })
    const documentPath = join(rootPath, 'handoff.md')
    writeFileSync(documentPath, '# Goal\nContinue the report.\n# Completed\nNo external changes.\n# State\nThe original chapter three is preserved.\n# Next\nOnly revise the conclusion and verify citations.\n# References\nUse the original session history and all preserved user instructions.\n')
    managed.contextHandoff = { id: 'handoff', phase: 'ready', documentPath, cutoffMessageId: 'original' }
    let successorSeed = ''
    const submit = manager.submitInput.bind(manager)
    manager.submitInput = (id: string, input: SessionInputIntent, origin: InputOrigin) => {
      if (origin.kind !== 'runtime_continuation' || origin.reason !== 'context_handoff') return submit(id, input, origin)
      successorSeed = input.text
      return { accepted: Promise.resolve({ accepted: true as const, messageId: input.replay!.messageId }), finished: Promise.resolve() }
    }
    await manager.startContextSuccessor(managed)
    const child = [...manager.sessions.values()].find((candidate: any) => candidate.handoffFromSessionId === session.id) as any
    assert(child, 'Real host must create a successor')
    assert.equal(child.description, managed.description)
    assert.equal(child.acceptanceCriteria, managed.acceptanceCriteria)
    assert.equal(child.progress, 40)
    assert(successorSeed.includes(correction))
    assert.equal(managed.contextHandoff.phase, 'complete')
    checks.push('HC12 real successor creation preserves task fields and forwards late correction')
    const reviewStored = await createSession(rootPath, { name: 'Unverified outcome' })
    const review = createManagedSession(reviewStored, workspace as never, { messagesLoaded: true }) as any
    manager.registerManagedSession(review)
    review.sessionStatus = 'todo'
    review.acceptanceCriteria = 'A real output artifact has been verified'
    review.messages.push({ id: 'unverified-final', role: 'assistant', content: 'Everything is complete.', timestamp: 3 })
  await manager.updateStatusAfterReply(review)
  assert.equal(review.sessionStatus, 'needs-review')
  assert.equal(requests, 0)
  checks.push('HC15 completed turns await review without sending data to a classifier')
    const { canSteerTextPayload } = await import('../../packages/server-core/src/sessions/SessionManager')
    assert.equal(canSteerTextPayload(undefined, undefined, { skillSlugs: [] }), false)
    assert.equal(canSteerTextPayload(undefined, undefined, { badges: [] }), true)
    checks.push('HE04 explicit skill clearing takes the prepared-input path while ordinary steering stays available')
    evidence.json('input-continuity.json', { checks, requests, advice: events.filter(e => e.type === 'info'), seed,
      scope: 'Real host input scheduling and SQLite accounting; handoff seed contract, not live model quality' })
    evidence.complete(checks, ['live model quality', 'native UI steering during external effects', 'cross-platform packaging'])
    console.log(JSON.stringify({ passed: checks.length, output: evidence.directory }))
  } finally {
    await manager.cleanup()
    api.stop(true)
  }
})
