/**
 * JSONL Session Storage
 *
 * Helpers for reading/writing sessions in JSONL format.
 * Format: Line 1 = SessionHeader, Lines 2+ = StoredMessage (one per line)
 */

import { openSync, readSync, closeSync, readFileSync, createReadStream } from 'fs';
import { createHash } from 'node:crypto';
import { isStoredMessage } from '@phaneris/core/types';
import { SnapshotEncoder, SnapshotDecoder, SnapshotReferenceError, userMessageText } from '@phaneris/core/utils';
import { atomicWriteFileSync } from '../utils/files.ts';
import { open, readFile } from 'fs/promises';
import { dirname } from 'path';
import type { SessionHeader, StoredSession, StoredMessage, SessionTokenUsage } from './types.ts';
import type { PermissionMode } from '../agent/mode-types.ts';
import { isValidSessionId } from './validation.ts';
import { isValidThinkingLevel } from '../agent/thinking-levels.ts';
import { parsePermissionMode } from '../agent/mode-types.ts';
import { toPortablePath, expandPath, normalizePath } from '../utils/paths.ts';
import { debug } from '../utils/debug.ts';
import { safeJsonParse } from '../utils/files.ts';
import { pickSessionFields } from './utils.ts';
import { registerSessionSourceIndex } from './source-index.ts';

// ============================================================
// Session Path Portability
// ============================================================

const SESSION_PATH_TOKEN = '{{SESSION_PATH}}';

/**
 * Replace absolute session directory paths with a portable token.
 * Applied after JSON.stringify so paths embedded anywhere in message content
 * (datatable src, planPath, attachment storedPath, etc.) are made portable.
 */
export function makeSessionPathPortable(jsonLine: string, sessionDir: string): string {
  if (!sessionDir) return jsonLine;
  const normalized = normalizePath(sessionDir);
  let result = jsonLine.replaceAll(normalized, SESSION_PATH_TOKEN);
  // On Windows, also replace JSON-escaped backslash paths
  // (JSON.stringify escapes \ to \\, so C:\foo becomes C:\\foo in JSON strings)
  if (sessionDir !== normalized) {
    const jsonEscaped = sessionDir.replaceAll('\\', '\\\\');
    result = result.replaceAll(jsonEscaped, SESSION_PATH_TOKEN);
  }
  return result;
}

/**
 * Expand the portable session path token back to an absolute path.
 * Applied before JSON.parse so all path references resolve correctly at runtime.
 */
export function expandSessionPath(jsonLine: string, sessionDir: string): string {
  if (!jsonLine.includes(SESSION_PATH_TOKEN)) return jsonLine;
  return jsonLine.replaceAll(SESSION_PATH_TOKEN, normalizePath(sessionDir));
}

function normalizePermissionMode(value: unknown): PermissionMode | undefined {
  if (value === undefined) return undefined;
  const mode = typeof value === 'string' && parsePermissionMode(value);
  if (!mode) throw new Error('Invalid session permission mode');
  return mode;
}

function validateSessionHeader<T extends SessionHeader>(header: T): T {
  if (!header || !isValidSessionId(header.id) || !Number.isFinite(header.createdAt) || !Number.isFinite(header.lastUsedAt)
    || typeof header.workspaceRootPath !== 'string' || !header.workspaceRootPath
    || (header.thinkingLevel !== undefined && !isValidThinkingLevel(header.thinkingLevel))) {
    throw new Error('Invalid session header');
  }
  const permissionMode = normalizePermissionMode(header.permissionMode);
  const previousPermissionMode = normalizePermissionMode(header.previousPermissionMode);
  if (header.workerPermissionMode !== undefined) header.workerPermissionMode = normalizePermissionMode(header.workerPermissionMode) ?? 'safe';

  if (permissionMode) {
    header.permissionMode = permissionMode;
  } else {
    delete (header as Partial<SessionHeader>).permissionMode;
  }

  if (previousPermissionMode) {
    header.previousPermissionMode = previousPermissionMode;
  } else {
    delete (header as Partial<SessionHeader>).previousPermissionMode;
  }

  return header;
}

/**
 * Read only the header (first line) from a session.jsonl file.
 * Uses low-level fs to read minimal bytes for fast list loading.
 */
export function readSessionHeader(sessionFile: string): SessionHeader | null {
  try {
    const fd = openSync(sessionFile, 'r');
    try {
      const chunks: Buffer[] = [];
      for (;;) {
        const buffer = Buffer.allocUnsafe(8192);
        const bytesRead = readSync(fd, buffer, 0, buffer.length, null);
        if (bytesRead === 0) break;
        const chunk = buffer.subarray(0, bytesRead);
        const newline = chunk.indexOf(10);
        chunks.push(newline < 0 ? chunk : chunk.subarray(0, newline));
        if (newline >= 0) break;
      }
      return parseHeaderChunks(chunks, sessionFile);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    debug('[jsonl] Failed to read session header:', sessionFile, error);
    return null;
  }
}

// Decode once so a UTF-8 character split across reads is preserved.
function parseHeaderChunks(chunks: Buffer[], sessionFile: string): SessionHeader {
  const firstLine = (chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks)).toString('utf-8');
  const parsed = safeJsonParse(expandSessionPath(firstLine, dirname(sessionFile))) as SessionHeader;
  return validateSessionHeader(parsed);
}

/**
 * Read full session from JSONL file.
 * Parses header and all message lines.
 */
export function readSessionJsonl(sessionFile: string, options?: { strict?: boolean }): StoredSession | null {
  try {
    const content = readFileSync(sessionFile, 'utf-8');
    const lines = nonEmptyLines(content);

    const firstLine = lines.next().value;
    if (!firstLine) return null;

    const sessionDir = dirname(sessionFile);
    const header = validateSessionHeader(
      safeJsonParse(expandSessionPath(firstLine, sessionDir)) as SessionHeader
    );
    // Parse messages resiliently: skip lines that fail to parse (e.g. truncated by crash)
    // rather than losing the entire session's messages.
    // Expand session path tokens before parsing so embedded paths resolve correctly.
    const messages = parseMessagesResilient(lines, sessionDir, options?.strict);

    return restoreSessionJsonl(header, messages);
  } catch (error) {
    // Strict read-only consumers reject the whole source as unreadable. Ordinary
    // reads still surface broken references to prevent an incomplete rewrite.
    if (error instanceof SnapshotReferenceError && !options?.strict) throw error;
    debug('[jsonl] Failed to read session:', sessionFile, error);
    return null;
  }
}

/** Cold interactive reads release raw file blocks as each message is decoded. */
export async function readSessionJsonlAsync(sessionFile: string): Promise<StoredSession | null> {
  try {
    const stream = createReadStream(sessionFile, { encoding: 'utf8' });
    const decoder = new SnapshotDecoder();
    const directory = dirname(sessionFile);
    const messages: StoredMessage[] = [];
    const fragments: string[] = [];
    let header: SessionHeader | undefined;
    const consume = (line: string) => {
      if (!line.length) return;
      if (!header) {
        header = validateSessionHeader(safeJsonParse(expandSessionPath(line, directory)) as SessionHeader);
        return;
      }
      const message = parseSessionMessage(decoder, line, directory);
      if (message) messages.push(message);
    };
    for await (const chunk of stream) {
      const text = chunk as string;
      let start = 0;
      for (let end = text.indexOf('\n'); end >= 0; end = text.indexOf('\n', start)) {
        const part = text.slice(start, end);
        if (fragments.length) {
          fragments.push(part);
          consume(fragments.join(''));
          fragments.length = 0;
        } else {
          consume(part);
        }
        start = end + 1;
      }
      if (start < text.length) fragments.push(text.slice(start));
    }
    if (fragments.length) consume(fragments.join(''));
    return header ? restoreSessionJsonl(header, messages) : null;
  } catch (error) {
    if (error instanceof SnapshotReferenceError) throw error;
    debug('[jsonl] Failed to read session:', sessionFile, error);
    return null;
  }
}

function restoreSessionJsonl(header: SessionHeader, messages: StoredMessage[]): StoredSession {
  const workingDirectory = header.workingDirectory === 'none' ? 'none' : header.workingDirectory ? expandPath(header.workingDirectory) : undefined;
  return {
    ...pickSessionFields(header),
    workspaceRootPath: expandPath(header.workspaceRootPath),
    workingDirectory,
    sdkCwd: header.sdkCwd ? expandPath(header.sdkCwd) : undefined,
    messages,
    tokenUsage: header.tokenUsage,
  } as StoredSession;
}

/**
 * Write session to JSONL format using atomic write (write-to-temp-then-rename).
 * Prevents file corruption if the process crashes mid-write: either the old
 * file remains intact or the new file is fully written. Never a partial file.
 *
 * Line 1: Header with pre-computed metadata
 * Lines 2+: Messages (one per line)
 */
export function writeSessionJsonl(sessionFile: string, session: StoredSession): void {
  if (!session.messages.every(isStoredMessage)) throw new Error('Malformed session message');
  const header = createSessionHeader(session);
  const sessionDir = dirname(sessionFile);
  const encoder = new SnapshotEncoder(value => createHash('sha256').update(value).digest('hex'));

  const lines = [
    makeSessionPathPortable(JSON.stringify(header), sessionDir),
    ...session.messages.map(m => makeSessionPathPortable(JSON.stringify(encoder.encode(m)), sessionDir)),
  ];

  // M-23: session transcripts are private — owner read/write only. The shared
  // atomic helper writes a process-unique temp file and renames over the target
  // without the old unlink gap, so a crash cannot leave a missing transcript.
  atomicWriteFileSync(sessionFile, lines.join('\n') + '\n', { mode: 0o600 });
  // Atomic persistence already owns the encoded lines. Publish locators from
  // that pass so the next precise read need not parse the rewritten transcript.
  let offset = Buffer.byteLength(lines[0]!) + 1;
  registerSessionSourceIndex(sessionFile, header, session.messages.map((message, index) => {
    const line = lines[index + 1]!, length = Buffer.byteLength(line);
    const entry = { id: message.id, offset, length, version: createHash('sha256').update(line).digest('hex') };
    offset += length + 1; return entry;
  }));
}

/**
 * Create a SessionHeader from a StoredSession.
 * Pre-computes messageCount, preview, and lastMessageRole for fast list loading.
 * Uses pickSessionFields() to ensure all persistent fields are included.
 */
export function createSessionHeader(session: StoredSession): SessionHeader {
  return {
    ...pickSessionFields(session),
    // Path conversion for portability
    workspaceRootPath: toPortablePath(session.workspaceRootPath),
    // Override lastUsedAt with current timestamp (save time, not original)
    lastUsedAt: Date.now(),
    // Pre-computed fields
    messageCount: session.messages.length,
    lastMessageRole: extractLastMessageRole(session.messages),
    preview: extractPreview(session.messages),
    tokenUsage: session.tokenUsage,
    lastFinalMessageId: extractLastFinalMessageId(session.messages),
  } as SessionHeader;
}

/**
 * Extract the role of the last message for badge display.
 * Only returns roles that are meaningful for UI display (user, assistant, plan, tool, error).
 */
function extractLastMessageRole(messages: StoredMessage[]): SessionHeader['lastMessageRole'] {
  const lastMessage = messages[messages.length - 1];
  if (!lastMessage) return undefined;
  // Map message types to the subset we care about for display
  const role = lastMessage.type;
  if (role === 'user' || role === 'assistant' || role === 'plan' || role === 'tool' || role === 'error') {
    return role;
  }
  return undefined;
}

/**
 * Extract the ID of the last final (non-intermediate) assistant message.
 * Used for unread detection in session list without loading all messages.
 */
function extractLastFinalMessageId(messages: StoredMessage[]): string | undefined {
  // Walk backwards to find the last assistant message that isn't intermediate
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg?.type === 'assistant' && !msg.isIntermediate) {
      return msg.id;
    }
  }
  return undefined;
}

/**
 * Extract preview from first user message.
 * Sanitizes by stripping special blocks and normalizing whitespace.
 * Returns first 150 chars.
 */
function extractPreview(messages: StoredMessage[]): string | undefined {
  const firstUserMessage = messages.find(m => m.type === 'user');
  if (!firstUserMessage) return undefined;

  // Sanitize: strip special blocks, tags, and bracket mentions, normalize whitespace
  const sanitized = userMessageText(firstUserMessage)
    .replace(/<edit_request>[\s\S]*?<\/edit_request>/g, '') // Strip entire edit_request blocks
    .replace(/<[^>]+>/g, '')     // Strip remaining XML/HTML tags
    .replace(/\[skill:(?:[\w-]+:)?[\w-]+\]/g, '')   // Strip [skill:...] mentions
    .replace(/\[source:[\w-]+\]/g, '')              // Strip [source:...] mentions
    .replace(/\[file:[^\]]+\]/g, '')                // Strip [file:...] mentions
    .replace(/\[folder:[^\]]+\]/g, '')              // Strip [folder:...] mentions
    .replace(/\s+/g, ' ')        // Collapse whitespace (including newlines)
    .trim();

  return sanitized.substring(0, 150) || undefined;
}

/**
 * Async version of readSessionHeader for parallel I/O.
 * Uses fs/promises for non-blocking reads.
 */
export async function readSessionHeaderAsync(sessionFile: string): Promise<SessionHeader | null> {
  try {
    const handle = await open(sessionFile, 'r');
    try {
      const chunks: Buffer[] = [];
      for (;;) {
        const buffer = Buffer.allocUnsafe(8192);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
        if (bytesRead === 0) break;
        const chunk = buffer.subarray(0, bytesRead);
        const newline = chunk.indexOf(10);
        chunks.push(newline < 0 ? chunk : chunk.subarray(0, newline));
        if (newline >= 0) break;
      }
      return parseHeaderChunks(chunks, sessionFile);
    } finally {
      await handle.close();
    }
  } catch (error) {
    debug('[jsonl] Failed to read session header async:', sessionFile, error);
    return null;
  }
}

/**
 * Read only messages from a JSONL file (skips header).
 * Used for lazy loading when session is selected.
 * Resilient to corrupted/truncated lines (skips them instead of failing entirely).
 */
export function readSessionMessages(sessionFile: string): StoredMessage[] {
  try {
    const content = readFileSync(sessionFile, 'utf-8');
    const lines = nonEmptyLines(content);
    lines.next(); // Header
    return parseMessagesResilient(lines, dirname(sessionFile));
  } catch (error) {
    if (error instanceof SnapshotReferenceError) throw error;
    debug('[jsonl] Failed to read session messages:', sessionFile, error);
    return [];
  }
}

/**
 * Parse message lines resiliently: skip lines that fail JSON.parse
 * (e.g. truncated by a crash mid-write) rather than losing all messages.
 */
function* nonEmptyLines(content: string): Generator<string> {
  let start = 0;
  while (start < content.length) {
    const newline = content.indexOf('\n', start);
    const end = newline < 0 ? content.length : newline;
    if (end > start) yield content.slice(start, end);
    start = end + 1;
  }
}

function parseMessagesResilient(lines: Iterable<string>, sessionDir: string, strict = false): StoredMessage[] {
  const messages: StoredMessage[] = [];
  const decoder = new SnapshotDecoder();
  for (const line of lines) {
    const message = parseSessionMessage(decoder, line, sessionDir, strict);
    if (message) messages.push(message);
  }
  return messages;
}

function parseSessionMessage(decoder: SnapshotDecoder, line: string, sessionDir: string, strict = false): StoredMessage | undefined {
  try {
    const message = decoder.decode<StoredMessage>(JSON.parse(expandSessionPath(line, sessionDir)));
    if (!isStoredMessage(message)) throw new SnapshotReferenceError('Invalid message in session snapshot');
    return message;
  } catch (error) {
    // A broken shared reference must fail the read so a later save cannot erase evidence.
    if (strict || error instanceof SnapshotReferenceError) throw error;
    debug('[jsonl] Skipping corrupted message line (truncated?):', line.substring(0, 100));
  }
}
