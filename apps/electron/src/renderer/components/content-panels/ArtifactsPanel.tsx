/**
 * ArtifactsPanel - Files > Artifacts.
 *
 * The delivery surface for this session: artifacts the agent drafted or that
 * were opened and accepted here. `current` entries are preview registrations
 * created merely by opening an existing file, so the default filter keeps them
 * out; the status filter is the opt-in way to see everything the store holds.
 *
 * Each file opens its current managed revision in the review workbench.
 */

import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useAtom } from 'jotai'
import { AlertTriangle, Check, ChevronDown, ChevronRight, Eye, Package } from '@phaneris/ui/icons'
import { artifactRevision } from '@phaneris/shared/artifacts/browser'
import type { ArtifactDescriptor, ResolvedArtifact } from '@phaneris/shared/artifacts/browser'
import { cn } from '@/lib/utils'
import { Spinner } from '@phaneris/ui'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { PanelEmptyState } from './PanelEmptyState'
import { useArtifacts } from '@/hooks/useArtifacts'
import { useAppShellContext } from '@/context/AppShellContext'
import { navigate, routes } from '@/lib/navigate'
import { artifactsStatusFilterAtom, type ArtifactStatusFilter } from '@/atoms/content-panel-ui'
import { getPathBasename } from '@/lib/platform'

const STATUS_BADGE: Record<ArtifactDescriptor['status'], string> = {
  ready: 'text-info-text',
  accepted: 'text-success-text',
  conflict: 'text-destructive-text',
  draft: 'text-text-secondary',
  current: 'text-text-secondary',
  discarded: 'text-text-secondary',
}

/** Review-worthy states sort first; preview registrations sink to the bottom. */
const STATUS_ORDER: Record<ArtifactDescriptor['status'], number> = {
  conflict: 0,
  ready: 1,
  draft: 2,
  accepted: 3,
  current: 4,
  discarded: 5,
}

function matchesFilter(artifact: ArtifactDescriptor, filter: ArtifactStatusFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'current') return artifact.status === 'current'
  return artifact.status !== 'current'
}

function ArtifactRow({
  resolved,
  onOpen,
}: {
  resolved: ResolvedArtifact
  onOpen: () => void
}) {
  const { t } = useTranslation()
  const { artifact } = resolved
  const name = getPathBasename(artifact.sourcePath)
  const action = artifact.status === 'ready' ? 'artifact.review' : artifact.status === 'conflict' ? 'artifact.resolveConflict' : 'artifact.view'
  return (
    <li className="border-b border-border/60 last:border-b-0">
        <button
          type="button"
          onClick={onOpen}
          className="craft-control craft-focus flex w-full min-w-0 items-center gap-2 rounded-shape-md px-3 py-2 text-left hover:bg-foreground/5"
        >
          <FileTypeIcon name={name} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-medium" title={artifact.title}>{artifact.title}</span>
            {name !== artifact.title && <span className="block truncate text-meta text-text-secondary">{name}</span>}
          </span>
          <span className={cn('shrink-0 text-meta', STATUS_BADGE[artifact.status])}>
            {t(`artifact.status.${artifact.status}`)}
          </span>
          <span className="flex shrink-0 items-center gap-0.5 text-label">{t(action)}<ChevronRight className="size-3.5" aria-hidden="true" /></span>
        </button>
    </li>
  )
}

export function ArtifactsPanel({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation()
  const { activeWorkspaceId } = useAppShellContext()
  const [statusFilter, setStatusFilter] = useAtom(artifactsStatusFilterAtom)
  const artifactStore = useArtifacts(activeWorkspaceId ?? null, sessionId)

  const visible = useMemo(() => artifactStore.artifacts
    .filter(({ artifact }) => matchesFilter(artifact, statusFilter))
    .sort((left, right) => {
      const order = STATUS_ORDER[left.artifact.status] - STATUS_ORDER[right.artifact.status]
      return order !== 0 ? order : right.artifact.updatedAt - left.artifact.updatedAt
    }), [artifactStore.artifacts, statusFilter])

  const currentCount = useMemo(
    () => artifactStore.artifacts.filter(({ artifact }) => artifact.status === 'current').length,
    [artifactStore.artifacts],
  )

  // Per-scope counts for the filter menu: the number a user needs to decide
  // whether switching scope will show anything.
  const counts = useMemo(() => ({
    delivered: artifactStore.artifacts.filter(({ artifact }) => matchesFilter(artifact, 'delivered')).length,
    all: artifactStore.artifacts.length,
    current: currentCount,
  }) as Record<ArtifactStatusFilter, number>, [artifactStore.artifacts, currentCount])

  const open = useCallback((artifact: ArtifactDescriptor) => {
    navigate(routes.view.artifact(artifact.id, artifactRevision(artifact) ?? undefined, artifact.sessionId))
  }, [])

  const filters: ReadonlyArray<{ id: ArtifactStatusFilter; label: string }> = [
    { id: 'delivered', label: t('contentPanel.files.artifacts.filter.delivered') },
    { id: 'all', label: t('contentPanel.files.artifacts.filter.all') },
    { id: 'current', label: t('contentPanel.files.artifacts.filter.current') },
  ]
  const activeFilter = filters.find(filter => filter.id === statusFilter) ?? filters[0]!

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* One menu, not three competing chips. The old row was a third selection
          grammar inside the panel (`aria-pressed` pills) whose subordinate
          "current" filter rendered larger than the view tabs above it. The
          trigger states the active filter and the menu carries a count per
          scope, so choosing a filter costs a menu, not a permanent row. */}
      {artifactStore.artifacts.length > 0 && (
        <div className="flex h-control-lg shrink-0 items-center gap-2 border-b border-border/50 bg-background px-2.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={t('contentPanel.files.artifacts.filterLabel')}
                className="craft-segment craft-focus flex items-center gap-1 px-1 text-meta font-medium text-text-secondary hover:text-foreground"
              >
                {activeFilter.label}
                <ChevronDown className="h-3 w-3 shrink-0" aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {filters.map(filter => (
                <DropdownMenuItem key={filter.id} onSelect={() => setStatusFilter(filter.id)}>
                  <Check
                    className={cn('h-3.5 w-3.5 shrink-0', statusFilter === filter.id ? 'opacity-100' : 'opacity-0')}
                    aria-hidden
                  />
                  {filter.label}
                  <span className="ml-auto pl-3 text-meta tabular-nums text-text-secondary">{counts[filter.id]}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="ml-auto shrink-0 text-meta tabular-nums text-text-secondary" data-testid="artifacts-count">
            {visible.length}
          </span>
        </div>
      )}

      {artifactStore.isLoading && artifactStore.artifacts.length === 0 ? (
        <div className="flex h-full items-center justify-center"><Spinner /></div>
      ) : artifactStore.error ? (
        <PanelEmptyState title={artifactStore.error} icon={<AlertTriangle className="h-6 w-6" />} />
      ) : visible.length === 0 ? (
        <PanelEmptyState
          title={statusFilter === 'delivered'
            ? t('contentPanel.files.artifacts.empty')
            : t('contentPanel.files.artifacts.emptyFiltered')}
          hint={statusFilter === 'delivered' ? t('contentPanel.files.artifacts.emptyHint') : undefined}
          icon={<Eye className="h-6 w-6" />}
        />
      ) : (
        <nav className="min-h-0 flex-1 overflow-y-auto bg-foreground/[0.02] p-2.5" aria-label={t('contentPanel.files.view.artifacts')}>
          <ul className="border-t border-border/60">
            {visible.map((resolved) => (
              <ArtifactRow
                key={resolved.artifact.id}
                resolved={resolved}
                onOpen={() => open(resolved.artifact)}
              />
            ))}
          </ul>
        </nav>
      )}
    </div>
  )
}
