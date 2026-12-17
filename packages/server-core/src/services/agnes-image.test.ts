import { describe, expect, it } from 'bun:test'
import sharp from 'sharp'
import { AGNES_AI, knownImageBase, type LlmConnection } from '@phaneris/shared/config'
import { generateImage, getImageModels, normalizeImageControls, resolveConfiguredImageGeneration } from './image-generation'

const chat: LlmConnection = {
  slug: 'chat-1', name: 'Personal account', providerType: 'pi_compat', authType: 'api_key_with_endpoint',
  baseUrl: AGNES_AI.url + '/', customEndpoint: { api: 'openai-completions' }, createdAt: 1,
  defaultModel: 'agnes-3.0-pro', models: ['agnes-3.0-flash', 'agnes-3.0-pro'],
}
const native: LlmConnection = {
  slug: 'native', name: 'OpenAI', providerType: 'pi', piAuthProvider: 'openai', authType: 'api_key', createdAt: 1,
}
const options = {
  connections: [native, chat], preferredConnection: chat, fallbackSlug: native.slug, settings: {},
  getApiKey: async (slug: string) => 'fixture-' + slug,
}

describe('reusing the current chat connection for images', () => {
  it('recognizes an existing Agnes base without renaming the connection or changing chat defaults', async () => {
    for (const api of ['openai-completions', 'anthropic-messages', 'openai-responses'] as const) {
      const selected = await resolveConfiguredImageGeneration({ ...options, preferredConnection: { ...chat, customEndpoint: { api } } })
      expect(selected.provider).toBe('agnes')
      expect(selected.apiKey).toBe('fixture-chat-1')
      expect(selected.model).toBe('agnes-image-2.5-flash')
      expect(selected.connection.defaultModel).toBe('agnes-3.0-pro')
      expect(await getImageModels(selected.connection)).toEqual([AGNES_AI.imageModel])
    }
  })

  it('preserves an explicit selection, including when the key becomes unavailable', async () => {
    const pinned = { ...options, settings: { connectionSlug: 'native', model: 'gpt-image-2.6-flare' } }
    expect(await resolveConfiguredImageGeneration(pinned)).toMatchObject({ provider: 'openai', model: 'gpt-image-2.6-flare' })
    await expect(resolveConfiguredImageGeneration({ ...pinned, getApiKey: async id => id === 'native' ? null : 'available' }))
      .rejects.toThrow('missing')
    expect((await resolveConfiguredImageGeneration({ ...pinned, explicitSlug: chat.slug })).model).toBe(AGNES_AI.imageModel.id)
  })

  it('requires an exact official base or an explicit image capability for custom chat gateways', async () => {
    for (const base of ['https://apihub.agnes-ai.com.evil.example/v1', 'http://apihub.agnes-ai.com/v1',
      AGNES_AI.url + '/test', AGNES_AI.url + '?other=v1', 'https://user@apihub.agnes-ai.com/v1']) {
      expect(knownImageBase(base)).toBeUndefined()
    }
    const gateway = { ...chat, name: 'Agnes AI', baseUrl: 'https://example.com/v1' }
    const input = { ...options, connections: [gateway], preferredConnection: gateway }
    await expect(resolveConfiguredImageGeneration(input)).rejects.toThrow('No image-capable')
    const declared = { ...gateway, customEndpoint: { ...chat.customEndpoint!, imageModelIds: ['custom-image'] } }
    expect(await resolveConfiguredImageGeneration({ ...input, connections: [declared], preferredConnection: declared }))
      .toMatchObject({ provider: 'openai-compatible', model: 'custom-image' })
    expect(knownImageBase('https://api.openai.com/v1')).toBe('openai')
    expect(knownImageBase('https://openrouter.ai/api/v1/')).toBe('openrouter')
  })
})

describe('Agnes Images API', () => {
  it('delivers the original 2K JPEG request in one provider call despite generic quality hints', async () => {
    const png = await sharp({ create: { width: 90, height: 160, channels: 3, background: '#415646' } }).png().toBuffer()
    const calls: unknown[] = []
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
      calls.push(await request.json())
      return Response.json({ data: [{ b64_json: png.toString('base64') }] })
    } })
    try {
      const input = { prompt: 'fixture', size: '2K', aspectRatio: '9:16', quality: 'high', outputFormat: 'jpeg' } as const
      const result = await generateImage({ provider: 'agnes', apiKey: 'fixture', baseUrl: server.url.href },
        normalizeImageControls('agnes', input))
      expect(calls).toEqual([{ model: 'agnes-image-2.5-flash', prompt: 'fixture', size: '2K', ratio: '9:16', return_base64: true }])
      expect((await sharp(result.bytes).metadata()).format).toBe('jpeg')
      expect(normalizeImageControls('openai', input)).toEqual(input)
      expect(normalizeImageControls('openrouter', input)).not.toHaveProperty('quality')
      expect(() => normalizeImageControls('agnes', { ...input, background: 'transparent' })).toThrow('transparent')
    } finally { server.stop(true) }
  })
  it('submits one JSON request per generation or edit and preserves the pixels outside a selection', async () => {
    const original = await sharp({ create: { width: 96, height: 64, channels: 4, background: '#12345680' } }).png().toBuffer()
    const result = await sharp({ create: { width: 96, height: 64, channels: 3, background: '#abcdef' } }).png().toBuffer()
    const calls: Array<{ path: string; auth: string | null; body: Record<string, unknown> }> = []
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(req) {
      calls.push({ path: req.method + ' ' + new URL(req.url).pathname, auth: req.headers.get('authorization'),
        body: await req.json() as Record<string, unknown> })
      return Response.json({ created: 1, data: [{ b64_json: result.toString('base64') }] })
    } })
    try {
      const { model, apiKey, provider } = await resolveConfiguredImageGeneration(options)
      const config = { provider, apiKey, baseUrl: new URL('v1', server.url).href }
      const prompt = 'Fixture prompt'
      const referenceImage = { type: 'image' as const, data: original.toString('base64'), mimeType: 'image/png' }
      const editRegion = { x: 25, y: 25, width: 50, height: 50 }
      await expect(generateImage(config, { prompt, editRegion })).rejects.toThrow('reference image')
      await expect(generateImage(config, { prompt, aspectRatio: '17:3' })).rejects.toThrow('ratio')
      await expect(generateImage(config, { prompt, model: 'agnes-3.0-flash' })).rejects.toThrow('image model')
      await expect(generateImage(config, { prompt, referenceImage, editRegion, size: '1024x1024' })).rejects.toThrow('aspect ratio')
      await expect(generateImage(config, { prompt, referenceImage, editRegion, aspectRatio: '16:9' })).rejects.toThrow('aspect ratio')
      expect(calls).toHaveLength(0)
      const image = await generateImage(config, { model, prompt, size: '3K', aspectRatio: '16:9' })
      expect(image.bytes).toEqual(result)
      expect(calls[0]!.body).toEqual({ model, prompt, size: '3K', ratio: '16:9', return_base64: true })
      await generateImage(config, { prompt, referenceImage })
      expect(calls[1]!.body).toEqual({ model, prompt, size: '1K', ratio: '3:2',
        extra_body: { image: ['data:image/png;base64,' + referenceImage.data], response_format: 'b64_json' } })
      const edit = await generateImage(config, { prompt, editRegion, referenceImage })
      expect(calls).toHaveLength(3)
      for (const call of calls) {
        expect(call.path).toBe('POST /v1/images/generations')
        expect(call.auth).toBe('Bearer fixture-chat-1')
        expect(call.body).not.toHaveProperty('response_format')
        expect(call.body).not.toHaveProperty('mask')
      }
      expect(calls[2]!.body.prompt).toContain(JSON.stringify(editRegion))
      expect(edit.provider).toBe('agnes')
      const rgba = await sharp(edit.bytes).raw().toBuffer()
      expect(rgba.readUInt32BE(0)).toBe(0x12345680)
      expect(rgba.readUInt32BE((32 * 96 + 48) * 4)).toBe(0xabcdefff)
    } finally { server.stop(true) }
  })
})
