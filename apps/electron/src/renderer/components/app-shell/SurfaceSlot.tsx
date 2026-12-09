/**
 * SurfaceSlot
 *
 * Renders a foreground conversation/Primary Surface or active Workbench item.
 *
 * Foreground conversations share the available area and can be removed from
 * the presentation without deleting their Session. Beside Workbench, Primary
 * keeps a reading width while Workbench fills the remaining space.
 */

import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useAtomValue, useSetAtom } from 'jotai'
import { X, ChevronLeft } from '@phaneris/ui/icons'
import { parseRouteToNavigationState } from '../../../shared/route-parser'
import type { ViewRoute } from '../../../shared/routes'
import { navigate } from '@/lib/navigate'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { getSessionTitle } from '@/utils/session'
import {
  activateForegroundSessionAtom,
  focusedSurfaceEntryIdAtom,
  removeForegroundSessionAtom,
  type SurfaceRenderEntry,
} from '@/atoms/workbench'
import { useAppShellContext } from '@/context/AppShellContext'
import { SessionHeaderIconButton } from './SessionHeaderIconButton'
import { SurfacePresentationContext } from '@/context/SurfacePresentationContext'
import { PanelHeaderCenterButton } from '@/components/ui/PanelHeaderCenterButton'
import { MainContentPanel } from './MainContentPanel'
import { residentNavigationAtom } from '../resident-assistant/resident-navigation'
import { BoundPanelContent, isBoundPanelType } from '@/components/content-panels/bound-panel-content'
import { SurfaceFrame } from './SurfaceFrame'
import { surfaceLauncherLabelKey, type SurfaceLauncherKind } from '@/lib/surface-launchers'

interface SurfaceSlotProps {
  entry: SurfaceRenderEntry
  isOnly: boolean
  /** Whether this surface currently owns keyboard focus. */
  isFocusedPanel: boolean
  /** True when two or more conversations are presented side by side. */
  isConversationGroup?: boolean
  isSidebarAndNavigatorHidden: boolean
  /** Whether this panel's left corners touch the window edge (no sidebar/navigator before it) */
  isAtLeftEdge: boolean
  /** Whether this surface's right corners touch the window edge */
  isAtRightEdge: boolean
  /** Optional strip rendered above the surface content (Workbench tabs). */
  topSlot?: React.ReactNode
  /** Compact (mobile) mode — shows back button in panel header */
  isCompact?: boolean
  hidden?: boolean
  /** Compact replacement-mode back behavior. */
  onCompactBack?: () => void
}

export function SurfaceSlot({
  entry,
  isOnly,
  isFocusedPanel,
  isConversationGroup = false,
  isSidebarAndNavigatorHidden,
  isAtLeftEdge,
  isAtRightEdge,
  topSlot,
  isCompact,
  hidden = false,
  onCompactBack,
}: SurfaceSlotProps) {
  const { t } = useTranslation()
  const activateForegroundSession = useSetAtom(activateForegroundSessionAtom)
  const removeForegroundSession = useSetAtom(removeForegroundSessionAtom)
  const setFocusedSurface = useSetAtom(focusedSurfaceEntryIdAtom)
  const parentContext = useAppShellContext()
  const assistantPresentation = useAtomValue(residentNavigationAtom)
  const assistantOpen = !!(assistantPresentation?.open || assistantPresentation?.closing) && assistantPresentation?.workspaceId === parentContext.activeWorkspaceId
  const navState = parseRouteToNavigationState(entry.route)
  // Session titles, for naming the content landmark uniquely per pane.
  const sessionMetaMap = useAtomValue(sessionMetaMapAtom)
  const sessionTitles = useMemo(() => {
    const titles = new Map<string, string>()
    for (const [id, meta] of sessionMetaMap) {
      const title = getSessionTitle(meta).trim()
      if (title) titles.set(id, title)
    }
    return titles
  }, [sessionMetaMap])

  // Build close button for PanelHeader (via context override)
  const closeSession = useCallback(() => {
    if (entry.sessionId && !removeForegroundSession(entry.sessionId)) navigate(entry.route.replace(/\/session\/.*$/, '') as ViewRoute, { skipAutoSelect: true })
  }, [entry.sessionId, entry.route, removeForegroundSession])
  const closeButton = useMemo(() => {
    if (!entry.sessionId || (!isConversationGroup && window.electronAPI.getRuntimeEnvironment?.() !== 'electron')) return undefined
    return (
      <SessionHeaderIconButton
        onClick={closeSession}
        onPointerDown={(event) => event.stopPropagation()}
        tooltip={t("common.close")}
        aria-label={t("common.close")}
      ><X className="size-4" aria-hidden="true" /></SessionHeaderIconButton>
    )
  }, [entry.sessionId, isConversationGroup, closeSession, t])

  // Build back button for compact mode — closes the panel to reveal the session list.
  // Same PanelHeaderCenterButton style as X and share, just on the left side.
  const backButton = useMemo(() => {
    if (!isCompact || !onCompactBack) return undefined
    return (
      <PanelHeaderCenterButton
        icon={<ChevronLeft className="h-4 w-4" />}
        onClick={onCompactBack}
        tooltip={t("common.backToList")}
      />
    )
  }, [isCompact, onCompactBack, t])

  // A landmark needs a name that is unique on the page. Several conversation
  // panes can be open side by side, all sharing the "Sessions" launcher label, so
  // the name is qualified by the pane's own identity: its session title when it
  // has one, otherwise its position among the open surfaces.
  const paneLabel = useMemo(() => {
    const base = t(surfaceLauncherLabelKey(entry.panelType as SurfaceLauncherKind))
    const title = entry.sessionId ? sessionTitles.get(entry.sessionId) : undefined
    if (title) return `${base} — ${title}`
    return isOnly ? base : `${base} ${entry.id}`
  }, [entry.id, entry.panelType, entry.sessionId, isOnly, sessionTitles, t])

  // Override AppShellContext so page headers receive surface controls and
  // session input behavior follows the currently focused surface.
  const contextOverride = useMemo(() => ({
    trailingAction: closeButton,
    onCloseSurface: closeButton ? closeSession : undefined,
    leadingAction: backButton,
    isFocusedPanel: isFocusedPanel && !assistantOpen,
  }), [closeButton, closeSession, backButton, isFocusedPanel, assistantOpen])

  const handlePointerDown = useCallback(() => {
    if (entry.surfaceRole === 'primary' && entry.sessionId) activateForegroundSession(entry.sessionId)
    if (!isFocusedPanel) {
      setFocusedSurface(entry.id)
    }
  }, [activateForegroundSession, entry.id, entry.sessionId, entry.surfaceRole, isFocusedPanel, setFocusedSurface])

  return (
    <SurfaceFrame id={entry.id} label={paneLabel} isOnly={isOnly} isFocusedPanel={isFocusedPanel}
      isConversationGroup={isConversationGroup} isAtLeftEdge={isAtLeftEdge} isAtRightEdge={isAtRightEdge}
      isCompact={isCompact} hidden={hidden} onPointerDown={handlePointerDown} header={topSlot}>
      {isOnly && entry.surfaceRole === 'workbench' && (
        <h1 className="sr-only">{t(surfaceLauncherLabelKey(entry.panelType as SurfaceLauncherKind))}</h1>
      )}
      <SurfacePresentationContext.Provider value={contextOverride}>
        {isBoundPanelType(entry.panelType) ? (
          <BoundPanelContent entry={entry} />
        ) : (
          <MainContentPanel
            navStateOverride={navState}
            isSidebarAndNavigatorHidden={isSidebarAndNavigatorHidden}
          />
        )}
      </SurfacePresentationContext.Provider>
    </SurfaceFrame>
  )
}
