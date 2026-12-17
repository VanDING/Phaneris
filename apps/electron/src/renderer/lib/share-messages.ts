import type { Message } from '@phaneris/core/types'
import { readableUserText, userMessageView } from '@phaneris/core/utils'
import { groupImmutableMessagesByTurn } from '@phaneris/ui'

export interface ShareMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  /** Selections may contain code and markup. Render the literal snapshot. */
  literal?: boolean
  /** Turn timestamp; shown when the timestamp tag is enabled. */
  timestamp: number
  /** Position in the original message sequence, used to mark omissions. */
  position: number
}

/** Snapshot the same finalized answers rendered by TurnCard, not activity text. */
export function collectShareMessages(messages: Message[], isProcessing: boolean): ShareMessage[] {
  const result: ShareMessage[] = []
  const turns = groupImmutableMessagesByTurn(messages, { isSessionProcessing: isProcessing })
  for (const [position, turn] of turns.entries()) {
    if (turn.type === 'user') {
      const view = userMessageView(turn.message)
      const content = readableUserText(view).trim()
      if (content) result.push({ id: turn.message.id, role: 'user', content, timestamp: turn.timestamp, position,
        ...(view.groups.length || view.plan ? { literal: true } : {}) })
    }
    if (turn.type === 'assistant' && turn.isComplete && turn.response?.messageId && turn.response.text.trim()) {
      result.push({ id: turn.response.messageId, role: 'assistant', content: turn.response.text, timestamp: turn.timestamp, position })
    }
  }
  return result
}
