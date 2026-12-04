import { describe, expect, it } from 'bun:test';
import { piDriver } from './pi.ts';

describe('piDriver.buildRuntime custom endpoint models', () => {
  it('preserves explicit per-model supportsImages values', () => {
    const runtime = piDriver.buildRuntime({
      context: {
        provider: 'pi',
        authType: 'api_key',
        resolvedModel: 'vision-model',
        capabilities: { needsHttpPoolServer: false },
        connection: {
          slug: 'custom-endpoint',
          name: 'Custom Endpoint',
          providerType: 'pi',
          authType: 'api_key',
          baseUrl: 'http://127.0.0.1:11111/v1',
          customEndpoint: { api: 'anthropic-messages', supportsImages: true },
          models: [
            { id: 'vision-model', contextWindow: 262_144, maxTokens: 32_768, supportsImages: true },
            { id: 'text-only-model', supportsImages: false },
            { id: 'thinking-model', supportsThinking: true, thinkingLevelMap: { max: 'max' } },
            { id: 'plain-model' },
          ],
          createdAt: Date.now(),
        } as any,
      },
      coreConfig: {} as any,
      hostRuntime: {} as any,
      resolvedPaths: {
        piServerPath: '/tmp/pi-agent-server.js',
        interceptorBundlePath: '/tmp/interceptor.cjs',
        nodeRuntimePath: '/usr/bin/node',
      },
    });

    expect(runtime.customModels).toEqual([
      { id: 'vision-model', contextWindow: 262_144, maxTokens: 32_768, supportsImages: true },
      { id: 'text-only-model', supportsImages: false },
      { id: 'thinking-model', supportsThinking: true, thinkingLevelMap: { max: 'max' } },
      'plain-model',
    ]);
  });
});

describe('Copilot account model discovery', () => {
  it('applies picker policy and legacy exclusions and keeps newly available models', async () => {
    const oldFetch = globalThis.fetch;
    const catalog = [
      { id: 'fixture-new', name: 'Live model', model_picker_enabled: true },
      { id: 'fixture-disabled', model_picker_enabled: true, policy: { state: 'disabled' } },
      { id: 'fixture-internal', model_picker_enabled: false, policy: { state: 'enabled' } },
      { id: 'gpt-4.5', model_picker_enabled: true },
    ];
    globalThis.fetch = Object.assign(async (url: Parameters<typeof fetch>[0]) => {
      if (String(url).endsWith('/token')) return Response.json({ token: 'fixture;proxy-ep=proxy.individual.githubcopilot.com;', expires_at: Date.now() / 1000 + 3600 });
      expect(String(url)).toBe('https://api.individual.githubcopilot.com/models');
      return Response.json({ data: catalog });
    }, oldFetch);
    try {
      const result = await piDriver.fetchModels!({ connection: { piAuthProvider: 'github-copilot' },
        credentials: { oauthRefreshToken: 'fixture' }, timeoutMs: 5000 } as Parameters<NonNullable<typeof piDriver.fetchModels>>[0]);
      expect(result.models.map(model => typeof model === 'string' ? model : model.id)).toEqual(['fixture-new']);
      for (const model of catalog) model.model_picker_enabled = false;
      const fallback = await piDriver.fetchModels!({ connection: { piAuthProvider: 'github-copilot' },
        credentials: { oauthRefreshToken: 'fixture' }, timeoutMs: 5000 } as Parameters<NonNullable<typeof piDriver.fetchModels>>[0]);
      expect(fallback.models.map(model => typeof model === 'string' ? model : model.id)).toEqual(['fixture-internal']);
    } finally { globalThis.fetch = oldFetch; }
  });
});
