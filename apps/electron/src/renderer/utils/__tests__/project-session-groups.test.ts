import { describe, expect, it } from 'bun:test'
import type { SessionMeta } from '@/atoms/sessions'
import { computeCollapsedPagination } from '@/hooks/useSessionSearch'
import { buildProjectSessionGroups } from '../project-session-groups'
import { buildSessionFamilies } from '../session-families'

const projects = [
  { id: 'one', name: 'iTradeProject', slug: 'trade' },
  { id: 'two', name: 'Lab', slug: 'lab' },
  { id: 'empty', name: 'Lab', slug: 'another-lab' },
]
const ids = new Set(projects.map(project => project.id))
const session = (id: string, projectId?: string, lastMessageAt = 0): SessionMeta =>
  ({ id, projectId, workspaceId: 'workspace', lastMessageAt, sessionStatus: 'todo' })

function groups(items: SessionMeta[], collapsed: string[] = [], includeEmpty = true) {
  const { roots } = buildSessionFamilies(items, items)
  const page = computeCollapsedPagination(roots, 50, new Set(collapsed), 'project', ids)
  return buildProjectSessionGroups(projects, roots, page.paginatedItems.map(item => ({ item })), includeEmpty ? new Map() : undefined)
}

describe('session project groups', () => {
  it('offers a first session in every registered project, including same-name projects', () => {
    expect(groups([]).map(group => [group.project?.id, group.count])).toEqual([
      ['one', 0], ['two', 0], ['empty', 0],
    ])
    expect(groups([], [], false)).toEqual([])
  })

  it('keeps registry order and hides empty projects in filtered lists', () => {
    const result = groups([session('s1', 'two', 3), session('s2', 'one', 1), session('s3', 'one', 2)], [], false)
    expect(result.map(group => group.project?.name)).toEqual(['iTradeProject', 'Lab'])
    expect(result[0]!.items.map(row => row.item.id)).toEqual(['s3', 's2'])
  })

  it('keeps a specifically included empty project actionable without exposing unrelated projects', () => {
    const selected = buildProjectSessionGroups(projects, [], [], new Map([['empty', 'include'], ['one', 'exclude']]))
    expect(selected.map(group => [group.project?.id, group.count])).toEqual([['empty', 0]])
  })

  it('keeps a collapsed single project actionable without leaking its rows into keyboard navigation', () => {
    const result = groups([session('s1', 'one')], ['project-one'], false)
    expect(result).toMatchObject([{ key: 'project-one', count: 1, items: [], project: projects[0] }])
  })

  it('uses one non-actionable bucket for missing and stale project IDs even when collapsed', () => {
    const items = [session('s1', 'removed'), session('s2'), session('s3', 'one')]
    const last = groups(items, ['project-__none__']).at(-1)!
    expect(last).toEqual({ key: 'project-__none__', count: 2, items: [], project: null })
    expect(groups(items).at(-1)!.items.map(row => row.item.id)).toEqual(['s1', 's2'])
  })

  it('counts all top-level families before paging, including when collapse state changes', () => {
    const items = Array.from({ length: 55 }, (_, i) => session(String(i), 'one', i))
    items.push({ ...session('child', 'one', 100), parentSessionId: '1' })
    const first = groups(items)[0]!
    expect(first.count).toBe(55)
    expect(first.items).toHaveLength(50)
    expect(first.items[0]!.item.id).toBe('1')
    expect(groups(items, ['project-one'])[0]!.count).toBe(first.count)
  })
})
