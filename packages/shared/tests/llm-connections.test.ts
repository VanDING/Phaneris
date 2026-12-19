/**
 * Tests for LLM connection utilities (llm-connections.ts).
 *
 * Focuses on getMiniModel() / findSmallModel() — the provider-aware small
 * model resolution used for title generation, summarization, and call_llm.
 */
import { describe, it, expect } from 'bun:test';
import { getMiniModel, getSummarizationModel, isDeniedMiniModelId, validateCallLlmSettings } from '../src/config/llm-connections.ts';
import type { LlmProviderType } from '../src/config/llm-connections.ts';

// ============================================================
// Helpers
// ============================================================

function makeConnection(providerType: LlmProviderType, models: string[], piAuthProvider?: string) {
  return { providerType, models, piAuthProvider };
}

// ============================================================
// getMiniModel / findSmallModel
// ============================================================

describe('global call_llm selection', () => {
  const connection = { ...makeConnection('pi', ['pi/flash']), name: 'Provider', createdAt: 0,
    authType: 'api_key' as const, slug: 'auxiliary', utilityModel: 'pi/flash' };
  it('resolves native Pi IDs on the chosen connection only', () => {
    const target = { connectionSlug: connection.slug, model: 'pi/flash' };
    for (const id of ['deepseek-v4-flash', 'claude-opus-4-5-20251101']) {
      const custom = { ...connection, providerType: 'pi_compat' as const, models: [id] }
      expect(validateCallLlmSettings({ ...target, model: id }, [custom])?.model).toBe(id)
      expect(() => validateCallLlmSettings({ ...target, model: 'pi/' + id }, [custom])).toThrow('unavailable')
    }
    expect(validateCallLlmSettings({ ...target, model: 'flash' }, [connection])).toEqual(target);
    expect(validateCallLlmSettings(null, [connection])).toBeNull();
    expect(() => validateCallLlmSettings(target, [])).toThrow('unavailable');
    expect(() => validateCallLlmSettings(target, [{ ...connection, models: ['pi/another'] }])).toThrow('unavailable');
  });
});

describe('getMiniModel()', () => {
  it('honors an explicit utility model from the provider catalog', () => {
    const conn = {
      ...makeConnection('pi', ['pi/large', 'pi/small']),
      utilityModel: 'pi/small',
    };
    expect(getMiniModel(conn)).toBe('pi/small');
    expect(getSummarizationModel(conn)).toBe('pi/small');
  });

  // --- Anthropic providers ---

  it('finds haiku for anthropic provider', () => {
    const conn = makeConnection('pi', [
      'claude-opus-4-7',
      'claude-sonnet-4-6',
      'claude-haiku-4-5-20251001',
    ]);
    expect(getMiniModel(conn)).toBe('claude-haiku-4-5-20251001');
  });

  // --- Pi providers ---

  it('finds mini for pi provider', () => {
    const conn = makeConnection('pi', [
      'pi/gpt-5.2-codex',
      'pi/gpt-5.1-codex-mini',
    ]);
    expect(getMiniModel(conn)).toBe('pi/gpt-5.1-codex-mini');
  });

  it('skips denied codex-mini-latest alias for pi provider', () => {
    const conn = makeConnection('pi', [
      'pi/codex-mini-latest',
      'pi/gpt-5.1-codex-mini',
      'pi/gpt-5.2-codex',
    ]);
    expect(getMiniModel(conn)).toBe('pi/gpt-5.1-codex-mini');
  });

  it('skips denied pi/codex-mini-latest alias for pi provider', () => {
    const conn = makeConnection('pi', [
      'pi/codex-mini-latest',
      'pi/gpt-5.1-codex-mini',
      'pi/gpt-5.3-codex',
    ]);
    expect(getMiniModel(conn)).toBe('pi/gpt-5.1-codex-mini');
  });

  it('finds mini for pi_compat provider', () => {
    const conn = makeConnection('pi_compat', [
      'openai/gpt-5.2-codex',
      'openai/gpt-5.1-codex-mini',
    ]);
    expect(getMiniModel(conn)).toBe('openai/gpt-5.1-codex-mini');
  });

  // --- Pi fallback behavior ---

  it('finds mini for Pi list with mixed models', () => {
    const conn = makeConnection('pi', [
      'pi/claude-sonnet-4.6',
      'pi/gpt-5',
      'pi/gpt-5-mini',
      'pi/o3',
    ]);
    expect(getMiniModel(conn)).toBe('pi/gpt-5-mini');
  });

  it('finds mini even when model name has "mini" in different position', () => {
    const conn = makeConnection('pi', [
      'pi/gpt-5',
      'pi/o4-mini',
      'pi/claude-sonnet-4.6',
    ]);
    expect(getMiniModel(conn)).toBe('pi/o4-mini');
  });

  it('does not match minimax brand names for the "mini" keyword', () => {
    // Regression: minimax-m3 contains "mini" as a brand prefix, not as a
    // model-tier marker. The old substring match picked it as the mini model,
    // and its reasoning-style output (with <think> blocks) failed title
    // validation, so titles never generated for these connections.
    const conn = makeConnection('pi_compat', [
      'gpt-5.6-luna',
      'grok-4.5',
      'glm-5.2',
      'minimax-m3',
      'kimi-k3',
      'deepseek-v4-flash',
      'deepseek-v4-pro',
    ]);
    expect(getMiniModel(conn)).toBe('deepseek-v4-flash');
  });

  it('falls back to last model when Pi list has no mini/flash model', () => {
    const conn = makeConnection('pi', [
      'pi/gpt-5',
      'pi/claude-sonnet-4.6',
      'pi/o3',
    ]);
    expect(getMiniModel(conn)).toBe('pi/o3');
  });

  // --- Edge cases ---

  it('returns undefined for empty model list', () => {
    const conn = makeConnection('pi', []);
    expect(getMiniModel(conn)).toBeUndefined();
  });

  it('returns undefined for undefined models', () => {
    const conn = { providerType: 'pi' as LlmProviderType, models: undefined };
    expect(getMiniModel(conn)).toBeUndefined();
  });

  it('falls back to last model when no keyword match', () => {
    const conn = makeConnection('pi', [
      'claude-opus-4-7',
      'claude-sonnet-4-6',
    ]);
    // No haiku in list — falls back to last model
    expect(getMiniModel(conn)).toBe('claude-sonnet-4-6');
  });

  it('fallback ignores denied alias and returns last allowed model', () => {
    const conn = makeConnection('pi', [
      'pi/codex-mini-latest',
      'pi/gpt-5',
      'pi/claude-sonnet-4.6',
    ]);
    expect(getMiniModel(conn)).toBe('pi/claude-sonnet-4.6');
  });

  it('handles single-model list', () => {
    const conn = makeConnection('pi', ['pi/gpt-5']);
    expect(getMiniModel(conn)).toBe('pi/gpt-5');
  });
});

// ============================================================
// getSummarizationModel (same logic, but separate function)
// ============================================================

describe('getSummarizationModel()', () => {
  it('returns same result as getMiniModel (shared implementation)', () => {
    const conn = makeConnection('pi', [
      'pi/gpt-5',
      'pi/gpt-5-mini',
      'pi/claude-sonnet-4.6',
    ]);
    expect(getSummarizationModel(conn)).toBe(getMiniModel(conn));
  });
});

// ============================================================
// Auth-flavor awareness — see isDeniedMiniModelId
// ============================================================

describe('getMiniModel() — auth-flavor awareness', () => {
  it('skips *codex-mini* variants under openai-codex auth', () => {
    // Reproduces the bug surfaced as:
    //   "The 'gpt-5.1-codex-mini' model is not supported when using Codex
    //    with a ChatGPT account."
    // The keyword search would otherwise pick gpt-5.1-codex-mini first.
    const conn = makeConnection(
      'pi',
      ['pi/gpt-5.2-codex', 'pi/gpt-5.1-codex-mini', 'pi/gpt-5-mini'],
      'openai-codex',
    );
    expect(getMiniModel(conn)).toBe('pi/gpt-5-mini');
  });

  it('still returns *codex-mini* variants under regular openai (API-key) auth', () => {
    const conn = makeConnection(
      'pi',
      ['pi/gpt-5.2-codex', 'pi/gpt-5.1-codex-mini'],
      'openai',
    );
    expect(getMiniModel(conn)).toBe('pi/gpt-5.1-codex-mini');
  });

  it('falls back to last allowed model when every mini candidate is denied', () => {
    const conn = makeConnection(
      'pi',
      ['pi/gpt-5', 'pi/gpt-5.1-codex-mini', 'pi/gpt-5.2-codex'],
      'openai-codex',
    );
    // No remaining mini/flash candidate after filtering → falls back to last
    // allowed model (gpt-5.2-codex).
    expect(getMiniModel(conn)).toBe('pi/gpt-5.2-codex');
  });
});

// ============================================================
// isDeniedMiniModelId — re-exported from this module so getMiniModel and
// the pi-agent-server queryLlm guard share one source of truth.
// ============================================================

describe('isDeniedMiniModelId()', () => {
  it('always denies codex-mini-latest', () => {
    expect(isDeniedMiniModelId('codex-mini-latest')).toBe(true);
    expect(isDeniedMiniModelId('pi/codex-mini-latest')).toBe(true);
    expect(isDeniedMiniModelId('codex-mini-latest', 'openai')).toBe(true);
  });

  it('denies *codex-mini* variants only under openai-codex auth', () => {
    expect(isDeniedMiniModelId('gpt-5.1-codex-mini', 'openai-codex')).toBe(true);
    expect(isDeniedMiniModelId('pi/gpt-5.1-codex-mini', 'openai-codex')).toBe(true);
    expect(isDeniedMiniModelId('gpt-5.1-codex-mini', 'openai')).toBe(false);
    expect(isDeniedMiniModelId('gpt-5.1-codex-mini')).toBe(false);
  });

  it('does not deny non-codex-mini models', () => {
    expect(isDeniedMiniModelId('gpt-5-mini', 'openai-codex')).toBe(false);
    expect(isDeniedMiniModelId('claude-haiku-4-5', 'openai-codex')).toBe(false);
    expect(isDeniedMiniModelId('gpt-5.1-codex', 'openai-codex')).toBe(false);
  });
});
