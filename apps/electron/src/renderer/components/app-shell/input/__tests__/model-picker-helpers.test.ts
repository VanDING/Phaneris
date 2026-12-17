/**
 * Pure-helper coverage for the model-picker. The helpers are tiny but they
 * back both the desktop dropdown and the compact (drawer) selector — pinning
 * the behavior here so future refactors of the picker can't quietly diverge
 * the two surfaces.
 */

import { describe, test, expect } from 'bun:test'
import type { ModelDefinition } from '@phaneris/shared/config/models'
import {
  formatTokenCount,
  getContextMeter,
  getModelPickerDetails,
  stripPiPrefixForDisplay,
} from '../model-picker-helpers'

describe('model and thinking summary', () => {
  const model: ModelDefinition = {
    id: 'pi/test', name: 'Test Model', shortName: 'Test', provider: 'pi', description: '',
    contextWindow: 128_000, supportedThinkingLevels: ['off', 'low', 'high'],
  }

  test('uses the displayed model for its window and the selected thinking option', () => {
    const details = getModelPickerDetails([model], model.id, 'low', false)
    expect(details.name).toBe('Test Model')
    expect(details.contextWindow).toBe(128_000)
    expect(details.selected?.nameKey).toBe('thinking.low')
    expect(details.levels).toContain(details.selected!)
  })

  test('matches Pi when switching to a model with gaps or a lower ceiling', () => {
    expect(getModelPickerDetails([model], model.id, 'medium', false).selected?.id).toBe('high')
    expect(getModelPickerDetails([model], model.id, 'max', false).selected?.id).toBe('high')
  })

  test('does not show a configured effort on non-reasoning or bare custom models', () => {
    const disabled = getModelPickerDetails([{ ...model, supportsThinking: false }], model.id, 'high', false)
    expect(disabled.selected?.id).toBe('off')
    expect(disabled.thinkingDisabled).toBe(true)
    const manual = getModelPickerDetails(['pi/custom'], 'pi/custom', 'max', true)
    expect(manual.name).toBe('custom')
    expect(manual.selected?.id).toBe('off')
  })
})

describe('context ring', () => {
  test('prefers the measured window and falls back to model capacity only when needed', () => {
    expect(getContextMeter({ inputTokens: 48_000, contextWindow: 128_000 }, 256_000).percent).toBe(37.5)
    expect(getContextMeter({ inputTokens: 48_000 }, 256_000).percent).toBe(18.75)
    expect(getContextMeter(undefined, 128_000).capacity).toBe(128_000)
  })

  test('distinguishes zero from missing, invalid or stale usage', () => {
    expect(getContextMeter({ inputTokens: 0, contextWindow: 1000 }).percent).toBe(0)
    expect(getContextMeter(undefined, 1000).percent).toBeUndefined()
    expect(getContextMeter({ inputTokens: 500, contextWindow: 0 }).percent).toBeUndefined()
    expect(getContextMeter({ inputTokens: -1 }, 1000).percent).toBeUndefined()
    expect(getContextMeter({ inputTokens: 900, isUsageUnknown: true }, 1000)).toMatchObject({
      tokens: undefined, percent: undefined, isUsageUnknown: true,
    })
  })
})

// -----------------------------------------------------------------------------
// stripPiPrefixForDisplay
// -----------------------------------------------------------------------------

describe('stripPiPrefixForDisplay', () => {
  test('strips the "pi/" prefix when present', () => {
    expect(stripPiPrefixForDisplay('pi/claude-opus-4-7')).toBe('claude-opus-4-7')
  })

  test('returns input unchanged when prefix is absent', () => {
    expect(stripPiPrefixForDisplay('claude-opus-4-7')).toBe('claude-opus-4-7')
  })

  test('does NOT strip "pi:" (legacy other-form prefix)', () => {
    // The prefix is "pi/" — the alternative "pi:" form is intentionally not
    // collapsed because some IDs use a colon for unrelated purposes.
    expect(stripPiPrefixForDisplay('pi:claude-opus-4-7')).toBe('pi:claude-opus-4-7')
  })

  test('only strips at the start, not mid-string', () => {
    expect(stripPiPrefixForDisplay('foo-pi/bar')).toBe('foo-pi/bar')
  })

  test('handles empty string', () => {
    expect(stripPiPrefixForDisplay('')).toBe('')
  })
})

// -----------------------------------------------------------------------------
// formatTokenCount
// -----------------------------------------------------------------------------

describe('formatTokenCount', () => {
  test('renders zero as "0"', () => {
    expect(formatTokenCount(0)).toBe('0')
  })

  test('renders < 1k literally', () => {
    expect(formatTokenCount(42)).toBe('42')
    expect(formatTokenCount(999)).toBe('999')
  })

  test('renders 1k..<10k with one decimal', () => {
    expect(formatTokenCount(1000)).toBe('1.0k')
    expect(formatTokenCount(1500)).toBe('1.5k')
    expect(formatTokenCount(9999)).toBe('10.0k')
  })

  test('renders ≥ 10k as whole-k', () => {
    expect(formatTokenCount(10_000)).toBe('10k')
    expect(formatTokenCount(200_000)).toBe('200k')
    expect(formatTokenCount(999_999)).toBe('1000k')
  })

  test('renders ≥ 1M with one decimal', () => {
    expect(formatTokenCount(1_000_000)).toBe('1.0M')
    expect(formatTokenCount(1_500_000)).toBe('1.5M')
    expect(formatTokenCount(12_345_678)).toBe('12.3M')
  })
})
