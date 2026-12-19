/**
 * Centralized path configuration for Phaneris.
 *
 * Every application-owned path is derived here from one root, so the desktop
 * app, the CLI, the standalone server, workers and the credential store cannot
 * disagree about where state lives. Import these constants instead of joining
 * `homedir()` with a directory literal: a hardcoded root somewhere else is a
 * bug that only surfaces when the root moves.
 *
 * Root resolution:
 *   1. `PHANERIS_CONFIG_DIR` when set to a non-empty value
 *   2. otherwise `~/.phaneris`
 *
 * Multi-instance development sets `PHANERIS_CONFIG_DIR` to `~/.phaneris-1`,
 * `~/.phaneris-2`, … so several instances run side by side with separate state.
 */

import { homedir } from 'os';
import { join } from 'path';

import { DATA_DIR_NAME, ENV_PREFIX } from '../identity.generated.ts';

/**
 * Default directory name under the home directory — the fallback that
 * `resolveConfigDir` joins onto `home`. Re-exported (this repo's equivalent of
 * the upstream `DEFAULT_CONFIG_DIR_NAME`) so path consumers can read the default
 * root name from the same module as the resolver.
 */
export { DATA_DIR_NAME };

/** Environment variable that overrides the application data root. */
export const CONFIG_DIR_ENV_VAR = `${ENV_PREFIX}CONFIG_DIR`;

/**
 * Resolve the application data root: a non-empty `PHANERIS_CONFIG_DIR` wins
 * (trimmed), otherwise `<home>/.phaneris`.
 *
 * Pure — both inputs are injected — so call sites can be tested without
 * mutating `process.env`, and nothing here can warn, cache or otherwise differ
 * between two evaluations with the same arguments.
 */
export function resolveConfigDir(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  const configured = env[CONFIG_DIR_ENV_VAR];
  const override = configured?.trim();
  return override ? override : join(home, DATA_DIR_NAME);
}

/** Root of all application-owned state. Resolved once at module load. */
export const CONFIG_DIR = resolveConfigDir();

/** App-level configuration (`config.json`). */
export const CONFIG_FILE = join(CONFIG_DIR, 'config.json');

/** App-level user preferences (`preferences.json`). */
export const PREFERENCES_FILE = join(CONFIG_DIR, 'preferences.json');

/** AES-256-GCM encrypted credential vault. */
export const CREDENTIALS_FILE = join(CONFIG_DIR, 'credentials.enc');

/** Optional key file used when no OS keychain provider is available. */
export const CREDENTIALS_KEY_FILE = join(CONFIG_DIR, 'credentials.key');

/** Workspace tree: `workspaces/{workspaceId}/…` for every workspace. */
export const WORKSPACES_DIR = join(CONFIG_DIR, 'workspaces');

/** Synced bundled documentation. */
export const DOCS_DIR = join(CONFIG_DIR, 'docs');

/** Synced bundled release notes. */
export const RELEASE_NOTES_DIR = join(CONFIG_DIR, 'release-notes');

/** App-level default permission sets. */
export const PERMISSIONS_DIR = join(CONFIG_DIR, 'permissions');

/** User-owned themes. The app ensures this directory exists and never writes into it. */
export const THEMES_DIR = join(CONFIG_DIR, 'themes');

/** Synced tool icon assets and their mapping file. */
export const TOOL_ICONS_DIR = join(CONFIG_DIR, 'tool-icons');

/** Log directory for main-process, server and audit logs. */
export const LOGS_DIR = join(CONFIG_DIR, 'logs');

/** Workspace-scoped root for one workspace. */
export function workspaceDir(workspaceId: string): string {
  return join(WORKSPACES_DIR, workspaceId);
}
