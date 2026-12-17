import OpenAI, { toFile } from 'openai';
import { prepareImageRegion } from './image-region';
import { agnesImageRequest } from './agnes-image';
import { open } from 'node:fs/promises';
import { relative } from 'node:path';
import { createHash } from 'node:crypto';
import { getArtifact, type ArtifactStorageScope } from '@phaneris/shared/artifacts';
import type { ImageContent } from '@earendil-works/pi-ai';
import { OPENROUTER_IMAGE_RESOLUTIONS, type ImageGenerateInput } from '@phaneris/session-tools-core';
import type {
  ImageEditParamsNonStreaming,
  ImageGenerateParamsNonStreaming,
  ImagesResponse,
} from 'openai/resources/images';
import { getImageGenerationSettings } from '@phaneris/shared/config/appearance';
import { getLlmConnections, getDefaultLlmConnection } from '@phaneris/shared/config/connections';
import { AGNES_AI, imageProviderForConnection, supportsNativeImageGeneration, type ImageGenerationSettings, type ImageGenerationStatus, type ImageProvider, type LlmConnection } from '@phaneris/shared/config';
import { getCredentialManager } from '@phaneris/shared/credentials';
export { supportsNativeImageGeneration } from '@phaneris/shared/config/image-generation';

export const DEFAULT_IMAGE_GENERATION_MODEL = 'gpt-image-2.6-sunburst';
export const MAX_GENERATED_IMAGE_BYTES = 50 * 1024 * 1024;

export type GeneratedImageFormat = 'png' | 'jpeg' | 'webp';

export type GenerateImageRequest = Pick<ImageGenerateInput, 'prompt' | 'model' | 'size' | 'aspectRatio' | 'quality' | 'background' | 'outputFormat' | 'editRegion'> & { referenceImage?: ImageContent };

/** The shared tool schema is a union. Apply provider controls before creating
 * the paid operation, and record only the parameters actually requested. */
export function normalizeImageControls(provider: ImageProvider, input: ImageGenerateInput): ImageGenerateInput {
  if (provider !== 'agnes' && provider !== 'openrouter') return input;
  if (input.background === 'transparent') {
    throw new Error('This image connection cannot guarantee transparent output. Choose an OpenAI Images connection.');
  }
  const { quality: _quality, background: _background, ...supported } = input;
  return supported;
}

export interface GeneratedImage {
  bytes: Buffer;
  model: string;
  format: GeneratedImageFormat;
  revisedPrompt?: string;
  providerCreatedAt?: number;
  provider?: string;
  usage?: { inputTokens?: number; outputTokens?: number; costUsd?: number };
  costStatus?: 'reported' | 'estimated' | 'unknown';
}

/** Validation can fail after a paid response; keep any usage the provider disclosed. */
export class ImageGenerationError extends Error {
  constructor(cause: unknown, public readonly usage: GeneratedImage['usage'], public readonly costStatus: GeneratedImage['costStatus']) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = cause instanceof Error && cause.name === 'AbortError' ? 'AbortError' : 'ImageGenerationError';
  }
}

export interface OpenAIImageProviderConfig {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
  signal?: AbortSignal;
}

export interface ImageProviderConfig extends OpenAIImageProviderConfig {
  provider: ImageProvider;
}

export interface ImageApiClient {
  images: {
    generate(params: ImageGenerateParamsNonStreaming, options?: { signal?: AbortSignal }): Promise<ImagesResponse>;
    edit?(params: ImageEditParamsNonStreaming, options?: { signal?: AbortSignal }): Promise<ImagesResponse>;
  };
}

export interface ResolvedImageGenerationConnection {
  connection: LlmConnection;
  apiKey: string;
}

function createClient(config: OpenAIImageProviderConfig): ImageApiClient {
  return new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseUrl?.trim() || undefined,
    timeout: config.timeoutMs ?? 300_000,
    maxRetries: config.maxRetries ?? 0,
  });
}

export function getDefaultImageModel(connection: LlmConnection): string {
  switch (imageProviderForConnection(connection)) {
    case 'agnes': return AGNES_AI.imageModel.id;
    case 'openrouter': return 'google/gemini-2.5-flash-image';
    case 'openai': return DEFAULT_IMAGE_GENERATION_MODEL;
    case 'openai-compatible': return connection.customEndpoint?.imageModelIds?.[0] ?? '';
    default: return '';
  }
}

export async function getImageModels(connection: LlmConnection): Promise<Array<{ id: string; name: string }>> {
  // Chat catalog entries do not prove image output capability. Custom image
  // models are selected explicitly in settings or in the tool call.
  const provider = imageProviderForConnection(connection);
  if (!provider) return [];
  if (provider === 'agnes') return [AGNES_AI.imageModel];
  if (provider === 'openai-compatible') {
    return (connection.customEndpoint?.imageModelIds ?? []).map(id => ({ id, name: id }));
  }
  if (provider === 'openai') return [
    { id: DEFAULT_IMAGE_GENERATION_MODEL, name: 'GPT Image 2.6 Sunburst' },
    { id: 'gpt-image-2.6-flare', name: 'GPT Image 2.6 Flare' },
    { id: 'gpt-image-2.5-sunburst', name: 'GPT Image 2.5 Sunburst' },
    { id: 'gpt-image-2.5-flare', name: 'GPT Image 2.5 Flare' },
    { id: 'gpt-image-2', name: 'GPT Image 2' },
  ];
  const { getBuiltinImageModels } = await import('@earendil-works/pi-ai/providers/all');
  return getBuiltinImageModels('openrouter').map(model => ({ id: model.id, name: model.name }));
}

interface ImageResolutionOptions {
  explicitSlug?: string;
  model?: string;
  preferredConnection?: LlmConnection | null;
  fallbackSlug?: string;
  connections: readonly LlmConnection[];
  getApiKey: (connectionSlug: string) => Promise<string | null>;
  settings?: ImageGenerationSettings;
}

/** Explicit tool choices override app defaults. A saved explicit choice never falls back. */
export async function resolveConfiguredImageGeneration(input: ImageResolutionOptions): Promise<ResolvedImageGenerationConnection & { model: string; provider: ImageProvider }> {
  const settings = input.settings ?? getImageGenerationSettings();
  const explicitSlug = input.explicitSlug?.trim();
  const selected = await resolveImageGenerationConnection({ ...input, explicitSlug: explicitSlug || settings.connectionSlug });
  // A one-off account override also uses that account's model default.
  const model = input.model?.trim() || (!explicitSlug || explicitSlug === settings.connectionSlug ? settings.model : undefined) || getDefaultImageModel(selected.connection);
  if (!model) throw new Error('Select a default image model for this connection in AI Settings.');
  const provider = imageProviderForConnection(selected.connection)!;
  if (provider === 'openai') assertCurrentImageModel(model);
  return { ...selected, model, provider };
}

function assertCurrentImageModel(model: string) {
  if (/^gpt-image-1(?:\.5|-mini)?(?:-\d{4}-\d{2}-\d{2})?$/.test(model)) {
    throw new Error(`OpenAI retired ${model}. Select a supported image model in AI Settings.`);
  }
}

export async function getImageGenerationStatus(input: Partial<Pick<ImageResolutionOptions, 'connections' | 'getApiKey' | 'preferredConnection'>> = {}): Promise<ImageGenerationStatus> {
  const settings = getImageGenerationSettings(), connections = input.connections ?? getLlmConnections();
  const readKey = input.getApiKey ?? (slug => getCredentialManager().getLlmApiKey(slug));
  const status: ImageGenerationStatus = { settings, connections: [] };
  const keys = new Map<string, string | null>();
  for (const connection of connections.filter(supportsNativeImageGeneration)) {
    const key = await readKey(connection.slug);
    keys.set(connection.slug, key);
    status.connections.push({ slug: connection.slug, name: connection.name, provider: imageProviderForConnection(connection)!,
      available: !!key, defaultModel: getDefaultImageModel(connection) || undefined, models: await getImageModels(connection) });
  }
  const defaultSlug = getDefaultLlmConnection();
  const preferredConnection = input.preferredConnection ?? connections.find(c => c.slug === defaultSlug);
  const resolve = async (selection: ImageGenerationSettings) => {
    const selected = await resolveConfiguredImageGeneration({ connections, getApiKey: async slug => keys.get(slug) ?? null,
      settings: selection, preferredConnection });
    return { connectionSlug: selected.connection.slug, connectionName: selected.connection.name, model: selected.model };
  };
  status.automatic = await resolve({}).catch(() => undefined);
  try {
    status.effective = await resolve(settings);
  } catch (error) { status.error = error instanceof Error ? error.message : String(error); }
  return status;
}

export async function resolveImageGenerationConnection(input: {
  explicitSlug?: string;
  preferredConnection?: LlmConnection | null;
  fallbackSlug?: string;
  connections: readonly LlmConnection[];
  getApiKey: (connectionSlug: string) => Promise<string | null>;
}): Promise<ResolvedImageGenerationConnection> {
  const explicitSlug = input.explicitSlug?.trim();
  const candidates = explicitSlug
    ? input.connections.filter((connection) => connection.slug === explicitSlug)
    : [
        ...(input.preferredConnection ? [input.preferredConnection] : []),
        ...input.connections.filter(connection => connection.slug !== input.preferredConnection?.slug)
          .sort((a, b) => Number(b.slug === input.fallbackSlug) - Number(a.slug === input.fallbackSlug)),
      ];
  if (explicitSlug && candidates.length === 0) {
    throw new Error(`LLM connection "${explicitSlug}" was not found.`);
  }
  if (explicitSlug && candidates[0]?.piAuthProvider === 'openai-codex') {
    throw new Error('No image-capable OpenAI API-key connection was selected. ChatGPT OAuth credentials cannot call the Images API.');
  }

  for (const connection of candidates) {
    if (!supportsNativeImageGeneration(connection)) continue;
    // For custom gateways only reuse an explicitly declared image capability
    // on the current connection. Other unrelated gateways are never candidates.
    if (!explicitSlug && imageProviderForConnection(connection) === 'openai-compatible' &&
        ((connection.slug !== input.preferredConnection?.slug && connection.slug !== input.fallbackSlug) || !getDefaultImageModel(connection))) continue;
    const apiKey = await input.getApiKey(connection.slug);
    if (apiKey) return { connection, apiKey };
    if (explicitSlug) throw new Error(`Image provider API key is missing for connection "${connection.slug}".`);
  }
  throw new Error('No image-capable API-key connection is configured. Add Agnes AI, OpenAI, OpenRouter, or an OpenAI-compatible Images API connection in AI Settings.');
}

function decodeBase64Image(value: string): Buffer {
  const normalized = value.replaceAll(/\s/g, '');
  if (!normalized || normalized.length > Math.ceil(MAX_GENERATED_IMAGE_BYTES / 3) * 4 + 4) {
    throw new Error('The image provider returned an empty or oversized base64 payload.');
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || normalized.length % 4 !== 0) {
    throw new Error('The image provider returned invalid base64 data.');
  }
  const bytes = Buffer.from(normalized, 'base64');
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_GENERATED_IMAGE_BYTES) {
    throw new Error('The generated image is empty or exceeds the 50 MB safety limit.');
  }
  return bytes;
}

function assertImageSignature(bytes: Buffer, format: GeneratedImageFormat): void {
  const valid = format === 'png'
    ? bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    : format === 'jpeg'
      ? bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
      : bytes.subarray(0, 4).toString('ascii') === 'RIFF'
        && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  if (!valid) throw new Error(`The image provider payload does not match the declared ${format.toUpperCase()} format.`);
}

/** Read the managed revision by identity. A mutable checkout or destination path cannot be used as input. */
export async function readArtifactImage(scope: Pick<ArtifactStorageScope, 'workspaceRootPath'>, sessionId: string, id: string, requestedRevision?: string, editDestination?: string) {
  const { artifact, activePath, viewedRevision } = getArtifact(scope, id, requestedRevision, sessionId);
  const revision = viewedRevision ?? (artifact.status === 'accepted' ? artifact.currentRevision : artifact.draftRevision ?? artifact.currentRevision);
  if (artifact.sessionId !== sessionId || artifact.kind !== 'image' || !activePath || !revision || artifact.status === 'discarded') {
    throw new Error('Select an available image Artifact from this session.');
  }
  if (editDestination && relative(artifact.sourcePath, editDestination) === '') {
    throw new Error('Choose a new image destination or omit outputPath to keep the reference image intact.');
  }
  const format = artifact.mimeType === 'image/png' ? 'png' : artifact.mimeType === 'image/jpeg' ? 'jpeg' : artifact.mimeType === 'image/webp' ? 'webp' : undefined;
  if (!format) throw new Error('Reference image must be PNG, JPEG, or WebP.');
  const file = await open(activePath, 'r');
  try {
    const { size } = await file.stat();
    if (size < 1 || size > MAX_GENERATED_IMAGE_BYTES) throw new Error('Reference image exceeds the image input size limit.');
    const bytes = await file.readFile();
    if (bytes.length !== size || createHash('sha256').update(bytes).digest('hex') !== revision) throw new Error('Reference image no longer matches its revision.');
    assertImageSignature(bytes, format);
    return { revision, content: { type: 'image', mimeType: artifact.mimeType, data: bytes.toString('base64') } satisfies ImageContent };
  } finally { await file.close(); }
}

/**
 * Official OpenAI Images API adapter. It deliberately requests exactly one
 * image so one paid operation maps to one managed Artifact review decision.
 */
export async function generateImageWithOpenAI(
  config: OpenAIImageProviderConfig & { compatible?: boolean },
  request: GenerateImageRequest,
  client: ImageApiClient = createClient(config),
): Promise<GeneratedImage> {
  const prompt = request.prompt.trim();
  if (!prompt) throw new Error('Image prompt must not be empty.');
  if (prompt.length > 32_000) throw new Error('Image prompt exceeds the 32,000 character limit.');

  if ((request.aspectRatio && request.aspectRatio !== 'auto') || (request.size && request.size !== 'auto' && !/^\d{2,4}x\d{2,4}$/.test(request.size))) {
    throw new Error('OpenAI image connections use pixel dimensions in size, e.g. 1536x1024. Agnes AI and OpenRouter support aspect ratios and resolution tiers.');
  }
  const model = request.model?.trim() || DEFAULT_IMAGE_GENERATION_MODEL;
  if (model.startsWith('dall-e-')) {
    throw new Error('Legacy DALL-E models are not supported by the native Artifact workflow; use a GPT Image model.');
  }
  const outputFormat = request.outputFormat ?? 'png';
  const background = request.background ?? 'auto';
  if (background === 'transparent' && outputFormat === 'jpeg') {
    throw new Error('Transparent backgrounds require PNG or WebP output.');
  }

  const params: ImageGenerateParamsNonStreaming = config.compatible ? {
    prompt, model, n: 1, response_format: 'b64_json',
    ...(request.size && request.size !== 'auto' ? { size: request.size } : {}),
    ...(request.quality && request.quality !== 'auto' ? { quality: request.quality } : {}),
    ...(request.background && request.background !== 'auto' ? { background: request.background } : {}),
  } : {
    prompt,
    model,
    n: 1,
    output_format: outputFormat,
    background,
    quality: request.quality ?? 'auto',
    size: request.size ?? 'auto',
    stream: false,
  };

  if (!config.compatible) assertCurrentImageModel(model);
  const reference = request.referenceImage;
  if (request.editRegion && !reference) throw new Error('A region edit requires the original image.');
  let response: ImagesResponse;
  let selection: Awaited<ReturnType<typeof prepareImageRegion>> | undefined;
  if (reference) {
    if (!client.images.edit) throw new Error('This connection does not support /images/edits.');
    const source = decodeBase64Image(reference.data);
    if (request.editRegion) {
      if (outputFormat !== 'png') throw new Error('Region edits require lossless PNG output.');
      selection = await prepareImageRegion(source, request.editRegion);
    }
    const mime = selection ? 'image/png' : reference.mimeType;
    const image = await toFile(selection?.image ?? source, 'original.' + mime.split('/')[1], { type: mime });
    const mask = selection?.mask && await toFile(selection.mask, 'mask.png', { type: 'image/png' });
    // Reuse supported input dimensions to avoid a framing change on rectangular
    // images. A gateway may implement a smaller, provider-specific size catalog.
    let size = params.size;
    if (selection && !config.compatible && (!size || size === 'auto')) {
      const { width, height } = selection;
      if (width % 16 === 0 && height % 16 === 0 && Math.max(width, height) <= Math.min(3840, 3 * Math.min(width, height))
        && width * height >= 655_360 && width * height <= 8_294_400) size = `${width}x${height}`;
    }
    const edit: ImageEditParamsNonStreaming = {
      image, ...(mask && { mask }), prompt, model, n: 1,
      ...(size && { size }),
      ...(params.background && { background: params.background }),
      ...(params.quality && { quality: request.quality ?? 'auto' }),
      ...(config.compatible ? { response_format: 'b64_json' as const } : { output_format: outputFormat, stream: false as const }),
    };
    config.signal?.throwIfAborted();
    response = await client.images.edit(edit, { signal: config.signal });
  } else {
    response = await client.images.generate(params, { signal: config.signal });
  }
  return readImagesResponse(response, config.compatible ? 'openai-compatible' : 'openai', model, request, selection);
}

async function readImagesResponse(response: ImagesResponse, provider: ImageProvider, model: string,
  request: GenerateImageRequest, selection?: Awaited<ReturnType<typeof prepareImageRegion>>): Promise<GeneratedImage> {
  const outputFormat = request.outputFormat ?? 'png';
  const usage = response.usage ? { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens } : undefined;
  try {
  if (response.data?.length !== 1) throw new Error('The image provider must return exactly one image.');
  const image = response.data[0];
  if (!image?.b64_json) {
    throw new Error('The image provider returned no inline image data.');
  }
  const bytes = decodeBase64Image(image.b64_json);
  const actualFormat = provider !== 'openai'
    ? bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'jpeg'
      : bytes.subarray(0, 4).toString('ascii') === 'RIFF' ? 'webp' : 'png'
    : response.output_format ?? outputFormat;
  if (actualFormat !== 'png' && actualFormat !== 'jpeg' && actualFormat !== 'webp') {
    throw new Error(`The image provider returned unsupported image format "${actualFormat}". Choose PNG, JPEG, or WebP.`);
  }
  assertImageSignature(bytes, actualFormat);
  let output = bytes;
  let format: GeneratedImageFormat = actualFormat;
  if (selection) {
    output = await selection.apply(bytes);
    format = 'png';
    if (output.length > MAX_GENERATED_IMAGE_BYTES) throw new Error('Edited image exceeds 50 MB.');
  } else if (provider === 'agnes' && actualFormat !== outputFormat) {
    const sharp = (await import('sharp')).default;
    output = await sharp(bytes, { limitInputPixels: 16_777_216 }).toFormat(outputFormat).toBuffer();
    if (output.length > MAX_GENERATED_IMAGE_BYTES) throw new Error('Image exceeds 50 MB after conversion.');
    format = outputFormat;
  } else if (provider === 'openai-compatible' && request.outputFormat && actualFormat !== request.outputFormat) {
    if (request.outputFormat === 'webp') throw new Error('This compatible endpoint did not return WebP. Choose PNG or JPEG output.');
    const { convertGeneratedImage } = await import('./image-utils');
    output = await convertGeneratedImage(bytes, request.outputFormat);
    format = request.outputFormat;
    assertImageSignature(output, format);
  }
  return {
    bytes: output,
    model,
    format,
    revisedPrompt: image.revised_prompt,
    providerCreatedAt: response.created,
    provider,
    usage,
    costStatus: 'unknown',
  };
  } catch (cause) { throw new ImageGenerationError(cause, usage, 'unknown'); }
}

/** Native Pi image models remain separate from the chat catalog. Auth is explicit. */
export async function generateImage(config: ImageProviderConfig, request: GenerateImageRequest): Promise<GeneratedImage> {
  if (config.provider === 'agnes') {
    const source = request.referenceImage && decodeBase64Image(request.referenceImage.data);
    const { body, selection } = await agnesImageRequest(request, source);
    // Resolve the native converter before a billable non-default format
    // request. An incomplete install must never waste a paid response.
    if (request.outputFormat && request.outputFormat !== 'png') await import('sharp');
    config.signal?.throwIfAborted();
    const client = createClient({ ...config, baseUrl: config.baseUrl?.trim() || AGNES_AI.url });
    const response = await client.images.generate(body, { signal: config.signal });
    return readImagesResponse(response, 'agnes', body.model, request, selection);
  }
  if (config.provider === 'openai') return generateImageWithOpenAI(config, request);
  if (config.provider === 'openai-compatible') {
    if (!config.baseUrl?.trim()) throw new Error('An OpenAI-compatible Images API requires an endpoint URL.');
    return generateImageWithOpenAI({ ...config, compatible: true }, request);
  }
  const size = request.size === 'auto' ? undefined : request.size;
  const aspectRatio = request.aspectRatio === 'auto' ? undefined : request.aspectRatio;
  if (size !== undefined && !OPENROUTER_IMAGE_RESOLUTIONS.some(tier => tier === size)) {
    throw new Error(`OpenRouter size must be auto or a resolution tier: ${OPENROUTER_IMAGE_RESOLUTIONS.join(', ')}.`);
  }
  if (aspectRatio !== undefined && !/^[1-9]\d{0,2}:[1-9]\d{0,2}$/.test(aspectRatio)) {
    throw new Error('OpenRouter aspectRatio must be auto or a ratio such as 16:9.');
  }
  if ((request.quality && request.quality !== 'auto') || (request.background && request.background !== 'auto') || request.outputFormat === 'webp') {
    throw new Error('This Pi image adapter does not support explicit quality, background, or WebP conversion. Use an OpenAI image connection for those controls.');
  }
  const prompt = request.prompt.trim();
  if (!prompt || prompt.length > 32_000) throw new Error('Image prompt must contain 1–32,000 characters.');
  const { getBuiltinImageModels, builtinModels } = await import('@earendil-works/pi-ai/providers/all');
  const modelId = request.model?.trim() || 'google/gemini-2.5-flash-image';
  const nativeModel = getBuiltinImageModels('openrouter').find(model => model.id === modelId);
  if (!nativeModel) throw new Error(`No Pi image model "${modelId}" exists for OpenRouter. Chat models cannot be used for image generation.`);
  if (request.referenceImage && !nativeModel.input.includes('image')) throw new Error(`Image model ${modelId} does not accept reference images.`);
  if (request.editRegion && (!request.referenceImage || (request.outputFormat && request.outputFormat !== 'png'))) {
    throw new Error('A region edit requires a reference image and PNG output.');
  }
  // Pi has no mask parameter. Guide the model with the rectangle, then constrain its output locally.
  const selection = request.editRegion && request.referenceImage
    ? await prepareImageRegion(decodeBase64Image(request.referenceImage.data), request.editRegion, { mask: false }) : undefined;
  const instruction = selection
    ? `Preserve the original framing and dimensions. Change only this rectangle (percent from top left): ${JSON.stringify(request.editRegion)}. ${prompt}`
    : prompt;
  const { InMemoryCredentialStore } = await import('@earendil-works/pi-ai');
  const models = builtinModels({ credentials: new InMemoryCredentialStore() });
  const model = config.baseUrl ? { ...nativeModel, baseUrl: config.baseUrl } : nativeModel;
  const result = await models.generateImages(model, { input: [{ type: 'text', text: instruction }, ...(request.referenceImage ? [request.referenceImage] : [])] }, {
    apiKey: config.apiKey, signal: config.signal, timeoutMs: config.timeoutMs ?? 300_000, size, aspectRatio,
    // An image request is a paid effect. Retry belongs to the caller, never hidden replay.
    maxRetries: config.maxRetries ?? 0,
  });
  const priced = Object.values(model.cost).some(rate => typeof rate === 'number' && rate > 0);
  // The SDK supplies zero-valued usage on transport errors as well. Those are
  // not evidence that an interrupted paid request was free.
  const reportedUsage = result.usage;
  const costReported = reportedUsage?.cost.totalFromProvider === true;
  const observedUsage = reportedUsage && (costReported || reportedUsage.totalTokens > 0 || reportedUsage.cost.total > 0)
    ? reportedUsage : undefined;
  const costStatus = costReported ? 'reported' as const : observedUsage && priced ? 'estimated' as const : 'unknown' as const;
  const usage = observedUsage ? { inputTokens: observedUsage.input + observedUsage.cacheRead + observedUsage.cacheWrite,
    outputTokens: observedUsage.output, costUsd: costStatus === 'unknown' ? undefined : observedUsage.cost.total } : undefined;
  try {
  if (result.stopReason !== 'stop') throw new Error(result.errorMessage ?? `Image generation ${result.stopReason}`);
  const images = result.output.filter(item => item.type === 'image');
  if (images.length !== 1) throw new Error(`The image provider returned ${images.length} images; this Artifact operation requires exactly one.`);
  const image = images[0]!;
  const format = image.mimeType === 'image/png' ? 'png' : image.mimeType === 'image/jpeg' ? 'jpeg' : image.mimeType === 'image/webp' ? 'webp' : undefined;
  if (!format) throw new Error(`Unsupported generated image type: ${image.mimeType}`);
  const bytes = decodeBase64Image(image.data); assertImageSignature(bytes, format);
  let output = bytes;
  let outputFormat: GeneratedImageFormat = format;
  if (selection) {
    output = await selection.apply(bytes);
    outputFormat = 'png';
    if (output.length > MAX_GENERATED_IMAGE_BYTES) throw new Error('Edited image exceeds 50 MB.');
  } else if (request.outputFormat && request.outputFormat !== format) {
    const { convertGeneratedImage } = await import('./image-utils');
    output = await convertGeneratedImage(bytes, request.outputFormat); outputFormat = request.outputFormat;
    assertImageSignature(output, outputFormat);
  }
  return { bytes: output, format: outputFormat, provider: 'openrouter', model: result.model,
    providerCreatedAt: result.timestamp, usage, costStatus };
  } catch (cause) { throw new ImageGenerationError(cause, usage, costStatus); }
}
