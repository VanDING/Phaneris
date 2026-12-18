/**
 * BoundPanelContent - Central dispatcher for bound content-workbench panels.
 *
 * SurfaceSlot routes the active workbench item by `entry.panelType`. Bound items
 * (files/trajectory/terminal) render here; all other panel types flow through
 * the existing MainContentPanel path.
 *
 * This is the single landing point for the per-panel branches (each bound
 * panel's render is added here). The active session binding is resolved inside
 * each panel from the Workbench binding; the route itself carries no session id.
 *
 * Defensive fallback (required for refresh safety): if the bound route fails to
 * parse — e.g. a hand-edited/obsolete URL whose first segment no longer maps to
 * a bound panel — we render a guidance empty state instead of letting
 * MainContentPanel fall back to the global navigation state.
 */

import { Suspense, lazy } from 'react'
import { useTranslation } from 'react-i18next'
import { isOtherNavigation } from '../../../shared/types'
import { parseRouteToNavigationState } from '../../../shared/route-parser'
import { useAtomValue, useSetAtom } from 'jotai'
import { setExpandedWorkbenchItemAtom, workbenchFullWidthAtom, type SurfaceRenderEntry } from '@/atoms/workbench'
import { useAppShellContext } from '@/context/AppShellContext'
import { FileReader } from './FileReader'
import { PanelEmptyState } from './PanelEmptyState'
import { FilesPanel } from './FilesPanel'
import { TrajectoryPanel } from './TrajectoryPanel'
import { ComputerPanel } from './ComputerPanel'
const TerminalPanel = lazy(() =>
  import('./TerminalPanel').then((module) => ({ default: module.TerminalPanel })),
)

/** True for panel types that are rendered by this dispatcher (bound panels). */
export function isBoundPanelType(panelType: SurfaceRenderEntry['panelType']): boolean {
  return panelType === 'files' || panelType === 'trajectory' || panelType === 'terminal' || panelType === 'computer'
}

function FilesWorkbench({ entry }: { entry: SurfaceRenderEntry }) {
  const { activeWorkspaceId, onOpenFile, onOpenUrl, isCompactMode } = useAppShellContext()
  const expanded = useAtomValue(workbenchFullWidthAtom)
  const setExpanded = useSetAtom(setExpandedWorkbenchItemAtom)
  const reader = entry.reader?.workspaceId === activeWorkspaceId ? entry.reader : undefined
  // Returning from a file opened in Browse/Artifacts reveals its original row and scroll position.
  const keepList = !reader || (reader.returnDock?.open && reader.returnDock.activeItemId === entry.id)
  return <>
    {keepList && <div hidden={!!reader} className="h-full"><FilesPanel sessionId={entry.sessionId} /></div>}
    {reader && <FileReader stack={reader} expanded={expanded}
      onToggleExpand={isCompactMode ? undefined : () => setExpanded(expanded ? null : entry.id)}
      onOpenFile={onOpenFile} onOpenUrl={onOpenUrl} />}
  </>
}

export function BoundPanelContent({ entry }: { entry: SurfaceRenderEntry }) {
  const { t } = useTranslation()

  // Validate the route parses to a bound 'other' navigation state. A bound
  // panel whose route is unparseable must never render the global navigation.
  const navState = parseRouteToNavigationState(entry.route)
  if (!navState || !isOtherNavigation(navState)) {
    return <PanelEmptyState title={t('contentPanel.panelUnavailable')} />
  }

  switch (entry.panelType) {
    case 'files':
      return <FilesWorkbench entry={entry} />
    case 'trajectory':
      return <TrajectoryPanel sessionId={entry.sessionId} />
    case 'computer':
      return <ComputerPanel key={entry.sessionId} sessionId={entry.sessionId} />
    case 'terminal':
      return <TerminalPanel />
    default:
      return <PanelEmptyState title={t('contentPanel.panelUnavailable')} />
  }
}
