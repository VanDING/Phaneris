/**
 * Status Validation
 *
 * Runtime validation for session status IDs.
 * Ensures sessions always have valid status references.
 */

import { isValidStatusId, loadStatusConfig } from './storage.ts';

/** Reuse one config snapshot during a workspace's session listing. */
export function createSessionStatusValidator(workspaceRootPath: string): (status: string | undefined) => string {
  let statusIds: ReadonlySet<string> | undefined;
  return status => {
    if (status) statusIds ??= new Set(loadStatusConfig(workspaceRootPath).statuses.map(item => item.id));
    return validateSessionStatus(workspaceRootPath, status, statusIds);
  };
}

/**
 * Validate and normalize a session's status
 * If invalid or undefined, returns 'todo' as fallback
 *
 * @param workspaceRootPath - Workspace root path
 * @param sessionStatus - Status ID to validate
 * @param statusIds - Optional snapshot of the workspace's configured IDs
 * @returns Valid status ID (or 'todo' fallback)
 */
export function validateSessionStatus(
  workspaceRootPath: string,
  sessionStatus: string | undefined,
  statusIds?: ReadonlySet<string>,
): string {
  // Default to 'todo' if undefined
  if (!sessionStatus) {
    return 'todo';
  }

  // Check if status exists in workspace config
  if (statusIds?.has(sessionStatus) ?? isValidStatusId(workspaceRootPath, sessionStatus)) {
    return sessionStatus;
  }

  // Invalid status - log warning and fallback to 'todo'
  console.warn(
    `[validateSessionStatus] Invalid status '${sessionStatus}' for workspace, ` +
    `falling back to 'todo'. The status may have been deleted.`
  );

  return 'todo';
}
