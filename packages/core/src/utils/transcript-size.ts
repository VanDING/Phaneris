import type { Message } from '../types/index.ts'

/** Estimate the reachable transcript, including nested tool input and shared snapshots. */
export function estimateTranscriptBytes(messages: readonly Message[]): number {
  const seen = new Set<object>()
  const pending: unknown[] = [messages]
  let bytes = 0
  while (pending.length) {
    const value = pending.pop()
    if (typeof value === 'string') {
      bytes += 16 + value.length * 2
      continue
    }
    if (value === null || typeof value !== 'object' || seen.has(value)) continue
    seen.add(value)
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
      const buffer = ArrayBuffer.isView(value) ? value.buffer : value
      if (buffer !== value && !seen.has(buffer)) {
        seen.add(buffer)
        bytes += buffer.byteLength
      } else if (buffer === value) {
        bytes += buffer.byteLength
      }
      bytes += 48
    } else if (Array.isArray(value)) {
      bytes += 32 + value.length * 8
      for (const item of value) pending.push(item)
    } else {
      bytes += 192
      for (const child of Object.values(value)) {
        bytes += 16
        pending.push(child)
      }
    }
  }
  return bytes
}
