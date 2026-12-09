import { describe, expect, it } from 'bun:test';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DurableRuntimeStore } from '../durable-runtime/store';
import { openSqliteDatabase } from '../runtime/sqlite';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  createWorkspaceBackup,
  restoreWorkspaceBackup,
  verifyWorkspaceBackup,
} from './workspace-backup.ts';

function withTempDir<T>(prefix: string, fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function openDatabaseWithWal(file: string) {
  mkdirSync(dirname(file), { recursive: true });
  const database = openSqliteDatabase(file);
  try {
    database.exec(`PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;
      CREATE TABLE backup_proof (value TEXT NOT NULL);
      PRAGMA wal_checkpoint(TRUNCATE);
      INSERT INTO backup_proof VALUES ('Committed through WAL')`);
    expect(statSync(file + '-wal').size).toBeGreaterThan(0);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

function readProof(file: string) {
  const database = openSqliteDatabase(file, { readonly: true });
  try { return database.prepare('SELECT value FROM backup_proof').all(); }
  finally { database.close(); }
}

describe('workspace backup', () => {
  it('creates a verifiable backup and restores it to a new directory', () => {
    withTempDir('craft-backup-src-', (base) => {
      const workspace = join(base, 'workspace');
      const backup = join(base, 'backup');
      const restored = join(base, 'restored');
      mkdirSync(join(workspace, 'sessions', 's1'), { recursive: true });
      writeFileSync(join(workspace, 'sessions', 's1', 'session.jsonl'), '{"id":"s1"}\n');
      writeFileSync(join(workspace, 'work-items.json'), '{"items":[]}');

      const manifest = createWorkspaceBackup(workspace, backup);
      expect(manifest.fileCount).toBe(2);
      expect(verifyWorkspaceBackup(backup)).toMatchObject({ ok: true });

      const restoredManifest = restoreWorkspaceBackup(backup, restored);
      expect(restoredManifest.fileCount).toBe(2);
      expect(readFileSync(join(restored, 'sessions', 's1', 'session.jsonl'), 'utf8')).toBe('{"id":"s1"}\n');
      expect(readFileSync(join(restored, 'work-items.json'), 'utf8')).toBe('{"items":[]}');
    });
  });

  it('fails verification when a backed-up file is modified', () => {
    withTempDir('craft-backup-corrupt-', (base) => {
      const workspace = join(base, 'workspace');
      const backup = join(base, 'backup');
      mkdirSync(workspace, { recursive: true });
      writeFileSync(join(workspace, 'data.json'), '{"ok":true}');

      createWorkspaceBackup(workspace, backup);
      writeFileSync(join(backup, 'data.json'), '{"ok":false}');

      const result = verifyWorkspaceBackup(backup);
      expect(result.ok).toBe(false);
      expect(result.issues.join('\n')).toMatch(/mismatch/i);
      expect(existsSync(join(backup, 'manifest.json'))).toBe(true);
    });
  });
});


describe('workspace backup recovery boundaries', () => {
  it('backs up a live SQLite store once without WAL and restores over stale files', () => {
    withTempDir('craft-backup-db-', base => {
      const workspace = join(base, 'workspace'), backup = join(base, 'backup'), target = join(base, 'target');
      const store = new DurableRuntimeStore(workspace);
      try {
        const manifest = createWorkspaceBackup(workspace, backup);
        expect(manifest.files.map(f => f.path)).toEqual(['runtime/runtime.db']);
        expect(verifyWorkspaceBackup(backup).ok).toBe(true);
        mkdirSync(join(target, 'runtime'), { recursive: true });
        writeFileSync(join(target, 'runtime/runtime.db-wal'), 'stale');
        writeFileSync(join(target, 'old.txt'), 'preserve in safety copy');
        restoreWorkspaceBackup(backup, target, { force: true });
        expect(existsSync(join(target, 'runtime/runtime.db-wal'))).toBe(false);
        expect(existsSync(join(target, 'old.txt'))).toBe(false);
        const safety = readdirSync(base).find(name => name.startsWith('target.pre-restore-'))!;
        expect(readFileSync(join(base, safety, 'old.txt'), 'utf8')).toBe('preserve in safety copy');
        const restored = new DurableRuntimeStore(target);
        try { expect(restored.checkIntegrity().ok).toBe(true); } finally { restored.close(); }
      } finally { store.close(); }
    });
  });

  it('snapshots committed WAL across workspace stores and preserves ordinary files by bytes', () => {
    withTempDir('craft-backup-owned-sqlite-', base => {
      const workspace = join(base, 'workspace'), backup = join(base, "backup's directory"), target = join(base, 'target');
      const databasePaths = [
        'assistant/context.db', 'assistant/delegations.db', 'assistant/manual-automations.db',
        'assistant/memory/memory.db', 'assistant/tasks.db', 'automation-occurrences.db', 'context.db',
        'memory/memory.db', 'pages/overview/data/store.sqlite', 'runtime/runtime.db',
      ];
      const databases: ReturnType<typeof openDatabaseWithWal>[] = [];
      try {
        for (const path of databasePaths) {
          const database = openDatabaseWithWal(join(workspace, path));
          databases.push(database);
          database.exec("BEGIN IMMEDIATE; INSERT INTO backup_proof VALUES ('Uncommitted')");
        }
        for (const path of ['assistant/.writer.lock', 'assistant/.writer.sqlite-shm', 'tasks/.publications/writer.sqlite-journal']) {
          mkdirSync(dirname(join(workspace, path)), { recursive: true });
          writeFileSync(join(workspace, path), 'Ephemeral writer state');
        }
        const userFile = 'materials/attachment.db-wal';
        const userBytes = Buffer.alloc(600_000, 'Preserve these attachment bytes');
        mkdirSync(join(workspace, 'materials'));
        writeFileSync(join(workspace, userFile), userBytes);

        const manifest = createWorkspaceBackup(workspace, backup);
        expect(manifest.manifestVersion).toBe(2);
        expect(manifest.files.map(file => file.path).sort()).toEqual([...databasePaths, userFile].sort());
        expect(manifest.files.find(file => file.path === userFile)?.sha256).toBe(createHash('sha256').update(userBytes).digest('hex'));
        expect(verifyWorkspaceBackup(backup).ok).toBe(true);
        restoreWorkspaceBackup(backup, target);

        for (const path of databasePaths) {
          for (const suffix of ['-wal', '-shm']) {
            expect(existsSync(join(backup, path + suffix))).toBe(false);
            expect(existsSync(join(target, path + suffix))).toBe(false);
            expect(existsSync(join(workspace, path + suffix))).toBe(true);
          }
          expect(readProof(join(target, path))).toEqual([{ value: 'Committed through WAL' }]);
        }
        expect(readFileSync(join(target, userFile))).toEqual(userBytes);
      } finally {
        for (const database of databases) database.close();
      }
    });
  });

  it('restores the active Runtime recovery store at its original relative path', () => {
    withTempDir('craft-backup-runtime-recovery-', base => {
      const workspace = join(base, 'workspace'), backup = join(base, 'backup'), target = join(base, 'target');
      const recoveredPath = 'runtime/runtime.recovery-123.db';
      const recovered = openDatabaseWithWal(join(workspace, recoveredPath));
      try {
        const original = 'Retained original database evidence';
        const marker = { file: 'runtime.recovery-123.db' };
        writeFileSync(join(workspace, 'runtime/runtime.db'), original);
        writeFileSync(join(workspace, 'runtime/recovery-storage.json'), JSON.stringify(marker));

        const manifest = createWorkspaceBackup(workspace, backup);
        expect(manifest.files.map(file => file.path).sort()).toEqual([
          'runtime/recovery-storage.json', 'runtime/runtime.db', recoveredPath,
        ].sort());
        restoreWorkspaceBackup(backup, target);
        expect(readProof(join(target, recoveredPath))).toEqual([{ value: 'Committed through WAL' }]);
        expect(readFileSync(join(target, 'runtime/runtime.db'), 'utf8')).toBe(original);
        expect(JSON.parse(readFileSync(join(target, 'runtime/recovery-storage.json'), 'utf8'))).toEqual(marker);
      } finally { recovered.close(); }
    });
  });

  it('reads legacy manifests that need bundled WAL and rejects managed sidecars in new manifests', () => {
    withTempDir('craft-backup-legacy-wal-', base => {
      const backup = join(base, 'backup'), target = join(base, 'target');
      const path = 'assistant/tasks.db', source = join(base, 'workspace', path);
      const database = openDatabaseWithWal(source);
      try {
        mkdirSync(join(backup, 'assistant'), { recursive: true });
        const files = ['', '-wal', '-shm'].map(suffix => {
          const file = join(backup, path + suffix);
          copyFileSync(source + suffix, file);
          const bytes = readFileSync(file);
          return { path: path + suffix, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
        });
        const manifest = { manifestVersion: 1, fileCount: files.length, totalBytes: files.reduce((sum, file) => sum + file.size, 0), files };
        const manifestPath = join(backup, 'manifest.json');
        writeFileSync(manifestPath, JSON.stringify(manifest));
        expect(verifyWorkspaceBackup(backup).ok).toBe(true);
        restoreWorkspaceBackup(backup, target);
        expect(readProof(join(target, path))).toEqual([{ value: 'Committed through WAL' }]);

        writeFileSync(manifestPath, JSON.stringify({ ...manifest, manifestVersion: 2 }));
        expect(verifyWorkspaceBackup(backup).issues).toContain('Error: Duplicate or reserved path: assistant/tasks.db-wal');
      } finally { database.close(); }
    });
  });

  it('refuses to publish a manifest when a managed WAL has lost its database', () => {
    withTempDir('craft-backup-orphan-wal-', base => {
      const workspace = join(base, 'workspace'), backup = join(base, 'backup');
      mkdirSync(join(workspace, 'assistant'), { recursive: true });
      writeFileSync(join(workspace, 'assistant/tasks.db-wal'), 'Orphaned data');
      expect(() => createWorkspaceBackup(workspace, backup)).toThrow(/database is missing.*assistant\/tasks\.db-wal/);
      expect(existsSync(join(backup, 'manifest.json'))).toBe(false);
    });
  });

  it('rejects traversal, duplicate entries, malformed manifests and symlink sources before restore', () => {
    withTempDir('craft-backup-boundary-', base => {
      const backup = join(base, 'source', 'backup'), target = join(base, 'target');
      mkdirSync(backup, { recursive: true });
      mkdirSync(target);
      const content = 'fixture';
      writeFileSync(join(base, 'source', 'outside.txt'), content);
      writeFileSync(join(backup, 'safe.txt'), content);
      const entry = { path: 'safe.txt', size: content.length, sha256: createHash('sha256').update(content).digest('hex') };
      const manifests = [null, {}, { manifestVersion: 1, files: null },
        ...['../outside.txt', '/outside.txt', 'a/../../outside.txt', 'C:/outside.txt', 'a\\outside.txt'].map(path => ({ manifestVersion: 1, files: [{ ...entry, path }], fileCount: 1, totalBytes: content.length })),
        { manifestVersion: 1, files: [entry, entry], fileCount: 2, totalBytes: 2 * content.length },
      ];
      for (const manifest of manifests) {
        writeFileSync(join(backup, 'manifest.json'), JSON.stringify(manifest));
        expect(verifyWorkspaceBackup(backup).ok).toBe(false);
        expect(() => restoreWorkspaceBackup(backup, target)).toThrow();
        expect(readdirSync(target)).toEqual([]);
      }
      // Directory junctions work without Windows symlink privileges.
      symlinkSync(join(base, 'source'), join(backup, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
      writeFileSync(join(backup, 'manifest.json'), JSON.stringify({ manifestVersion: 1, files: [{ ...entry, path: 'linked/outside.txt' }], fileCount: 1, totalBytes: content.length }));
      expect(verifyWorkspaceBackup(backup).ok).toBe(false);
    });
  });

  it('rejects nested backup destinations before creating them', () => {
    withTempDir('craft-backup-nested-', base => {
      const workspace = join(base, 'workspace'); mkdirSync(workspace);
      expect(() => createWorkspaceBackup(workspace, join(workspace, 'backup'))).toThrow();
      expect(existsSync(join(workspace, 'backup'))).toBe(false);
    });
  });
});
