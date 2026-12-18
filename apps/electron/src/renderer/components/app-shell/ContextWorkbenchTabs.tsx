import { useTranslation } from 'react-i18next'
import { useAtomValue, useSetAtom } from 'jotai'
import { WorkbenchTabStrip } from './WorkbenchTabStrip'
import { ChevronRight, Link2, Maximize2, Minimize2, Pin, PinOff } from '@phaneris/ui/icons'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '@phaneris/ui'
import {
  activateWorkbenchItemAtom,
  closeWorkbenchItemAtom,
  collapseWorkbenchAtom,
  setWorkbenchItemBindingAtom,
  type WorkbenchState,
} from '@/atoms/workbench'
import { expandedWorkbenchItemIdAtom } from '@/atoms/overlay'
import { activeSessionIdAtom } from '@/atoms/active-session'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { SURFACE_LAUNCHER_ICONS } from './SurfaceLauncherButtons'
import { surfaceLauncherLabelKey } from '@/lib/surface-launchers'
import { useAppShellContext } from '@/context/AppShellContext'

interface ContextWorkbenchTabsProps {
  state: WorkbenchState
}

/**
 * Persistent tab strip for Context Workbench items.
 *
 * Tabs stay mounted as lightweight state, while SurfaceContainer renders
 * only `activeItemId`. Closing the dock keeps the tab set for fast restore;
 * closing a tab removes that item completely.
 */
export function ContextWorkbenchTabs({ state }: ContextWorkbenchTabsProps) {
  const { t } = useTranslation()
  const activate = useSetAtom(activateWorkbenchItemAtom)
  const close = useSetAtom(closeWorkbenchItemAtom)
  const collapse = useSetAtom(collapseWorkbenchAtom)
  const setBinding = useSetAtom(setWorkbenchItemBindingAtom)
  const expandedItemId = useAtomValue(expandedWorkbenchItemIdAtom)
  const setExpandedItemId = useSetAtom(expandedWorkbenchItemIdAtom)
  const activeSessionId = useAtomValue(activeSessionIdAtom)
  const sessionMetaMap = useAtomValue(sessionMetaMapAtom)
  const { activeWorkspaceId } = useAppShellContext()
  const activeItem = state.items.find((item) => item.id === state.activeItemId) ?? null
  const boundSessionId = activeItem?.binding.type === 'session'
    ? activeItem.binding.sessionId
    : activeSessionId
  const activeSessionName = boundSessionId
    ? sessionMetaMap.get(boundSessionId)?.name ?? boundSessionId
    : null
  const isPinned = activeItem?.binding.type === 'session'
  const expanded = activeItem?.id === expandedItemId

  const focusTab = (itemId: string) => {
    requestAnimationFrame(() => {
      document.getElementById(`workbench-tab-${itemId}`)?.focus()
    })
  }

  const handleClose = (itemId: string, index: number) => {
    const closingItem = state.items[index]
    if (closingItem?.kind === 'terminal' && activeWorkspaceId) void window.electronAPI.destroyTerminalForWorkspace(activeWorkspaceId)
    const focusTarget = itemId === state.activeItemId
      ? state.items[index + 1] ?? state.items[index - 1]
      : state.items.find((item) => item.id === state.activeItemId)
    close(itemId)
    if (expandedItemId === itemId) setExpandedItemId(null)
    if (focusTarget) focusTab(focusTarget.id)
  }

  if (activeItem?.reader && state.items.length === 1) return null
  return (
    <WorkbenchTabStrip items={state.items.map(item => ({ id: item.id, icon: SURFACE_LAUNCHER_ICONS[item.kind], label: t(surfaceLauncherLabelKey(item.kind)) }))}
      activeId={state.activeItemId} onActivate={activate} onClose={handleClose} hideActiveClose={!!activeItem?.reader}>
      {!activeItem?.reader && <>


      {activeSessionName && activeItem?.kind !== 'terminal' && (
        <span
          className="@max-[700px]/panel:hidden flex min-w-0 max-w-44 shrink items-center gap-1 rounded-full border border-border/50 bg-foreground/[0.02] px-2 py-0.5 text-meta text-muted-foreground"
          title={activeSessionName}
        >
          <Link2 className="h-3 w-3 shrink-0" />
          <span className="truncate">{activeSessionName}</span>
        </span>
      )}

      {activeItem && activeItem.kind !== 'terminal' && activeItem.kind !== 'computer' && activeSessionId && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => setBinding({
                id: activeItem.id,
                binding: isPinned
                  ? { type: 'follow-primary' }
                  : { type: 'session', sessionId: activeSessionId },
              })}
              className={cn(
                'craft-control craft-focus flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
                isPinned ? 'text-foreground' : 'text-muted-foreground',
              )}
              aria-pressed={isPinned}
              aria-label={t(isPinned ? 'contentPanel.followSession' : 'contentPanel.pinSession')}
            >
              {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t(isPinned ? 'contentPanel.followSession' : 'contentPanel.pinSession')}</TooltipContent>
        </Tooltip>
      )}

      {activeItem && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => setExpandedItemId(expanded ? null : activeItem.id)}
              className="craft-focus flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={t(expanded ? 'contentPanel.restore' : 'contentPanel.expand')}
            >
              {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t(expanded ? 'contentPanel.restore' : 'contentPanel.expand')}</TooltipContent>
        </Tooltip>
      )}

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => expanded ? setExpandedItemId(null) : collapse()}
            className="craft-focus flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={t(expanded ? 'contentPanel.restore' : 'contentPanel.collapse')}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{t(expanded ? 'contentPanel.restore' : 'contentPanel.collapse')}</TooltipContent>
      </Tooltip>
      </>}
    </WorkbenchTabStrip>
  )
}
