/**
 * Contract tests for the single-root rule (OSS #1062).
 *
 * `CONFIG_DIR` is the one place that decides where application state lives;
 * every other module joins onto it instead of joining `homedir()` with a
 * directory literal. These tests pin the resolver's contract against an
 * injected environment — they never mutate `process.env` — so a second,
 * hardcoded root cannot reappear unnoticed.
 */
import { describe, expect, it } from 'bun:test';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { DATA_DIR_NAME, LEGACY_IDENTITY } from '../../identity.generated.ts';
import { CONFIG_DIR, CONFIG_DIR_ENV_VAR, resolveConfigDir } from '../paths.ts';

/** A home that is never the real one, so no test can touch live state. */
const HOME = join('/Users', 'me');

describe('resolveConfigDir', () => {
  it('defaults to <home>/.phaneris when the override is absent, empty or blank', () => {
    const fallback = join(HOME, DATA_DIR_NAME);
    expect(resolveConfigDir({}, HOME)).toBe(fallback);
    expect(resolveConfigDir({ [CONFIG_DIR_ENV_VAR]: '' }, HOME)).toBe(fallback);
    expect(resolveConfigDir({ [CONFIG_DIR_ENV_VAR]: '   ' }, HOME)).toBe(fallback);
  });

  it('honors the override and trims it', () => {
    expect(resolveConfigDir({ [CONFIG_DIR_ENV_VAR]: '/tmp/phaneris-dev' }, HOME)).toBe('/tmp/phaneris-dev');
    expect(resolveConfigDir({ [CONFIG_DIR_ENV_VAR]: ' /tmp/phaneris-dev ' }, HOME)).toBe('/tmp/phaneris-dev');
  });

  it('is pure — resolution itself emits no legacy-root warning', () => {
    const warnings: unknown[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args);
    };
    try {
      expect(resolveConfigDir({ [CONFIG_DIR_ENV_VAR]: LEGACY_IDENTITY.dataDirName }, HOME)).toBe(
        LEGACY_IDENTITY.dataDirName,
      );
      expect(resolveConfigDir({ [CONFIG_DIR_ENV_VAR]: join(HOME, LEGACY_IDENTITY.dataDirName) }, HOME)).toBe(
        join(HOME, LEGACY_IDENTITY.dataDirName),
      );
    } finally {
      console.warn = originalWarn;
    }
    expect(warnings).toEqual([]);
  });

  it('CONFIG_DIR is the resolver evaluated against the real environment', () => {
    expect(CONFIG_DIR).toBe(resolveConfigDir(process.env, homedir()));
  });
});
