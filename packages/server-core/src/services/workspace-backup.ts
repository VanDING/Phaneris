/**
 * Workspace backup, verification, and restore.
 *
 * Backups are directory trees with a deterministic manifest (SHA-256 per file)
 * so users can verify integrity before restoring. Each managed SQLite store
 * contributes a standalone snapshot of its committed state.
 */
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  renameSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { randomBytes } from 'node:crypto';
import { tmpdir, homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, isAbsolute } from 'node:path';
import { getPageStorePath, isValidPageSlug } from '@phaneris/shared/pages';
import { RUNTIME_DATABASE_PATH, isRuntimeRecoveryDatabase, readRuntimeRecoveryDatabase } from '../durable-runtime/index.js';
import { openSqliteDatabase } from '../runtime/sqlite.js';

const MANIFEST_NAME = 'manifest.json';
import { loadWorkspaceConfig } from '@phaneris/shared/workspaces/storage';
const MANIFEST_VERSION = 3;
const SQLITE_SIDECAR_SUFFIX = /-(?:wal|shm|journal)$/;
const WORKSPACE_DATABASES = new Set([
  RUNTIME_DATABASE_PATH,
  'context.db',
  'assistant/foreground/tasks.db',
  'assistant/foreground/delegations.db',
  'assistant/memory/memory.db',
  'assistant/manual-automations.db',
  'automation-occurrences.db',
]);

export interface WorkspaceBackupFile {
  path: string;
  size: number;
  sha256: string;
}

export interface WorkspaceBackupManifest {
  manifestVersion: number;
  workspaceId: string;
  createdAt: string;
  workspaceRootPath: string;
  fileCount: number;
  totalBytes: number;
  files: WorkspaceBackupFile[];
}

export type WorkspaceBackupVerification =
  | { ok: true; manifest: WorkspaceBackupManifest; issues: [] }
  | { ok: false; manifest: WorkspaceBackupManifest | null; issues: string[] };

function sha256File(filePath: string): string {
  const hash = createHash('sha256');
  const buffer = Buffer.allocUnsafe(256 * 1024);
  const file = openSync(filePath, 'r');
  try {
    let count: number;
    while ((count = readSync(file, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, count));
    return hash.digest('hex');
  } finally { closeSync(file); }
}

function isWorkspaceDatabase(path: string): boolean {
  if (WORKSPACE_DATABASES.has(path) || isRuntimeRecoveryDatabase(path)) return true;
  const [kind, slug] = path.split('/', 2);
  return kind === 'pages' && !!slug && isValidPageSlug(slug)
    && getPageStorePath('.', slug).replaceAll('\\', '/') === path;
}

function isTransientWorkspaceFile(path: string, databasePath = path.replace(SQLITE_SIDECAR_SUFFIX, '')): boolean {
  return path === 'assistant/.writer.lock' || path.startsWith('assistant/.writer-stale-')
    || databasePath === 'assistant/.writer.sqlite' || databasePath === 'tasks/.publications/writer.sqlite'
    || (databasePath !== path && (isWorkspaceDatabase(databasePath) || /^assistant\/migrations\/.*\/memory\.db$/.test(databasePath)));
}

function ensureEmptyDirectory(path: string): void {
  if (existsSync(path)) {
    const entries = readdirSync(path);
    if (entries.length > 0) {
      throw new Error(`Backup destination is not empty: ${path}`);
    }
  } else {
    mkdirSync(path, { recursive: true, mode: 0o700 });
  }
}

function walkFiles(root: string, out: string[] = []): string[] {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile()) out.push(full);
    else throw new Error(`Unsupported workspace entry: ${full}`);
  }
  return out;
}

function canonicalPath(path: string): string {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  if (parent === path) throw new Error(`Cannot resolve ${path}`);
  return join(canonicalPath(parent), basename(path));
}

function contains(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\'));
}

function assertSeparateDirectories(a: string, b: string): void {
  if (contains(a, b) || contains(b, a)) throw new Error('Source and destination directories must not overlap');
}

function safeBackupFile(root: string, path: string): string {
  if (typeof path !== 'string' || !path || /[\\:\x00]/.test(path)
      || path.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error(`Invalid backup path: ${String(path)}`);
  }
  let file = root;
  for (const part of path.split('/')) {
    file = join(file, part);
    if (lstatSync(file).isSymbolicLink()) throw new Error(`Symlink in backup: ${path}`);
  }
  if (!statSync(file).isFile()) throw new Error(`Not a regular file: ${path}`);
  return file;
}

function copyFilePreservingMode(source: string, target: string): void {
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
  try {
    chmodSync(target, statSync(source).mode & 0o777);
  } catch {
    // Best effort; Windows ACLs do not map to POSIX modes.
  }
}

function snapshotDatabase(source: string, snapshot: string, relativePath: string): void {
  try {
    const database = openSqliteDatabase(source, { readonly: true });
    try {
      database.exec('PRAGMA busy_timeout = 5000');
      database.prepare('VACUUM INTO ?').run(snapshot);
    } finally { database.close(); }

    const check = openSqliteDatabase(snapshot, { readonly: true });
    try {
      const result = check.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
      if (result.integrity_check !== 'ok') throw new Error(result.integrity_check);
    } finally { check.close(); }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not snapshot workspace database ${relativePath} (${reason})`, { cause: error });
  }
}

export function createWorkspaceBackup(workspaceRootPath: string, outputPath: string): WorkspaceBackupManifest {
  const root = canonicalPath(resolve(workspaceRootPath));
  const output = canonicalPath(resolve(outputPath));
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Error(`Workspace directory not found: ${root}`);
  }
  assertSeparateDirectories(root, output);
  const workspace = loadWorkspaceConfig(root);
  if (!workspace) throw new Error('Unsupported or invalid workspace: ' + root);
  const sources = walkFiles(root).map(source => ({ source, path: relative(root, source).replaceAll('\\', '/') }));
  const paths = new Set(sources.map(file => file.path.toLowerCase()));
  const runtimeRecovery = readRuntimeRecoveryDatabase(root);
  if (runtimeRecovery && !paths.has(runtimeRecovery)) throw new Error(`Missing active Runtime recovery database: ${runtimeRecovery}`);
  ensureEmptyDirectory(output);

  const tempDir = mkdtempSync(join(tmpdir(), 'craft-workspace-backup-'));
  try {
    const files: WorkspaceBackupFile[] = [];
    let totalBytes = 0;

    for (const { source, path: relativePath } of sources) {
      const key = relativePath.toLowerCase();
      const databasePath = key.replace(SQLITE_SIDECAR_SUFFIX, '');
      if (isTransientWorkspaceFile(key, databasePath)) {
        if (isWorkspaceDatabase(databasePath) && !paths.has(databasePath) && !key.endsWith('-shm')
          && statSync(source, { throwIfNoEntry: false })?.size) {
          throw new Error(`Workspace database is missing for SQLite journal: ${relativePath}`);
        }
        continue;
      }
      if (key === MANIFEST_NAME) throw new Error('Workspace contains reserved manifest.json');
      const target = join(output, relativePath);
      // A recovery marker leaves the previous Runtime file as evidence. Keep its
      // bytes when no journal contains additional data.
      const retiredRuntime = runtimeRecovery && key !== runtimeRecovery
        && (key === RUNTIME_DATABASE_PATH || isRuntimeRecoveryDatabase(key))
        && !['-wal', '-journal'].some(suffix => statSync(source + suffix, { throwIfNoEntry: false })?.size);
      if (isWorkspaceDatabase(key) && !retiredRuntime) {
        const snapshot = join(tempDir, `${files.length}.db`);
        snapshotDatabase(source, snapshot, relativePath);
        copyFilePreservingMode(snapshot, target);
        unlinkSync(snapshot);
      } else copyFilePreservingMode(source, target);
      const size = statSync(target).size;
      files.push({ path: relativePath, size, sha256: sha256File(target) });
      totalBytes += size;
    }

    files.sort((a, b) => a.path.localeCompare(b.path));
    const manifest: WorkspaceBackupManifest = {
      manifestVersion: MANIFEST_VERSION,
      workspaceId: workspace.id,
      createdAt: new Date().toISOString(),
      workspaceRootPath: root,
      fileCount: files.length,
      totalBytes,
      files,
    };
    writeFileSync(join(output, MANIFEST_NAME), JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 });
    return manifest;
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

export function verifyWorkspaceBackup(backupPath: string): WorkspaceBackupVerification {
  const root = resolve(backupPath);
  const manifestPath = join(root, MANIFEST_NAME);
  if (!existsSync(manifestPath)) {
    return { ok: false, manifest: null, issues: [`Missing ${MANIFEST_NAME}`] };
  }

  let manifest: WorkspaceBackupManifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as WorkspaceBackupManifest;
  } catch (error) {
    return { ok: false, manifest: null, issues: [`Unparseable ${MANIFEST_NAME}: ${String(error)}`] };
  }

  if (!manifest || manifest.manifestVersion !== MANIFEST_VERSION || !Array.isArray(manifest.files)
      || !Number.isSafeInteger(manifest.fileCount) || manifest.fileCount !== manifest.files.length
      || !Number.isSafeInteger(manifest.totalBytes) || manifest.totalBytes < 0) {
    return { ok: false, manifest: null, issues: ['Invalid backup manifest schema'] };
  }

  const issues: string[] = [];
  const seen = new Set<string>();
  let totalBytes = 0;
  for (const file of manifest.files) {
    try {
      if (!file || typeof file.path !== 'string' || !Number.isSafeInteger(file.size) || file.size < 0
          || typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(file.sha256)) throw new Error('Invalid file entry');
      const key = file.path.toLowerCase();
      const transient = isTransientWorkspaceFile(key);
      if (seen.has(key) || key === MANIFEST_NAME || transient) {
        throw new Error(`Duplicate or reserved path: ${file.path}`);
      }
      seen.add(key);
      totalBytes += file.size;
      const filePath = safeBackupFile(root, file.path);
      if (statSync(filePath).size !== file.size) throw new Error(`Size mismatch: ${file.path}`);
      if (sha256File(filePath) !== file.sha256) throw new Error(`Checksum mismatch: ${file.path}`);
    } catch (error) { issues.push(String(error)); }
  }
  if (totalBytes !== manifest.totalBytes) issues.push('Manifest totalBytes mismatch');
  if (!issues.length && (!seen.has('config.json') || !manifest.workspaceId || loadWorkspaceConfig(root)?.id !== manifest.workspaceId)) {
    issues.push('Missing or incompatible workspace identity');
  }
  return issues.length === 0 ? { ok: true, manifest, issues: [] } : { ok: false, manifest, issues };
}

export function restoreWorkspaceBackup(
  backupPath: string,
  targetPath: string,
  options: { force?: boolean } = {},
): WorkspaceBackupManifest {
  const verification = verifyWorkspaceBackup(backupPath);
  if (!verification.ok) {
    throw new Error(`Backup verification failed:\n${verification.issues.join('\n')}`);
  }

  const root = canonicalPath(resolve(backupPath));
  const requestedTarget = resolve(targetPath);
  if (existsSync(requestedTarget) && lstatSync(requestedTarget).isSymbolicLink()) throw new Error('Restore target must not be a symlink');
  const target = canonicalPath(requestedTarget);
  assertSeparateDirectories(root, target);
  if (existsSync(target) && readdirSync(target).length > 0 && !options.force) {
    throw new Error(`Restore target is not empty: ${target}. Pass --force to replace it.`);
  }
  if (existsSync(target) && readdirSync(target).length && loadWorkspaceConfig(target)?.id !== verification.manifest.workspaceId) {
    throw new Error('Cannot replace an incompatible or unrelated workspace');
  }
  mkdirSync(dirname(target), { recursive: true });
  const staging = mkdtempSync(join(dirname(target), '.craft-restore-'));
  let safety: string | undefined;
  try {
    for (const file of verification.manifest.files) {
      const destination = join(staging, file.path);
      copyFilePreservingMode(safeBackupFile(root, file.path), destination);
      if (statSync(destination).size !== file.size || sha256File(destination) !== file.sha256) {
        throw new Error(`Backup changed during restore: ${file.path}`);
      }
    }
    rebaseRestoredWorkspace(staging, verification.manifest, target);
    // Replace the entire offline workspace, never overlay old WAL or stale files.
    if (existsSync(target)) {
      safety = `${target}.pre-restore-${Date.now()}-${randomBytes(4).toString('hex')}`;
      renameSync(target, safety);
    }
    try { renameSync(staging, target); }
    catch (error) {
      if (safety) renameSync(safety, target);
      throw error;
    }
    return verification.manifest;
  } finally { rmSync(staging, { recursive: true, force: true }); }
}

/** Rebase owned live metadata only. Transcripts, revisions and Runtime facts are immutable history. */
function rebaseRestoredWorkspace(staging: string, manifest: WorkspaceBackupManifest, target: string): void {
  if (typeof manifest.workspaceRootPath !== 'string' || !isAbsolute(manifest.workspaceRootPath)) return;
  const original = resolve(manifest.workspaceRootPath);
  if (original === target) return;
  const rebase = (value: unknown): unknown => {
    if (typeof value !== 'string') return value;
    const expanded = value === '~' ? homedir() : /^~[/\\]/.test(value) ? join(homedir(), value.slice(2)) : value;
    if (!isAbsolute(expanded) || !contains(original, resolve(expanded))) return value;
    return join(target, relative(original, resolve(expanded)));
  };
  for (const file of manifest.files) {
    const path = join(staging, file.path);
    if (/^(?:assistant\/)?sessions\/[^/]+\/session\.jsonl$/.test(file.path)) {
      const text = readFileSync(path, 'utf8'), end = text.indexOf('\n');
      const header = JSON.parse(end < 0 ? text : text.slice(0, end));
      let changed = false;
      for (const key of ['workspaceRootPath', 'workingDirectory', 'sdkCwd', 'branchFromSessionPath', 'branchFromSdkCwd']) {
        const next = rebase(header[key]); if (next !== header[key]) { header[key] = next; changed = true; }
      }
      if (changed) writeFileSync(path, JSON.stringify(header) + (end < 0 ? '' : text.slice(end)));
    } else if (/^(?:assistant\/)?sessions\/[^/]+\/artifacts\/manifest\.json$/.test(file.path)) {
      const store = JSON.parse(readFileSync(path, 'utf8'));
      if (store.version !== 1 || !Array.isArray(store.artifacts)) throw new Error('Invalid Artifact manifest during restore');
      for (const artifact of store.artifacts) {
        artifact.sourcePath = rebase(artifact.sourcePath);
        for (const deliverable of artifact.deliverables ?? []) deliverable.path = rebase(deliverable.path);
      }
      writeFileSync(path, JSON.stringify(store, null, 2) + '\n');
    } else if (/^(?:assistant\/)?sessions\/[^/]+\/draft\.json$/.test(file.path)) {
      const draft = JSON.parse(readFileSync(path, 'utf8'));
      for (const attachment of draft.attachments ?? []) attachment.path = rebase(attachment.path);
      writeFileSync(path, JSON.stringify(draft, null, 2) + '\n');
    } else if (file.path === 'config.json' || /^sources\/[^/]+\/config\.json$/.test(file.path)) {
      const config = JSON.parse(readFileSync(path, 'utf8'));
      let changed = false;
      for (const [container, key] of [[config.defaults, 'workingDirectory'], [config.local, 'path']] as const) {
        if (container && typeof container === 'object') { const next = rebase(container[key]); if (next !== container[key]) { container[key] = next; changed = true; } }
      }
      if (changed) writeFileSync(path, JSON.stringify(config, null, 2) + '\n');
    }
  }
}
