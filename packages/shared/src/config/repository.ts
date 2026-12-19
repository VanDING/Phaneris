/** repository ownership. config.json writes belong exclusively to repository.ts. */

import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { initializeDocs } from '../docs/index.ts';
import { expandPath, toPortablePath } from '../utils/paths.ts';
import { atomicWriteFileSync, readJsonFileSync } from '../utils/files.ts';
import { CONFIG_DIR } from './paths.ts';
import { ensureConfigDefaults } from './defaults.ts';
import { ensureToolIcons } from './bundled-assets.ts';
import type { PersistedRemoteServer, StoredConfig } from './persisted-types.ts';
import { stripRemoteServerToken } from './persisted-normalize.ts';

const CONFIG_FILE = join(CONFIG_DIR, 'config.json');

let configDirInitialized = false;

export function ensureConfigDir(): void {
  if (configDirInitialized) return;

  if (!existsSync(CONFIG_FILE)) resetProfile();

  // Initialize bundled docs (creates ~/.phaneris/docs/ with sources.md, agents.md, permissions.md)
  initializeDocs();

  // Initialize config defaults
  ensureConfigDefaults();

  // Initialize tool icons (CLI tool icons for turn card display)
  ensureToolIcons();

  configDirInitialized = true;
}

export function loadStoredConfig(): StoredConfig | null {
  if (!existsSync(CONFIG_FILE)) return null;
  const config = readJsonFileSync<StoredConfig>(CONFIG_FILE);
  if (!Array.isArray(config?.workspaces)) throw new Error('Invalid workspace list in ' + CONFIG_FILE);
  const ids = new Set<string>();
  for (const workspace of config.workspaces) {
    if (typeof workspace?.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(workspace.id) || ids.has(workspace.id) ||
        typeof workspace.rootPath !== 'string' || !workspace.rootPath.trim() ||
        (workspace.remoteServer && 'token' in workspace.remoteServer)) {
      throw new Error('Invalid workspace registration in ' + CONFIG_FILE);
    }
    ids.add(workspace.id);
    workspace.rootPath = expandPath(workspace.rootPath);
  }
  return config;
}

export function resetProfile(): void {
  saveConfig({ workspaces: [], activeWorkspaceId: null, activeSessionId: null });
}

export function saveConfig(config: StoredConfig): void {
  mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });

  // Convert paths to portable form (~ prefix) for cross-machine compatibility
  const storageConfig = {
    ...config,
    workspaces: config.workspaces.map(ws => ({
      ...ws,
      rootPath: toPortablePath(ws.rootPath),
      // Defense in depth: tokens live in the encrypted vault, never config.json.
      ...(ws.remoteServer
        ? { remoteServer: stripRemoteServerToken(ws.remoteServer) as PersistedRemoteServer }
        : {}),
    })),
  };

  atomicWriteFileSync(CONFIG_FILE, JSON.stringify(storageConfig, null, 2), { mode: 0o600 });
}

export function getConfigPath(): string {
  return CONFIG_FILE;
}
