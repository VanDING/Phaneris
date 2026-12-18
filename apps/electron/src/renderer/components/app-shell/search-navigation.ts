import { userMessageText } from '@phaneris/core/utils'
import type { Turn } from '@phaneris/ui'

/** The same key identifies a transcript row, its DOM ref and its search matches. */
export function getTurnKey(turn: Turn): string {
  if (turn.type === 'user') return `user-${turn.message.id}`
  if (turn.type === 'system') return `system-${turn.message.id}`
  if (turn.type === 'auth-request') return `auth-${turn.message.id}`
  return `turn-${turn.turnId}-${turn.timestamp}`
}

function turnSearchText(turn: Turn): string {
  if (turn.type === 'assistant') return turn.response?.text ?? ''
  if (turn.type === 'system') return turn.message.content
  if (turn.type !== 'user') return ''

  const content: unknown = turn.message.content
  if (typeof content === 'string') return userMessageText(turn.message)
  // Older transcripts may still contain separate text and attachment blocks.
  if (!Array.isArray(content)) return ''
  return content.filter(block => block?.type === 'text').map(block => block.text || '').join('\n')
}

/** Non-overlapping occurrences in display order, indexed separately within each turn. */
export function findTurnMatches(turns: readonly Turn[], query: string) {
  const matches: { matchId: string; turnId: string; turnIndex: number; matchIndexInTurn: number }[] = []
  if (!query.trim()) return matches
  const needle = query.toLowerCase()
  for (const [turnIndex, turn] of turns.entries()) {
    const text = turnSearchText(turn).toLowerCase()
    let offset = text.indexOf(needle)
    if (offset === -1) continue

    const turnId = getTurnKey(turn)
    let matchIndexInTurn = 0
    while (offset !== -1) {
      matches.push({ matchId: `${turnId}-match-${matchIndexInTurn}`, turnId, turnIndex, matchIndexInTurn })
      matchIndexInTurn++
      offset = text.indexOf(needle, offset + needle.length)
    }
  }
  return matches
}

/** Next match index. Stops at the last match; an empty result keeps the current one. */
export function nextMatchIndex(current: number, count: number): number {
  if (count <= 0) return current
  return current >= count - 1 ? current : current + 1
}

/** Previous match index. Stops at the first match; an empty result keeps the current one. */
export function previousMatchIndex(current: number, count: number): number {
  if (count <= 0) return current
  return current <= 0 ? current : current - 1
}

/**
 * Clamp an index onto a result set that changed size (a new query, a session
 * switch). Callers reset to 0 instead when the query changes; this exists for
 * the case where the count shrinks under a still-valid query.
 */
export function clampMatchIndex(current: number, count: number): number {
  if (count <= 0) return 0
  return current > count - 1 ? count - 1 : current
}
