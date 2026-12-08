/** Repair attempts allowed when a task omits max_iterations. */
export const DEFAULT_REPAIR_ATTEMPTS = 3
export const MAX_REPAIR_ATTEMPTS_CAP = 10

export function getRepairAttemptLimit(configured?: number): number {
  if (configured === undefined || !Number.isFinite(configured)) return DEFAULT_REPAIR_ATTEMPTS
  return Math.min(MAX_REPAIR_ATTEMPTS_CAP, Math.max(0, Math.floor(configured)))
}
