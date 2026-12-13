import type { SessionMeta } from '@/atoms/sessions'
import type { FilterMode } from '@/lib/session-filter-model'

export interface SessionProject {
  id: string
  slug: string
  name: string
  color?: string
  workingDirectory?: string
}

// Resolve stale bindings identically for pagination, counts and disclosure.
export function projectGroupKey(projectId?: string, knownIds?: ReadonlySet<string>): string {
  return projectId && (!knownIds || knownIds.has(projectId)) ? `project-${projectId}` : 'project-__none__'
}

/** Count whole families before pagination, and render just the current page. */
export function buildProjectSessionGroups<T extends { item: SessionMeta }>(
  projects: readonly SessionProject[],
  roots: readonly SessionMeta[],
  rows: readonly T[],
  emptyProjectFilter?: ReadonlyMap<string, FilterMode>,
) {
  const makeGroup = (project: SessionProject | null) => ({
    key: projectGroupKey(project?.id),
    project,
    count: 0,
    items: [] as T[],
  })
  const byId = new Map(projects.map(project => [project.id, makeGroup(project)]))
  const unassigned = makeGroup(null)
  const groupFor = (item: SessionMeta) => byId.get(item.projectId ?? '') ?? unassigned
  for (const item of roots) groupFor(item).count++
  for (const row of rows) groupFor(row.item).items.push(row)

  // "Only show this project" must leave its first-session action reachable.
  return [...byId.values(), unassigned].filter(({ project, count }) =>
    count > 0 || (project && emptyProjectFilter && (
      emptyProjectFilter.size === 0 || emptyProjectFilter.get(project.id) === 'include'
    )),
  )
}
