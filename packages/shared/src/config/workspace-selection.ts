/** workspace-selection ownership. config.json writes belong exclusively to repository.ts. */

import { existsSync, realpathSync, statSync } from 'fs';

import { resolve, basename } from 'path';

import { getCredentialManager } from '../credentials/index.ts';

import { getOrCreateLatestSession, type SessionConfig } from '../sessions/index.ts';

import { loadWorkspaceConfig, createWorkspaceAtPath } from '../workspaces/storage.ts';

import { findIconFile } from '../utils/icon.ts';

import { extractWorkspaceSlugFromPath } from '../utils/workspace-slug.ts';

import { type Workspace } from '@phaneris/core/types';

import { loadStoredConfig, saveConfig } from './repository.ts';

import { stripRemoteServerToken } from './persisted-normalize.ts';

import { type PersistedRemoteServer } from './persisted-types.ts';

// ============================================
// Workspace Management Functions
// ============================================

/**
 * Find workspace icon file at workspace_root/icon.*
 * Returns absolute path to icon file if found, null otherwise
 */
export function findWorkspaceIcon(rootPath: string): string | null {
  return findIconFile(rootPath) ?? null;
}

export function getWorkspaces(): Workspace[] {
  const config = loadStoredConfig();
  const workspaces = config?.workspaces || [];

  // Resolve workspace names from folder config and local icons
  return workspaces.flatMap((w): Workspace[] => {
    // Read name from workspace folder config (single source of truth)
    const wsConfig = loadWorkspaceConfig(w.rootPath);
    if (!wsConfig || wsConfig.id !== w.id) {
      console.error('Workspace unavailable or invalid, skipping:', w.rootPath);
      return [];
    }
    const name = wsConfig.name || basename(w.rootPath) || 'Untitled';

    // If workspace has a stored iconUrl that's a remote URL, use it
    // Otherwise check for local icon file
    let iconUrl = w.iconUrl;
    if (!iconUrl || (!iconUrl.startsWith('http://') && !iconUrl.startsWith('https://'))) {
      const localIcon = findWorkspaceIcon(w.rootPath);
      if (localIcon) {
        // Convert absolute path to file:// URL for Electron renderer
        // Append mtime as cache-buster so UI refreshes when icon changes
        try {
          const mtime = statSync(localIcon).mtimeMs;
          iconUrl = `file://${localIcon}?t=${mtime}`;
        } catch {
          iconUrl = `file://${localIcon}`;
        }
      }
    }

    const slug = extractWorkspaceSlugFromPath(w.rootPath, w.id);
    return [{ ...w, name, slug, iconUrl }];
  });
}

export function getActiveWorkspace(): Workspace | null {
  const config = loadStoredConfig();
  const workspaces = getWorkspaces();
  return workspaces.find(w => w.id === config?.activeWorkspaceId) ?? workspaces[0] ?? null;
}

/**
 * Find a workspace by name (case-insensitive) or ID.
 * Useful for CLI -w flag to specify workspace.
 */
export function getWorkspaceByNameOrId(nameOrId: string): Workspace | null {
  const workspaces = getWorkspaces();
  return workspaces.find(w =>
    w.id === nameOrId ||
    w.name.toLowerCase() === nameOrId.toLowerCase()
  ) || null;
}

// Process-local cache so synchronous main/preload paths can read a token that
// lives in the encrypted vault without exposing it to config.json.
const remoteServerTokenCache = new Map<string, string>()

/** Synchronous cache read for preload/IPC paths. Hydrated at startup or by set/get. */
export function getRemoteServerTokenSync(workspaceId: string): string | undefined {
  return remoteServerTokenCache.get(workspaceId)
}

export async function getRemoteServerToken(workspaceId: string): Promise<string | null> {
  const cached = remoteServerTokenCache.get(workspaceId)
  if (cached) return cached
  const credential = await getCredentialManager().get({ type: 'remote_server_token', workspaceId })
  if (credential?.value) {
    remoteServerTokenCache.set(workspaceId, credential.value)
    return credential.value
  }
  return null
}

export async function setRemoteServerToken(workspaceId: string, token: string): Promise<void> {
  await getCredentialManager().set({ type: 'remote_server_token', workspaceId }, { value: token })
  remoteServerTokenCache.set(workspaceId, token)
}

export async function deleteRemoteServerToken(workspaceId: string): Promise<void> {
  await getCredentialManager().delete({ type: 'remote_server_token', workspaceId }, { throwOnError: true })
  remoteServerTokenCache.delete(workspaceId)
}

/** Populate the sync cache for all configured remote workspaces. */
export async function hydrateRemoteServerTokenCache(): Promise<number> {
  let hydrated = 0
  for (const workspace of getWorkspaces()) {
    if (!workspace.remoteServer) continue
    if (await getRemoteServerToken(workspace.id)) hydrated += 1
  }
  return hydrated
}

export async function updateWorkspaceRemoteServer(
  workspaceId: string,
  remoteServer: { url: string; token?: string; remoteWorkspaceId: string; allowInsecureTls?: boolean },
): Promise<void> {
  const config = loadStoredConfig()
  if (!config) return
  const ws = config.workspaces.find(w => w.id === workspaceId)
  if (!ws || !getWorkspaces().some(w => w.id === workspaceId)) throw new Error('Workspace not found')

  if (remoteServer.token) {
    await setRemoteServerToken(workspaceId, remoteServer.token)
  }

  ws.remoteServer = stripRemoteServerToken(remoteServer) as PersistedRemoteServer
  saveConfig(config)
}

export function setActiveWorkspace(workspaceId: string): void {
  const config = loadStoredConfig();
  if (!config) return;

  const workspace = getWorkspaces().find(w => w.id === workspaceId);
  if (!workspace) return;

  config.activeWorkspaceId = workspaceId;
  saveConfig(config);
}

/**
 * Atomically switch to a workspace and load/create a session.
 * This prevents race conditions by doing both operations together.
 *
 * @param workspaceId The ID of the workspace to switch to
 * @returns The workspace and session, or null if workspace not found
 */
export async function switchWorkspaceAtomic(workspaceId: string): Promise<{ workspace: Workspace; session: SessionConfig } | null> {
  const config = loadStoredConfig();
  if (!config) return null;
  const workspace = getWorkspaces().find(w => w.id === workspaceId);
  if (!workspace) return null;
  const session = await getOrCreateLatestSession(workspace.rootPath);
  config.activeWorkspaceId = workspaceId;
  config.workspaces.find(w => w.id === workspaceId)!.lastAccessedAt = Date.now();
  saveConfig(config);
  return { workspace, session };
}

/**
 * Add a workspace to the global config.
 * @param workspace - Workspace data (must include rootPath)
 */
export async function addWorkspace(
  workspace: Pick<Workspace, 'name' | 'rootPath'>,
  remoteServer?: Parameters<typeof updateWorkspaceRemoteServer>[1],
): Promise<Workspace> {
  const canonical = (p: string) => existsSync(p) ? realpathSync.native(p) : resolve(p)
  const rootPath = canonical(workspace.rootPath)
  const config = loadStoredConfig()
  if (!config) throw new Error('No config found')
  const existing = config.workspaces.find(w => canonical(w.rootPath) === rootPath)
  const local = loadWorkspaceConfig(rootPath)
  if (existing && local?.id !== existing.id) throw new Error('Workspace does not match its registration')
  const { id } = local ?? createWorkspaceAtPath(rootPath, workspace.name)
  if (!existing && config.workspaces.some(w => w.id === id)) throw new Error('Workspace identity already registered at another path')

  // Publish a remote workspace only after its credential is safely stored.
  if (remoteServer?.token) await setRemoteServerToken(id, remoteServer.token)
  const current = remoteServer?.token ? loadStoredConfig() : config
  if (!current || (current !== config && (loadWorkspaceConfig(rootPath)?.id !== id
    || current.workspaces.find(w => w.id === id)?.rootPath !== existing?.rootPath))) {
    throw new Error('Workspace changed while connecting')
  }
  const result: Workspace = {
    ...existing, id, rootPath, name: workspace.name, slug: extractWorkspaceSlugFromPath(rootPath, id),
    createdAt: existing?.createdAt ?? Date.now(),
    ...(remoteServer && { remoteServer: stripRemoteServerToken(remoteServer) }),
  }
  if (existing) current.workspaces[current.workspaces.findIndex(w => w.id === id)] = result
  else current.workspaces.push(result)
  if (current.workspaces.length === 1) current.activeWorkspaceId = id
  saveConfig(current)
  return result
}

export async function removeWorkspace(workspaceId: string): Promise<boolean> {
  const config = loadStoredConfig();
  if (!config) return false;

  const index = config.workspaces.findIndex(w => w.id === workspaceId);
  if (index === -1) return false;

  config.workspaces.splice(index, 1);

  // If we removed the active workspace, switch to first available
  if (config.activeWorkspaceId === workspaceId) {
    config.activeWorkspaceId = config.workspaces[0]?.id || null;
  }

  // Clean up credential store credentials for this workspace, including the
  // remote-server token cache entry.
  const manager = getCredentialManager();
  await manager.deleteWorkspaceCredentials(workspaceId, { throwOnError: true });
  saveConfig(config);
  remoteServerTokenCache.delete(workspaceId);

  return true;
}
