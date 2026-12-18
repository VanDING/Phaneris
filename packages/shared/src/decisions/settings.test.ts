import { describe, it, expect } from 'bun:test';
import {
  DEFAULT_DECIDE_MODEL_SETTINGS,
  mergeDecideModelSettings,
  normalizeDecideModelSettings,
  resolveDecisionEndpoint,
} from './settings.ts';
import { buildSystemOneEndpoint, decisionProviderForConnection, DECISION_PROVIDER_PRESETS } from './providers.ts';
import { DecisionError } from './types.ts';
import { PRODUCT_FULL_NAME } from '../identity.generated.ts';
import { accountToCredentialId, credentialIdToAccount, type CredentialId } from '../credentials/types.ts';

describe('decide model settings', () => {
  it('stays off by default and honors either legacy opt-out', () => {
    expect(normalizeDecideModelSettings()).toEqual(DEFAULT_DECIDE_MODEL_SETTINGS);
    const disabled = { enabled: true, features: { decideTool: false, suggestions: true } };
    expect(normalizeDecideModelSettings(disabled).enabled).toBe(false);
    expect(mergeDecideModelSettings(disabled, { model: 'my-model' })).toEqual({
      enabled: false, provider: 'typesafe', model: 'my-model',
    });
    const off = { enabled: false, features: { decideTool: true } };
    expect(normalizeDecideModelSettings(off).enabled).toBe(false);
  });

  it('keeps old credentials and custom models without retaining automatic behavior', () => {
    const old = { enabled: true, provider: 'custom' as const, model: ' jev-1.14.0 ', baseUrl: 'http://localhost:8000',
      deadlineMs: 300, features: { smartTitles: true } };
    expect(normalizeDecideModelSettings(old)).toEqual({
      enabled: true, provider: 'custom', baseUrl: old.baseUrl, model: 'jev-1.14.0',
    });
    expect(mergeDecideModelSettings(old, { enabled: false })).not.toHaveProperty('features');
  });

  it('drops baseUrl/model overrides when the provider or connection changes, unless the patch sets them', () => {
    const custom = { enabled: true, provider: 'custom' as const, baseUrl: 'http://old-box:8080', model: 'my-local-jev' };
    // switching to a hosted provider must not keep pointing at the old box
    expect(mergeDecideModelSettings(custom, { provider: 'typesafe' })).toEqual({ enabled: true, provider: 'typesafe' });
    // same provider: overrides stay
    expect(mergeDecideModelSettings(custom, { provider: 'custom', enabled: false })).toEqual({ ...custom, enabled: false });
    // patch may set new overrides together with the switch
    expect(mergeDecideModelSettings(custom, { provider: 'openrouter', model: 'typesafe/jev-1.13' })).toEqual({ enabled: true, provider: 'openrouter', model: 'typesafe/jev-1.13' });
    // choosing / clearing a connection also counts as a provider change
    expect(mergeDecideModelSettings(custom, { connectionSlug: 'openrouter-main', provider: 'openrouter' })).toEqual({ enabled: true, provider: 'openrouter', connectionSlug: 'openrouter-main' });
    const viaConnection = { provider: 'openrouter' as const, connectionSlug: 'openrouter-main', model: 'typesafe/jev-1.13' };
    expect(mergeDecideModelSettings(viaConnection, { connectionSlug: null })).toEqual({ enabled: false, provider: 'openrouter' });
    expect(mergeDecideModelSettings(viaConnection, { connectionSlug: 'openrouter-main', enabled: true })).toEqual({ ...viaConnection, enabled: true });
  });

  it('ignores invalid values in the patch', () => {
    const merged = mergeDecideModelSettings(undefined, { enabled: 'true', provider: 'bogus' });
    expect(merged).toEqual(DEFAULT_DECIDE_MODEL_SETTINGS);
  });
});

describe('resolveDecisionEndpoint', () => {
  it('uses the preset base URL and pinned model for each hosted provider', () => {
    const typesafe = resolveDecisionEndpoint(normalizeDecideModelSettings({ provider: 'typesafe' }));
    expect(typesafe.endpoint).toBe('https://api.typesafe.ai/v1/systemone');
    expect(typesafe.model).toBe('jev-1.13.0');

    const openrouter = resolveDecisionEndpoint(normalizeDecideModelSettings({ provider: 'openrouter' }));
    expect(openrouter.endpoint).toBe('https://openrouter.ai/api/v1/systemone');
    expect(openrouter.model).toBe('typesafe/jev-1.13');
    expect(openrouter.extraHeaders['X-Title']).toBe(PRODUCT_FULL_NAME);

    const vercel = resolveDecisionEndpoint(normalizeDecideModelSettings({ provider: 'vercel-ai-gateway' }));
    expect(vercel.endpoint).toBe('https://ai-gateway.vercel.sh/typesafe/v1/systemone');
    expect(vercel.model).toBe('typesafe-ai/jev');
  });

  it('laya is a keyless local preset on loopback with a tighter state cap', () => {
    const laya = resolveDecisionEndpoint(normalizeDecideModelSettings({ provider: 'laya' }));
    expect(laya.endpoint).toBe('http://127.0.0.1:8000/v1/systemone');
    expect(laya.model).toBe('auto');
    expect(laya.preset.requiresKey).toBe(false);
    expect(laya.preset.local).toBe(true);
    expect(laya.preset.healthPath).toBe('/health');
    expect(laya.preset.maxStateBytes).toBeLessThan(50_000);
    expect(laya.preset.installHint).toContain('laya-serve');
    // a different port is an ordinary base URL override
    expect(resolveDecisionEndpoint(normalizeDecideModelSettings({ provider: 'laya', baseUrl: 'http://127.0.0.1:9000' })).endpoint).toBe('http://127.0.0.1:9000/v1/systemone');
  });

  it('lets a connection override the configured provider and honours base URL / model overrides', () => {
    const resolved = resolveDecisionEndpoint(normalizeDecideModelSettings({ provider: 'typesafe', model: 'jev-1.12.0' }), 'openrouter');
    expect(resolved.provider).toBe('openrouter');
    expect(resolved.model).toBe('jev-1.12.0');
    const custom = resolveDecisionEndpoint(normalizeDecideModelSettings({ provider: 'custom', baseUrl: 'http://localhost:8080/v1/systemone/' }));
    expect(custom.endpoint).toBe('http://localhost:8080/v1/systemone');
  });

  it('fails closed for custom without a base URL or with an invalid one', () => {
    expect(() => resolveDecisionEndpoint(normalizeDecideModelSettings({ provider: 'custom' }))).toThrow(DecisionError);
    try {
      resolveDecisionEndpoint(normalizeDecideModelSettings({ provider: 'custom', baseUrl: 'not a url' }));
    } catch (error) {
      expect((error as DecisionError).kind).toBe('unconfigured');
    }
  });
});

describe('providers', () => {
  it('never pins a floating model alias on hosted providers', () => {
    for (const preset of Object.values(DECISION_PROVIDER_PRESETS)) {
      expect(preset.defaultModel).not.toContain('latest');
      // local servers choose their own checkpoint (`auto` routes by language on laya-serve)
      if (!preset.local) expect(preset.defaultModel).not.toBe('auto');
    }
  });

  it('maps LLM connections to the decision provider that can reuse their key', () => {
    expect(decisionProviderForConnection('openrouter')).toBe('openrouter');
    expect(decisionProviderForConnection('vercel-ai-gateway')).toBe('vercel-ai-gateway');
    expect(decisionProviderForConnection('openai')).toBe('openai');
    expect(decisionProviderForConnection('openai-codex')).toBeNull();
    expect(decisionProviderForConnection(undefined)).toBeNull();
  });

  it('builds endpoints tolerant of trailing slashes and pre-suffixed URLs', () => {
    expect(buildSystemOneEndpoint('https://api.typesafe.ai/')).toBe('https://api.typesafe.ai/v1/systemone');
    expect(buildSystemOneEndpoint('https://x.test/v1/systemone')).toBe('https://x.test/v1/systemone');
    expect(() => buildSystemOneEndpoint('   ')).toThrow();
  });
});

// ---------------------------------------------------------------------------
// `decision_api_key` account format.
//
// These four assertions are upstream's, byte for byte. They only became
// runnable once `credentials/types.ts` gained `'decision_api_key'` in
// `CredentialType` + `VALID_CREDENTIAL_TYPES`, `isDecisionCredential`, and the
// `decision_api_key::{provider}` branch in both `credentialIdToAccount` and
// `accountToCredentialId` (upstream anchors: credentials/types.ts:41, :58,
// :166, :231, :312).
// ---------------------------------------------------------------------------
describe('decision_api_key credential account format', () => {
  const openrouter: CredentialId = { type: 'decision_api_key', name: 'openrouter' };

  it('round-trips decision_api_key::{provider}', () => {
    const account = credentialIdToAccount(openrouter);
    expect(account).toBe('decision_api_key::openrouter');
    expect(accountToCredentialId(account)).toEqual(openrouter);
    expect(accountToCredentialId('decision_api_key::global')).toEqual({ type: 'decision_api_key' });
    expect(accountToCredentialId('decision_api_key::a::b')).toBeNull();
  });
});
