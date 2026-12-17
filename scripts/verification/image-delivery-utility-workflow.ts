/** Real Pi children, two loopback endpoints, and a disposable config/ledger. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'

const root = resolve(import.meta.dir, '../..')
const dir = mkdtempSync(join(tmpdir(), 'phaneris-image-utility-'))
const profile = join(dir, 'profile')
process.env.PHANERIS_CONFIG_DIR = profile
process.env.NODE_ENV = 'test'
const sessionId = 'image-utility'
const workspaceRootPath = join(dir, 'workspace')
const session = join(workspaceRootPath, 'sessions', sessionId)
mkdirSync(session, { recursive: true })
mkdirSync(profile, { recursive: true })
const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#2578bf' } }).png().toBuffer()
writeFileSync(join(session, 'test.png'), png)

// Resolve the native module from an isolated package tree under Electron.
// A successful import from the development checkout would miss the regression.
const requireFromRepo = createRequire(import.meta.url)
const { packageSharp } = requireFromRepo('../../apps/electron/scripts/package-sharp.cjs')
const app = join(dir, 'resources', 'app')
const entry = join(app, 'dist', 'check.mjs')
mkdirSync(join(app, 'dist'), { recursive: true })
packageSharp(join(root, 'apps', 'electron'), app, process.platform, process.arch)
writeFileSync(entry, `
  import assert from 'node:assert/strict'
  import sharp from 'sharp'
  assert(import.meta.resolve('sharp').startsWith(new URL('../node_modules/', import.meta.url).href))
  const jpeg = await sharp(process.argv[2]).jpeg().toBuffer()
  const { format, width, height } = await sharp(jpeg).metadata()
  assert.deepEqual([format, width, height], ['jpeg', 32, 32])
`)
execFileSync(requireFromRepo('electron'), [entry, join(session, 'test.png')], {
  cwd: app, windowsHide: true, env: { ...process.env, NODE_PATH: '', ELECTRON_RUN_AS_NODE: '1' },
})
console.log('PASS isolated Electron JPEG conversion using packaged sharp')

const auxiliary: any[] = [], primary: any[] = []
let scenario: 'automatic' | 'auxiliary' | 'ordinary' | 'explicit' | 'multiple' = 'automatic'
function response(model: string, name?: string, args?: unknown) {
  const chunk = (delta: unknown, finish_reason: string | null = null) => 'data: ' + JSON.stringify({
    id: 'fixture-' + crypto.randomUUID(), object: 'chat.completion.chunk', model, created: 1,
    choices: [{ index: 0, delta, finish_reason }],
    ...(finish_reason && { usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } }),
  }) + '\n\n'
  return new Response(chunk({ role: 'assistant' }) + (name ? chunk({ tool_calls: [
    { index: 0, id: 'call-' + crypto.randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(args) } },
  ] }, 'tool_calls') : chunk({ content: 'Fixture complete' }) + chunk({}, 'stop')) + 'data: [DONE]\n\n',
  { headers: { 'Content-Type': 'text/event-stream' } })
}
const utilityApi = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(req) {
  const body = await req.json() as any
  auxiliary.push({ body, authorization: req.headers.get('authorization') })
  if (body.model === 'rejected') return Response.json({ error: { code: 'model_not_found',
    message: 'Model rejected does not exist' } }, { status: 404 })
  return response(body.model)
} })
const mainApi = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(req) {
  const body = await req.json() as any
  primary.push(body)
  if (scenario === 'automatic') return response(body.model)
  const tool = scenario === 'auxiliary' ? 'call_llm' : 'image_generate'
  if (primary.length === 1 && !body.tools?.some((t: any) => t.function?.name.endsWith('__' + tool))) {
    return response(body.model, 'tool_search', { query: tool })
  }
  if (scenario === 'auxiliary') {
    if (primary.some(r => r.sentQuery)) return response(body.model)
    body.sentQuery = true
    return response(body.model, 'mcp__session__call_llm', { prompt: 'summarize', model: 'vision' })
  }
  const previous = primary.filter(r => r.sentImage).length
  if (previous === 0 || (scenario === 'multiple' && previous === 1)) {
    body.sentImage = true
    const remainingWork = scenario === 'explicit' ? 'requested_follow_up'
      : scenario === 'multiple' && !previous ? 'more_requested_images' : undefined
    return response(body.model, 'mcp__session__image_generate', { prompt: 'fixture-' + previous, remainingWork })
  }
  return response(body.model)
} })

const endpoint = (slug: string, baseUrl: string, models: string[]) => ({
  slug, name: slug, createdAt: 1, providerType: 'pi_compat' as const, authType: 'api_key_with_endpoint' as const,
  baseUrl, customEndpoint: { api: 'openai-completions' as const }, defaultModel: models[0],
  models: models.map(id => ({ id, name: id, shortName: id, provider: 'pi' as const, description: 'Local fixture',
    contextWindow: 64000, maxTokens: 2048, supportsImages: id === 'vision' })),
})
const primaryConnection = endpoint('chat', mainApi.url.href, ['main'])
const utility = { ...endpoint('aux', utilityApi.url.href, ['vision', 'text-only', 'rejected']), utilityModel: 'vision' }
writeFileSync(join(profile, 'config.json'), JSON.stringify({
  workspaces: [], defaultLlmConnection: 'aux', llmConnections: [primaryConnection, utility],
}))
const { createBackendFromConnection } = await import('../../packages/shared/src/agent/backend')
const { createCallLlmDispatcher } = await import('../../packages/server-core/src/runtime-adapters/call-llm')
const { getCallLlmSettings, setCallLlmSettings } = await import('../../packages/shared/src/config/appearance')
const { setDefaultLlmConnection } = await import('../../packages/shared/src/config/connections')
const { mergeSessionScopedToolCallbacks } = await import('../../packages/shared/src/agent/session-scoped-tool-callback-registry')
const { setPermissionMode } = await import('../../packages/shared/src/agent/mode-manager')
const { createDurableRuntime } = await import('../../packages/server-core/src/durable-runtime')
const { PiRuntimeDriver, bindPiRuntime } = await import('../../packages/server-core/src/runtime-adapters/pi-driver')
const hostRuntime = { appRootPath: root, isPackaged: false, nodeRuntimePath: process.execPath }
const workspace = { id: 'fixture', name: 'Fixture', slug: 'fixture', rootPath: workspaceRootPath, createdAt: 1 }
const scope = { sessionId, workspaceRootPath }
const runtime = createDurableRuntime()
const bindings = bindPiRuntime(runtime, scope)
const dispatch = createCallLlmDispatcher({ workspace, sessionId, hostRuntime, runtime: bindings,
  retain: driver => runtime.execution.retainDriver(driver) })
const agent = createBackendFromConnection('chat', {
  workspace, model: 'main', miniModel: 'main', session: { id: sessionId, workspaceRootPath, createdAt: 1, lastUsedAt: 1 },
  queryCallLlmConnection: dispatch, isHeadless: true, skipConfigWatcher: true, ...bindings,
}, hostRuntime)
const events: any[] = []
runtime.execution.subscribe(sessionId, { event: event => { events.push(event) } })
const driver = await runtime.execution.ensureDriver(sessionId, async () => new PiRuntimeDriver(agent))
let images = 0
const revision = '1'.repeat(64)
mergeSessionScopedToolCallbacks(sessionId, {
  imageGenerateFn: async () => {
    images++
    const event = { type: 'artifact_event', artifactId: 'fixture', title: 'fixture', sourcePath: 'test.png', sessionId,
      revision, kind: 'image', status: 'ready', validation: { valid: true, revision }, timestamp: Date.now() }
    return { text: 'PHANERIS_ARTIFACT_EVENT:' + JSON.stringify(event), structuredContent: { event } }
  },
})
setPermissionMode(sessionId, 'allow-all')
try {
  // An existing default survives a subsequent switch of the chat default.
  assert.deepEqual(getCallLlmSettings(), { connectionSlug: 'aux', model: 'vision' })
  setDefaultLlmConnection('chat')
  assert.deepEqual(getCallLlmSettings(), { connectionSlug: 'aux', model: 'vision' })
  const call = (args: object) => (agent as any).preExecuteCallLlm({ prompt: 'describe', ...args })
  const result = await call({ model: 'unrequested', attachments: ['test.png'] })
  assert.equal(result.text, 'Fixture complete')
  assert.equal(result.model, 'vision')
  assert.equal(auxiliary.length, 1)
  assert.equal(primary.length, 0)
  assert.equal(auxiliary[0].body.model, 'vision')
  assert.equal(auxiliary[0].authorization, 'Bearer not-needed')
  assert(JSON.stringify(auxiliary[0].body.messages).includes('data:image/png;base64,'))
  assert(!auxiliary[0].body.tools?.length)
  setCallLlmSettings({ connectionSlug: 'aux', model: 'text-only' })
  await assert.rejects(call({ attachments: ['test.png'] }), /does not accept images/)
  assert.equal(auxiliary.length, 1)
  setCallLlmSettings({ connectionSlug: 'aux', model: 'rejected' })
  await assert.rejects(call({}), /rejected/)
  assert.equal(auxiliary.length, 2)
  assert.equal(primary.length, 0)
  assert.throws(() => setCallLlmSettings({ connectionSlug: 'missing', model: 'main' }), /unavailable/)
  setCallLlmSettings(null)
  assert.equal(getCallLlmSettings(), null)
  assert.equal((await call({})).model, 'main')
  assert.equal(primary.length, 1)
  setCallLlmSettings({ connectionSlug: 'aux', model: 'text-only' })
  const chat = agent as any
  chat.setCurrentTurnUserMessage('这次用 vision 识别图片')
  assert.equal((await call({ model: 'vision', attachments: ['test.png'] })).model, 'vision')
  chat.setCurrentTurnUserMessage(null)
  assert.equal(auxiliary.length, 3)
  const callback = await fetch(`http://127.0.0.1:${chat.callbackPort}/call-llm`, {
    method: 'POST', headers: { 'x-craft-callback-token': chat.callbackToken },
    body: JSON.stringify({ prompt: 'summarize', model: 'vision' }),
  })
  assert.equal((await callback.json() as { text: string }).text, 'Fixture complete')
  assert.equal(auxiliary.length, 4)
  assert.equal(auxiliary[3].body.model, 'text-only')
  assert.equal(primary.length, 1)
  const turn = async (id: string, message: string) => {
    primary.length = 0
    const handle = runtime.execution.begin(scope)
    runtime.execution.accept(handle, { operationId: 'run-' + id, userMessageId: id, userMessage: message })
    const outcome = await runtime.execution.drive(handle, driver, { message, options: { inputId: id } })
    assert.equal(outcome.kind, 'terminal')
  }
  scenario = 'auxiliary'
  await turn(scenario, 'Summarize with call_llm')
  assert.equal(auxiliary.length, 5)
  assert.equal(auxiliary.at(-1).body.model, 'text-only')
  for (const [id, message, count, remaining] of [
    ['ordinary', 'Generate an image', 1, 0],
    ['explicit', 'Generate an image and provide a separate report', 1, 1],
    ['multiple', 'Generate two images', 2, 0],
  ] as const) {
    scenario = id
    const before = images
    await turn(id, message)
    const imageIndex = primary.findLastIndex(request => request.sentImage)
    assert(imageIndex >= 0)
    assert.equal(images - before, count)
    assert.equal(primary.length - imageIndex - 1, remaining)
  }
  assert.deepEqual(readdirSync(join(workspaceRootPath, 'sessions')), [sessionId])
  assert.equal(auxiliary.length, 5)
  console.log('PASS global routing, vision payload, text-only refusal, exact model failure, automatic mode, explicit override, MCP callback, native call_llm, single/multiple image completion and explicit continuation')
} catch (error) {
  console.error({ events: events.slice(-6).map(event => [event.type, event.toolName, String(event.content ?? event.message ?? '').slice(0, 300)]),
    mainRequests: primary.length, auxiliaryRequests: auxiliary.length, images })
  throw error
} finally {
  await runtime.close()
  utilityApi.stop(true)
  mainApi.stop(true)
}
