#!/usr/bin/env bun
/** Browser → shipped onboarding/settings → real RPC handlers → local provider → persisted config. */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { verificationWorkflow } from './verification-artifacts'
import { buildFixturePage } from './fixture-bundle'
import { launchWorkflowBrowser } from './workflow-browser'
import type { RpcServer } from '../../packages/server-core/src/transport'
import type { HandlerDeps } from '../../packages/server-core/src/handlers/handler-deps'
import type { PlatformServices } from '../../packages/server-core/src/runtime/platform'
import type { StreamFn } from '@earendil-works/pi-agent-core'

await verificationWorkflow('api-connection-setup', async run => {
  // Only the server-side request to the official catalog ever sees the live key.
  // The browser, credential store and Playwright trace always use fixture keys.
  const liveDeepSeekKey = process.env.PHANERIS_VERIFY_DEEPSEEK_KEY
  delete process.env.PHANERIS_VERIFY_DEEPSEEK_KEY
  const root = resolve(import.meta.dir, '../..'), config = join(run.directory, 'config')
  mkdirSync(config); process.env.PHANERIS_CONFIG_DIR = config
  writeFileSync(join(config, 'config.json'), JSON.stringify({ workspaces: [], llmConnections: [], setupDeferred: true }))
  const { RPC_CHANNELS } = await import('../../packages/shared/src/protocol')
  const { registerLlmConnectionsHandlers } = await import('../../packages/server-core/src/handlers/rpc/llm-connections')
  const { registerSettingsHandlers } = await import('../../packages/server-core/src/handlers/rpc/settings')
  const { getLlmConnections, getLlmConnection, updateLlmConnection } = await import('../../packages/shared/src/config/connections')
  const { registerPiModelResolver, getMiniModel } = await import('../../packages/shared/src/config/llm-connections')
  const { getPiModelsForAuthProvider, getAllPiModels } = await import('../../packages/shared/src/config/models-pi')
  const { initModelRefreshService, setFetcherPlatform } = await import('../../packages/server-core/src/model-fetchers')
  const { getCredentialManager } = await import('../../packages/shared/src/credentials')
  registerPiModelResolver(provider => provider ? getPiModelsForAuthProvider(provider) : getAllPiModels())
  const logs: unknown[] = [], providerRequests: Array<{ path: string; body?: Record<string, unknown> }> = []
  const logger = Object.fromEntries(['info', 'warn', 'debug', 'error'].map(level => [level, (...args: unknown[]) => logs.push({ level, args })]))
  const resources = process.env.PHANERIS_VERIFY_PI_RESOURCES
  const platform = { ...(resources ? { appRootPath: join(resources, 'app'), resourcesPath: resources, isPackaged: true }
    : { appRootPath: root, isPackaged: false }), logger } as unknown as PlatformServices
  setFetcherPlatform(platform)
  const refresh = initModelRefreshService(async slug => ({ apiKey: await getCredentialManager().getLlmApiKey(slug) ?? undefined,
    oauthAccessToken: (await getCredentialManager().getLlmOAuth(slug))?.accessToken }))
  const handlers = new Map<string, (context: unknown, ...args: unknown[]) => unknown>()
  const server = {
    handle: (channel: string, handler: (context: unknown, ...args: unknown[]) => unknown) => handlers.set(channel, handler),
    push: (channel: string, _target: unknown, data: unknown) => {
      if (channel === RPC_CHANNELS.copilot.DEVICE_CODE) void page.evaluate(detail => {
        window.dispatchEvent(new CustomEvent('fixture-device-code', { detail }))
      }, data)
    },
    invokeClient: async () => true,
  } as unknown as RpcServer
  const deps = { platform, oauthFlowStore: {}, sessionManager: {
    reinitializeAuth: async () => {}, refreshConnectionRuntime: async () => {}, refreshCompactionThreshold: async () => {},
  } } as unknown as HandlerDeps
  registerLlmConnectionsHandlers(server, deps); registerSettingsHandlers(server, deps)
  const methods: Record<string, string> = {
    setupLlmConnection: RPC_CHANNELS.settings.SETUP_LLM_CONNECTION,
    startPiOAuth: RPC_CHANNELS.pi.START_OAUTH,
    cancelPiOAuth: RPC_CHANNELS.pi.CANCEL_OAUTH,
    testLlmConnectionSetup: RPC_CHANNELS.settings.TEST_LLM_CONNECTION_SETUP,
    getCompactionThreshold: RPC_CHANNELS.caching.GET_COMPACTION_THRESHOLD,
    setCompactionThreshold: RPC_CHANNELS.caching.SET_COMPACTION_THRESHOLD,
    getCallLlmSettings: RPC_CHANNELS.settings.GET_CALL_LLM_SETTINGS,
    setCallLlmSettings: RPC_CHANNELS.settings.SET_CALL_LLM_SETTINGS,
    getImageGenerationSettings: RPC_CHANNELS.settings.GET_IMAGE_GENERATION_SETTINGS,
    setImageGenerationSettings: RPC_CHANNELS.settings.SET_IMAGE_GENERATION_SETTINGS,
  }
  let failSave = false, catalogPublished = false
  const invoke = (method: string, ...args: unknown[]) => handlers.get(methods[method]!)!({ clientId: 'fixture-desktop' }, ...args)
  const snapshot = () => getLlmConnections().map((connection, index) => ({ ...connection, isDefault: index === 0, isAuthenticated: true }))
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII='
  const api = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
    const path = new URL(request.url).pathname
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' }
    if (request.method === 'OPTIONS') return new Response(null, { headers })
    if (path === '/rpc') {
      const { method, args } = await request.json() as { method: string; args: unknown[] }
      try {
        if (method === 'snapshot') return Response.json(snapshot(), { headers })
        if (method === 'failSave') { failSave = !!args[0]; return Response.json(null, { headers }) }
        if (method === 'setCallLlmSettings' && failSave) throw new Error('Fixture save failed')
        if (method === 'setupLlmConnection' && failSave) return Response.json({ success: false, error: 'Fixture save failed' }, { headers })
        return Response.json(await invoke(method, ...args) ?? null, { headers })
      } catch (error) { return Response.json({ error: String(error) }, { status: 500, headers }) }
    }
    if (request.method === 'GET') {
      providerRequests.push({ path })
      if (path.includes('/denied/')) return Response.json({ error: 'unauthorized' }, { status: 401 })
      if (path.includes('/empty/') && !catalogPublished) return Response.json({ data: [] })
      if (path.includes('/unlisted/')) return new Response(null, { status: 404 })
      return Response.json({ data: [
        { id: 'messages-only', supported_endpoints: ['/messages'] },
        { id: 'image-only', supported_endpoints: ['/images/generations'] },
        { id: 'deepseek/deepseek-v4-flash', name: 'Main model', context_length: 1_000_000, supported_endpoints: ['/chat/completions'] },
        { id: 'fixture-small', name: 'Small model', max_tokens: 8192, supported_endpoints: ['/chat/completions'] },
      ] })
    }
    const body = await request.json() as Record<string, unknown>
    providerRequests.push({ path, body })
    if (path.includes('/no-credit/')) return Response.json({ error: { message: 'Insufficient Balance' } }, { status: 402 })
    if (path.endsWith('/images/generations')) return Response.json({ created: 1, data: [{ b64_json: png }] })
    if (body.max_tokens && Number(body.max_tokens) > 393216 || body.max_completion_tokens && Number(body.max_completion_tokens) > 393216) {
      return Response.json({ error: { message: 'max_tokens exceeds maximum 393216' } }, { status: 400 })
    }
    const chunk = (delta: unknown, finish: string | null = null) => `data: ${JSON.stringify({ id: 'fixture', object: 'chat.completion.chunk', created: 1, model: body.model,
      choices: [{ index: 0, delta, finish_reason: finish }], ...(finish ? { usage: { prompt_tokens: 10, completion_tokens: 1, total_tokens: 11 } } : {}) })}\n\n`
    if (body.stream) return new Response(chunk({ role: 'assistant', content: 'ok' }) + chunk({}, 'stop') + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    return Response.json({ id: 'fixture', model: body.model, choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 1 } })
  } })
  const host = `http://127.0.0.1:${api.port}`
  const launched = await launchWorkflowBrowser(), context = await launched.browser.newContext({ viewport: { width: 1100, height: 950 } })
  const page = await context.newPage(), errors: string[] = [], checks: string[] = []
  page.on('pageerror', error => errors.push(error.message)); page.setDefaultTimeout(15000)
  await context.tracing.start({ screenshots: true, snapshots: true })
  const fixture = await buildFixturePage({ runDirectory: run.directory, entry: 'scripts/verification/fixtures/api-connection-setup.tsx' })
  const load = async (query = '') => {
    await page.goto(`${fixture.url}?host=${encodeURIComponent(host)}&${query}`, { waitUntil: 'domcontentloaded', timeout: 60000 })
    await page.waitForFunction(() => window.apiConnectionFixture?.ready)
  }
  const chooseProvider = async (name: string) => {
    await page.getByTestId('api-key-preset-trigger').click()
    await page.getByRole('menuitem', { name, exact: true }).click()
  }
  const check = async (name: string, action: () => Promise<void>) => { await action(); checks.push(name); console.log(`PASS ${name}`) }
  const chooseSetting = async (id: string, text: string) => {
    await page.locator(id).click()
    await page.getByRole('option').filter({ hasText: text }).first().click()
  }
  try {
    await check('Subscriptions and other connections adapt to width, language, keyboard and color scheme', async () => {
      for (const [width, height, lang, mode] of [[1440, 900, 'en', 'light'], [1024, 768, 'zh-Hans', 'dark'], [390, 780, 'zh-Hans', 'light']] as const) {
        await page.setViewportSize({ width, height })
        await load(`lang=${lang}&mode=${mode}`)
        const options = page.locator('section:has([data-provider])')
        assert.equal(await options.count(), 2)
        assert.equal(await options.nth(0).getByRole('button').count(), 6)
        assert.equal(await options.nth(1).getByRole('button').count(), 3)
        const left = (await options.nth(0).boundingBox())!, right = (await options.nth(1).boundingBox())!
        assert(width > 400 ? right.x >= left.x + left.width : right.y >= left.y + left.height)
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        const claude = page.locator('[data-provider="claude"]')
        await claude.focus()
        await page.keyboard.press('Tab')
        assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.provider), 'chatgpt')
        assert.equal(await claude.locator('img').evaluate(el => getComputedStyle(el).filter), mode === 'dark' ? 'invert(1)' : 'none')
        await page.evaluate(() => (document.activeElement as HTMLElement).blur())
        await page.screenshot({ path: join(run.directory, `subscriptions-${lang}-${mode}-${width}.png`), fullPage: true })
      }
      await page.setViewportSize({ width: 1100, height: 950 })
    })
    await check('Native providers require no model fields or catalog request', async () => {
      await load('view=form'); await page.locator('#api-key').fill('fixture-key')
      for (const provider of ['OpenAI', 'OpenRouter', 'OpenCode', 'DeepSeek', 'Minimax Global']) {
        await chooseProvider(provider)
        assert.equal(await page.locator('#base-url, #connection-default-model').count(), 0)
        await page.getByRole('button', { name: 'Submit', exact: true }).click()
      }
      const state = await page.evaluate(() => window.apiConnectionFixture)
      assert.equal(state.submissions.length, 5)
      assert(state.submissions.every(data => !data.models && !data.connectionDefaultModel && data.apiKey === 'fixture-key'))
      assert(!state.calls.some(call => call.method === 'getPiProviderModels'))
    })
    await check('Key edits retain saved models and utility; switching providers drops them', async () => {
      await load('view=form&edit=1'); await page.locator('#api-key').fill('rotated-fixture-key')
      await page.getByRole('button', { name: 'Submit', exact: true }).click()
      let submitted = await page.evaluate(() => window.apiConnectionFixture.submissions.at(-1)!)
      assert.deepEqual(submitted.models, ['pi/kimi-main', 'pi/kimi-small', 'pi/off-catalog']); assert.equal(submitted.utilityModel, 'pi/kimi-small')
      await chooseProvider('OpenCode'); await page.getByRole('button', { name: 'Submit', exact: true }).click()
      submitted = await page.evaluate(() => window.apiConnectionFixture.submissions.at(-1)!)
      assert.equal(submitted.models, undefined); assert.equal(submitted.utilityModel, undefined)
    })
    await check('Wizard navigation has one opaque step without overlapping fades', async () => {
      await load()
      for (let index = 0; index < 3; index++) {
        await page.locator('[data-provider="api_key"]').click()
        assert.equal(await page.locator('[data-onboarding-step]').count(), 1)
        assert.equal(await page.locator('[data-onboarding-step]').evaluate(el => getComputedStyle(el).opacity), '1')
        assert.equal(await page.locator('[data-content-swap]').count(), 0)
        await page.getByRole('button', { name: 'Back', exact: true }).click()
      }
    })
    await check('URL and key discover and persist a custom model without a generation request', async () => {
      await page.locator('[data-provider="api_key"]').click(); await chooseProvider('Custom')
      assert.equal(await page.locator('#connection-default-model').isVisible(), false)
      await page.locator('#base-url').fill(`${host}/v1`); await page.locator('#api-key').fill('fixture-key')
      await page.screenshot({ path: join(run.directory, 'custom-setup.png') })
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByRole('button', { name: 'Get Started', exact: true }).waitFor({ timeout: 60000 })
      const connection = getLlmConnections()[0]!
      assert.equal(connection.defaultModel, 'deepseek/deepseek-v4-flash')
      assert(!connection.models?.some(model => (typeof model === 'string' ? model : model.id) === 'messages-only'))
      assert(providerRequests.some(request => request.path.endsWith('/models')))
      assert(!providerRequests.some(request => request.body))
      const model = connection.models?.find(model => typeof model !== 'string' && model.id === connection.defaultModel)
      assert(model && typeof model !== 'string'); assert.equal(model.maxTokens, 16384)
    })
    await check('Live model discovery repairs stale cross-provider output caps', async () => {
      const connection = getLlmConnections()[0]!
      updateLlmConnection(connection.slug, { models: connection.models!.map(model => typeof model === 'string' ? model : { ...model, maxTokens: 943718 }) })
      await refresh.refreshNow(connection.slug)
      const models = getLlmConnection(connection.slug)!.models!
      assert.equal((models[0] as { maxTokens: number }).maxTokens, 16384)
      assert.equal((models[1] as { maxTokens: number }).maxTokens, 8192)
    })
    await check('Invalid credentials are rejected; retry with an empty catalog saves the connection', async () => {
      await load(); await page.locator('[data-provider="api_key"]').click(); await chooseProvider('Custom')
      await page.locator('#base-url').fill(`${host}/denied/v1`); await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByText('Invalid API key').waitFor(); assert.equal(getLlmConnections().length, 1)
      await page.locator('#base-url').fill(`${host}/empty/v1`); await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByText(/No chat models are listed/).waitFor()
      const connection = getLlmConnections()[1]!
      assert(!connection.defaultModel); assert.deepEqual(connection.models, [])
      assert(!providerRequests.some(request => request.body))
    })
    await check('Global call_llm persists independently, clears and reports rejected writes', async () => {
      await load('view=settings')
      const section = page.locator('[data-ai-settings-section="utility"]')
      await section.getByLabel('Default model for call_llm', { exact: true }).click()
      await page.getByRole('option').filter({ hasText: 'Small model' }).click()
      await section.getByText(/Small model/).waitFor()
      assert.deepEqual(await invoke('getCallLlmSettings'), { connectionSlug: getLlmConnections()[0]!.slug, model: 'fixture-small' })
      assert.equal(getMiniModel(getLlmConnections()[0]!), 'deepseek/deepseek-v4-flash')
      await load('view=settings')
      await section.getByText(/Small model/).waitFor()
      await section.getByLabel('Default model for call_llm', { exact: true }).click()
      await page.getByRole('option').filter({ hasText: 'Automatic' }).click()
      await section.getByText('Automatic', { exact: true }).waitFor()
      assert.equal(await invoke('getCallLlmSettings'), null)
      assert.equal(getMiniModel(getLlmConnections()[0]!), 'deepseek/deepseek-v4-flash')
      failSave = true
      await section.getByLabel('Default model for call_llm', { exact: true }).click()
      await page.getByRole('option').filter({ hasText: 'Small model' }).click()
      await section.getByRole('alert').waitFor()
      assert.equal(await invoke('getCallLlmSettings'), null)
      assert.equal(getLlmConnections()[0]!.utilityModel, undefined)
      failSave = false
    })
    await check('Percentage thresholds scale per model, reject numeric values and clear', async () => {
      await chooseSetting('#compaction-threshold-select', '80%')
      await page.waitForFunction(() => document.querySelector('#compaction-threshold-select')?.textContent?.includes('80%'))
      const { getCompactionThreshold } = await import('../../packages/shared/src/config/appearance')
      const { CompactionThresholdController } = await import('../../packages/pi-agent-server/src/compaction-threshold')
      const { SettingsManager } = await import('@earendil-works/pi-coding-agent')
      const reserves: number[] = []
      const controller = new CompactionThresholdController(SettingsManager.inMemory({}), async (_key, reserve) => { reserves.push(reserve) })
      await controller.update(getCompactionThreshold(), { id: 'small', provider: 'custom', contextWindow: 200000 })
      await controller.refreshModel({ id: 'large', provider: 'custom', contextWindow: 400000 })
      assert.deepEqual(reserves, [40000, 80000]); run.json('compaction-runtime.json', { saved: getCompactionThreshold(), reserves })
      await assert.rejects(async () => invoke('setCompactionThreshold', 40000), /Invalid compaction threshold/)
      assert.deepEqual(getCompactionThreshold(), { percent: 80 })
      await load('view=settings')
      assert((await page.locator('#compaction-threshold-select').innerText()).includes('80%'))
      await chooseSetting('#compaction-threshold-select', 'SDK default')
      await page.waitForFunction(() => document.querySelector('#compaction-threshold-select')?.textContent?.includes('SDK default'))
      assert.equal(getCompactionThreshold(), null)
    })
    await check('Connection icons reflect provider or endpoint rather than the default model', async () => {
      await page.locator('[data-icon-name="Command Goat"] img').waitFor()
      const sources = await page.locator('[data-icon-name] img').evaluateAll(nodes => nodes.map(node => (node as HTMLImageElement).src))
      assert.equal(sources.length, 3); assert.equal(new Set(sources).size, 3)
      assert.equal(await page.locator('[data-icon-name="Private Gateway"] img').count(), 0)
      await page.screenshot({ path: join(run.directory, 'utility-and-percentage.png') })
    })
    await check('Compatible Images API uses explicit connection/model and standard base64 response', async () => {
      const connection = getLlmConnections()[0]!
      await invoke('setImageGenerationSettings', { connectionSlug: connection.slug, model: 'fixture-image' })
      const { generateImage, resolveConfiguredImageGeneration } = await import('../../packages/server-core/src/services/image-generation')
      const selected = await resolveConfiguredImageGeneration({ connections: getLlmConnections(), getApiKey: slug => getCredentialManager().getLlmApiKey(slug) })
      assert.equal(selected.model, 'fixture-image')
      const image = await generateImage({ provider: 'openai-compatible', apiKey: selected.apiKey, baseUrl: connection.baseUrl, maxRetries: 0 }, { prompt: 'Verification fixture', model: selected.model })
      writeFileSync(join(run.directory, 'compatible-image.png'), image.bytes)
      const sent = providerRequests.findLast(request => request.path.endsWith('/images/generations'))!
      assert.equal(sent.body?.response_format, 'b64_json'); assert.equal(sent.body?.model, 'fixture-image'); assert(!('output_format' in sent.body!))
    })
    await check('Native image capabilities follow the current provider contract', async () => {
      const { getImageModels, generateImageWithOpenAI } = await import('../../packages/server-core/src/services/image-generation')
      const models = await getImageModels({ slug: 'image', name: 'OpenAI', providerType: 'pi', piAuthProvider: 'openai', authType: 'api_key', createdAt: 1 })
      assert(!models.some(model => model.id === 'gpt-image-1'))
      const image = await generateImageWithOpenAI({ apiKey: 'fixture-key', baseUrl: `${host}/v1`, maxRetries: 0 },
        { prompt: 'Transparent fixture', model: 'gpt-image-2', background: 'transparent' })
      assert.equal(image.format, 'png')
      const sent = providerRequests.at(-1)!.body!
      assert.equal(sent.background, 'transparent')
    })
    await check('Default custom chat omits output caps while explicit limits remain effective', async () => {
      const { withCustomEndpointOutputPolicy } = await import('../../packages/pi-agent-server/src/custom-endpoint-output-policy')
      const { streamSimple } = await import('@earendil-works/pi-ai/compat')
      const { buildCustomEndpointModelDef } = await import('../../packages/pi-agent-server/src/custom-endpoint-models')
      const stream = withCustomEndpointOutputPolicy(streamSimple as StreamFn)
      const model = { ...buildCustomEndpointModelDef('fixture-main', { baseUrl: `${host}/v1` }, { maxTokens: 943718 }, 'openai-completions'),
        api: 'openai-completions' as const, provider: 'custom-endpoint', baseUrl: `${host}/v1` }
      const { normalizeContext } = await import('@earendil-works/pi-ai')
      const transcript = normalizeContext({ messages: [{ role: 'user' as const, content: 'Say ok', timestamp: 1 }] })
      const implicit = await (await stream(model, transcript, { apiKey: 'fixture-key' })).result()
      assert.equal(implicit.stopReason, 'stop', implicit.errorMessage)
      const sent = providerRequests.at(-1)!.body!
      assert.equal(sent.max_tokens, undefined); assert.equal(sent.max_completion_tokens, undefined)
      const explicit = await (await stream(model, transcript, { apiKey: 'fixture-key', maxTokens: 123 })).result()
      assert.equal(explicit.stopReason, 'stop', explicit.errorMessage)
      const capped = providerRequests.at(-1)!.body!
      assert.equal(capped.max_completion_tokens ?? capped.max_tokens, 123)
    })
    await check('Chinese dark and narrow layouts retain visible usable controls', async () => {
      await page.setViewportSize({ width: 390, height: 844 }); await load('view=settings&mode=dark&lang=zh-Hans')
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false)
      assert((await page.innerText('body')).includes('call_llm 默认模型'))
      await page.screenshot({ path: join(run.directory, 'settings-dark-narrow.png'), fullPage: true })
      await load('view=form&mode=dark&lang=zh-Hans'); await chooseProvider('Custom')
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false)
      await page.screenshot({ path: join(run.directory, 'custom-dark-narrow.png'), fullPage: true })
    })
    await check('Native provider setup seeds its own catalog and normalizes utility model IDs', async () => {
      const result = await invoke('setupLlmConnection', { slug: 'pi-api-key-3', credential: 'fixture-native-key',
        baseUrl: '', piAuthProvider: 'opencode-go', brandId: 'opencode-go', modelSelectionMode: 'automaticallySyncedFromProvider' }) as { success: boolean; error?: string }
      assert(result.success, result.error)
      const connection = getLlmConnection('pi-api-key-3')!
      assert.equal(connection.providerType, 'pi'); assert.equal(connection.piAuthProvider, 'opencode-go')
      assert(connection.models?.some(model => (typeof model === 'string' ? model : model.id) === connection.defaultModel))
      const selected = connection.models![0]!, id = typeof selected === 'string' ? selected : selected.id
      await invoke('setupLlmConnection', { slug: connection.slug, updateOnly: true, utilityModel: id.replace(/^pi\//, '') })
      assert.equal(getLlmConnection(connection.slug)!.utilityModel, id)
      assert.equal(getMiniModel(getLlmConnection(connection.slug)!), id)
    })
    await check('A gateway with no listing route can be saved and configured later', async () => {
      await load(); await page.locator('[data-provider="api_key"]').click(); await chooseProvider('Custom')
      await page.locator('#base-url').fill(`${host}/unlisted/v1`); await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByText(/No chat models are listed/).waitFor()
      const connection = getLlmConnections().find(item => item.baseUrl === `${host}/unlisted/v1`)!
      assert.deepEqual(connection.models, []); assert(!connection.defaultModel)
      const result = await invoke('setupLlmConnection', { slug: connection.slug, models: ['manual-model'], defaultModel: 'manual-model' }) as { success: boolean }
      assert(result.success); assert.equal(getLlmConnection(connection.slug)!.defaultModel, 'manual-model')
    })
    await check('Editing a saved empty endpoint picks up a newly published chat model', async () => {
      const saved = getLlmConnections().find(item => item.baseUrl === `${host}/empty/v1`)!
      assert(!saved.defaultModel); catalogPublished = true
      await load(`editConnection=${saved.slug}`)
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByRole('button', { name: 'Get Started', exact: true }).waitFor()
      assert.equal(getLlmConnection(saved.slug)!.defaultModel, 'deepseek/deepseek-v4-flash')
    })
    await check('A manual-model payment refusal allows saving with a billing notice', async () => {
      await load(); await page.locator('[data-provider="api_key"]').click(); await chooseProvider('Custom')
      await page.locator('#base-url').fill(`${host}/no-credit`)
      await page.getByRole('button', { name: 'Anthropic Compatible', exact: true }).click()
      await page.locator('summary').click(); await page.locator('#connection-default-model').fill('manual-model')
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByText(/provider requires payment/).waitFor()
      assert.equal(getLlmConnections().find(item => item.baseUrl === `${host}/no-credit`)?.defaultModel, 'manual-model')
    })
    await check('DeepSeek preset and custom URL save from the catalog with no model entry or generation', async () => {
      const originalFetch = globalThis.fetch
      const catalogUrl = 'https://api.deepseek.com/models'
      const catalogs: string[][] = []
      globalThis.fetch = Object.assign(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        if (String(input) !== catalogUrl) return originalFetch(input, init)
        assert.equal(init?.method, 'GET')
        if (new Headers(init?.headers).get('authorization') !== 'Bearer fixture-deepseek') return new Response(null, { status: 401 })
        const response = liveDeepSeekKey
          ? await originalFetch(catalogUrl, { headers: { authorization: `Bearer ${liveDeepSeekKey}` }, redirect: 'error', signal: init?.signal })
          : Response.json({ data: [{ id: 'deepseek-flash' }] })
        if (response.ok) catalogs.push((await response.clone().json() as { data: { id: string }[] }).data.map(row => row.id))
        return response
      }, originalFetch)
      try {
        for (const provider of ['DeepSeek', 'Custom']) {
          await load(); await page.locator('[data-provider="api_key"]').click(); await chooseProvider(provider)
          if (provider === 'Custom') await page.locator('#base-url').fill('https://api.deepseek.com')
          await page.locator('#api-key').fill('fixture-invalid')
          await page.getByRole('button', { name: 'Continue', exact: true }).click()
          await page.getByText('Invalid API key').waitFor()
          await page.locator('#api-key').fill('fixture-deepseek')
          await page.getByRole('button', { name: 'Continue', exact: true }).click()
          await page.getByRole('button', { name: 'Get Started', exact: true }).waitFor()
          const saved = getLlmConnections().at(-1)!
          assert.equal(saved.providerType, provider === 'Custom' ? 'pi_compat' : 'pi')
          const ids = saved.models!.map(model => typeof model === 'string' ? model : model.id)
          assert(ids.includes(saved.defaultModel!))
          assert(ids.every(id => catalogs.at(-1)!.includes(id.replace(/^pi\//, ''))))
        }
        run.json('deepseek-catalog.json', { source: liveDeepSeekKey ? 'live' : 'fixture', catalogs })
      } finally { globalThis.fetch = originalFetch }
    })
    await check('Radius device sign-in, cancellation, account catalogs and reauthentication use the real SDK and vault', async () => {
      const original = globalThis.fetch
      let authorized = false, account = 1, denyCatalog = false
      let ids = ['account-only', 'deepseek-v4.1-flash']
      globalThis.fetch = Object.assign(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input))
        if (url.origin !== 'https://radius.pi.dev') return original(input, init)
        if (url.pathname === '/v1/oauth/device') return Response.json({ device_code: 'fixture-device', user_code: 'RADIUS-TEST',
          verification_uri: 'https://example.invalid/authorize', expires_in: 30, interval: 1 })
        if (url.pathname === '/v1/oauth/token') return authorized
          ? Response.json({ access_token: `fixture-access-${account}`, refresh_token: `fixture-refresh-${account}`, expires_in: 3600 })
          : Response.json({ error: 'authorization_pending' }, { status: 400 })
        assert.equal(url.pathname, '/v1/config')
        if (denyCatalog) return new Response(null, { status: 503 })
        assert.equal(new Headers(init?.headers).get('authorization'), `Bearer fixture-access-${account}`)
        return Response.json({ baseUrl: `${host}/v1`, models: ids.map(id => ({ id, name: id, reasoning: false, input: ['text'],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 8192, maxTokens: 512 })) })
      }, original)
      try {
        await load()
        const radius = page.locator('[data-provider="radius"]')
        await radius.click()
        await page.getByText('RADIUS-TEST', { exact: true }).waitFor()
        await page.getByRole('button', { name: 'Back', exact: true }).click()
        await radius.waitFor()
        assert.equal(await getCredentialManager().getLlmOAuth('radius'), null)
        await radius.click()
        await page.getByText('RADIUS-TEST', { exact: true }).waitFor()
        authorized = true
        await page.getByRole('button', { name: 'Get Started', exact: true }).waitFor()
        const first = getLlmConnection('radius')!
        assert.equal(first.defaultModel, 'pi/deepseek-v4.1-flash')
        assert(first.accountCatalogId)
        assert.equal(first.models?.length, 2)
        assert.equal((await getCredentialManager().getLlmOAuth('radius'))?.refreshToken, 'fixture-refresh-1')
        updateLlmConnection('radius', { defaultModel: 'pi/account-only' })
        await refresh.refreshNow('radius')
        assert.equal(getLlmConnection('radius')?.defaultModel, 'pi/account-only')
        account = 2; denyCatalog = true
        assert.equal((await invoke('startPiOAuth', 'radius') as { success: boolean }).success, false)
        assert.equal((await getCredentialManager().getLlmOAuth('radius'))?.accessToken, 'fixture-access-1')
        denyCatalog = false; ids = ['second-account']
        assert.equal((await invoke('startPiOAuth', 'radius-2') as { success: boolean }).success, true)
        assert.equal(getLlmConnection('radius-2')?.defaultModel, 'pi/second-account')
        assert.equal(getLlmConnection('radius')?.defaultModel, 'pi/account-only')
        assert.equal((await invoke('startPiOAuth', 'radius') as { success: boolean }).success, true)
        assert.notEqual(getLlmConnection('radius')?.accountCatalogId, first.accountCatalogId)
        assert.equal(getLlmConnection('radius')?.defaultModel, 'pi/second-account')
        await assert.rejects(getCredentialManager().setLlmOAuth('radius', {
          accessToken: 'stale-rotation', refreshToken: 'old-account',
        }, 'fixture-refresh-1'), /changed during token refresh/)
        assert.equal((await getCredentialManager().getLlmOAuth('radius'))?.accessToken, 'fixture-access-2')
        ids = []
        await refresh.refreshNow('radius-2')
        assert.deepEqual(getLlmConnection('radius-2')?.models, [])
        assert.equal(getLlmConnection('radius-2')?.defaultModel, undefined)
      } finally { globalThis.fetch = original }
    })
    assert.deepEqual(errors, [])
    run.complete(checks, ['Real paid provider generation, live Command Goat credentials, physical Windows compositor, native macOS/Linux. Local HTTP and real browser/SDK/RPC/storage paths are exercised; desktop transport and session-manager notifications are bridged.'])
  } finally {
    run.json('acceptance.json', { checks, pageErrors: errors, providerRequests, logs, savedConfig: JSON.parse(readFileSync(join(config, 'config.json'), 'utf8')) })
    await context.tracing.stop({ path: join(run.directory, 'trace.zip') })
    await context.close(); await launched.close(); await fixture.close(); api.stop(true); refresh.stopAll()
    console.log(JSON.stringify({ passed: checks.length, output: run.directory }))
  }
})
