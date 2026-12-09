import { useAtomValue } from 'jotai'
import { useTranslation } from 'react-i18next'
import { Globe } from '@phaneris/ui/icons'
import { browserInstancesAtom, filterInstancesForWorkspace } from '@/atoms/browser-pane'
import { workbenchStateAtom } from '@/atoms/workbench'
import { useAppShellContext } from '@/context/AppShellContext'
import { CONTEXT_WORKBENCH_LAUNCHER_KINDS, surfaceLauncherLabelKey } from '@/lib/surface-launchers'
import { SessionHeaderIconButton } from './SessionHeaderIconButton'
import { StyledDropdownMenuItem } from '@/components/ui/styled-dropdown'
import { SURFACE_LAUNCHER_ICONS } from './SurfaceLauncherButtons'

export function SessionToolButtons({ sessionId, menu = false }: { sessionId: string; menu?: boolean }) {
  const { t } = useTranslation()
  const { activeWorkspaceId, workspaces, onOpenSessionTool, onOpenSessionBrowser } = useAppShellContext()
  const workbench = useAtomValue(workbenchStateAtom)
  const browsers = useAtomValue(browserInstancesAtom)
  if (!onOpenSessionTool) return null

  const workspace = workspaces.find(item => item.id === activeWorkspaceId)
  const browserPresent = filterInstancesForWorkspace(
    browsers, activeWorkspaceId, workspace?.remoteServer?.remoteWorkspaceId ?? null,
  ).length > 0

  return (
    <>
      {CONTEXT_WORKBENCH_LAUNCHER_KINDS.map(kind => {
        const Icon = SURFACE_LAUNCHER_ICONS[kind]
        const item = workbench.items.find(candidate => candidate.kind === kind)
        const active = !!item && workbench.open && workbench.activeItemId === item.id
        if (menu) return <StyledDropdownMenuItem key={kind} onClick={() => onOpenSessionTool(sessionId, kind)}>
          <Icon />{t(surfaceLauncherLabelKey(kind))}
        </StyledDropdownMenuItem>
        return (
          <SessionHeaderIconButton
            key={kind}
            tooltip={t(surfaceLauncherLabelKey(kind))}
            active={active}
            aria-pressed={active}
            onClick={() => onOpenSessionTool(sessionId, kind)}
          >
            <Icon aria-hidden="true" />
          </SessionHeaderIconButton>
        )
      })}
      {onOpenSessionBrowser && (menu ? <StyledDropdownMenuItem onClick={event => onOpenSessionBrowser(event.shiftKey || event.altKey)}>
        <Globe />{t('contentPanel.button.browser')}
      </StyledDropdownMenuItem> : (
        <SessionHeaderIconButton
          tooltip={t('contentPanel.button.browser')}
          active={browserPresent}
          onClick={event => onOpenSessionBrowser(event.shiftKey || event.altKey)}
        >
          <Globe aria-hidden="true" />
        </SessionHeaderIconButton>
      ))}
    </>
  )
}
