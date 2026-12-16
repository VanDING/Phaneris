import { describe, expect, it } from 'bun:test';
import sharp from 'sharp';
import type { LlmConnection } from '@phaneris/shared/config';
import {
  DEFAULT_IMAGE_GENERATION_MODEL,
  generateImage,
  getImageModels,
  generateImageWithOpenAI,
  resolveImageGenerationConnection,
  supportsNativeImageGeneration,
  type ImageApiClient,
} from './image-generation';

const pngBytes = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x00,
]);

describe('native image generation provider', () => {
  it('uses the current OpenAI default, retains explicit GPT Image 2 and excludes retired models', async () => {
    const models = await getImageModels({ slug: 'openai', name: 'OpenAI', createdAt: 1,
      providerType: 'pi', piAuthProvider: 'openai', authType: 'api_key' });
    expect(DEFAULT_IMAGE_GENERATION_MODEL).toBe('gpt-image-2.6-sunburst');
    expect(models.map(m => m.id)).toContain('gpt-image-2.6-flare');
    expect(models.map(m => m.id)).toContain('gpt-image-2');
    expect(models.some(m => m.id.startsWith('gpt-image-1'))).toBe(false);
    await expect(generateImageWithOpenAI({ apiKey: 'fixture' }, { model: 'gpt-image-1.5', prompt: 'test' },
      { images: { generate: async () => { throw new Error('unexpected API request'); } } })).rejects.toThrow('retired');
  });

  it('sends the full version and an alpha mask to edits, preserving all pixels outside it', async () => {
    const original = await sharp({ create: { width: 64, height: 32, channels: 4, background: '#12345680' } }).png().toBuffer();
    const replacement = await sharp({ create: { width: 128, height: 64, channels: 3, background: '#ff0000' } }).png().toBuffer();
    const requests: string[] = [];
    let mask: Buffer | undefined;
    let source: Buffer | undefined;
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
      requests.push(new URL(request.url).pathname);
      const form = await request.formData();
      source = Buffer.from(await (form.get('image') as File).arrayBuffer());
      mask = Buffer.from(await (form.get('mask') as File).arrayBuffer());
      return Response.json({ created: 1, data: [{ b64_json: replacement.toString('base64') }] });
    } });
    try {
      const config = { provider: 'openai' as const, apiKey: 'fixture', baseUrl: new URL('v1', server.url).href };
      const input = { prompt: 'change the selected area', referenceImage: {
        type: 'image' as const, mimeType: 'image/png', data: original.toString('base64'),
      }, editRegion: { x: 25, y: 25, width: 50, height: 50 } };
      await expect(generateImage(config, { ...input, editRegion: { ...input.editRegion, width: 90 } })).rejects.toThrow('rectangle');
      const edited = await generateImage(config, input);
      expect(requests).toEqual(['/v1/images/edits']);
      expect(edited.format).toBe('png');
      const pixels = await sharp(edited.bytes).raw().toBuffer();
      const old = await sharp(original).raw().toBuffer();
      expect(await sharp(source!).raw().toBuffer()).toEqual(old);
      const alpha = await sharp(mask!).extractChannel('alpha').raw().toBuffer();
      const expected = Buffer.from(old);
      const expectedAlpha = Buffer.alloc(64 * 32, 255);
      for (let y = 8; y < 24; y++) {
        expectedAlpha.fill(0, y * 64 + 16, y * 64 + 48);
        expected.fill(Buffer.from([255, 0, 0, 255]), (y * 64 + 16) * 4, (y * 64 + 48) * 4);
      }
      expect(alpha).toEqual(expectedAlpha);
      expect(pixels).toEqual(expected);
    } finally { server.stop(true); }
  });
  it('requests the original dimensions when supported and rejects a reframed response without retrying', async () => {
    const source = await sharp({ create: { width: 1536, height: 1024, channels: 3, background: '#233645' } }).png().toBuffer();
    const square = await sharp({ create: { width: 512, height: 512, channels: 3, background: '#112233' } }).png().toBuffer();
    const sizes: unknown[] = [];
    const client: ImageApiClient = { images: {
      generate: async () => { throw new Error('Unexpected generation fallback'); },
      edit: async params => { sizes.push(params.size); return { created: 1, data: [{ b64_json: square.toString('base64') }] }; },
    } };
    const request = {
      prompt: 'edit the selected area', editRegion: { x: 25, y: 25, width: 25, height: 25 },
      referenceImage: { type: 'image' as const, mimeType: 'image/png', data: source.toString('base64') },
    };
    await expect(generateImageWithOpenAI({ apiKey: 'fixture' }, { ...request, outputFormat: 'jpeg' }, client)).rejects.toThrow('PNG');
    await expect(generateImageWithOpenAI({ apiKey: 'fixture' }, request, client)).rejects.toThrow('aspect ratio');
    expect(sizes).toEqual(['1536x1024']);
  });

  it('generates one inline image with bounded native defaults', async () => {
    let received: Record<string, unknown> | undefined;
    const client: ImageApiClient = {
      images: {
        generate: async (params) => {
          received = params as unknown as Record<string, unknown>;
          return {
            created: 42,
            output_format: 'png',
            data: [{ b64_json: pngBytes.toString('base64') }],
          };
        },
      },
    };
    const generated = await generateImageWithOpenAI({ apiKey: 'test-key' }, {
      prompt: '  a precise line drawing  ',
    }, client);

    expect(received).toMatchObject({
      prompt: 'a precise line drawing',
      model: DEFAULT_IMAGE_GENERATION_MODEL,
      n: 1,
      output_format: 'png',
      stream: false,
    });
    expect(generated.bytes).toEqual(pngBytes);
    expect(generated.providerCreatedAt).toBe(42);
  });

  it('rejects invalid format combinations and provider payloads before Artifact creation', async () => {
    const neverClient: ImageApiClient = {
      images: { generate: async () => { throw new Error('must not call provider'); } },
    };
    await expect(generateImageWithOpenAI({ apiKey: 'test-key' }, {
      prompt: 'transparent mark',
      model: 'gpt-image-1',
      background: 'transparent',
      outputFormat: 'jpeg',
    }, neverClient)).rejects.toThrow('require PNG or WebP');

    await expect(generateImageWithOpenAI({ apiKey: 'test-key' }, {
      prompt: 'legacy image',
      model: 'dall-e-3',
    }, neverClient)).rejects.toThrow('Legacy DALL-E');

    const invalidClient: ImageApiClient = {
      images: {
        generate: async () => ({
          created: 42,
          output_format: 'png',
          data: [{ b64_json: Buffer.from('not a png').toString('base64') }],
        }),
      },
    };
    await expect(generateImageWithOpenAI({ apiKey: 'test-key' }, {
      prompt: 'invalid response',
    }, invalidClient)).rejects.toThrow('does not match the declared PNG');
  });

  it('only advertises standard OpenAI API-key connections', () => {
    const base: LlmConnection = {
      slug: 'openai-api',
      name: 'OpenAI',
      providerType: 'pi',
      piAuthProvider: 'openai',
      authType: 'api_key',
      createdAt: 1,
    };
    expect(supportsNativeImageGeneration(base)).toBe(true);
    expect(supportsNativeImageGeneration({ ...base, piAuthProvider: 'openai-codex', authType: 'oauth' })).toBe(false);
    expect(supportsNativeImageGeneration({ ...base, providerType: 'pi_compat' })).toBe(false);
  });

  it('resolves the preferred or explicit credential without using OAuth as an Images API key', async () => {
    const openai: LlmConnection = {
      slug: 'openai-api',
      name: 'OpenAI',
      providerType: 'pi',
      piAuthProvider: 'openai',
      authType: 'api_key',
      createdAt: 1,
    };
    const oauth: LlmConnection = {
      ...openai,
      slug: 'chatgpt-oauth',
      piAuthProvider: 'openai-codex',
      authType: 'oauth',
    };
    const resolved = await resolveImageGenerationConnection({
      preferredConnection: oauth,
      connections: [oauth, openai],
      getApiKey: async (slug) => slug === openai.slug ? 'image-key' : null,
    });
    expect(resolved).toEqual({ connection: openai, apiKey: 'image-key' });

    await expect(resolveImageGenerationConnection({
      explicitSlug: oauth.slug,
      connections: [oauth, openai],
      getApiKey: async () => 'oauth-token',
    })).rejects.toThrow('No image-capable OpenAI API-key connection');
    await expect(resolveImageGenerationConnection({
      explicitSlug: 'missing',
      connections: [openai],
      getApiKey: async () => null,
    })).rejects.toThrow('was not found');
  });
});
