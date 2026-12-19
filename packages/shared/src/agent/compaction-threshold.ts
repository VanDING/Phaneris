export type CompactionThreshold = { percent: number } | null;

export function isCompactionThreshold(value: unknown): value is CompactionThreshold {
  if (value === null) return true;
  if (!value || typeof value !== 'object' || !('percent' in value)) return false;
  return typeof value.percent === 'number' && Number.isInteger(value.percent) && value.percent >= 1 && value.percent <= 99;
}

export function effectiveCompactionReserve(contextWindow: number, sdkReserve: number, threshold?: CompactionThreshold): number {
  if (threshold == null) return sdkReserve;
  const tokens = Math.floor(contextWindow * threshold.percent / 100);
  return Math.max(sdkReserve, contextWindow - tokens);
}
