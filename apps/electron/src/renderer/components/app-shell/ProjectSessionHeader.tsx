import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronRight, ChevronsUp, Folder, FolderOpen, Info, ListFilter, MoreHorizontal } from '@phaneris/ui/icons'
import { toast } from '@phaneris/ui/ui/toast'
import { SquarePenRounded } from '@/components/icons/SquarePenRounded'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import type { GroupHeaderControls } from '@/components/ui/entity-list'
import { ContextMenuProvider, DropdownMenuProvider, useMenuComponents } from '@/components/ui/menu-context'
import { ContextMenu, ContextMenuTrigger, StyledContextMenuContent } from '@/components/ui/styled-context-menu'
import { DropdownMenu, DropdownMenuTrigger, StyledDropdownMenuContent } from '@/components/ui/styled-dropdown'
import { navigate, routes } from '@/lib/navigate'
import { cn } from '@/lib/utils'
import { openCurrentFileExternally } from '@/platform/file-actions'
import type { SessionProject } from '@/utils/project-session-groups'

export interface ProjectSessionActions {
  onCreate: (projectId: string) => void
  onFilter: (projectId: string) => void
  creating: boolean
}

interface HeaderProps extends GroupHeaderControls {
  project: SessionProject | null
  label: string
  count: number
  actions?: ProjectSessionActions
}

function ProjectMenu({ project, actions, collapsed, onToggle, onCollapseAll, onExpandAll }: HeaderProps) {
  const { t } = useTranslation()
  const { MenuItem, Separator } = useMenuComponents()
  const directory = project?.workingDirectory

  return (
    <>
      {project && actions && (
        <>
          <MenuItem disabled={actions.creating} onSelect={() => actions.onCreate(project.id)}>
            <SquarePenRounded />{t('projectGroup.newSession')}
          </MenuItem>
          <Separator />
          <MenuItem onSelect={() => navigate(routes.view.projects(project.slug))}>
            <Info />{t('projectGroup.details')}
          </MenuItem>
          <MenuItem onSelect={() => {
            if (collapsed) onToggle()
            actions.onFilter(project.id)
          }}>
            <ListFilter />{t('projectGroup.filter')}
          </MenuItem>
          {directory && (
            <MenuItem onSelect={async () => {
              try {
                // A working directory is editable. Never hand a file to the OS as a folder.
                const { currentPath } = await window.electronAPI.listServerDirectory(directory)
                await openCurrentFileExternally(currentPath)
              } catch {
                toast.error(t('projectGroup.folderFailed'))
              }
            }}>
              <FolderOpen />{t('projectGroup.openFolder')}
            </MenuItem>
          )}
          <Separator />
        </>
      )}
      <MenuItem onSelect={onToggle}>
        {collapsed ? <ChevronRight /> : <ChevronDown />}
        {collapsed ? t('projectGroup.expand') : t('projectGroup.collapse')}
      </MenuItem>
      <MenuItem onSelect={onCollapseAll}><ChevronsUp />{t('projectGroup.collapseAll')}</MenuItem>
      <MenuItem onSelect={onExpandAll}><ChevronsUp className="rotate-180" />{t('projectGroup.expandAll')}</MenuItem>
    </>
  )
}

export function ProjectSessionHeader(props: HeaderProps) {
  const { project, label, count, collapsed, onToggle, actions } = props
  const { t } = useTranslation()
  const [menuOpen, setMenuOpen] = useState(false)
  const [contextOpen, setContextOpen] = useState(false)
  const Icon = collapsed ? Folder : FolderOpen
  const newLabel = t('projectInfo.newSessionButton', { name: label })
  const menu = <ProjectMenu {...props} />

  return (
    <ContextMenu modal onOpenChange={setContextOpen}>
      <ContextMenuTrigger asChild>
        <div
          data-session-project={project?.id ?? ''}
          className={cn(
            'group/project mx-2 my-0.5 flex items-center rounded-shape-md pr-1 hover:bg-foreground/[0.04]',
            (menuOpen || contextOpen) && 'bg-foreground/[0.04]',
          )}
        >
          <button
            type="button"
            className="craft-control flex h-control-md min-w-0 flex-1 items-center gap-1.5 rounded-shape-md pl-1.5 pr-1 text-label font-medium"
            onClick={onToggle}
            aria-expanded={!collapsed}
            title={label}
          >
            <Icon aria-hidden="true" className="size-4 shrink-0 text-text-secondary" />
            <span className="truncate">{label}</span>
            <span className="shrink-0 text-meta font-normal tabular-nums text-text-secondary">· {count}</span>
          </button>
          {project && actions && (
            <div className={cn(
              'craft-row-actions flex shrink-0 items-center',
              !menuOpen && !contextOpen && 'opacity-0 group-hover/project:opacity-100 group-focus-within/project:opacity-100',
            )}>
              <DropdownMenu modal open={menuOpen} onOpenChange={setMenuOpen}>
                <DropdownMenuTrigger asChild>
                  <HeaderIconButton icon={<MoreHorizontal className="size-4" />}
                    aria-label={t('projectGroup.actions', { name: label })} />
                </DropdownMenuTrigger>
                <StyledDropdownMenuContent align="end">
                  <DropdownMenuProvider>{menu}</DropdownMenuProvider>
                </StyledDropdownMenuContent>
              </DropdownMenu>
              <HeaderIconButton
                icon={<SquarePenRounded className="size-4" />}
                tooltip={newLabel}
                disabled={actions.creating}
                onClick={event => {
                  if (event.detail < 2) actions.onCreate(project.id)
                }}
              />
            </div>
          )}
        </div>
      </ContextMenuTrigger>
      <StyledContextMenuContent>
        <ContextMenuProvider>{menu}</ContextMenuProvider>
      </StyledContextMenuContent>
    </ContextMenu>
  )
}
