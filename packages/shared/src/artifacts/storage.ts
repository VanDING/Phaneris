import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { atomicWriteFileSync, readJsonFileSync } from '../utils/files.ts';
import type {
  AcceptArtifactResult,
  ApplyArtifactDraftInput,
  ArtifactCapabilities,
  ArtifactDescriptor,
  ArtifactDraftRecovery,
  ArtifactKind,
  ArtifactLease,
  ArtifactListFilter,
  ArtifactPreview,
  ArtifactRevision,
  ArtifactRevisionOrigin,
  ArtifactStorageScope,
  ArtifactValidation,
  CreateArtifactDraftInput,
  RegisterCurrentArtifactInput,
  ResolvedArtifact,
} from './types.ts';
import { resolveFileFormat } from './file-formats.ts';
import { getSessionPath } from '../sessions/paths.ts';
import { sessionDirectoryEntries } from '../sessions/assistant-location';
import { validateSessionId } from '../sessions/validation.ts';
import { makeSessionPathPortable, expandSessionPath } from '../sessions/jsonl.ts';

const STORE_VERSION = 1;
const STORE_DIR = 'artifacts';
const STORE_FILE = 'artifacts/manifest.json';
const REVISION_DIR = 'artifacts/revisions';
const CHECKOUT_DIR = 'artifacts/checkouts';
const PREVIEW_DIR = 'artifacts/previews';
const DEFAULT_LEASE_MS = 15 * 60_000;
const MAX_LEASE_MS = 60 * 60_000;
const editorHostEpoch = randomUUID();

interface StoredRevision extends ArtifactRevision {
  relativePath: string;
}

interface StoredPreview extends Omit<ArtifactPreview, 'path'> {
  relativePath?: string;
}

interface StoredArtifact extends Omit<ArtifactDescriptor, 'revisions' | 'previews'> {
  lease?: ArtifactLease & { hostEpoch?: string };
  revisions: StoredRevision[];
  previews: StoredPreview[];
  checkoutRelativePath: string | null;
  pendingAcceptance?: string;
}

interface ArtifactStoreFile {
  version: typeof STORE_VERSION;
  /** Session manifests use paths relative to their owning Session directory. */
  scope?: 'session';
  artifacts: StoredArtifact[];
}

function manifestPath(workspaceRootPath: string): string {
  return join(workspaceRootPath, STORE_FILE);
}

function hashBuffer(content: Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}

function fileHash(path: string): string | null {
  return existsSync(path) ? hashBuffer(readFileSync(path)) : null;
}

/** Resolve symlinks in the nearest existing ancestor, including new targets. */
function canonicalPath(path: string): string {
  let cursor = resolve(path);
  const missingSegments: string[] = [];
  while (!existsSync(cursor)) {
    const parent = dirname(cursor);
    if (parent === cursor) break;
    missingSegments.unshift(basename(cursor));
    cursor = parent;
  }
  const base = existsSync(cursor) ? realpathSync(cursor) : cursor;
  return resolve(base, ...missingSegments);
}

function isInside(root: string, candidate: string): boolean {
  const rel = relative(canonicalPath(root), canonicalPath(candidate));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function allowedRoots(scope: ArtifactStorageScope): string[] {
  const roots = scope.allowedRoots?.length
    ? scope.allowedRoots
    : [scope.contentRootPath ?? scope.workspaceRootPath, scope.workspaceRootPath];
  return [...new Set(roots.map((root) => resolve(root)))];
}

function resolveContentPath(scope: ArtifactStorageScope, input: string, field: string): string {
  const normalized = input.trim();
  if (!normalized) throw new Error(`Artifact ${field} must not be empty`);
  const candidate = isAbsolute(normalized)
    ? resolve(normalized)
    : resolve(scope.contentRootPath ?? scope.workspaceRootPath, normalized);
  if (!allowedRoots(scope).some((root) => isInside(root, candidate))) {
    throw new Error(`Artifact ${field} is outside the session/workspace scope: ${candidate}`);
  }
  return canonicalPath(candidate);
}

/** Check the destination before a paid operation. Creation and acceptance still recheck it. */
export function preflightArtifactDestination(scope: ArtifactStorageScope, path: string): string {
  const target = resolveContentPath(scope, path, 'sourcePath');
  if (existsSync(target) && !statSync(target).isFile()) throw new Error('Artifact destination must be a file.');
  let parent = dirname(target);
  while (!existsSync(parent) && dirname(parent) !== parent) parent = dirname(parent);
  if (!existsSync(parent) || !statSync(parent).isDirectory()) throw new Error('Artifact destination has no valid parent directory.');
  return target;
}

function optionalText(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

function mimeTypeFor(kind: ArtifactKind, path: string, explicit?: string): string {
  const normalized = optionalText(explicit);
  if (normalized) return normalized;
  const registered = resolveFileFormat(path);
  return registered !== undefined && registered.id !== 'unknown'
    ? registered.mimeType
    : kind === 'text' ? 'text/plain' : 'application/octet-stream';
}

function capabilitiesFor(kind: ArtifactKind, path: string, mimeType: string): ArtifactCapabilities {
  const registered = resolveFileFormat(path, mimeType);
  return {
    preview: registered.preview !== 'external',
    inspect: true,
    edit: registered.safeText && ['text', 'data', 'html', 'document', 'spreadsheet'].includes(kind),
    materialize: false,
  };
}

function inferArtifactKind(path: string): ArtifactKind {
  return resolveFileFormat(path).artifactKind;
}

function previewFor(sourcePath: string, mimeType: string, revision: string): StoredPreview {
  const strategy = resolveFileFormat(sourcePath, mimeType).preview;
  const previewKind: ArtifactPreview['kind'] = strategy === 'image'
    ? 'image'
    : strategy === 'pdf'
      ? 'pdf'
      : strategy === 'json'
        ? 'json'
        : strategy === 'markdown'
          ? 'markdown'
          : strategy === 'html'
            ? 'html'
            : strategy === 'text'
              ? 'text'
              : 'source';
  return {
    id: `source:${revision}`,
    revision,
    kind: previewKind,
    mimeType,
  };
}

function publicDescriptor(
  scope: Pick<ArtifactStorageScope, 'workspaceRootPath'>,
  stored: StoredArtifact,
): ArtifactDescriptor {
  const { checkoutRelativePath: _checkoutRelativePath, pendingAcceptance: _pendingAcceptance, revisions, ...descriptor } = stored;
  return {
    ...descriptor,
    revisions: revisions.map(({ relativePath: _relativePath, ...revision }) => ({ ...revision })),
    previews: descriptor.previews.map(({ relativePath, ...preview }) => ({
      ...preview,
      path: relativePath ? join(scope.workspaceRootPath, relativePath) : undefined,
    })),
    deliverables: descriptor.deliverables.map((deliverable) => ({ ...deliverable })),
    provenance: descriptor.provenance
      ? {
          ...descriptor.provenance,
          parameters: descriptor.provenance.parameters ? { ...descriptor.provenance.parameters } : undefined,
        }
      : undefined,
    lease: descriptor.lease ? { ...descriptor.lease } : undefined,
    validation: descriptor.validation
      ? {
          ...descriptor.validation,
          errors: [...descriptor.validation.errors],
          warnings: [...descriptor.validation.warnings],
        }
      : undefined,
  };
}

function activeRevision(stored: StoredArtifact): StoredRevision | undefined {
  const revisionId = stored.status === 'accepted'
    ? stored.currentRevision
    : stored.draftRevision ?? stored.currentRevision;
  return revisionId
    ? stored.revisions.find((revision) => revision.id === revisionId)
    : undefined;
}

function resolvedArtifact(scope: Pick<ArtifactStorageScope, 'workspaceRootPath'>, stored: StoredArtifact): ResolvedArtifact {
  const revision = activeRevision(stored);
  const activePath = revision ? join(scope.workspaceRootPath, revision.relativePath) : null;
  const editablePath = stored.status === 'draft' && stored.checkoutRelativePath
    ? join(scope.workspaceRootPath, stored.checkoutRelativePath)
    : null;
  return { artifact: publicDescriptor(scope, stored), activePath, editablePath };
}

function assertRevision(revision: StoredRevision): void {
  if (!revision.id || !/^[a-f0-9]{64}$/.test(revision.contentHash) || revision.id !== revision.contentHash) {
    throw new Error('Invalid artifact revision hash');
  }
  if (!Number.isFinite(revision.size) || revision.size < 0 || !Number.isFinite(revision.createdAt)) {
    throw new Error(`Invalid artifact revision metadata: ${revision.id}`);
  }
  if (!revision.relativePath || isAbsolute(revision.relativePath) || revision.relativePath.includes('..')) {
    throw new Error(`Invalid artifact revision path: ${revision.id}`);
  }
}

function assertStoredArtifact(stored: StoredArtifact): void {
  if (!stored.id || !stored.workspaceId || !stored.sessionId || !stored.title || !stored.sourcePath) {
    throw new Error('Invalid artifact descriptor');
  }
  if (!isAbsolute(stored.sourcePath)) throw new Error(`Artifact sourcePath must be absolute: ${stored.id}`);
  if (!Array.isArray(stored.revisions) || !Array.isArray(stored.previews) || !Array.isArray(stored.deliverables)) {
    throw new Error(`Invalid artifact collections: ${stored.id}`);
  }
  stored.revisions.forEach(assertRevision);
  for (const preview of stored.previews) {
    if (!preview.id || !preview.revision || !preview.kind || !preview.mimeType) {
      throw new Error(`Invalid artifact preview metadata: ${stored.id}`);
    }
    if (preview.relativePath && (isAbsolute(preview.relativePath) || preview.relativePath.includes('..'))) {
      throw new Error(`Invalid artifact preview path: ${stored.id}`);
    }
  }
  const ids = new Set(stored.revisions.map((revision) => revision.id));
  if (stored.draftRevision && !ids.has(stored.draftRevision)) throw new Error(`Missing draft revision: ${stored.id}`);
  if (stored.currentRevision && !ids.has(stored.currentRevision)) throw new Error(`Missing current revision: ${stored.id}`);
  if (!Number.isFinite(stored.createdAt) || !Number.isFinite(stored.updatedAt)) {
    throw new Error(`Invalid artifact timestamps: ${stored.id}`);
  }
  if (stored.provenance) {
    const provenance = stored.provenance;
    const validParameters = provenance.parameters === undefined || (
      provenance.parameters !== null
      && typeof provenance.parameters === 'object'
      && !Array.isArray(provenance.parameters)
      && Object.values(provenance.parameters).every((value) => (
        value === null || ['string', 'number', 'boolean'].includes(typeof value)
      ))
    );
    if (
      !['generated', 'imported', 'tool'].includes(provenance.origin)
      || !Number.isFinite(provenance.createdAt)
      || !validParameters
    ) {
      throw new Error(`Invalid artifact provenance: ${stored.id}`);
    }
  }
}

function readStoreFile(path: string, sessionDir?: string): ArtifactStoreFile {
  if (!existsSync(path)) return { version: STORE_VERSION, artifacts: [] };
  let parsed: ArtifactStoreFile;
  try {
    parsed = sessionDir
      ? JSON.parse(expandSessionPath(readFileSync(path, 'utf8'), sessionDir)) as ArtifactStoreFile
      : readJsonFileSync<ArtifactStoreFile>(path);
  } catch (error) {
    throw new Error(`Unable to read artifact store: ${path}`, { cause: error });
  }
  if (parsed?.version !== STORE_VERSION || !Array.isArray(parsed.artifacts)) {
    throw new Error(`Unsupported artifact store format: ${path}`);
  }
  const ids = new Set<string>();
  for (const artifact of parsed.artifacts) {
    assertStoredArtifact(artifact);
    if (ids.has(artifact.id)) throw new Error(`Duplicate artifact id: ${artifact.id}`);
    ids.add(artifact.id);
  }
  return parsed;
}

function visitPrivatePaths(artifact: StoredArtifact, map: (path: string) => string): void {
  for (const revision of artifact.revisions) revision.relativePath = map(revision.relativePath);
  for (const preview of artifact.previews) if (preview.relativePath) preview.relativePath = map(preview.relativePath);
  if (artifact.checkoutRelativePath) artifact.checkoutRelativePath = map(artifact.checkoutRelativePath);
}

function privateSessionPath(workspaceRootPath: string, sessionId: string, path: string): string {
  validateSessionId(sessionId);
  const normalized = path.replaceAll('\\', '/');
  if (!normalized.startsWith('artifacts/') || normalized.includes('..') || normalized.includes(':')) {
    throw new Error(`Invalid Session artifact path: ${path}`);
  }
  return join(relative(workspaceRootPath, getSessionPath(workspaceRootPath, sessionId)), normalized);
}

/** Workspace listing is a projection of Session manifests plus not-yet-migrated legacy entries. */
function readStore(workspaceRootPath: string, sessionId?: string): ArtifactStoreFile {
  if (sessionId) validateSessionId(sessionId);
  const legacy = readStoreFile(manifestPath(workspaceRootPath));
  const artifacts = new Map(legacy.artifacts.filter(artifact => !sessionId || artifact.sessionId === sessionId)
    .map(artifact => [artifact.id, artifact]));
  for (const artifact of artifacts.values()) {
    const ownerPath = getSessionPath(workspaceRootPath, artifact.sessionId), oldOwnerPath = join(workspaceRootPath, 'sessions', artifact.sessionId);
    if (ownerPath === oldOwnerPath) continue;
    const oldPrefix = `sessions/${artifact.sessionId}/`, prefix = relative(workspaceRootPath, ownerPath).replaceAll('\\', '/') + '/';
    visitPrivatePaths(artifact, path => { const value = path.replaceAll('\\', '/'); return value.startsWith(oldPrefix) ? prefix + value.slice(oldPrefix.length) : path; });
    const sourcePart = relative(oldOwnerPath, artifact.sourcePath);
    if (!isAbsolute(sourcePart) && sourcePart !== '..' && !sourcePart.startsWith('../') && !sourcePart.startsWith('..\\')) artifact.sourcePath = join(ownerPath, sourcePart);
  }
  const ownedIds = new Set<string>();
  const sessionIds = sessionId ? [sessionId] : sessionDirectoryEntries(workspaceRootPath).map(entry => entry.id);
  for (const owner of sessionIds) {
    const sessionDir = getSessionPath(workspaceRootPath, owner);
    const path = join(sessionDir, STORE_FILE);
    if (!existsSync(path)) continue;
    const store = readStoreFile(path, sessionDir);
    if (store.scope !== 'session') throw new Error(`Invalid Session artifact scope: ${path}`);
    for (const artifact of store.artifacts) {
      if (artifact.sessionId !== owner || ownedIds.has(artifact.id)) throw new Error(`Conflicting Session artifact owner: ${artifact.id}`);
      ownedIds.add(artifact.id);
      visitPrivatePaths(artifact, value => privateSessionPath(workspaceRootPath, owner, value));
      artifacts.set(artifact.id, artifact);
    }
  }
  return { version: STORE_VERSION, artifacts: [...artifacts.values()] };
}

function retireLegacySession(workspaceRootPath: string, sessionId: string): void {
  const path = manifestPath(workspaceRootPath), legacy = readStoreFile(path);
  if (!legacy.artifacts.some(artifact => artifact.sessionId === sessionId)) return;
  const raw = readFileSync(path, 'utf8');
  const directory = join(workspaceRootPath, STORE_DIR, 'legacy-manifests');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const backup = join(directory, `${hashBuffer(Buffer.from(raw))}.json`);
  if (!existsSync(backup)) atomicWriteFileSync(backup, raw, { mode: 0o600 });
  legacy.artifacts = legacy.artifacts.filter(artifact => artifact.sessionId !== sessionId);
  atomicWriteFileSync(path, `${JSON.stringify(legacy, null, 2)}\n`, { mode: 0o600 });
}

function saveStore(workspaceRootPath: string, store: ArtifactStoreFile, sessionId: string): void {
  const sessionDir = getSessionPath(workspaceRootPath, sessionId);
  validateSessionId(sessionId);
  const owned = store.artifacts.filter(artifact => artifact.sessionId === sessionId);
  const prefix = relative(workspaceRootPath, sessionDir).replaceAll('\\', '/') + '/';
  for (const artifact of owned) {
    assertStoredArtifact(artifact);
    visitPrivatePaths(artifact, path => {
      const normalized = path.replaceAll('\\', '/');
      if (normalized.startsWith(prefix)) return privateSessionPath(workspaceRootPath, sessionId, normalized.slice(prefix.length));
      const next = privateSessionPath(workspaceRootPath, sessionId, normalized);
      // Publish metadata only after every private revision/checkout has a durable copy.
      const source = join(workspaceRootPath, path), target = join(workspaceRootPath, next);
      if (!existsSync(target)) atomicWriteBuffer(target, readFileSync(source), true);
      else if (fileHash(source) !== fileHash(target)) throw new Error(`Artifact migration content conflict: ${path}`);
      return next;
    });
  }
  const portable = structuredClone(owned);
  for (const artifact of portable) visitPrivatePaths(artifact, path => path.replaceAll('\\', '/').slice(prefix.length));
  mkdirSync(join(sessionDir, STORE_DIR), { recursive: true, mode: 0o700 });
  atomicWriteFileSync(join(sessionDir, STORE_FILE), makeSessionPathPortable(JSON.stringify({
    version: STORE_VERSION, scope: 'session', artifacts: portable,
  }, null, 2) + '\n', sessionDir), { mode: 0o600 });
  retireLegacySession(workspaceRootPath, sessionId);
}

/** Lazy, recoverable migration: old private files and an exact old manifest backup remain available. */
export function migrateSessionArtifacts(workspaceRootPath: string, sessionId: string): void {
  if (readStoreFile(manifestPath(workspaceRootPath)).artifacts.some(artifact => artifact.sessionId === sessionId)) {
    saveStore(workspaceRootPath, readStore(workspaceRootPath, sessionId), sessionId);
  }
}

/** Rebind a staged import/branch before publication, retaining revision bytes and external source files. */
export function rebindSessionArtifactCopy(directory: string, workspaceRootPath: string, workspaceId: string,
  sessionId: string, fork: boolean): Map<string, string> {
  const path = join(directory, STORE_FILE), identities = new Map<string, string>();
  if (!existsSync(path)) return identities;
  const target = getSessionPath(workspaceRootPath, sessionId);
  const store = readStoreFile(path, target);
  if (store.scope !== 'session') throw new Error('Imported Artifact store is not Session-owned');
  for (const artifact of store.artifacts) {
    const oldId = artifact.id;
    if (fork) artifact.id = randomUUID();
    identities.set(oldId, artifact.id);
    artifact.workspaceId = workspaceId;
    artifact.sessionId = sessionId;
    delete artifact.lease;
    delete artifact.pendingAcceptance;
    visitPrivatePaths(artifact, value => {
      privateSessionPath(workspaceRootPath, sessionId, value);
      return value;
    });
    assertStoredArtifact(artifact);
  }
  atomicWriteFileSync(path, makeSessionPathPortable(JSON.stringify(store, null, 2) + '\n', target), { mode: 0o600 });
  return identities;
}

function atomicWriteBuffer(path: string, content: Uint8Array, privateFile = false, createOnly = false): void {
  mkdirSync(dirname(path), { recursive: true, ...(privateFile ? { mode: 0o700 } : {}) });
  const tempPath = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
  let fd: number | undefined;
  try {
    fd = openSync(tempPath, 'wx', privateFile ? 0o600 : undefined);
    writeFileSync(fd, content);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    if (createOnly) {
      try {
        linkSync(tempPath, path);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (!['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV', 'EPERM'].includes(code ?? '')) throw error;
        // Removable or network volumes can reject hard links but still support an exclusive copy.
        copyFileSync(tempPath, path, constants.COPYFILE_EXCL);
      }
      unlinkSync(tempPath);
    } else {
      renameSync(tempPath, path);
    }
  } catch (error) {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* best effort */ }
    }
    try { unlinkSync(tempPath); } catch { /* best effort */ }
    throw error;
  }
}

function storeRevision(
  scope: Pick<ArtifactStorageScope, 'workspaceRootPath'>,
  artifact: StoredArtifact,
  content: Uint8Array,
  origin: ArtifactRevisionOrigin,
): StoredRevision {
  const hash = hashBuffer(content);
  const existing = artifact.revisions.find((revision) => revision.id === hash);
  if (existing) return existing;
  // Keep a safe source extension on immutable revisions. Preview adapters use
  // the path extension to select image/PDF/markdown renderers; storing every
  // revision as `.bin` made otherwise valid binary artifacts unpreviewable.
  const sourceExtension = extname(artifact.sourcePath);
  const extension = /^\.[a-z0-9]{1,12}$/i.test(sourceExtension)
    ? sourceExtension.toLowerCase()
    : artifact.kind === 'pdf'
      ? '.pdf'
      : artifact.kind === 'image'
        ? artifact.mimeType === 'image/svg+xml' ? '.svg' : '.png'
        : artifact.mimeType.includes('json')
          ? '.json'
          : artifact.kind === 'html'
            ? '.html'
            : artifact.kind === 'text'
              ? '.txt'
              : '.bin';
  const relativePath = privateSessionPath(scope.workspaceRootPath, artifact.sessionId, join(REVISION_DIR, artifact.id, `${hash}${extension}`));
  atomicWriteBuffer(join(scope.workspaceRootPath, relativePath), content, true);
  const revision: StoredRevision = {
    id: hash,
    contentHash: hash,
    size: content.byteLength,
    createdAt: Date.now(),
    origin,
    relativePath,
  };
  artifact.revisions.push(revision);
  return revision;
}

function findArtifact(store: ArtifactStoreFile, artifactId: string): StoredArtifact {
  const artifact = store.artifacts.find((candidate) => candidate.id === artifactId);
  if (!artifact) throw new Error(`Artifact not found: ${artifactId}`);
  return artifact;
}

function assertSession(artifact: StoredArtifact, sessionId?: string): void {
  if (sessionId && artifact.sessionId !== sessionId) {
    throw new Error(`Artifact ${artifact.id} does not belong to session ${sessionId}`);
  }
}

function effectiveLease(artifact: StoredArtifact, now = Date.now()): ArtifactLease | undefined {
  if (!artifact.lease || artifact.lease.expiresAt <= now) return undefined;
  if (artifact.lease.hostEpoch && artifact.lease.hostEpoch !== editorHostEpoch) return undefined;
  return artifact.lease;
}

function assertLease(artifact: StoredArtifact, leaseId?: string): void {
  const lease = effectiveLease(artifact);
  if (!lease) {
    artifact.lease = undefined;
    return;
  }
  if (lease.id !== leaseId) {
    throw new Error(`Artifact ${artifact.id} is being edited by ${lease.owner}`);
  }
}

function validateContent(
  kind: ArtifactKind,
  sourcePath: string,
  mimeType: string,
  revision: string,
  content: Uint8Array,
): ArtifactValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const registered = resolveFileFormat(sourcePath, mimeType);
  const isTextual = registered.safeText;
  let text: string | undefined;
  if (isTextual) {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(content);
    } catch {
      errors.push('Text content is not valid UTF-8.');
      text = Buffer.from(content).toString('utf8');
    }
    if (text.includes('\u0000')) errors.push('Text content contains NUL bytes.');
    if (registered.validation === 'json') {
      try { JSON.parse(text); } catch (error) {
        errors.push(`Invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  if (registered.validation === 'pdf' && !Buffer.from(content.subarray(0, 5)).equals(Buffer.from('%PDF-'))) {
    errors.push('PDF content is missing the %PDF- signature.');
  }
  if (registered.validation === 'image') {
    const header = Buffer.from(content.subarray(0, 32));
    const ascii = header.toString('ascii');
    const imageText = registered.id === 'svg' ? Buffer.from(content).toString('utf8') : '';
    const imageSignature =
      header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      || header.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
      || ascii.startsWith('GIF87a')
      || ascii.startsWith('GIF89a')
      || (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP')
      || ascii.startsWith('BM')
      || header.subarray(0, 4).equals(Buffer.from([0x00, 0x00, 0x01, 0x00]))
      || ascii.slice(4, 12).includes('ftypavif')
      || ascii.slice(4, 12).includes('ftypavis')
      || ['II*\u0000', 'MM\u0000*'].includes(ascii.slice(0, 4))
      || (registered.id === 'heic' && ascii.slice(4, 12).includes('ftyp'))
      || (registered.id === 'svg' && /<svg(?:\s|>)/i.test(imageText));
    if (!imageSignature) errors.push('Image content does not match its declared format signature.');
  }
  if (registered.validation === 'ooxml') {
    const buffer = Buffer.from(content);
    const hasZipSignature = buffer.length >= 4
      && buffer[0] === 0x50
      && buffer[1] === 0x4b
      && ((buffer[2] === 0x03 && buffer[3] === 0x04) || (buffer[2] === 0x05 && buffer[3] === 0x06));
    if (!hasZipSignature) {
      errors.push('Office document is not a valid ZIP/Open XML package.');
    } else {
      // ZIP central-directory entry names are stored verbatim even when entry
      // bodies are compressed, so required package parts can be checked without
      // extracting untrusted archives in the shared validation layer.
      const packageIndex = buffer.toString('latin1');
      const requiredPart = kind === 'spreadsheet'
        ? 'xl/workbook.xml'
        : kind === 'document'
          ? 'word/document.xml'
          : kind === 'presentation'
            ? 'ppt/presentation.xml'
            : null;
      if (!packageIndex.includes('[Content_Types].xml')) {
        errors.push('Office package is missing [Content_Types].xml.');
      }
      if (requiredPart && !packageIndex.includes(requiredPart)) {
        errors.push(`Office package is missing ${requiredPart}.`);
      }
    }
  }
  if (registered.validation === 'media') {
    const header = Buffer.from(content.subarray(0, 32));
    const ascii = header.toString('ascii');
    const mediaSignature = registered.artifactKind === 'audio'
      ? ascii.startsWith('ID3')
        || (header[0] === 0xff && ((header[1] ?? 0) & 0xe0) === 0xe0)
        || (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WAVE')
        || ascii.startsWith('fLaC')
        || ascii.startsWith('OggS')
        || ascii.slice(4, 12).includes('ftyp')
      : ascii.slice(4, 12).includes('ftyp')
        || header.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
        || ascii.startsWith('RIFF');
    if (!mediaSignature) warnings.push('Media signature could not be verified; open it externally to inspect playback.');
  }
  if (registered.validation === 'archive') {
    const header = Buffer.from(content.subarray(0, 16));
    const ascii = header.toString('ascii');
    const archiveSignature = ascii.startsWith('PK\u0003\u0004')
      || (header[0] === 0x1f && header[1] === 0x8b)
      || ascii.startsWith('Rar!')
      || header.subarray(0, 6).equals(Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]))
      || (registered.id === 'tar' && Buffer.from(content.subarray(257, 262)).toString('ascii') === 'ustar');
    if (!archiveSignature) warnings.push('Archive signature could not be verified; contents were not extracted.');
  }
  if (registered.validation === 'generic' && content.byteLength > 0) {
    warnings.push('No structural validator is registered for this file format.');
  }
  if (content.byteLength === 0) warnings.push('Artifact content is empty.');
  return {
    revision,
    valid: errors.length === 0,
    checkedAt: Date.now(),
    errors,
    warnings,
    summary: errors.length > 0
      ? `${errors.length} validation error${errors.length === 1 ? '' : 's'}`
      : warnings.length > 0
        ? `Valid with ${warnings.length} warning${warnings.length === 1 ? '' : 's'}`
        : 'Validation passed',
  };
}

function syncCheckoutRevision(
  scope: ArtifactStorageScope,
  artifact: StoredArtifact,
  origin: ArtifactRevisionOrigin = 'external-edit',
): StoredRevision {
  if (!artifact.checkoutRelativePath) throw new Error(`Artifact ${artifact.id} has no editable checkout`);
  const checkoutPath = join(scope.workspaceRootPath, artifact.checkoutRelativePath);
  if (!existsSync(checkoutPath) || statSync(checkoutPath).isDirectory()) {
    throw new Error(`Artifact checkout is missing: ${artifact.id}`);
  }
  const revision = storeRevision(scope, artifact, readFileSync(checkoutPath), origin);
  if (artifact.draftRevision !== revision.id) {
    artifact.draftRevision = revision.id;
    artifact.previews = [previewFor(artifact.sourcePath, artifact.mimeType, revision.id)];
    artifact.validation = undefined;
    artifact.updatedAt = Date.now();
  }
  return revision;
}

export function listArtifacts(scope: Pick<ArtifactStorageScope, 'workspaceRootPath'>, filter: ArtifactListFilter = {}): ResolvedArtifact[] {
  const statuses = filter.statuses?.length ? new Set(filter.statuses) : undefined;
  return readStore(scope.workspaceRootPath, filter.sessionId).artifacts
    .filter((artifact) => !filter.sessionId || artifact.sessionId === filter.sessionId)
    .filter((artifact) => !statuses || statuses.has(artifact.status))
    .filter(artifact => {
      if (artifact.status !== 'current' || artifact.provenance?.origin !== 'imported' ||
          artifact.title !== basename(artifact.sourcePath)) return true;
      const original = findArtifactRevisionByPath(scope.workspaceRootPath, artifact.sourcePath);
      return !original || original.artifactId === artifact.id || original.revision !== artifact.currentRevision;
    })
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .map((artifact) => resolvedArtifact(scope, artifact));
}

export function getArtifact(scope: Pick<ArtifactStorageScope, 'workspaceRootPath'>, artifactId: string, revisionId?: string, sessionId?: string): ResolvedArtifact {
  const stored = findArtifact(readStore(scope.workspaceRootPath, sessionId), artifactId);
  if (!revisionId) return resolvedArtifact(scope, stored);
  const revision = stored.revisions.find(item => item.id === revisionId);
  if (!revision) throw new Error('Requested Artifact revision is unavailable');
  const activePath = join(scope.workspaceRootPath, revision.relativePath);
  if (!existsSync(activePath)) throw new Error('Requested Artifact revision file is unavailable');
  return { artifact: publicDescriptor(scope, stored), activePath, editablePath: null, viewedRevision: revision.id };
}

/** Recover only the record that owns this immutable on-disk revision path.
 * Old read-as-registration records may point to this revision as their source,
 * so matching a source path, basename or hash alone is insufficient.
 */
export function findArtifactRevisionByPath(workspaceRootPath: string, path: string) {
  const requested = relative(workspaceRootPath, path).replaceAll('\\', '/');
  if (!/(?:^|\/)artifacts\/revisions\//.test(requested)) return undefined;
  const matches = readStore(workspaceRootPath).artifacts.flatMap(artifact =>
    artifact.revisions.filter(revision => revision.relativePath.replaceAll('\\', '/') === requested)
      .map(revision => ({ artifactId: artifact.id, sessionId: artifact.sessionId, revision: revision.id })));
  return matches.length === 1 ? matches[0] : undefined;
}

export function registerCurrentArtifact(
  scope: ArtifactStorageScope,
  input: RegisterCurrentArtifactInput,
): ResolvedArtifact {
  const sourcePath = resolveContentPath(scope, input.sourcePath, 'sourcePath');
  if (!existsSync(sourcePath) || statSync(sourcePath).isDirectory()) {
    throw new Error(`Artifact preview source is not a file: ${sourcePath}`);
  }
  const content = readFileSync(sourcePath);
  const kind = input.kind ?? inferArtifactKind(sourcePath);
  const mimeType = mimeTypeFor(kind, sourcePath, input.mimeType);
  const store = readStore(scope.workspaceRootPath, input.sessionId);
  let artifact = [...store.artifacts].reverse().find((candidate) => (
    candidate.sessionId === input.sessionId
    && resolve(candidate.sourcePath) === resolve(sourcePath)
    && candidate.status === 'current'
  ));
  const now = Date.now();

  if (!artifact) {
    artifact = {
      id: randomUUID(),
      workspaceId: scope.workspaceId,
      sessionId: input.sessionId.trim(),
      title: optionalText(input.title) ?? basename(sourcePath),
      kind,
      engineId: 'native-preview',
      sourcePath,
      mimeType,
      baseRevision: null,
      currentRevision: null,
      draftRevision: null,
      status: 'current',
      capabilities: capabilitiesFor(kind, sourcePath, mimeType),
      previews: [],
      deliverables: [],
      revisions: [],
      checkoutRelativePath: null,
      provenance: {
        origin: 'imported',
        createdAt: now,
      },
      createdAt: now,
      updatedAt: now,
    };
    if (!artifact.sessionId) throw new Error('Artifact sessionId must not be empty');
    store.artifacts.push(artifact);
  }

  const revision = storeRevision(scope, artifact, content, 'external-edit');
  artifact.title = optionalText(input.title) ?? artifact.title;
  artifact.kind = kind;
  artifact.mimeType = mimeType;
  artifact.baseRevision = revision.id;
  if (artifact.currentRevision !== revision.id) artifact.publishedAt = now;
  artifact.currentRevision = revision.id;
  artifact.provenance ??= { origin: 'imported', createdAt: artifact.createdAt };
  artifact.capabilities = capabilitiesFor(kind, sourcePath, mimeType);
  artifact.previews = [previewFor(sourcePath, mimeType, revision.id)];
  artifact.deliverables = [{
    id: `source:${revision.id}`,
    revision: revision.id,
    path: sourcePath,
    mimeType,
  }];
  artifact.validation = undefined;
  artifact.updatedAt = now;
  saveStore(scope.workspaceRootPath, store, artifact.sessionId);
  return resolvedArtifact(scope, artifact);
}

export function putArtifactTextPreview(
  scope: Pick<ArtifactStorageScope, 'workspaceRootPath'>,
  artifactId: string,
  input: {
    revision: string;
    text: string;
    kind?: 'markdown' | 'html' | 'text';
    mimeType?: string;
  },
): ResolvedArtifact {
  const store = readStore(scope.workspaceRootPath);
  const artifact = findArtifact(store, artifactId);
  const revision = activeRevision(artifact);
  if (!revision || revision.id !== input.revision) {
    throw new Error(`Artifact preview revision conflict: expected active ${revision?.id ?? 'none'}, received ${input.revision}`);
  }
  const kind = input.kind ?? 'markdown';
  const extension = kind === 'html' ? '.html' : kind === 'markdown' ? '.md' : '.txt';
  const mimeType = input.mimeType ?? (kind === 'html' ? 'text/html' : kind === 'markdown' ? 'text/markdown' : 'text/plain');
  const relativePath = privateSessionPath(scope.workspaceRootPath, artifact.sessionId, join(PREVIEW_DIR, artifact.id, `${input.revision}${extension}`));
  atomicWriteBuffer(join(scope.workspaceRootPath, relativePath), Buffer.from(input.text, 'utf8'), true);
  const preview: StoredPreview = {
    id: `render:${kind}:${input.revision}`,
    revision: input.revision,
    kind,
    mimeType,
    relativePath,
  };
  artifact.previews = [
    ...artifact.previews.filter((candidate) => candidate.id !== preview.id),
    preview,
  ];
  artifact.updatedAt = Date.now();
  saveStore(scope.workspaceRootPath, store, artifact.sessionId);
  return resolvedArtifact(scope, artifact);
}

export function createArtifactDraft(scope: ArtifactStorageScope, input: CreateArtifactDraftInput): ResolvedArtifact {
  const sourcePath = resolveContentPath(scope, input.sourcePath, 'sourcePath');
  const initialSources = [input.initialPath !== undefined, input.initialText !== undefined, input.initialBase64 !== undefined]
    .filter(Boolean).length;
  if (initialSources > 1) throw new Error('Artifact draft accepts only one initial content source');
  const sourceContent = existsSync(sourcePath) ? readFileSync(sourcePath) : null;
  const content = input.initialPath
    ? readFileSync(resolveContentPath(scope, input.initialPath, 'initialPath'))
    : input.initialText !== undefined
      ? Buffer.from(input.initialText, 'utf8')
      : input.initialBase64 !== undefined
        ? Buffer.from(input.initialBase64, 'base64')
        : sourceContent
          ? sourceContent
          : Buffer.alloc(0);
  const baseRevision = sourceContent ? hashBuffer(sourceContent) : null;
  const now = Date.now();
  const id = randomUUID();
  const engineId = optionalText(input.engineId) ?? 'native-file';
  const mimeType = mimeTypeFor(input.kind, sourcePath, input.mimeType);
  const checkoutRelativePath = privateSessionPath(scope.workspaceRootPath, input.sessionId.trim(), join(CHECKOUT_DIR, id, basename(sourcePath) || 'artifact.bin'));
  const artifact: StoredArtifact = {
    id,
    workspaceId: scope.workspaceId,
    sessionId: input.sessionId.trim(),
    turnId: optionalText(input.turnId),
    title: optionalText(input.title) ?? (basename(sourcePath) || 'Untitled artifact'),
    kind: input.kind,
    engineId,
    sourcePath,
    mimeType,
    baseRevision,
    currentRevision: null,
    draftRevision: null,
    status: 'draft',
    capabilities: capabilitiesFor(input.kind, sourcePath, mimeType),
    previews: [],
    deliverables: [],
    revisions: [],
    checkoutRelativePath,
    provenance: input.provenance
      ? { ...input.provenance, parameters: input.provenance.parameters ? { ...input.provenance.parameters } : undefined }
      : undefined,
    createdAt: now,
    updatedAt: now,
  };
  if (!artifact.sessionId) throw new Error('Artifact sessionId must not be empty');
  atomicWriteBuffer(join(scope.workspaceRootPath, checkoutRelativePath), content, true);
  if (sourceContent) {
    artifact.currentRevision = storeRevision(scope, artifact, sourceContent, 'create').id;
  }
  const revision = storeRevision(scope, artifact, content, 'create');
  artifact.draftRevision = revision.id;
  artifact.previews = [previewFor(artifact.sourcePath, artifact.mimeType, revision.id)];
  const store = readStore(scope.workspaceRootPath, input.sessionId);
  store.artifacts.push(artifact);
  saveStore(scope.workspaceRootPath, store, artifact.sessionId);
  return resolvedArtifact(scope, artifact);
}

export function applyArtifactDraft(
  scope: ArtifactStorageScope,
  artifactId: string,
  input: ApplyArtifactDraftInput,
  sessionId?: string,
): ResolvedArtifact {
  const store = readStore(scope.workspaceRootPath);
  const artifact = findArtifact(store, artifactId);
  assertSession(artifact, sessionId);
  if (artifact.status !== 'draft') throw new Error(`Artifact ${artifactId} must be draft before editing`);
  assertLease(artifact, input.leaseId);
  syncCheckoutRevision(scope, artifact);
  if (artifact.draftRevision !== input.expectedRevision) {
    throw new Error(`Artifact revision conflict: expected ${input.expectedRevision}, found ${artifact.draftRevision}`);
  }
  if (!artifact.capabilities.edit) throw new Error(`Artifact kind ${artifact.kind} is not text-editable`);
  const checkoutPath = join(scope.workspaceRootPath, artifact.checkoutRelativePath!);
  const previous = readFileSync(checkoutPath, 'utf8');
  let next: string;
  switch (input.operation.type) {
    case 'set_text':
      next = input.operation.text;
      break;
    case 'set_json':
      next = `${JSON.stringify(input.operation.value, null, 2)}\n`;
      break;
    case 'replace_text': {
      if (!input.operation.search) throw new Error('replace_text search must not be empty');
      if (!previous.includes(input.operation.search)) throw new Error('replace_text search was not found');
      next = input.operation.replaceAll
        ? previous.split(input.operation.search).join(input.operation.replacement)
        : previous.replace(input.operation.search, input.operation.replacement);
      break;
    }
  }
  atomicWriteBuffer(checkoutPath, Buffer.from(next, 'utf8'), true);
  const revision = storeRevision(scope, artifact, Buffer.from(next, 'utf8'), 'apply');
  artifact.draftRevision = revision.id;
  artifact.previews = [previewFor(artifact.sourcePath, artifact.mimeType, revision.id)];
  artifact.validation = undefined;
  artifact.updatedAt = Date.now();
  saveStore(scope.workspaceRootPath, store, artifact.sessionId);
  return resolvedArtifact(scope, artifact);
}

export function inspectArtifact(
  scope: ArtifactStorageScope,
  artifactId: string,
  options: { sessionId?: string; leaseId?: string } = {},
): ResolvedArtifact {
  const store = readStore(scope.workspaceRootPath);
  const artifact = findArtifact(store, artifactId);
  assertSession(artifact, options.sessionId);
  if (artifact.status === 'draft') {
    assertLease(artifact, options.leaseId);
    syncCheckoutRevision(scope, artifact);
  }
  const revision = activeRevision(artifact);
  if (!revision) throw new Error(`Artifact ${artifactId} has no inspectable revision`);
  const content = readFileSync(join(scope.workspaceRootPath, revision.relativePath));
  artifact.validation = validateContent(artifact.kind, artifact.sourcePath, artifact.mimeType, revision.id, content);
  artifact.updatedAt = Date.now();
  saveStore(scope.workspaceRootPath, store, artifact.sessionId);
  return resolvedArtifact(scope, artifact);
}

export function submitArtifact(
  scope: ArtifactStorageScope,
  artifactId: string,
  options: { expectedRevision?: string; sessionId?: string; leaseId?: string; matchingPdfPath?: string } = {},
): ResolvedArtifact {
  const store = readStore(scope.workspaceRootPath);
  const artifact = findArtifact(store, artifactId);
  assertSession(artifact, options.sessionId);
  if (artifact.status !== 'draft') throw new Error(`Artifact ${artifactId} must be draft before submit`);
  assertLease(artifact, options.leaseId);
  const revision = syncCheckoutRevision(scope, artifact);
  if (options.expectedRevision && revision.id !== options.expectedRevision) {
    throw new Error(`Artifact revision conflict: expected ${options.expectedRevision}, found ${revision.id}`);
  }
  artifact.validation = validateContent(
    artifact.kind,
    artifact.sourcePath,
    artifact.mimeType,
    revision.id,
    readFileSync(join(scope.workspaceRootPath, revision.relativePath)),
  );
  if (!artifact.validation.valid) {
    saveStore(scope.workspaceRootPath, store, artifact.sessionId);
    throw new Error(`Artifact validation failed: ${artifact.validation.errors.join(' ')}`);
  }
  if (options.matchingPdfPath) {
    if (!options.expectedRevision || resolveFileFormat(artifact.sourcePath, artifact.mimeType).id === 'pdf') {
      throw new Error('A PDF preview requires a non-PDF draft and an explicit revision');
    }
    const pdfPath = resolveContentPath(scope, options.matchingPdfPath, 'matchingPdfPath');
    const info = statSync(pdfPath);
    if (!info.isFile() || info.size > 50 * 1024 * 1024 || resolveFileFormat(pdfPath).id !== 'pdf') {
      throw new Error('The matching preview must be a PDF file of at most 50 MiB');
    }
    const pdf = readFileSync(pdfPath);
    const validated = validateContent('pdf', pdfPath, 'application/pdf', revision.id, pdf);
    if (!validated.valid) throw new Error(`PDF preview validation failed: ${validated.errors.join(' ')}`);
    const relativePath = privateSessionPath(scope.workspaceRootPath, artifact.sessionId,
      join(PREVIEW_DIR, artifact.id, `${revision.id}-${hashBuffer(pdf)}.pdf`));
    atomicWriteBuffer(join(scope.workspaceRootPath, relativePath), pdf, true);
    const previewId = `render:pdf:${revision.id}`;
    artifact.previews = [...artifact.previews.filter(preview => preview.id !== previewId), {
      id: previewId, revision: revision.id, kind: 'pdf', mimeType: 'application/pdf', relativePath,
    }];
  }
  artifact.status = 'ready';
  artifact.lease = undefined;
  artifact.updatedAt = Date.now();
  artifact.publishedAt = artifact.updatedAt;
  saveStore(scope.workspaceRootPath, store, artifact.sessionId);
  return resolvedArtifact(scope, artifact);
}

export function reviseArtifact(
  scope: ArtifactStorageScope,
  artifactId: string,
  sessionId?: string,
): ResolvedArtifact {
  const store = readStore(scope.workspaceRootPath);
  const artifact = findArtifact(store, artifactId);
  assertSession(artifact, sessionId);
  if (artifact.status !== 'ready') throw new Error(`Artifact ${artifactId} must be ready before revise`);
  if (artifact.pendingAcceptance && fileHash(artifact.sourcePath) === artifact.pendingAcceptance) {
    throw new Error('Finish the interrupted acceptance before editing this Artifact');
  }
  artifact.status = 'draft';
  artifact.pendingAcceptance = undefined;
  artifact.updatedAt = Date.now();
  saveStore(scope.workspaceRootPath, store, artifact.sessionId);
  return resolvedArtifact(scope, artifact);
}

export function acceptArtifact(
  scope: ArtifactStorageScope,
  artifactId: string,
  sessionId?: string,
  expectedRevision?: string,
): AcceptArtifactResult {
  const store = readStore(scope.workspaceRootPath, sessionId);
  const artifact = findArtifact(store, artifactId);
  assertSession(artifact, sessionId);
  if (expectedRevision !== undefined) {
    if (artifact.status === 'accepted' && artifact.currentRevision === expectedRevision) {
      return { artifact: resolvedArtifact(scope, artifact), accepted: true };
    }
    if (artifact.status !== 'ready' || artifact.draftRevision !== expectedRevision) {
      return { artifact: resolvedArtifact(scope, artifact), accepted: false, reason: 'revision-changed' };
    }
  }
  if (artifact.status !== 'ready') throw new Error(`Artifact ${artifactId} must be ready before accept`);
  const revision = activeRevision(artifact);
  if (!revision || revision.id !== artifact.draftRevision) throw new Error(`Artifact ${artifactId} draft revision is missing`);
  const target = resolveContentPath(scope, artifact.sourcePath, 'sourcePath');
  let actualRevision = fileHash(target);
  const writeAlreadyCompleted = artifact.pendingAcceptance === revision.id && actualRevision === revision.id;
  if (!writeAlreadyCompleted && actualRevision === artifact.baseRevision) {
    const content = readFileSync(join(scope.workspaceRootPath, revision.relativePath));
    if (hashBuffer(content) !== revision.contentHash) throw new Error('Artifact revision contents changed after review');
    artifact.pendingAcceptance = revision.id;
    saveStore(scope.workspaceRootPath, store, artifact.sessionId);
    // Recheck after the manifest write so a change during that write is not overwritten.
    actualRevision = fileHash(target);
    if (actualRevision === artifact.baseRevision) atomicWriteBuffer(target, content, false, artifact.baseRevision === null);
  }
  if (!writeAlreadyCompleted && actualRevision !== artifact.baseRevision) {
    artifact.status = 'conflict';
    artifact.pendingAcceptance = undefined;
    artifact.updatedAt = Date.now();
    artifact.lease = undefined;
    saveStore(scope.workspaceRootPath, store, artifact.sessionId);
    return {
      artifact: resolvedArtifact(scope, artifact),
      accepted: false,
      reason: 'target-changed',
      conflict: { expectedBaseRevision: artifact.baseRevision, actualRevision },
    };
  }
  const acceptedAt = Date.now();
  artifact.status = 'accepted';
  artifact.currentRevision = revision.id;
  artifact.baseRevision = revision.id;
  artifact.acceptedAt = acceptedAt;
  artifact.publishedAt ??= acceptedAt;
  artifact.updatedAt = acceptedAt;
  artifact.lease = undefined;
  artifact.pendingAcceptance = undefined;
  artifact.deliverables = [{
    id: `source:${revision.id}`,
    revision: revision.id,
    path: artifact.sourcePath,
    mimeType: artifact.mimeType,
  }];
  saveStore(scope.workspaceRootPath, store, artifact.sessionId);
  return { artifact: resolvedArtifact(scope, artifact), accepted: true };
}

/** Save the reviewed bytes next to the target without overwriting either file. */
export function saveArtifactCopy(scope: ArtifactStorageScope, artifactId: string, revisionId: string, name: string): string {
  const { artifact, activePath } = getArtifact(scope, artifactId, revisionId);
  if (artifact.status !== 'conflict' || artifact.draftRevision !== revisionId || !activePath) {
    throw new Error('Artifact is no longer in conflict at the reviewed revision');
  }
  if (!name || /[<>:"/\\|?*\x00-\x1f]/.test(name) || /[. ]$/.test(name)
      || extname(name).toLowerCase() !== extname(artifact.sourcePath).toLowerCase()) {
    throw new Error('Enter a valid file name with the original extension');
  }
  const path = resolveContentPath(scope, join(dirname(artifact.sourcePath), name), 'copy');
  const content = readFileSync(activePath);
  const revision = artifact.revisions.find(item => item.id === revisionId)!;
  if (hashBuffer(content) !== revision.contentHash) throw new Error('Artifact revision contents changed after review');
  atomicWriteBuffer(path, content, false, true);
  return path;
}

export function discardArtifact(
  scope: ArtifactStorageScope,
  artifactId: string,
  sessionId?: string,
): ResolvedArtifact {
  const store = readStore(scope.workspaceRootPath);
  const artifact = findArtifact(store, artifactId);
  assertSession(artifact, sessionId);
  if (!['draft', 'ready', 'conflict'].includes(artifact.status)) {
    throw new Error(`Artifact ${artifactId} cannot be discarded from ${artifact.status}`);
  }
  if (artifact.pendingAcceptance && fileHash(artifact.sourcePath) === artifact.pendingAcceptance) {
    throw new Error('Finish the interrupted acceptance before discarding this Artifact');
  }
  artifact.status = 'discarded';
  artifact.pendingAcceptance = undefined;
  artifact.discardedAt = Date.now();
  artifact.updatedAt = artifact.discardedAt;
  artifact.lease = undefined;
  saveStore(scope.workspaceRootPath, store, artifact.sessionId);
  rmSync(draftRecoveryPath(scope.workspaceRootPath, artifact), { force: true });
  return resolvedArtifact(scope, artifact);
}

function draftRecoveryPath(workspaceRootPath: string, artifact: StoredArtifact): string {
  const filename = hashBuffer(Buffer.from(artifact.id)) + '.json';
  return join(workspaceRootPath, privateSessionPath(workspaceRootPath, artifact.sessionId, join('artifacts/recovery', filename)));
}

/** User editing buffer. It never changes a draft revision or the target file. */
export function accessArtifactDraftRecovery(
  scope: Pick<ArtifactStorageScope, 'workspaceRootPath'> & { sessionId: string },
  artifactId: string,
  leaseId: string,
  update?: ArtifactDraftRecovery | null,
): ArtifactDraftRecovery | null {
  validateSessionId(scope.sessionId);
  const artifact = findArtifact(readStore(scope.workspaceRootPath, scope.sessionId), artifactId);
  assertSession(artifact, scope.sessionId);
  const lease = effectiveLease(artifact);
  if (artifact.status !== 'draft' || lease?.owner !== 'user' || lease.id !== leaseId) throw new Error('This editor no longer owns the draft lease');
  const path = draftRecoveryPath(scope.workspaceRootPath, artifact);
  if (update === undefined) {
    if (!existsSync(path)) return null;
    const stored = JSON.parse(readFileSync(path, 'utf8')) as ArtifactDraftRecovery;
    if (typeof stored?.revision !== 'string' || typeof stored.text !== 'string') throw new Error('Invalid draft recovery record');
    return stored;
  }
  if (update === null) {
    rmSync(path, { force: true });
    return null;
  }
  if (typeof update.text !== 'string' || update.revision !== artifact.draftRevision) throw new Error('The underlying draft revision changed');
  atomicWriteBuffer(path, Buffer.from(JSON.stringify({ revision: update.revision, text: update.text })), true);
  return null;
}

export function acquireArtifactLease(
  scope: Pick<ArtifactStorageScope, 'workspaceRootPath'>,
  artifactId: string,
  owner: ArtifactLease['owner'],
  durationMs = DEFAULT_LEASE_MS,
  sessionId?: string,
): ResolvedArtifact {
  const store = readStore(scope.workspaceRootPath);
  const artifact = findArtifact(store, artifactId);
  assertSession(artifact, sessionId);
  if (artifact.status !== 'draft') throw new Error(`Artifact ${artifactId} must be draft before editing`);
  const current = effectiveLease(artifact);
  if (current) throw new Error(`Artifact ${artifactId} is already leased by ${current.owner}`);
  // An earlier lease may have ended after an external checkout edit. Snapshot
  // that edit before giving the next editor a revision for compare-and-swap.
  syncCheckoutRevision({ ...scope, workspaceId: artifact.workspaceId }, artifact);
  const now = Date.now();
  artifact.lease = {
    id: randomUUID(),
    owner,
    ...(owner === 'user' ? { hostEpoch: editorHostEpoch } : {}),
    acquiredAt: now,
    expiresAt: now + Math.min(MAX_LEASE_MS, Math.max(1_000, Math.round(durationMs))),
  };
  artifact.updatedAt = now;
  saveStore(scope.workspaceRootPath, store, artifact.sessionId);
  return resolvedArtifact(scope, artifact);
}

export function releaseArtifactLease(
  scope: Pick<ArtifactStorageScope, 'workspaceRootPath'>,
  artifactId: string,
  leaseId: string,
  sessionId?: string,
): ResolvedArtifact {
  const store = readStore(scope.workspaceRootPath);
  const artifact = findArtifact(store, artifactId);
  assertSession(artifact, sessionId);
  const lease = effectiveLease(artifact);
  if (lease && lease.id !== leaseId) throw new Error(`Artifact ${artifactId} lease token does not match`);
  artifact.lease = undefined;
  artifact.updatedAt = Date.now();
  saveStore(scope.workspaceRootPath, store, artifact.sessionId);
  return resolvedArtifact(scope, artifact);
}
