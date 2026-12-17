import { describe, expect, it } from 'bun:test'
import {
  buildCustomEndpointModelDef,
  normalizeCustomEndpointModelEntry,
  stripPiPrefix,
} from './custom-endpoint-models.ts'

it('translates upstream effort values only for Command Code chat completions', () => {
  const overrides = { supportsThinking: true, thinkingLevelMap: { off: 'none', minimal: 'minimal', high: 'high' } }
  const build = (baseUrl: string) => buildCustomEndpointModelDef('vendor/model', { baseUrl }, overrides, 'openai-completions')
  expect(build('https://api.commandcode.ai/v1').thinkingLevelMap).toEqual({ off: 'off', minimal: 'low', high: 'high' })
  expect(build('https://example.org/v1').thinkingLevelMap).toEqual({ off: 'none', minimal: 'minimal', high: 'high' })
})

it('preserves disabled effort levels and only remaps unsupported wire values', () => {
  const model = buildCustomEndpointModelDef('deepseek/flash', { baseUrl: 'https://api.commandcode.ai/provider/v1' },
    { supportsThinking: true, thinkingLevelMap: { off: 'none', minimal: null, low: null, high: 'high' } }, 'openai-completions')
  expect(model.thinkingLevelMap).toEqual({ off: 'off', minimal: null, low: null, high: 'high' })
})

describe('normalizeCustomEndpointModelEntry', () => {
  it('strips pi/ prefixes from string model IDs', () => {
    expect(stripPiPrefix('pi/my-model')).toBe('my-model')
    expect(normalizeCustomEndpointModelEntry('pi/my-model')).toEqual({ id: 'my-model' })
  })

  it('preserves per-model image support when enabled', () => {
    expect(normalizeCustomEndpointModelEntry({
      id: 'pi/vision-model',
      supportsImages: true,
    })).toEqual({
      id: 'vision-model',
      supportsImages: true,
    })
  })

  it('preserves explicit per-model image support when disabled', () => {
    expect(normalizeCustomEndpointModelEntry({
      id: 'pi/text-only-model',
      supportsImages: false,
    })).toEqual({
      id: 'text-only-model',
      supportsImages: false,
    })
  })

  it('preserves context window, output limit and image support together', () => {
    expect(normalizeCustomEndpointModelEntry({
      id: 'pi/vision-model',
      contextWindow: 262_144,
      maxTokens: 32_768,
      supportsImages: true,
    })).toEqual({
      id: 'vision-model',
      contextWindow: 262_144,
      maxTokens: 32_768,
      supportsImages: true,
    })
  })

  it('preserves reasoning capability metadata', () => {
    expect(normalizeCustomEndpointModelEntry({
      id: 'reasoner',
      supportsThinking: true,
      thinkingLevelMap: { xhigh: 'xhigh', max: null },
    })).toEqual({
      id: 'reasoner',
      supportsThinking: true,
      thinkingLevelMap: { xhigh: 'xhigh', max: null },
    })
  })
})

describe('buildCustomEndpointModelDef', () => {
  it('defaults custom endpoint models to text-only input', () => {
    const model = buildCustomEndpointModelDef('my-model')
    expect(model.input).toEqual(['text'])
    expect(model.maxTokens).toBe(16_384)
  })

  it('uses an explicit per-model output limit', () => {
    const model = buildCustomEndpointModelDef('long-output-model', undefined, { maxTokens: 32_768 })
    expect(model.maxTokens).toBe(32_768)
  })

  it('enables image input when the connection explicitly opts in', () => {
    const model = buildCustomEndpointModelDef('vision-model', { supportsImages: true })
    expect(model.input).toEqual(['text', 'image'])
  })

  it('lets per-model overrides disable image input even when the connection default is enabled', () => {
    const model = buildCustomEndpointModelDef('text-only-model', { supportsImages: true }, { supportsImages: false })
    expect(model.input).toEqual(['text'])
  })

  it('lets per-model overrides enable image input and custom context window', () => {
    const model = buildCustomEndpointModelDef('vision-model', undefined, { supportsImages: true, contextWindow: 262_144 })
    expect(model.input).toEqual(['text', 'image'])
    expect(model.contextWindow).toBe(262_144)
  })

  it('registers custom reasoning support and its Pi level map', () => {
    const model = buildCustomEndpointModelDef('reasoner', undefined, {
      supportsThinking: true,
      thinkingLevelMap: { minimal: null, xhigh: 'xhigh' },
    })
    expect(model.reasoning).toBe(true)
    expect(model.thinkingLevelMap).toEqual({ minimal: null, xhigh: 'xhigh' })
  })

  // Regression: craft-agents-oss#1022 — strict OpenAI-compatible gateways 400 on the
  // `store` param. supportsStore:false makes the pi-ai driver omit it entirely.
  it('disables the store param for openai-completions endpoints', () => {
    const model = buildCustomEndpointModelDef('gpt-model', undefined, undefined, 'openai-completions')
    expect((model as { compat?: { supportsStore?: boolean } }).compat).toEqual({ supportsStore: false })
  })

  it('does not set store compat for anthropic-messages endpoints', () => {
    const model = buildCustomEndpointModelDef('claude-model', undefined, undefined, 'anthropic-messages')
    expect((model as { compat?: unknown }).compat).toBeUndefined()
  })

  it('does not set store compat when the api is unspecified', () => {
    const model = buildCustomEndpointModelDef('some-model')
    expect((model as { compat?: unknown }).compat).toBeUndefined()
  })
})
