import { useTranslation } from 'react-i18next'
import * as React from 'react'
import { useAtomValue } from 'jotai'
import { Button } from '@phaneris/ui'
import { useAppShellContext } from '@/context/AppShellContext'
import { PanelEmptyState } from '@/components/content-panels/PanelEmptyState'
import { projectsStateAtom } from '@/atoms/projects'
import type { ProjectsNavigationState } from '../../../shared/types'
import ProjectInfoPage from '@/pages/ProjectInfoPage'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { CalendarView } from '@/components/app-shell/kanban/CalendarView'
import { KanbanBoardContainer } from '@/components/app-shell/kanban/KanbanBoardContainer'
import { WorkItemListView } from '@/components/app-shell/kanban/WorkItemListView'
import { TaskEditorOverlay } from './TaskEditorOverlay'
import { GanttView } from '@/components/app-shell/kanban/GanttView'
import { SurfaceErrorBoundary } from '@/components/app-shell/SurfaceErrorBoundary'

export interface ProjectManagementSurfaceProps {
  state: ProjectsNavigationState
}

function assertNeverProjectManagementView(view: never): never {
  throw new Error(`Unsupported Project Management view: ${String(view)}`)
}

/**
 * The single Primary Surface for project-oriented work.
 *
 * Overview, Kanban and Calendar are projections within this component. Future
 * projections must be added to the shared registry and handled exhaustively
 * here; they do not become new top-level panel kinds.
 */
export function ProjectManagementSurface({ state }: ProjectManagementSurfaceProps) {
  const { t } = useTranslation()
  const { projects, status } = useAtomValue(projectsStateAtom)
  const { onAddProject, isCompactMode } = useAppShellContext()
  /*
   * Detail routes now fall through to their projection. The two full-page editors
   * they used to render were replaced by the shared Task Definition overlay, so
   * `kanban/work-item/:id` and `calendar/schedule/:id` degrade to "show me the
   * board / the calendar" instead of a blank pane — an old link lands somewhere
   * real. Removing the route vocabulary itself is a navigation-layer change with
   * its own blast radius (parser, persisted URLs, session list) and is not needed
   * to retire the pages.
   */
  let content: React.ReactNode
  switch (state.view) {
    case 'list':
      content = <WorkItemListView />
      break
    case 'board':
      content = <KanbanBoardContainer />
      break
    case 'calendar':
      content = <CalendarView />
      break
    case 'gantt':
      content = <GanttView />
      break
    case 'overview':
      if (state.details?.type === 'project') {
        content = <ProjectInfoPage projectSlug={state.details.projectSlug} />
        break
      }
      content = (
        <div className="flex h-full flex-col">
          <PanelHeader
            title={t('sidebar.projects')}
            centerTitleInPanel
          />
          {status === 'ready' && (
            <div className="min-h-0 flex-1">
              {projects.length ? <PanelEmptyState title={t('projectsList.noProjectSelected')} /> : !isCompactMode && (
                <PanelEmptyState
                  title={t('projectsList.empty')}
                  hint={t('projectsList.emptyDescription')}
                  action={onAddProject && <Button onClick={onAddProject}>{t('projectsList.addProject')}</Button>}
                />
              )}
            </div>
          )}
        </div>
      )
      break
    default:
      return assertNeverProjectManagementView(state.view)
  }

  return (
    <div className="@container/panel relative h-full min-h-0 overflow-hidden">
      {/* Board, Calendar and Timeline fill the row with no header of their own
          (the view switcher carries the names visually), so the screen had no
          `h1`. Overview renders its own PanelHeader, so it is excluded here. */}
      {state.view !== 'overview' && (
        <h1 className="sr-only">{t(`contentPanel.button.${state.view === 'gantt' ? 'gantt' : state.view}`)}</h1>
      )}
      <div key={state.view} className="motion-view-enter h-full min-h-0">
        <SurfaceErrorBoundary surface={`projects/${state.view}`} resetKey={state.view}>
          {content}
        </SurfaceErrorBoundary>
      </div>
      {/*
        The create/edit surface for project work. It covers the projection rather
        than replacing it, so opening it from the calendar or the timeline leaves
        the user where they were instead of moving them to the board.
      */}
      <TaskEditorOverlay />
    </div>
  )
}
