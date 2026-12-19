// Vendored from @tencent-weixin/openclaw-weixin@2.4.4 (MIT, Copyright (C) 2026 Tencent).
// See ../LICENSE and ../README.md (paths relative to ilink/) for license text and local adaptations.

import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ensureStateDir, ensureStateRootDir, resolveStateDir } from './state-dir';

/** Shape of the persisted sync buffer file. */
export interface SyncBufData {
  get_updates_buf: string;
}

/**
 * Build the filesystem path for an account's sync-buf persistence file.
 * The file is stored under the shared state directory (see {@link resolveStateDir})
 * or under the workspace-scoped state root when `stateRoot` is provided.
 */
export function getSyncBufFilePath(accountId: string, stateRoot?: string): string {
  return join(stateRoot ?? resolveStateDir(), `sync-buf-${accountId}.sync.json`);
}

/**
 * Load the persisted `get_updates_buf` cursor for the given file path.
 */
export function loadGetUpdatesBuf(filePath: string): string | undefined {
  if (existsSync(filePath)) {
    try {
      const raw = readFileSync(filePath, 'utf-8');
      const data = JSON.parse(raw) as SyncBufData;
      if (typeof data.get_updates_buf === 'string') {
        return data.get_updates_buf;
      }
    } catch {
      // malformed — fall through
    }
  }

  return undefined;
}

/**
 * Persist the `get_updates_buf` cursor so it survives restarts.
 *
 * @param filePath — path produced by {@link getSyncBufFilePath}
 * @param getUpdatesBuf — the opaque cursor string to store
 * @param stateRoot — optional workspace-scoped state root; when provided the
 *                    root directory is created 0700 before the write (the
 *                    file itself lives in that directory).
 */
export function saveGetUpdatesBuf(
  filePath: string,
  getUpdatesBuf: string,
  stateRoot?: string,
): void {
  if (stateRoot) {
    ensureStateRootDir(stateRoot);
  } else {
    ensureStateDir();
  }
  const data: SyncBufData = { get_updates_buf: getUpdatesBuf };
  writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

/**
 * Clear the cursor owned by this account.
 */
export function clearSyncBuf(accountId: string, stateRoot?: string): void {
  try { unlinkSync(getSyncBufFilePath(accountId, stateRoot)); } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
}
