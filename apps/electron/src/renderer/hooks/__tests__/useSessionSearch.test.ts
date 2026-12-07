import { describe, it, expect } from 'bun:test'
import { computeCollapsedPagination } from '../useSessionSearch'
import type { SessionMeta } from '@/atoms/sessions'

function makeSession(id: string, opts: Partial<SessionMeta> = {}): SessionMeta {
  return {
    id,
    workspaceId: 'ws-1',
    sessionStatus: 'in-progress',
    lastMessageAt: Date.parse('2026-03-05T10:00:00.000Z'),
    ...opts,
  }
}

describe('computeCollapsedPagination', () => {
  it('shows smaller groups on the first page even when their sessions are older', () => {
    const sessions = Array.from({ length: 51 }, (_, i) => makeSession(`recent-${i}`, {
      sessionStatus: 'done', hasUnread: false, projectId: 'first',
    }))
    sessions.push(makeSession('older', { sessionStatus: 'todo', hasUnread: true, projectId: 'second', lastMessageAt: 1 }))
    for (const mode of ['status', 'unread', 'project'] as const) {
      const result = computeCollapsedPagination(sessions, 50, undefined, mode)
      expect(result.paginatedItems).toHaveLength(51)
      expect(result.paginatedItems.at(-1)?.id).toBe('older')
      expect(result.hasMore).toBe(true)
    }
    expect(computeCollapsedPagination(sessions, 50, undefined, 'date').paginatedItems).toHaveLength(50)
    const collapsed = computeCollapsedPagination(sessions, 50, new Set(['project-first']), 'project')
    expect(collapsed.paginatedItems.map(item => item.id)).toEqual(['older'])
    expect(collapsed.collapsedGroupsMeta).toEqual([{ key: 'project-first', count: 51 }])
    expect(collapsed.hasMore).toBe(false)
  })
  it('does not hide items when current view has only one group and that group is collapsed', () => {
    const sessions = [
      makeSession('s1'),
      makeSession('s2'),
    ]

    const result = computeCollapsedPagination(
      sessions,
      50,
      new Set(['2026-03-05T00:00:00.000Z']),
      'date'
    )

    expect(result.paginatedItems.map(s => s.id)).toEqual(['s1', 's2'])
    expect(result.collapsedGroupsMeta).toEqual([])
    expect(result.hasMore).toBe(false)
  })

  it('still collapses normally when multiple groups exist', () => {
    const sessions = [
      makeSession('today', { lastMessageAt: Date.parse('2026-03-06T10:00:00.000Z') }),
      makeSession('yesterday', { lastMessageAt: Date.parse('2026-03-05T10:00:00.000Z') }),
      makeSession('older', { lastMessageAt: Date.parse('2026-03-04T10:00:00.000Z') }),
    ]

    const result = computeCollapsedPagination(
      sessions,
      50,
      new Set(['2026-03-05T00:00:00.000Z']),
      'date'
    )

    expect(result.paginatedItems.map(s => s.id)).toEqual(['today', 'older'])
    expect(result.collapsedGroupsMeta).toEqual([{ key: '2026-03-05T00:00:00.000Z', count: 1 }])
    expect(result.hasMore).toBe(false)
  })

  it('ignores collapsed keys that are not present in current view', () => {
    const sessions = [
      makeSession('a', { sessionStatus: 'in-progress' }),
      makeSession('b', { sessionStatus: 'done' }),
    ]

    const result = computeCollapsedPagination(
      sessions,
      50,
      new Set(['status-todo']),
      'status'
    )

    expect(result.paginatedItems.map(s => s.id)).toEqual(['a', 'b'])
    expect(result.collapsedGroupsMeta).toEqual([])
  })
})
