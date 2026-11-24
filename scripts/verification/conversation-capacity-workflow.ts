import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { verificationWorkflow } from './verification-artifacts'

// Exercise the production Pi driver with a loopback model and two selected view sizes.
await verificationWorkflow('conversation-capacity-audit', async run => {
  const workspace = join(run.directory, 'workspace'), sessionId = 'bounded-recovery'
  process.env.PHANERIS_CONFIG_DIR = join(run.directory, 'config'); process.env.NODE_ENV = 'test'
  mkdirSync(join(workspace, 'sessions', sessionId), { recursive: true })
  const requests: Array<{ tools?: Array<{ function: { name: string } }> }> = []
  let large = true
  const api = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: async req => {
    const body = await req.json() as typeof requests[number]; requests.push(body)
    if (requests.length > 10) return Response.json({ error: { message: 'Unbounded rejected tool loop' } }, { status: 400 })
    const chunk = (delta: object, finish_reason: string | null = null) => `data: ${JSON.stringify({ id: `loop-${requests.length}`,
      object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta, finish_reason }] })}\n\n`
    const reply = chunk({ content: 'The local provider received the message.' }) + chunk({}, 'stop')
    return new Response(chunk({ role: 'assistant' }) + reply + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
  } })
  const { assembleSessionAgent } = await import('../../packages/server-core/src/sessions/agent-assembly')
  const { createDurableRuntime } = await import('../../packages/server-core/src/durable-runtime')
  const { PiRuntimeDriver, bindPiRuntime } = await import('../../packages/server-core/src/runtime-adapters/pi-driver')
  const runtime = createDurableRuntime(), scope = { sessionId, workspaceRootPath: workspace }
  const agent = assembleSessionAgent({
    context: { provider: 'pi', authType: 'api_key', resolvedModel: 'pi/fixture', capabilities: { needsHttpPoolServer: true },
      connection: { slug: 'fixture', name: 'Fixture', providerType: 'pi_compat', authType: 'api_key', createdAt: 1, baseUrl: api.url.href,
        customEndpoint: { api: 'openai-completions' }, models: [{ id: 'fixture', name: 'Fixture', shortName: 'Fixture', description: 'Loopback fixture', provider: 'pi', contextWindow: 128000, maxTokens: 4096 }] } },
    hostRuntime: { appRootPath: resolve('.'), isPackaged: false, nodeRuntimePath: process.execPath },
    config: { model: 'pi/fixture', miniModel: 'pi/fixture', systemPromptPreset: 'resident_assistant',
      workspace: { id: 'loop', slug: 'loop', createdAt: 1, name: 'Bounded loop', rootPath: workspace },
      session: { id: sessionId, sessionKind: 'resident_assistant', workspaceRootPath: workspace, createdAt: 1, lastUsedAt: 1 }, isHeadless: true,
      envOverrides: { PHANERIS_CONFIG_DIR: process.env.PHANERIS_CONFIG_DIR, USERPROFILE: run.directory, NODE_ENV: 'test' } },
    callbacks: {}, resources: bindPiRuntime(runtime, scope, { modelContext: { valid: () => true,
      select: () => ({ cursor: 0, items: [], resident: { segmentId: 'isolated-view', contextText: large ? 'Optional task status. '.repeat(45_000) : 'Short task status.' } }),
      assertTool: () => { throw new Error('This fixture only accepts text turns') } } }),
  })
  try {
    const driver = await runtime.execution.ensureDriver(sessionId, async () => new PiRuntimeDriver(agent))
    const observations: any[] = []
    for (const input of ['large-first','large-second','small-third']) {
      large = input !== 'small-third'
      const before = requests.length, handle = runtime.execution.begin(scope)
      runtime.execution.accept(handle,{operationId:input,userMessageId:input,userMessage:'Hello'})
      const seen: Array<{ type: string; message?: string }>=[]
      const release = runtime.execution.subscribe(sessionId,{event:ev=>{if (ev.type==='error'||ev.type==='typed_error'||ev.type==='text_complete')seen.push({type:ev.type,message:'message' in ev ? String(ev.message) : undefined})}})
      const result=await runtime.execution.drive(handle,driver,{message:'Hello',options:{inputId:input}})
      release()
      observations.push({input, providerRequests:requests.length-before,result,events:seen})
    }
    run.json('capacity-evidence.json',observations)
    assert.deepEqual(observations.map(row=>row.providerRequests),[1,1,1])
    assert(observations[0].result.reason==='complete' && observations[1].result.reason==='complete')
    assert(observations[2].result.reason==='complete')
    run.complete(['oversized-optional-view-preserves-two-plain-turns','same-thread-small-view-recovers'])
  } finally {await runtime.close();api.stop(true)}
})
