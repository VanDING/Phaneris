import { useTranslation } from 'react-i18next'
import { useAtomValue } from 'jotai'
import { MoreHorizontal } from '@phaneris/ui/icons'
import { TopBarButton } from '@/components/ui/TopBarButton'
import { DropdownMenu, DropdownMenuTrigger, StyledDropdownMenuContent, StyledDropdownMenuItem } from '@/components/ui/styled-dropdown'
import { primarySurfaceAtom } from '@/atoms/workbench'
import { PRIMARY_SURFACE_LAUNCHER_KINDS, surfaceLauncherKindForRoute, surfaceLauncherLabelKey, type PrimarySurfaceLauncherKind } from '@/lib/surface-launchers'
import { SURFACE_LAUNCHER_ICONS } from './SurfaceLauncherButtons'
import { SquarePenRounded } from '../icons/SquarePenRounded'

/** Global views remain reachable when the centered brand reserves space. */
export function CompactSurfaceLaunchers({ onOpenLauncher, onNewSession }: {
  onOpenLauncher(kind: PrimarySurfaceLauncherKind): void
  onNewSession(): void
}) {
  const { t } = useTranslation()
  const active = surfaceLauncherKindForRoute(useAtomValue(primarySurfaceAtom).route)
  return <DropdownMenu><DropdownMenuTrigger asChild><TopBarButton aria-label={t('topBar.mainViews')}><MoreHorizontal className="size-4" /></TopBarButton></DropdownMenuTrigger>
    <StyledDropdownMenuContent align="end">
      <StyledDropdownMenuItem onSelect={onNewSession}><SquarePenRounded className="size-4" />{t('session.newSessionInPanel')}</StyledDropdownMenuItem>
      {PRIMARY_SURFACE_LAUNCHER_KINDS.map(kind => {
        const Icon = SURFACE_LAUNCHER_ICONS[kind]
        return <StyledDropdownMenuItem key={kind} aria-current={active === kind ? 'page' : undefined} onSelect={() => onOpenLauncher(kind)}><Icon className="size-4" />{t(surfaceLauncherLabelKey(kind))}</StyledDropdownMenuItem>
      })}
    </StyledDropdownMenuContent>
  </DropdownMenu>
}
