import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { FolderKanban, X } from '@phaneris/ui/icons'
import { findLabelById, type LabelConfig } from '@phaneris/shared/labels'
import { Button } from '@/components/ui/button'
import { LabelIcon } from '@/components/ui/label-icon'
import type { SessionStatus } from '@/config/session-status-config'
import type { FilterMap } from '@/lib/session-filter-model'

interface FilterGroup {
  filters: FilterMap
  update: (filters: FilterMap) => void
}

interface SessionFilterChipsProps {
  statuses: SessionStatus[]
  labels: LabelConfig[]
  projects: { id: string; name: string }[]
  statusGroup: FilterGroup
  labelGroup: FilterGroup
  projectGroup: FilterGroup
}

export function SessionFilterChips({
  statuses, labels, projects, statusGroup, labelGroup, projectGroup,
}: SessionFilterChipsProps) {
  const { t } = useTranslation()
  const chip = (group: FilterGroup, id: string, label: string, icon: React.ReactNode) => {
    const excluded = group.filters.get(id) === 'exclude'
    const mode = excluded ? t('filter.exclude') : t('filter.include')
    return (
      <Button
        key={id}
        size="xs"
        variant="secondary"
        className="min-w-0 max-w-full gap-1 px-1.5 font-normal"
        aria-label={`${t('common.remove')} · ${mode} · ${label}`}
        onClick={() => {
          const next = new Map(group.filters)
          next.delete(id)
          group.update(next)
        }}
      >
        {icon}
        <span className={excluded ? 'truncate line-through' : 'truncate'}>{label}</span>
        <X className="size-3 shrink-0" />
      </Button>
    )
  }
  return (
    <div className="flex max-h-[25%] shrink-0 flex-wrap gap-1 overflow-y-auto px-2 pb-1.5 pt-0.5 empty:hidden">
      {statuses.filter(status => statusGroup.filters.has(status.id)).map(status =>
        chip(statusGroup, status.id, status.label,
          <span className="shrink-0" style={status.iconColorable ? { color: status.resolvedColor } : undefined}>{status.icon}</span>))}
      {Array.from(labelGroup.filters.keys(), id => {
        const label = findLabelById(labels, id)
        return label && chip(labelGroup, id, label.name, <LabelIcon label={label} size="lg" />)
      })}
      {projects.filter(project => projectGroup.filters.has(project.id)).map(project =>
        chip(projectGroup, project.id, project.name, <FolderKanban className="size-3.5 shrink-0" />))}
    </div>
  )
}
