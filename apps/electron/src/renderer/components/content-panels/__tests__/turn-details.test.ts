import { describe, expect, it } from 'bun:test'
import {
  formatActivityAsMarkdown, formatTurnAsMarkdown, type ActivityItem, type AssistantTurn,
} from '@phaneris/ui/chat/turn-utils'
import { detailMarkdown, detailTextChunks, INLINE_DETAIL_CHARS } from '../turn-details'

const tool: ActivityItem = {
  id: 'tool', timestamp: 1, type: 'tool', status: 'completed', toolName: 'Read',
  toolInput: { path: 'example.txt' }, content: '{"ok":true}',
}

function turn(activities: ActivityItem[]): AssistantTurn {
  return {
    type: 'assistant', turnId: 'test', timestamp: 1, activities, isStreaming: false, isComplete: true,
    response: { text: 'Final response', isStreaming: false, messageId: 'answer' },
  }
}

describe('turn detail rendering budget', () => {
  it('keeps the formatted preview for ordinary turns and individual tool calls', () => {
    const short = turn([tool])
    expect(detailMarkdown(short, 'preview')).toBe(formatTurnAsMarkdown(short))
    expect(detailMarkdown(tool, 'preview')).toBe(formatActivityAsMarkdown(tool))
  })

  it('does not serialize inputs for a long turn until source is requested', () => {
    let calls = 0
    const toolInput = { toJSON() { calls++; return { count: 1 } } }
    const long = turn(Array.from({ length: 82 }, (_, i) => ({ ...tool, id: String(i), toolInput })))
    expect(detailMarkdown(long, 'preview')).toBeNull()
    expect(calls).toBe(0)
    expect(detailMarkdown(long, 'source')).toEndWith('Final response')
    expect(calls).toBe(82)
  })

  it('guards single large results, inputs and cumulative size while preserving full source', () => {
    const data = '行'.repeat(INLINE_DETAIL_CHARS + 1)
    for (const activity of [{ ...tool, content: data }, { ...tool, toolInput: { data } }]) {
      expect(detailMarkdown(activity, 'preview')).toBeNull()
      expect(detailMarkdown(turn([activity]), 'preview')).toBeNull()
      expect(detailMarkdown(activity, 'source')).toContain(data)
    }
    const part = { ...tool, content: data.slice(0, 15_000) }
    expect(detailMarkdown(part, 'preview')).not.toBeNull()
    expect(detailMarkdown(turn([part, { ...part, id: 'second' }]), 'preview')).toBeNull()
  })

  it('preserves exact source across long lines, CRLF and supplementary characters', () => {
    const text = 'x'.repeat(8191) + '\u{20000}' + '\n' + 'y'.repeat(8191) + '\r\n' + 'end'
    const chunks = detailTextChunks(text)
    expect(chunks.join('')).toBe(text)
    expect(chunks.length).toBeGreaterThan(1)
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(8192)
      expect(chunk).not.toMatch(/[\r\uD800-\uDBFF]$/)
    }
  })
})
