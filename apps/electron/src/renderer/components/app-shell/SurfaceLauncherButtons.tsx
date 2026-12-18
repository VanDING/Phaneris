import { useTranslation } from 'react-i18next'
import { useAtomValue } from 'jotai'
import { CalendarDays, Columns3, GanttChartSquare, MessageSquare, FolderTree, Activity, Monitor, SquareTerminal, type LucideIcon } from '@phaneris/ui/icons'
import { Tooltip, TooltipTrigger, TooltipContent } from '@phaneris/ui'
import { TopBarButton } from '@/components/ui/TopBarButton'
import { primarySurfaceAtom } from '@/atoms/workbench'
import {
  PRIMARY_SURFACE_LAUNCHER_KINDS,
  surfaceLauncherKindForRoute,
  surfaceLauncherLabelKey,
  type PrimarySurfaceLauncherKind,
  type SurfaceLauncherKind,
} from '@/lib/surface-launchers'
import { SquarePenRounded } from '../icons/SquarePenRounded'

export const SURFACE_LAUNCHER_ICONS: Record<SurfaceLauncherKind, LucideIcon> = {
  sessions: MessageSquare,
  kanban: Columns3,
  calendar: CalendarDays,
  gantt: GanttChartSquare,
  files: FolderTree,
  trajectory: Activity,
  computer: Monitor,
  terminal: SquareTerminal,
}

export function SurfaceLauncherButtons({ onOpenLauncher, onNewSession }: {
  onOpenLauncher: (kind: PrimarySurfaceLauncherKind) => void
  onNewSession: () => void
}) {
  const { t } = useTranslation()
  const primary = useAtomValue(primarySurfaceAtom)
  const active = surfaceLauncherKindForRoute(primary.route)
  const newSessionLabel = t('session.newSessionInPanel')

  return (
    <div className="inline-flex items-center gap-0.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <TopBarButton aria-label={newSessionLabel} onClick={onNewSession}>
            <SquarePenRounded className="size-3.5" />
          </TopBarButton>
        </TooltipTrigger>
        <TooltipContent side="bottom">{newSessionLabel}</TooltipContent>
      </Tooltip>
      <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-border" />
      <div role="group" aria-label={t('topBar.mainViews')} className="inline-flex items-center gap-0.5">
        {PRIMARY_SURFACE_LAUNCHER_KINDS.map(kind => {
          const Icon = SURFACE_LAUNCHER_ICONS[kind]
          const label = t(surfaceLauncherLabelKey(kind))
          return (
            <Tooltip key={kind}>
              <TooltipTrigger asChild>
                <TopBarButton
                  aria-label={label}
                  isActive={active === kind}
                  className={active === kind ? 'text-foreground' : 'text-text-secondary'}
                  onClick={() => onOpenLauncher(kind)}
                >
                  <Icon className="size-3.5" />
                </TopBarButton>
              </TooltipTrigger>
              <TooltipContent side="bottom">{label}</TooltipContent>
            </Tooltip>
          )
        })}
      </div>
    </div>
  )
}
