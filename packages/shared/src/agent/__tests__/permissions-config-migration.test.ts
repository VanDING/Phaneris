import { describe, it, expect, afterEach } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CLI_NAME, LEGACY_IDENTITY } from '../../identity.generated.ts';

const originalCwd = process.cwd();
const originalConfigDir = process.env.PHANERIS_CONFIG_DIR;

afterEach(() => {
  process.chdir(originalCwd);
  if (originalConfigDir === undefined) delete process.env.PHANERIS_CONFIG_DIR;
  else process.env.PHANERIS_CONFIG_DIR = originalConfigDir;
});

describe('ensureDefaultPermissions migration', () => {
  it('renames only stock CLI rules at the same version, backs up once and keeps edited entries', async () => {
    const root = mkdtempSync(join(tmpdir(), 'permissions-rename-'));
    const dir = join(root, 'permissions');
    const file = join(dir, 'default.json');
    try {
      mkdirSync(dir);
      process.env.PHANERIS_CONFIG_DIR = root;
      process.chdir(join(import.meta.dir, '../../../../../apps/electron'));
      const shipped = readFileSync('resources/permissions/default.json', 'utf8');
      const legacyCommand = LEGACY_IDENTITY.dataDirName.slice(1);
      const legacy = JSON.parse(shipped.replaceAll(CLI_NAME, legacyCommand));
      const current = JSON.parse(shipped);
      const old = legacy.allowedBashPatterns.filter((r: { pattern: string }) => r.pattern.startsWith('^' + legacyCommand));
      expect(old.length).toBe(10);
      const edited = { ...old[0], comment: 'Locally customized' };
      const extra = [edited, old[1].pattern, { pattern: '^local-tool$', comment: 'My rule' }];
      const alreadyCurrent = current.allowedBashPatterns.find((r: { pattern: string }) => r.pattern.startsWith('^' + CLI_NAME));
      legacy.allowedBashPatterns.push(...extra, alreadyCurrent);
      const original = JSON.stringify(legacy);
      writeFileSync(file, original);
      const first = await import(`../permissions-config.ts?rename=${Date.now()}`);
      first.ensureDefaultPermissions();
      const result = JSON.parse(readFileSync(file, 'utf8'));
      const expected = current.allowedBashPatterns.filter((r: unknown) => r !== alreadyCurrent);
      expect(result).toEqual({ ...current, allowedBashPatterns: [...expected, ...extra, alreadyCurrent] });
      const again = await import(`../permissions-config.ts?again=${Date.now()}`);
      again.ensureDefaultPermissions();
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(result);
      const backups = readdirSync(dir).filter(f => f.endsWith('.bak'));
      expect(backups).toHaveLength(1);
      expect(readFileSync(join(dir, backups[0]!), 'utf8')).toBe(original);
    } finally {
      process.chdir(originalCwd);
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('merges new bundled defaults into existing installed file and preserves customizations', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'permissions-bundle-'));
    const tempConfig = mkdtempSync(join(tmpdir(), 'permissions-config-'));

    const bundledDir = join(tempRoot, 'resources', 'permissions');
    mkdirSync(bundledDir, { recursive: true });
    writeFileSync(
      join(bundledDir, 'default.json'),
      JSON.stringify({
        version: '2026-03-01',
        allowedBashPatterns: [
          { pattern: '^rg\\b', comment: 'Ripgrep search' },
          { pattern: '^bun\\s+run\\s+typecheck\\b$', comment: 'Typecheck' },
        ],
        allowedMcpPatterns: ['search'],
        allowedApiEndpoints: [],
        allowedWritePaths: [],
        blockedCommandHints: [
          { command: 'printf', reason: 'printf blocked by default' },
        ],
      }, null, 2)
    );

    const installedDir = join(tempConfig, 'permissions');
    mkdirSync(installedDir, { recursive: true });
    writeFileSync(
      join(installedDir, 'default.json'),
      JSON.stringify({
        version: '2026-02-01',
        allowedBashPatterns: [
          { pattern: '^rg\\b', comment: 'User existing pattern' },
          { pattern: '^custom-review\\b', comment: 'User customization' },
        ],
        allowedMcpPatterns: ['list'],
        allowedApiEndpoints: [],
        allowedWritePaths: [],
        blockedCommandHints: [
          { command: 'sed', reason: 'sed print-only policy', whenNotMatching: '^sed\\s+-n\\b' },
        ],
      }, null, 2)
    );

    process.env.PHANERIS_CONFIG_DIR = tempConfig;
    process.chdir(tempRoot);

    const mod = await import(`../permissions-config.ts?case=${Date.now()}`);
    mod.ensureDefaultPermissions();

    const merged = JSON.parse(readFileSync(join(installedDir, 'default.json'), 'utf-8'));

    expect(merged.version).toBe('2026-03-01');

    const bashPatterns = merged.allowedBashPatterns.map((p: string | { pattern: string }) =>
      typeof p === 'string' ? p : p.pattern
    );

    expect(bashPatterns).toContain('^custom-review\\b');
    expect(bashPatterns).toContain('^bun\\s+run\\s+typecheck\\b$');
    expect(bashPatterns.filter((p: string) => p === '^rg\\b').length).toBe(1);

    const mcpPatterns = merged.allowedMcpPatterns as string[];
    expect(mcpPatterns).toContain('list');
    expect(mcpPatterns).toContain('search');

    const blockedCommandHints = merged.blockedCommandHints as Array<{ command: string; reason: string }>;
    expect(blockedCommandHints.some(h => h.command === 'printf')).toBe(true);
    expect(blockedCommandHints.some(h => h.command === 'sed')).toBe(true);

    // Windows cannot delete the process's own cwd; leave tempRoot before cleanup.
    process.chdir(originalCwd);
    rmSync(tempRoot, { recursive: true, force: true });
    rmSync(tempConfig, { recursive: true, force: true });
  });
});
