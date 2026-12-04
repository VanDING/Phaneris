/** Regression matrix for native adoption. Exercise production entry points with isolated transports. */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { VerificationRun } from './verification-artifacts'
import { SystemOneClient } from '../../packages/shared/src/decisions/client'
import { DECISION_PROVIDER_PRESETS } from '../../packages/shared/src/decisions/providers'
import { githubCopilotProvider } from '@earendil-works/pi-ai/providers/github-copilot'
import { copilotClassifiers } from '../../packages/shared/src/auth/copilot-account'
import { piDriver } from '../../packages/shared/src/agent/backend/internal/drivers/pi'

const run = new VerificationRun('pi-native-adoption')
const scenes: string[] = []
try {
  for (const provider of ['openrouter', 'vercel-ai-gateway'] as const) {
    const preset = DECISION_PROVIDER_PRESETS[provider]
    let dispatched = 0
    const fetch = Object.assign(async () => {
      dispatched++
      return Response.json({ id: 'fixture', model: 'served-model', answers: { ready: { type: 'noul', noul: .9 } },
        usage: { input_tokens: 4, output_tokens: 1, cost: .004, is_byok: true,
          cost_details: { upstream_inference_cost: .011 }, cost_usd: .015 } })
    }, globalThis.fetch)
    const result = await new SystemOneClient({ provider, baseUrl: preset.baseUrl, model: preset.defaultModel, apiKey: 'fixture', fetch })
      .decide({ state: { text: 'sample' }, questions: { ready: { type: 'noul', instructions: 'Is it ready?' } } })
    assert.equal(result.model, 'served-model')
    assert.equal(result.usage.costUsd, .015)
    assert.equal(dispatched, 1)
    run.json(provider + '.json', { model: result.model, usage: result.usage, dispatched })
    scenes.push(provider)
  }
  for (const provider of ['openai', 'github-copilot', 'cloudflare-workers-ai'] as const) {
    const preset = DECISION_PROVIDER_PRESETS[provider]
    const model = provider === 'github-copilot' ? 'gpt-6-luna-decisions' : preset.defaultModel
    let calls = 0
    const paths: string[] = []
    const fetch = Object.assign(async (url: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
      calls++
      paths.push(new URL(String(url)).pathname)
      const body = JSON.parse(String(init?.body))
      if (provider === 'cloudflare-workers-ai') {
        assert.equal(body.model, model)
        return Response.json({ success: true, result: { answers: { ok: { type: 'noul', noul: .8 } } } })
      }
      assert.equal(body.input[0].content[1].type, 'input_image')
      return Response.json({ model, answers: [{ type: 'predicate', name: 'ok', probability: .8 }] })
    }, globalThis.fetch)
    const path = provider === 'cloudflare-workers-ai' ? '/client/v4/accounts/' + 'a'.repeat(32) + '/ai' : '/account'
    const decision = new SystemOneClient({ provider, model, baseUrl: 'https://fixture.invalid' + path, apiKey: 'fixture', allowedModels: [model], fetch })
    const input = { state: { item: 'sample' }, questions: { ok: { type: 'noul' as const, instructions: 'Is this valid?' } },
      ...(provider === 'cloudflare-workers-ai' ? {} : { images: [{ artifactId: 'ref', revision: 'fixture', content: { type: 'image' as const, mimeType: 'image/png', data: 'AA==' } }] }) }
    assert.equal((await decision.decide(input)).answers.ok?.type, 'noul')
    assert.equal(paths[0], provider === 'openai' ? '/account/decisions' : provider === 'github-copilot' ? '/account/v1/decisions' : path + '/run')
    await assert.rejects(decision.decide({ ...input, model: 'disabled' }))
    assert.equal(calls, 1)
    run.json(provider + '.json', { model, paths, calls })
    scenes.push(provider)
  }
  const id = githubCopilotProvider().getModels().find(model => !model.id.startsWith('gpt-4'))!.id
  const previous = globalThis.fetch
  const paths: string[] = []
  try {
    globalThis.fetch = Object.assign(async (url: Parameters<typeof fetch>[0]) => {
      const path = new URL(String(url)).pathname
      paths.push(path)
      if (path.endsWith('/token')) return Response.json({ token: 'fixture;proxy-ep=proxy.individual.githubcopilot.com;', expires_at: Date.now() / 1000 + 3600 })
      assert.equal(path, '/models')
      return Response.json({ data: [{ id, model_picker_enabled: true, capabilities: { type: 'chat' } },
        { id: 'gpt-6-luna-decisions', capabilities: { type: 'decisions' } },
        { id: 'disabled', model_picker_enabled: true, policy: { state: 'disabled' } }] })
    }, previous)
    const result = await piDriver.fetchModels!({ connection: { slug: 'copilot', name: 'Copilot', providerType: 'pi', authType: 'oauth', piAuthProvider: 'github-copilot', createdAt: 0 },
      credentials: { oauthRefreshToken: 'fixture' }, timeoutMs: 3000, hostRuntime: {} } as Parameters<NonNullable<typeof piDriver.fetchModels>>[0])
    assert.deepEqual(result.models.map(model => typeof model === 'string' ? model : model.id), [id])
    const allowed = (await copilotClassifiers('copilot', 'fixture')).models.map(model => model.id)
    assert.deepEqual(allowed, ['gpt-6-luna-decisions'])
    assert.equal(paths.filter(path => path === '/models').length, 1)
    run.json('copilot.json', { id, allowed, paths })
    scenes.push('copilot-directory')
  } finally { globalThis.fetch = previous }
  // Drive the actual WebUI RPC handler with local OAuth responses and an in-memory credential sink.
  const { registerLlmConnectionsHandlers } = await import('../../packages/server-core/src/handlers/rpc/llm-connections')
  const { getCredentialManager } = await import('../../packages/shared/src/credentials')
  const { RPC_CHANNELS } = await import('../../packages/shared/src/protocol/channels')
  const handlers = new Map<string, (...args: any[]) => Promise<any>>()
  const delivered: string[] = []
  const vault = getCredentialManager()
  const originalSave = vault.setLlmOAuth
  const originalFetch = globalThis.fetch
  let stored = 0
  let cancel = false
  try {
    registerLlmConnectionsHandlers({ handle: (channel: string, fn: (...args: any[]) => Promise<any>) => handlers.set(channel, fn),
      push: (channel: string, target: { clientId: string }, event: { userCode: string; verificationUri: string }) => {
        assert.equal(channel, RPC_CHANNELS.copilot.DEVICE_CODE)
        assert.equal(event.userCode, 'TEST-ONLY')
        assert.equal(event.verificationUri, 'https://auth.openai.com/codex/device')
        delivered.push(target.clientId)
        if (cancel) void handlers.get(RPC_CHANNELS.chatgpt.CANCEL_OAUTH)!({ clientId: target.clientId })
      } } as never, { platform: {} } as never)
    vault.setLlmOAuth = async (slug, credential) => { assert.equal(slug, 'fixture-chatgpt'); assert.equal(credential.refreshToken, 'fixture-refresh'); stored++ }
    const claims = Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: 'fixture' } })).toString('base64url')
    globalThis.fetch = Object.assign(async (url: Parameters<typeof fetch>[0]) => {
      const path = new URL(String(url)).pathname
      if (path.endsWith('/usercode')) return Response.json({ device_auth_id: 'fixture', user_code: 'TEST-ONLY', interval: 0 })
      if (path.endsWith('/deviceauth/token')) return Response.json({ authorization_code: 'fixture', code_verifier: 'fixture' })
      assert.equal(path, '/oauth/token')
      return Response.json({ access_token: 'fixture.' + claims + '.fixture', refresh_token: 'fixture-refresh', expires_in: 3600 })
    }, originalFetch)
    const login = () => handlers.get(RPC_CHANNELS.pi.START_OAUTH)!({ clientId: 'owner' }, 'fixture-chatgpt', 'chatgpt_device')
    assert.equal((await login()).success, true)
    cancel = true
    assert.equal((await login()).success, false)
    assert.deepEqual(delivered, ['owner', 'owner'])
    assert.equal(stored, 1)
    run.json('web-device-auth.json', { delivered, stored, cancelled: true })
    scenes.push('chatgpt-device-oauth')
  } finally { globalThis.fetch = originalFetch; vault.setLlmOAuth = originalSave }
  const { createStructuredQueryOutput } = await import('../../packages/pi-agent-server/src/structured-query-output')
  const { liveSourceTools } = await import('../../packages/pi-agent-server/src/proxy-tool-sync')
  const { createPhanerisResourceLoader } = await import('../../packages/pi-agent-server/src/phaneris-resource-loader')
  const { createAgentSession, SessionManager } = await import('@earendil-works/pi-coding-agent')
  const { getBuiltinModels } = await import('@earendil-works/pi-ai/providers/all')
  const { createAssistantMessageEventStream, getCurrentTools } = await import('@earendil-works/pi-ai')
  const model = getBuiltinModels('anthropic')[0]!
  const { CallLlmSchema } = await import('../../packages/session-tools-core/src/tool-defs')
  const schema = { type: 'array', prefixItems: [{ type: 'integer' }], items: { $ref: '#/prefixItems/0' } }
  assert.deepEqual(CallLlmSchema.parse({ prompt: 'Return integers.', outputSchema: schema }).outputSchema, schema)
  const output = createStructuredQueryOutput(schema)
  let calls = 0
  const modelRuntime = { hasConfiguredAuth: () => true, getModel: () => model, getAvailableSnapshot: () => [model],
    streamSimple: (_model: unknown, ctx: import('@earendil-works/pi-ai').TranscriptContext) => {
      assert.equal(++calls, 1)
      assert(getCurrentTools(ctx.messages).some(tool => tool.name === output.tool.name))
      const stream = createAssistantMessageEventStream()
      stream.push({ type: 'done', reason: 'toolUse', message: { role: 'assistant', api: model.api, provider: model.provider, model: model.id,
        timestamp: Date.now(), stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'result', name: output.tool.name, arguments: { structuredContent: [1, 2] } }],
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } })
      return stream
    } } as unknown as import('@earendil-works/pi-coding-agent').ModelRuntime
  let sync!: ReturnType<typeof liveSourceTools>
  const { session } = await createAgentSession({ cwd: run.directory, agentDir: run.directory, model, modelRuntime,
    sessionManager: SessionManager.inMemory(run.directory), tools: [output.tool.name, 'mcp__*'], customTools: [output.tool],
    resourceLoader: await createPhanerisResourceLoader({ cwd: run.directory, agentDir: run.directory, installSourceTools: pi => {
      sync = liveSourceTools(pi, def => ({ ...def, label: def.name, parameters: def.inputSchema,
        execute: async () => ({ content: [], details: undefined }) }))
    } }) })
  try {
    const def = { name: 'mcp__fixture__dynamic', sourceSlug: 'fixture', description: 'First', inputSchema: { type: 'object' }, exposure: 'deferred' as const }
    sync([def])
    assert(session.getCallableToolNames().includes(def.name))
    sync([{ ...def, description: 'Revised' }])
    assert.equal(session.getToolDefinition(def.name)?.description, 'Revised')
    sync([])
    assert(!session.getCallableToolNames().includes(def.name))
    assert(!session.getActiveToolNames().includes(def.name))
    await session.prompt('Return an integer array.')
    assert.deepEqual(JSON.parse(output.finish('')), [1, 2])
    assert.throws(() => createStructuredQueryOutput({ type: 'number' }).finish('"4"'))
    run.json('native-session.json', { liveRegistry: ['add', 'replace', 'withdraw'], utilityResult: [1, 2], calls })
    scenes.push('live-source-tools', 'structured-utility')
  } finally { session.dispose() }
  const { loadAllSkills, loadSkillBySlug } = await import('../../packages/shared/src/skills')
  const { collectSuggestionCandidates } = await import('../../packages/server-core/src/decisions/suggestions')
  const workspace = join(run.directory, 'workspace')
  for (const slug of ['explicit', 'automatic']) {
    const dir = join(workspace, 'skills', slug)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'SKILL.md'), '---\nname: ' + slug + '\ndescription: A fixture\ndisable-model-invocation: ' + (slug === 'explicit') + '\n---\nRead this skill.\n')
  }
  const skills = loadAllSkills(workspace).filter(skill => ['explicit', 'automatic'].includes(skill.slug))
  assert.equal(loadSkillBySlug(workspace, 'explicit')?.metadata.disableModelInvocation, true)
  assert.deepEqual(collectSuggestionCandidates({ skills, sources: [], activeSourceSlugs: [] }).map(item => item.slug), ['automatic'])
  scenes.push('explicit-only-skill')
  const { McpClientPool } = await import('../../packages/shared/src/mcp/mcp-pool')
  const { buildServersFromSources } = await import('../../packages/server-core/src/sources/build-servers')
  const { getSourceCredentialManager, loadSource } = await import('../../packages/shared/src/sources')
  let operations = ['ok', 'read.dot', 'read_dot']
  const seen: string[] = []
  let refreshes = 0
  let token = 'initial'
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
    const bearer = request.headers.get('authorization')
    seen.push(bearer ?? 'missing')
    if (bearer !== 'Bearer rotated') return new Response(null, { status: 401, headers: { 'WWW-Authenticate': 'Bearer error="invalid_token"' } })
    if (request.method !== 'POST') return new Response(null, { status: 405 })
    const rpc = await request.json() as { id?: number; method: string }
    if (rpc.id === undefined) return new Response(null, { status: 202 })
    const result = rpc.method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } }
      : { tools: operations.map(name => ({ name, inputSchema: { type: 'object' } })) }
    return Response.json({ jsonrpc: '2.0', id: rpc.id, result })
  } })
  const sourceDir = join(workspace, 'sources', 'fixture')
  mkdirSync(sourceDir, { recursive: true })
  const source = { id: 'fixture', slug: 'fixture', name: 'Fixture', type: 'mcp', enabled: true,
    provider: 'custom', isAuthenticated: true, mcp: { transport: 'http', authType: 'oauth', url: server.url.href } }
  const save = () => writeFileSync(join(sourceDir, 'config.json'), JSON.stringify(source))
  save()
  const credentials = getSourceCredentialManager()
  const originalLoad = credentials.load
  const originalRefresh = credentials.refresh
  let expiresAt = Date.now() + 3600_000
  credentials.load = async () => ({ value: token, refreshToken: 'fixture', expiresAt })
  credentials.refresh = async () => { refreshes++; expiresAt = Date.now() + 3600_000; return token = 'rotated' }
  const poolOptions = { workspaceRootPath: workspace, sessionPath: join(workspace, 'sessions', 'one') }
  let pool = new McpClientPool(poolOptions)
  try {
    const loaded = loadSource(workspace, 'fixture')!
    const build = async () => (await buildServersFromSources([loaded])).mcpServers.fixture!
    const config = await build()
    await pool.ensureConnected('fixture', config)
    assert.deepEqual(pool.getTools('fixture').map(tool => tool.name), operations)
    assert.equal(refreshes, 1)
    assert.deepEqual(seen.slice(0, 2), ['Bearer initial', 'Bearer rotated'])
    const names = () => Object.fromEntries(pool.getProxyToolDefs().map(def => [def.sourceToolName, [def.name, def.modelName]]))
    const before = names()
    await pool.ensureConnected('fixture', await build())
    assert.equal(refreshes, 1)
    await pool.disconnect('fixture')
    operations = operations.toReversed()
    pool = new McpClientPool(poolOptions)
    await pool.ensureConnected('fixture', await build())
    assert.deepEqual(names(), before)
    await pool.disconnect('fixture')
    token = 'expired'
    expiresAt = Date.now() - 3600_000
    const expired = await build()
    assert.ok(expired, 'An expired refreshable OAuth Source must survive startup')
    await pool.ensureConnected('fixture', expired)
    assert.equal(refreshes, 2)
    assert.equal(seen.includes('Bearer expired'), false)
    source.mcp.url = new URL('new-endpoint', server.url).href
    save()
    assert(config.type !== 'stdio')
    await assert.rejects(config.authProvider!.token(), /endpoint changed/)
    run.json('mcp-oauth.json', { refreshes, requests: seen.length, names: before, staleEndpointRejected: true })
    scenes.push('mcp-http-oauth', 'expired-oauth-startup', 'resumed-source-names')
  } finally {
    await pool.disconnect('fixture')
    server.stop(true)
    credentials.load = originalLoad
    credentials.refresh = originalRefresh
  }
  run.complete(scenes, ['Live accounts and paid requests'])
  run.finish()
  console.log(JSON.stringify({ passed: scenes.length, output: run.directory }))
} catch (error) { run.finish(error); throw error }
