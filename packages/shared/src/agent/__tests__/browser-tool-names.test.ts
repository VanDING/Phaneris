import { describe, it, expect } from 'bun:test';
import {
  normalizeCanonicalBrowserToolName,
  isCanonicalBrowserToolName,
} from '../browser-tool-names.ts';

describe('browser tool name normalization', () => {
  it('normalizes canonical names', () => {
    expect(normalizeCanonicalBrowserToolName('browser_tool')).toBe('browser_tool');
    expect(normalizeCanonicalBrowserToolName('mcp__session__browser_tool')).toBe('browser_tool');
    expect(normalizeCanonicalBrowserToolName('mcp__workspace__browser_tool')).toBe('browser_tool');
    expect(normalizeCanonicalBrowserToolName('session__browser_tool')).toBe('browser_tool');
  });

  it('canonical helper rejects legacy aliases', () => {
    expect(normalizeCanonicalBrowserToolName('browser_open')).toBeNull();
    expect(normalizeCanonicalBrowserToolName('mcp__session__browser_snapshot')).toBeNull();
    expect(isCanonicalBrowserToolName('browser_tool')).toBe(true);
    expect(isCanonicalBrowserToolName('browser_open')).toBe(false);
  });

  it('returns null for non-browser tools', () => {
    expect(normalizeCanonicalBrowserToolName('Read')).toBeNull();
    expect(normalizeCanonicalBrowserToolName('mcp__session__source_test')).toBeNull();
  });
});
