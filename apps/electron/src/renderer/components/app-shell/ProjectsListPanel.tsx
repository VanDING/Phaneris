/**
 * ProjectsListPanel
 *
 * Workspace-scoped project list shown in the navigator slot when the Projects
 * sidebar item is active. Mirrors the lightweight skeleton of
 * SkillsListPanel / AutomationsListPanel — no multi-select / drag-drop in v1.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { FolderKanban, MessageSquare, Plus, Trash2 } from '@phaneris/ui/icons'
import { toast } from '@phaneris/ui/ui/toast'
import { cn } from '@/lib/utils'
import { confirmDialog } from '@/components/ConfirmDialogHost'
import { ScrollArea } from '@/components/ui/scroll-area'
import { EntityRow } from '@/components/ui/entity-row'
import { EntityListEmptyScreen } from '@/components/ui/entity-list-empty'
import { useMenuComponents, ContextMenuProvider } from '@/components/ui/menu-context'
import {
  ContextMenu,
  ContextMenuTrigger,
  StyledContextMenuContent,
} from '@/components/ui/styled-context-menu'
import type { LoadedProject } from '@phaneris/shared/projects/types'

export interface ProjectsListPanelProps {
  projects: LoadedProject[]
  workspaceId: string
  status: 'loading' | 'ready' | 'error'
  onRetry: () => void
  onProjectClick: (slug: string) => void
  onAddProject?: () => void
  emptyInMain?: boolean
  /** Jump to All Sessions filtered by this project's id. */
  onJumpToSessions?: (projectId: string) => void
  selectedProjectSlug?: string | null
  className?: string
}

export function ProjectsListPanel({
  projects,
  workspaceId,
  status,
  onRetry,
  onProjectClick,
  onAddProject,
  emptyInMain,
  onJumpToSessions,
  selectedProjectSlug,
  className,
}: ProjectsListPanelProps) {
  const { t } = useTranslation()

  const handleDelete = React.useCallback(async (project: LoadedProject) => {
    // Deleting a project rm -rf's its folder + all assets, so confirm first — mirrors the
    // ProjectInfoPage delete (shares the same wording key) instead of deleting on a single click.
    const confirmed = await confirmDialog({
      title: t('projectInfo.deleteConfirm', { name: project.config.name }),
      confirmLabel: t('common.delete'),
    })
    if (!confirmed) return
    try {
      await window.electronAPI.deleteProject(workspaceId, project.config.slug)
      toast.success(t('projectsList.deleted', { name: project.config.name }))
    } catch (err) {
      console.error('[ProjectsListPanel] Failed to delete project:', err)
      toast.error(t('projectsList.deleteFailed'))
    }
  }, [workspaceId, t])

  const loadError = status === 'error' && (
    <div role="status" className="flex items-center justify-between gap-2 px-4 py-3 text-meta text-destructive-text">
      {t('projectsList.loadFailed')}
      <button type="button" className="craft-control craft-focus rounded-control px-2" onClick={onRetry}>
        {t('common.retry')}
      </button>
    </div>
  )

  if (projects.length === 0 && status !== 'ready') {
    return loadError || <p role="status" className="px-4 py-3 text-meta text-text-secondary">{t('common.loading')}</p>
  }

  if (projects.length === 0) {
    if (emptyInMain) return null
    return (
      <div className={cn('flex flex-col flex-1 min-h-0', className)}>
        <EntityListEmptyScreen
          icon={<FolderKanban />}
          title={t('projectsList.empty')}
          description={t('projectsList.emptyDescription')}
        >
          {onAddProject && (
            <button
              type="button"
              onClick={onAddProject}
              className="inline-flex items-center gap-1 h-7 px-3 text-meta font-medium rounded-shape-lg bg-background shadow-minimal hover:bg-foreground/[0.04] transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('projectsList.addProject')}
            </button>
          )}
        </EntityListEmptyScreen>
      </div>
    )
  }

  return (
    <div className={cn('flex flex-col flex-1 min-h-0', className)}>
      {loadError}
      <ScrollArea className="flex-1">
        <div className="pb-2" data-list-role="projects">
          <div className="pt-1">
            {projects.map((project, index) => (
              <ProjectRow
                key={project.config.slug}
                project={project}
                isSelected={selectedProjectSlug === project.config.slug}
                isFirst={index === 0}
                onClick={() => onProjectClick(project.config.slug)}
                onDelete={() => handleDelete(project)}
                onJumpToSessions={onJumpToSessions ? () => onJumpToSessions(project.config.id) : undefined}
              />
            ))}
          </div>
        </div>
      </ScrollArea>
    </div>
  )
}

interface ProjectRowProps {
  project: LoadedProject
  isSelected: boolean
  isFirst: boolean
  onClick: () => void
  onDelete: () => void
  onJumpToSessions?: () => void
}

function ProjectRow({ project, isSelected, isFirst, onClick, onDelete, onJumpToSessions }: ProjectRowProps) {
  const config = project.config
  const subtitle = config.description?.trim() || config.workingDirectory || ''

  return (
    <ContextMenu modal={true}>
      <ContextMenuTrigger asChild>
        <div>
          <EntityRow
            showSeparator={!isFirst}
            isSelected={isSelected}
            onMouseDown={(e: React.MouseEvent) => {
              if (e.button === 0) onClick()
            }}
            icon={<FolderKanban aria-hidden="true" className="size-full text-text-secondary" />}
            resourceIcon
            title={config.name}
            subtitle={subtitle}
          />
        </div>
      </ContextMenuTrigger>
      <StyledContextMenuContent>
        <ContextMenuProvider>
          <ProjectRowMenu onDelete={onDelete} onJumpToSessions={onJumpToSessions} />
        </ContextMenuProvider>
      </StyledContextMenuContent>
    </ContextMenu>
  )
}

function ProjectRowMenu({ onDelete, onJumpToSessions }: { onDelete: () => void; onJumpToSessions?: () => void }) {
  const { t } = useTranslation()
  const { MenuItem, Separator } = useMenuComponents()
  return (
    <>
      {onJumpToSessions && (
        <>
          <MenuItem onClick={onJumpToSessions}>
            <MessageSquare className="h-3.5 w-3.5" />
            <span className="flex-1">{t('projectsList.jumpToSessions')}</span>
          </MenuItem>
          <Separator />
        </>
      )}
      <MenuItem onClick={onDelete} variant="destructive">
        <Trash2 className="h-3.5 w-3.5" />
        <span className="flex-1">{t('projectsList.delete')}</span>
      </MenuItem>
    </>
  )
}
