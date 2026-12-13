import {
  formatActivityAsMarkdown, formatTurnAsMarkdown, type ActivityItem, type AssistantTurn,
} from '@phaneris/ui/chat/turn-utils'

export type TurnDetail = AssistantTurn | ActivityItem

// Even a small tool call can mount two interactive JSON trees. Limit both the
// number of blocks and the amount of text passed to the synchronous parser.
const INLINE_ACTIVITIES = 12
export const INLINE_DETAIL_CHARS = 24_000

/** A null preview leaves the structured data for the on-demand reader. Source is always complete. */
export function detailMarkdown(detail: TurnDetail, mode: 'preview' | 'source'): string | null {
  if (mode === 'preview') {
    const activities = detail.type === 'assistant' ? detail.activities : [detail]
    if (activities.length > INLINE_ACTIVITIES) return null
    let size = detail.type === 'assistant' ? detail.response?.text.length ?? 0 : 0
    for (const activity of activities) {
      size += (activity.content?.length ?? 0) + (activity.error?.length ?? 0)
    }
    if (size > INLINE_DETAIL_CHARS) return null
  }

  const markdown = detail.type === 'assistant' ? formatTurnAsMarkdown(detail) : formatActivityAsMarkdown(detail)
  // Pretty printing, tool inputs and headings can exceed the estimate.
  return mode === 'preview' && markdown.length > INLINE_DETAIL_CHARS ? null : markdown
}

/** Prefer whole lines, but a single stringified tool result can itself span megabytes. */
export function detailTextChunks(text: string): string[] {
  const chunks: string[] = []
  const limit = 8192
  let start = 0
  while (text.length - start > limit) {
    const part = text.slice(start, start + limit)
    const newline = part.lastIndexOf('\n')
    let end = newline >= 0 ? newline + 1 : limit
    // Keep a CRLF or a UTF-16 surrogate pair in the same text node.
    if (end === limit && /[\r\uD800-\uDBFF]$/.test(part)) end--
    chunks.push(part.slice(0, end))
    start += end
  }
  chunks.push(text.slice(start))
  return chunks
}
