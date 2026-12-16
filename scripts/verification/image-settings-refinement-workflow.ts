/** Persisted image defaults → actual provider resolution → loopback Images API. */
import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
const root = resolve(import.meta.dir, '../..'), output = join(root, '.cache/ai-settings-refinement')
mkdirSync(output, { recursive: true })
const fixture = mkdtempSync(join(output, 'images-'))
const workspaceRoot = join(fixture, 'workspace')
mkdirSync(workspaceRoot)
writeFileSync(join(workspaceRoot, 'config.json'), JSON.stringify({ id: 'image-fixture', name: 'Image fixture', defaults: { defaultLlmConnection: 'router', model: 'anthropic/claude-sonnet-4.6' } }))
process.env.PHANERIS_CONFIG_DIR = fixture
const received: unknown[] = [], records: Array<{ id: string; pass: boolean; error?: string }> = []
const paths: string[] = []
const api = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
  const path = new URL(request.url).pathname
  paths.push(request.method + ' ' + path)
  if (path === '/v1/models') return Response.json({ data: [{ id: 'gpt-image-2' }, { id: 'gpt-5.4' }] })
  if (path === '/gateway/v1/models') return Response.json({ data: [
    { id: 'chat-vision', input_modalities: ['image'], supported_endpoints: ['/v1/chat/completions'] },
    { id: 'studio', name: 'Studio', supported_endpoints: ['/v1/images/generations'] },
    { id: 'gpt-image-2', supported_endpoints: ['/v1/responses'] },
    { id: 'studio', supported_endpoints: ['/images/generations'] },
  ] })
  received.push(await request.json()); return Response.json({ created: 1, data: [{ b64_json: 'iVBORw0KGgo=' }], output_format: 'png' })
} })
writeFileSync(join(fixture, 'config.json'), JSON.stringify({ workspaces: [{ id: 'image-fixture', name: 'Image fixture', rootPath: workspaceRoot, createdAt: Date.now() }], activeWorkspaceId: null, activeSessionId: null, defaultLlmConnection: 'openai',
  llmConnections: [{ slug: 'openai', name: 'OpenAI', providerType: 'pi', piAuthProvider: 'openai', authType: 'api_key', baseUrl: api.url.href + 'v1', defaultModel: 'gpt-5.4', models: ['gpt-5.4'] },
    { slug: 'router', name: 'OpenRouter', providerType: 'pi', piAuthProvider: 'openrouter', authType: 'api_key', defaultModel: 'anthropic/claude-sonnet-4.6', models: ['anthropic/claude-sonnet-4.6'] },
    { slug: 'gateway', name: 'Image Gateway', providerType: 'pi_compat', piAuthProvider: 'openai', authType: 'api_key_with_endpoint',
      baseUrl: api.url.href + 'gateway/v1', customEndpoint: { api: 'openai-completions' }, models: [] }] }))
async function check(id: string, action: () => Promise<void>) { try { await action(); records.push({ id, pass: true }) } catch (error) { records.push({ id, pass: false, error: String(error) }) } }
try {
  const storage = await import('../../packages/shared/src/config/storage')
  const images = await import('../../packages/server-core/src/services/image-generation')
  await check('Image defaults persist independently from conversation models', async () => {
    storage.setImageGenerationSettings({ connectionSlug: 'openai', model: 'gpt-image-2' })
    assert.deepEqual(storage.getImageGenerationSettings(), { connectionSlug: 'openai', model: 'gpt-image-2' })
    const selected = await images.resolveConfiguredImageGeneration({ connections: storage.getLlmConnections(), getApiKey: async () => 'fixture-key' })
    assert.equal(selected.model, 'gpt-image-2')
    await images.generateImage({ provider: 'openai', apiKey: selected.apiKey, baseUrl: selected.connection.baseUrl }, { prompt: 'fixture', model: selected.model })
    assert.equal((received[0] as { model: string }).model, 'gpt-image-2')
    assert.equal(storage.getLlmConnections()[0]!.defaultModel, 'gpt-5.4')
  })
  await check('A broken explicit default never falls back to another account', async () => {
    storage.setImageGenerationSettings({ connectionSlug: 'router' })
    await assert.rejects(() => images.resolveConfiguredImageGeneration({ connections: storage.getLlmConnections(), getApiKey: async slug => slug === 'openai' ? 'fixture' : null }), /missing/i)
  })
  await check('Automatic selection and effective model are visible in backend status', async () => {
    storage.setImageGenerationSettings({})
    const status = await images.getImageGenerationStatus({ connections: storage.getLlmConnections(), getApiKey: async () => 'fixture' })
    assert.equal(status.effective?.connectionSlug, 'openai'); assert.equal(status.effective?.model, 'gpt-image-2.6-sunburst')
    assert(status.connections.filter(c => c.provider !== 'openai-compatible').every(c => c.models.length > 0))
    assert.deepEqual(status.connections.find(c => c.slug === 'gateway')?.models, [])
  })
  const { WsRpcServer } = await import('../../packages/server-core/src/transport/server')
  const { WsRpcClient } = await import('../../packages/server-core/src/transport/client')
  const { registerSettingsHandlers } = await import('../../packages/server-core/src/handlers/rpc/settings')
  const { registerLlmConnectionsHandlers } = await import('../../packages/server-core/src/handlers/rpc/llm-connections')
  const { RPC_CHANNELS } = await import('../../packages/shared/src/protocol/channels')
  const { getCredentialManager } = await import('../../packages/shared/src/credentials')
  const { loadWorkspaceConfig } = await import('../../packages/shared/src/workspaces')
  const credential = 'fixture-image-secret-never-in-status'
  await getCredentialManager().setLlmApiKey('openai', credential)
  await getCredentialManager().setLlmApiKey('gateway', credential)
  const server = new WsRpcServer({ host: '127.0.0.1', port: 0, requireAuth: true, validateToken: async token => token === 'image-fixture-token' })
  registerSettingsHandlers(server, { platform: { logger: { info: () => {} } } } as any)
  registerLlmConnectionsHandlers(server, { platform: {}, oauthFlowStore: {}, sessionManager: { reinitializeAuth: async () => {}, refreshConnectionRuntime: async () => {} } } as any)
  await server.listen()
  const client = new WsRpcClient(`ws://127.0.0.1:${server.port}`, { mode: 'remote', token: 'image-fixture-token', autoReconnect: false })
  client.connect()
  try {
    await check('Authenticated settings RPC persists image defaults and exposes no credential', async () => {
      const saved: any = await client.invoke(RPC_CHANNELS.settings.SET_IMAGE_GENERATION_SETTINGS, { connectionSlug: 'openai', model: 'gpt-image-2.6-flare' })
      assert.equal(saved.effective.model, 'gpt-image-2.6-flare')
      const reloaded: any = await client.invoke(RPC_CHANNELS.settings.GET_IMAGE_GENERATION_SETTINGS)
      assert.deepEqual(reloaded.settings, storage.getImageGenerationSettings())
      assert(!JSON.stringify(reloaded).includes(credential))
    })
    await check('RPC rejects removed connections and incompatible models without changing saved defaults', async () => {
      const before = storage.getImageGenerationSettings()
      await assert.rejects(client.invoke(RPC_CHANNELS.settings.SET_IMAGE_GENERATION_SETTINGS, { connectionSlug: 'removed' }))
      await assert.rejects(client.invoke(RPC_CHANNELS.settings.SET_IMAGE_GENERATION_SETTINGS, { connectionSlug: 'openai', model: 'gpt-5.4' }))
      await assert.rejects(client.invoke(RPC_CHANNELS.settings.SET_IMAGE_GENERATION_SETTINGS, { model: 'gpt-image-1' }))
      await assert.rejects(client.invoke(RPC_CHANNELS.settings.SET_IMAGE_GENERATION_SETTINGS, { connectionSlug: 'gateway' }))
      assert.deepEqual(storage.getImageGenerationSettings(), before)
    })
    await check('An image-only endpoint can be added without a chat catalog or chat validation', async () => {
      const added: any = await client.invoke(RPC_CHANNELS.settings.SETUP_LLM_CONNECTION, {
        slug: 'pi-api-key', create: { name: 'gateway.example' }, credential, brandId: 'custom',
        baseUrl: api.url.href + 'images-only/v1', customEndpoint: { api: 'openai-completions', imageModelIds: ['art-v1', 'art-v1'] }, models: [],
      })
      assert.equal(added.success, true, added.error)
      const connection = storage.getLlmConnection('pi-api-key')!
      assert.equal(connection.providerType, 'pi_compat')
      assert.equal(connection.authType, 'api_key_with_endpoint')
      assert.deepEqual(connection.models, [])
      assert.deepEqual(connection.customEndpoint?.imageModelIds, ['art-v1'])
      assert.deepEqual(await images.getImageModels(connection), [{ id: 'art-v1', name: 'art-v1' }])
      assert.equal(connection.defaultModel, undefined)
      assert.equal(storage.getDefaultLlmConnection(), 'openai')
      assert.deepEqual(paths, ['POST /v1/images/generations'])
    })
    await check('Editing image models normalizes IDs and rejects invalid updates before writing', async () => {
      const connection = storage.getLlmConnection('pi-api-key')!
      const edit = (ids: string[]) => client.invoke(RPC_CHANNELS.llmConnections.SAVE,
        { ...connection, customEndpoint: { ...connection.customEndpoint, imageModelIds: ids } }) as Promise<{ success: boolean }>
      assert.equal((await edit([' art-v2 ', 'art-v2'])).success, true)
      assert.equal((await edit([' '])).success, false)
      const stored = storage.getLlmConnection('pi-api-key')!
      assert.deepEqual(stored.customEndpoint?.imageModelIds, ['art-v2'])
      assert.deepEqual(stored.models, [])
      assert.equal(storage.getDefaultLlmConnection(), 'openai')
      assert.deepEqual(paths, ['POST /v1/images/generations'])
    })
    await check('Gateway image discovery is opt-in, excludes chat models and makes no paid request', async () => {
      const gateway = storage.getLlmConnection('gateway')!
      const automatic = await images.getImageGenerationStatus({ connections: [gateway], preferredConnection: gateway })
      assert.equal(automatic.effective, undefined)
      await assert.rejects(client.invoke(RPC_CHANNELS.settings.DISCOVER_IMAGE_GENERATION_MODELS, 'removed'))
      assert.deepEqual(paths, ['POST /v1/images/generations'])
      const found = await client.invoke(RPC_CHANNELS.settings.DISCOVER_IMAGE_GENERATION_MODELS, 'gateway')
      assert.deepEqual(found, [{ id: 'studio', name: 'Studio' }])
      assert.deepEqual(paths.slice(1), ['GET /gateway/v1/models'])
    })
    await check('A saved custom connection and model reach the Images API together', async () => {
      const settings = { connectionSlug: 'gateway', model: 'studio' }
      await client.invoke(RPC_CHANNELS.settings.SET_IMAGE_GENERATION_SETTINGS, settings)
      const reloaded: any = await client.invoke(RPC_CHANNELS.settings.GET_IMAGE_GENERATION_SETTINGS)
      assert.deepEqual(reloaded.settings, settings)
      assert.deepEqual(reloaded.effective, { ...settings, connectionName: 'Image Gateway' })
      assert(!JSON.stringify(reloaded).includes(credential))
      const selected = await images.resolveConfiguredImageGeneration({ connections: storage.getLlmConnections(),
        getApiKey: slug => getCredentialManager().getLlmApiKey(slug) })
      const generated = await images.generateImage({ provider: 'openai-compatible', apiKey: selected.apiKey, baseUrl: selected.connection.baseUrl },
        { prompt: 'gateway fixture', model: selected.model })
      assert.equal(generated.model, 'studio')
      assert.deepEqual(received[1], { prompt: 'gateway fixture', model: 'studio', n: 1, response_format: 'b64_json' })
      assert.deepEqual(paths.slice(2), ['POST /gateway/v1/images/generations'])
      assert.equal(storage.getDefaultLlmConnection(), 'openai')
      assert.deepEqual(storage.getLlmConnection('gateway')!.models, [])
    })
    await check('Verifying a native model lists the provider without replacing saved settings', async () => {
      const saved = storage.getImageGenerationSettings()
      const models = await client.invoke(RPC_CHANNELS.settings.DISCOVER_IMAGE_GENERATION_MODELS, 'openai')
      assert.deepEqual(models, [{ id: 'gpt-image-2', name: 'gpt-image-2' }])
      assert.deepEqual(paths.slice(3), ['GET /v1/models'])
      assert.deepEqual(storage.getImageGenerationSettings(), saved)
    })
    await check('Workspace connection RPC clears a foreign model atomically on disk', async () => {
      await client.invoke(RPC_CHANNELS.workspace.SETTINGS_UPDATE, 'image-fixture', 'defaultLlmConnection', 'openai')
      const config = loadWorkspaceConfig(workspaceRoot)!
      assert.equal(config.defaults!.defaultLlmConnection, 'openai'); assert.equal(config.defaults!.model, undefined)
    })
    await check('An Agnes chat credential enables images without a separate setup or changes to chat defaults', async () => {
      const slug = 'pi-api-key-2'
      const added: any = await client.invoke(RPC_CHANNELS.settings.SETUP_LLM_CONNECTION, {
        slug, credential, brandId: 'agnes', piAuthProvider: 'openai',
        baseUrl: 'https://apihub.agnes-ai.com/v1', customEndpoint: { api: 'openai-completions' },
        modelSelectionMode: 'userDefined3Tier', defaultModel: 'agnes-3.0-pro', models: ['agnes-3.0-flash', 'agnes-3.0-pro'],
      })
      assert.equal(added.success, true, added.error)
      const chat = storage.getLlmConnection(slug)!
      assert.equal(chat.name, 'Agnes AI')
      assert.equal(chat.customEndpoint?.imageModelIds, undefined)
      assert.equal(storage.getDefaultLlmConnection(), 'openai')
      await client.invoke(RPC_CHANNELS.settings.SET_IMAGE_GENERATION_SETTINGS, {})
      const status = await images.getImageGenerationStatus({ preferredConnection: chat })
      assert.deepEqual(status.effective, { connectionSlug: slug, connectionName: 'Agnes AI', model: 'agnes-image-2.5-flash' })
      assert(!JSON.stringify(status).includes(credential))
      const pinned: any = await client.invoke(RPC_CHANNELS.settings.SET_IMAGE_GENERATION_SETTINGS, { connectionSlug: slug })
      assert.equal(pinned.effective.model, 'agnes-image-2.5-flash')
      await assert.rejects(client.invoke(RPC_CHANNELS.settings.SET_IMAGE_GENERATION_SETTINGS, { connectionSlug: slug, model: 'agnes-3.0-flash' }))
      assert.equal(storage.getLlmConnection(slug)?.defaultModel, 'agnes-3.0-pro')
    })
    await check('RPC status keeps an explicit account with missing credentials unavailable', async () => {
      const status: any = await client.invoke(RPC_CHANNELS.settings.SET_IMAGE_GENERATION_SETTINGS, { connectionSlug: 'router' })
      assert.equal(status.settings.connectionSlug, 'router'); assert.equal(status.effective, undefined); assert(status.error)
    })
  } finally { client.destroy(); await server.close() }
} finally {
  api.stop(true); writeFileSync(join(output, 'images-latest.json'), JSON.stringify({ fixture, records, received }, null, 2))
}
console.log(JSON.stringify({ records, received })); process.exit(records.every(record => record.pass) ? 0 : 1)
