/** Image provider, projection, and Artifact workflow against a local provider only. */
import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
const root = resolve(import.meta.dir, '../..'), fixture = mkdtempSync(join(tmpdir(), 'phaneris-images-'))
const configRoot = join(fixture, 'config'), workspaceRoot = join(fixture, 'workspace')
mkdirSync(join(configRoot, 'permissions'), { recursive: true }); mkdirSync(workspaceRoot, { recursive: true })
copyFileSync(join(root, 'apps/electron/resources/permissions/default.json'), join(configRoot, 'permissions/default.json'))
process.env.PHANERIS_CONFIG_DIR = configRoot; process.env.NODE_ENV = 'test'
const workspace = { id: 'fixture', name: 'Fixture', rootPath: workspaceRoot, createdAt: Date.now() }
writeFileSync(join(workspace.rootPath, 'config.json'), JSON.stringify({ ...workspace }))
writeFileSync(join(configRoot, 'config.json'), JSON.stringify({ workspaces: [workspace], activeWorkspaceId: workspace.id }))
const image = await sharp({ create: { width: 320, height: 240, channels: 3, background: '#3485a8' } }).png().toBuffer()
const imagesEndpointModel = 'black-forest-labs/flux.2-pro'
let requests = 0, corrupt = false, delayed = false
let reportedCost: number | undefined
const wireBodies: Record<string, any>[] = []
const api = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(req) {
  requests++
  if (new URL(req.url).pathname === '/images/edits') {
    const form = await req.formData()
    const original = form.get('image')
    assert(original instanceof File && image.equals(Buffer.from(await original.arrayBuffer())))
    assert.equal(form.get('mask'), null)
    return Response.json({ data: [{ b64_json: image.toString('base64') }] })
  }
  const body = await req.json() as any
  wireBodies.push(body)
  const path = new URL(req.url).pathname
  assert.equal(req.method, 'POST')
  if (path === '/images') {
    assert.equal(body.model, imagesEndpointModel)
    assert.equal(body.prompt, 'Fixture image')
    assert.equal(body.response_format, 'b64_json')
    return Response.json({ data: [{ b64_json: image.toString('base64'), media_type: 'image/png' }], usage: { cost: 0.04 } })
  }
  assert.equal(path, '/chat/completions')
  assert.equal(body.model, 'google/gemini-2.5-flash-image')
  assert(body.modalities.includes('image')); assert(body.messages[0].content[0].text.endsWith('Fixture image'))
  if (delayed) await Bun.sleep(2000)
  const usage = { prompt_tokens: reportedCost === 0 ? 0 : 10, completion_tokens: reportedCost === 0 ? 0 : 20,
    ...(reportedCost === undefined ? {} : { cost: reportedCost, is_byok: false }) }
  return Response.json({ id: `fixture-${requests}`, choices: [{ finish_reason: 'stop', message: { content: 'Fixture response', images: [{ image_url: { url: `data:image/png;base64,${(corrupt ? Buffer.from('invalid image') : image).toString('base64')}` } }] } }], usage })
} })
const records: any[] = []
async function check(id: string, fn: () => any) { try { records.push({ id, pass: true, observation: await fn() }) } catch (e) { records.push({ id, pass: false, error: String(e) }) } }
const generation = await import('../../packages/server-core/src/services/image-generation.ts')
try {
  await check('Chinese generation and editing queries find the deferred image tool first', async () => {
    const { getSessionToolProxyDefs } = await import('../../packages/shared/src/agent/backend/pi/session-tool-defs')
    const { createPhanerisToolSearch } = await import('../../packages/pi-agent-server/src/tool-discovery')
    type SearchPort = Parameters<typeof createPhanerisToolSearch>[0]
    const catalog = getSessionToolProxyDefs().map(d => ({ ...d, parameters: d.inputSchema })) as unknown as ReturnType<SearchPort['getAllTools']>
    let active: string[] = []
    const search = createPhanerisToolSearch({
      getAllTools: () => catalog, getActiveTools: () => [], setActiveTools: names => { active = [...names] },
    })
    const queries = ['生图', '生成图片', '图像生成', '文生图', '图生图', '局部修改', '局部重绘']
    for (const query of queries) {
      active = []
      await search.execute('search', { query, limit: 1 }, undefined, undefined, {} as never)
      assert.deepEqual(active, ['mcp__session__image_generate'], query)
    }
    assert.equal(requests, 0)
    return { queries }
  })
  await check('Pi image model uses native adapter; invalid output and unsupported options fail explicitly', async () => {
    const config = { provider: 'openrouter' as const, apiKey: 'fixture', baseUrl: api.url.href }
    const result = await generation.generateImage(config, { prompt: 'Fixture image' })
    assert(result.bytes.equals(image)); assert.equal(result.provider, 'openrouter'); assert.equal(result.costStatus, 'estimated')
    const count = requests
    await assert.rejects(generation.generateImage(config, { prompt: 'Fixture image', background: 'transparent' }), /does not support/)
    assert.equal(requests, count)
    corrupt = true; await assert.rejects(generation.generateImage(config, { prompt: 'Fixture image' }), /format|payload/); corrupt = false
    return { provider: result.provider, model: result.model, requests, costStatus: result.costStatus }
  })
  await check('Each provider edits the owned immutable revision in a single native request', async () => {
    const { createArtifactDraft } = await import('../../packages/shared/src/artifacts')
    const scope = { workspaceRootPath: workspaceRoot, workspaceId: workspace.id, contentRootPath: workspaceRoot, allowedRoots: [workspaceRoot] }
    const draft = createArtifactDraft(scope, { sessionId: 'reference', kind: 'image', sourcePath: 'original.png', initialBase64: image.toString('base64') })
    const id = draft.artifact.id
    const ref = await generation.readArtifactImage(scope, 'reference', id, draft.artifact.draftRevision!)
    const before = requests
    await assert.rejects(generation.readArtifactImage(scope, 'other-session', id))
    await assert.rejects(generation.readArtifactImage(scope, 'reference', id, ref.revision, join(workspaceRoot, 'original.png')), /new image destination/)
    assert.equal(requests, before)
    const edited = await generation.generateImage({ provider: 'openai', apiKey: 'fixture', baseUrl: api.url.href }, { prompt: 'Fixture image', referenceImage: ref.content })
    assert(edited.bytes.equals(image))
    assert.equal(requests, before + 1)
    await generation.generateImage({ provider: 'openrouter', apiKey: 'fixture', baseUrl: api.url.href }, { prompt: 'Fixture image', referenceImage: ref.content })
    assert.equal(requests, before + 2)
    assert.equal(wireBodies.at(-1)!.messages[0].content[1].image_url.url, 'data:image/png;base64,' + image.toString('base64'))
    assert(readFileSync(draft.activePath!).equals(image))
    return { revision: ref.revision, requests: requests - before }
  })
  await check('OpenRouter uses the selected rectangle and constrains the result locally', async () => {
    const source = await sharp({ create: { width: 320, height: 240, channels: 3, background: '#112233' } }).png().toBuffer()
    const editRegion = { x: 25, y: 25, width: 50, height: 50 }
    const before = requests
    const result = await generation.generateImage({ provider: 'openrouter', apiKey: 'fixture', baseUrl: api.url.href }, {
      prompt: 'Fixture image', referenceImage: { type: 'image', data: source.toString('base64'), mimeType: 'image/png' }, editRegion,
    })
    assert.equal(requests, before + 1)
    assert(wireBodies.at(-1)!.messages[0].content[0].text.includes(JSON.stringify(editRegion)))
    const rgba = await sharp(result.bytes).ensureAlpha().raw().toBuffer()
    assert.equal(rgba.readUInt32BE(0), 0x112233ff)
    assert.equal(rgba.readUInt32BE((120 * 320 + 160) * 4), 0x3485a8ff)
    return { requests: requests - before, format: result.format }
  })
  await check('OpenRouter explicitly billed zero is recorded even without token counts', async () => {
    reportedCost = 0
    try {
      const result = await generation.generateImage({ provider: 'openrouter', apiKey: 'fixture', baseUrl: api.url.href }, { prompt: 'Fixture image' })
      assert.equal(result.costStatus, 'reported')
      assert.equal(result.usage?.costUsd, 0)
      return { costStatus: result.costStatus, costUsd: result.usage.costUsd }
    } finally { reportedCost = undefined }
  })
  await check('OpenRouter image-only models use POST /images and retain the reported cost', async () => {
    const before = requests
    const result = await generation.generateImage({ provider: 'openrouter', apiKey: 'fixture', baseUrl: api.url.href },
      { model: imagesEndpointModel, prompt: 'Fixture image' })
    assert.equal(requests - before, 1)
    assert.equal(result.model, imagesEndpointModel)
    assert(result.bytes.equals(image))
    assert.equal(result.costStatus, 'reported')
    assert.equal(result.usage?.costUsd, 0.04)
    return { model: result.model, format: result.format, costUsd: result.usage.costUsd }
  })
  await check('Image tool forwards ratio and resolution on both native OpenRouter endpoints and rejects incompatible controls before dispatch', async () => {
    const { ImageGenerateSchema, handleImageGenerate } = await import('../../packages/session-tools-core/src/index.ts')
    const { createSessionContext } = await import('../../packages/shared/src/agent/session-context.ts')
    const context = createSessionContext({ sessionId: 'image-options', workspacePath: workspaceRoot, workspaceId: workspace.id,
      onPlanSubmitted() {}, onAuthRequest() {} })
    for (const [model, size, ratio] of [['google/gemini-2.5-flash-image', '1K', '9:16'], [imagesEndpointModel, '2K', '16:9']] as const) {
      const input = ImageGenerateSchema.parse({ model, size, aspectRatio: ratio, prompt: 'Fixture image' })
      const result = await handleImageGenerate({ ...context, imageGenerate: async request => {
        const image = await generation.generateImage({ provider: 'openrouter', apiKey: 'fixture', baseUrl: api.url.href }, request)
        return { text: image.format, structuredContent: { format: image.format } }
      } }, input)
      assert(!result.isError)
      const body = wireBodies.at(-1)!
      if (model === imagesEndpointModel) { assert.equal(body.resolution, size); assert.equal(body.aspect_ratio, ratio); assert.equal(body.image_config, undefined) }
      else assert.deepEqual(body.image_config, { image_size: size, aspect_ratio: ratio })
    }
    const before = requests
    assert(!ImageGenerateSchema.safeParse({ prompt: 'x', aspectRatio: '0:1' }).success)
    for (const [provider, size] of [['openai', '2K'], ['openai-compatible', '4K'], ['openrouter', '1024x1024']] as const) {
      await assert.rejects(generation.generateImage({ provider, apiKey: 'fixture', baseUrl: api.url.href }, { prompt: 'x', size }), /resolution tier/)
    }
    assert.equal(requests, before)
    return { chat: '1K at 9:16', dedicated: '2K at 16:9', rejectedBeforeDispatch: 3 }
  })
  await check('Model projection resizes copies and enforces image counts without altering original bytes', async () => {
    const { setImageProcessor } = await import('../../packages/server-core/src/services/image-utils.ts')
    setImageProcessor({ async getMetadata(buffer) { const m = await sharp(buffer).metadata(); return m.width && m.height ? { width: m.width, height: m.height } : null },
      async process(buffer, options) { let s = sharp(buffer); if (options?.resize) s = s.resize({ ...options.resize, fit: options.fit ?? 'inside', withoutEnlargement: true }); return options?.format === 'jpeg' ? s.jpeg({ quality: options.quality }).toBuffer() : s.png().toBuffer() } })
    const { prepareAttachmentsForModelInput } = await import('../../packages/server-core/src/sessions/model-image-input.ts')
    const originalPath = join(fixture, 'original.png'); writeFileSync(originalPath, image)
    const attachment = { type: 'image' as const, path: originalPath, storedPath: originalPath, name: 'original.png', mimeType: 'image/png', base64: image.toString('base64'), size: image.length }
    const limits = { images: { maxPerMessage: 1, maxPerRequest: 1, resize: { maxWidth: 64, maxHeight: 64, maxBytes: 50000 } } }
    const prepared = await prepareAttachmentsForModelInput([attachment], null, 'fixture', { inputLimits: limits })
    const resized = await sharp(Buffer.from(prepared.attachments![0]!.base64!, 'base64')).metadata()
    assert(resized.width! <= 64 && resized.height! <= 64); assert.equal(attachment.base64, image.toString('base64')); assert(readFileSync(originalPath).equals(image))
    await assert.rejects(prepareAttachmentsForModelInput([attachment, attachment], null, 'fixture', { inputLimits: limits }), /image.*limit|limit.*image/i)
    return { width: resized.width, height: resized.height, originalBytes: image.length }
  })
  await check('Explicit image-history recovery creates a linked text-only session and leaves evidence intact', async () => {
    const host = await import('../../packages/server-core/src/sessions/SessionManager.ts')
    const storage = await import('../../packages/shared/src/sessions/storage.ts')
    const manager = new host.SessionManager() as any
    const stored = await storage.createSession(workspaceRoot, { name: 'Original' })
    const source = host.createManagedSession(stored, workspace as any, { messagesLoaded: true }) as any
    source.messages = [{ id: 'user', role: 'user', timestamp: 1, content: 'Describe this picture', attachments: [{ id: 'image', type: 'image', name: 'original.png', mimeType: 'image/png', storedPath: join(fixture, 'original.png') }] }, { id: 'assistant', role: 'assistant', timestamp: 2, content: 'Recorded observation' }]
    manager.registerManagedSession(source); manager.eventSink = () => {}
    const before = JSON.stringify(source.messages)
    try {
      const recovered = await manager.recoverImageContext(source.id)
      const child = await manager.getSession(recovered.sessionId)
      assert.equal(child.parentSessionId, source.id); assert(!child.sdkSessionId)
      assert(child.messages[0].content.includes('Recorded observation')); assert(!child.messages[0].attachments?.length)
      assert.equal(JSON.stringify(source.messages), before)
      return { sourceId: source.id, childId: child.id, textOnly: true }
    } finally { await manager.cleanup() }
  })
  await check('Paid image outcomes retain observed usage on invalid data and record cancellation independently', async () => {
    const { createDurableRuntime } = await import('../../packages/server-core/src/durable-runtime')
    const { auxiliaryModelEffect } = await import('../../packages/server-core/src/services/auxiliary-model-effect.ts')
    const runtime = createDurableRuntime(), sessionId = 'image-accounting'
    const config = { provider: 'openrouter' as const, apiKey: 'fixture', baseUrl: api.url.href }
    const request = { prompt: 'Fixture image' }
    const identity = { workspaceRoot, sessionId, purpose: 'image_generation' as const, provider: 'openrouter', model: 'google/gemini-2.5-flash-image', request }
    try {
      corrupt = true; reportedCost = 0.0025
      await assert.rejects(auxiliaryModelEffect(runtime, identity, () => generation.generateImage(config, request), () => {}))
      corrupt = false; reportedCost = undefined; delayed = true
      const controller = new AbortController(), before = requests
      const pending = auxiliaryModelEffect(runtime, { ...identity, signal: controller.signal }, () => generation.generateImage({ ...config, signal: controller.signal }, request), () => {})
      while (requests === before) await Bun.sleep(10)
      controller.abort(); await assert.rejects(pending)
      const events = runtime.queries.events(workspaceRoot, { sessionId, afterSeq: 0, limit: 100 })
      const outcomes = events.filter((e: any) => e.type === 'model_outcome_committed')
      assert.equal(outcomes.length, 2)
      assert.equal((outcomes[1]!.payload as { stopReason: string }).stopReason, 'aborted')
      const usage = runtime.queries.usage(workspaceRoot, { sessionId })
      assert.equal(usage[0]!.inputTokens, 10); assert.equal(usage[0]!.outputTokens, 20)
      assert.equal(usage[0]!.costUsd, 0.0025); assert.equal((usage[0]!.payload as { costSource: string }).costSource, 'reported')
      assert.equal(usage[1]!.costUsd, undefined); assert.equal((usage[1]!.payload as { costSource: string }).costSource, 'unknown')
      assert.equal(runtime.queries.getCanonicalModelContext(workspaceRoot, sessionId).items.length, 0)
      return { outcomes: outcomes.length, invalidOutputUsage: usage[0], cancelled: true }
    } finally { await runtime.close(); delayed = false; corrupt = false; reportedCost = undefined }
  })
  await check('Generated image remains a reviewed Artifact until explicit acceptance', async () => {
    const { createArtifactDraft, submitArtifact, acceptArtifact, reviseArtifact, discardArtifact } = await import('../../packages/shared/src/artifacts/index.ts')
    const { existsSync } = await import('node:fs')
    const scope = { workspaceRootPath: workspaceRoot, workspaceId: 'fixture' }, sourcePath = join(workspaceRoot, 'generated.png')
    const draft = createArtifactDraft(scope, { sessionId: 'image-artifact', kind: 'image', sourcePath, initialBase64: image.toString('base64') })
    const ready = submitArtifact(scope, draft.artifact.id, { expectedRevision: draft.artifact.draftRevision! })
    assert.equal(ready.artifact.status, 'ready'); assert(!existsSync(sourcePath))
    const accepted = acceptArtifact(scope, draft.artifact.id)
    assert(accepted.accepted); assert(readFileSync(sourcePath).equals(image))
    const discarded = createArtifactDraft(scope, { sessionId: 'image-artifact', kind: 'image', sourcePath: 'discarded.png', initialBase64: image.toString('base64') })
    submitArtifact(scope, discarded.artifact.id, { expectedRevision: discarded.artifact.draftRevision! })
    reviseArtifact(scope, discarded.artifact.id); discardArtifact(scope, discarded.artifact.id)
    assert(!existsSync(join(workspaceRoot, 'discarded.png')))
    assert(readFileSync(sourcePath).equals(image))
    return { artifactId: draft.artifact.id, reviewBeforeMaterialize: true }
  })
} finally {
  api.stop(true)
  const output = resolve(process.argv[2] ?? join(root, '.cache/capability-integration/images.json'))
  writeFileSync(output, JSON.stringify({ fixture, records }, null, 2)); console.log(JSON.stringify({ output, records }))
}
process.exit(records.every(r => r.pass) ? 0 : 1)
