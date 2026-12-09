import * as React from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { AnimatePresence, motion } from 'motion/react'
import { useAtom, useAtomValue, useStore } from 'jotai'
import { useTranslation } from 'react-i18next'
import { X } from '@phaneris/ui/icons'
import { PortalStackProvider } from '@phaneris/ui/context'
import { SessionHeaderIconButton } from '@/components/app-shell/SessionHeaderIconButton'
import { SurfacePresentationContext } from '@/context/SurfacePresentationContext'
import { AppShellProvider, useAppShellContext } from '@/context/AppShellContext'
import { StoplightProvider } from '@/context/StoplightContext'
import { clampCompanionPrimaryWidth, DEFAULT_COMPANION_PRIMARY_WIDTH, primarySurfaceAtom, primarySessionIdAtom } from '@/atoms/workbench'
import { closeReaderPageAtom } from '@/atoms/file-reader'
import { WorkbenchLayout } from '../app-shell/WorkbenchLayout'
import { SurfaceFrame } from '../app-shell/SurfaceFrame'
import { ResidentWorkbench } from './ResidentWorkbench'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { navigate } from '@/lib/navigate'
import { isMac, isWindows, isWebUI } from '@/lib/platform'
import ChatPage from '@/pages/ChatPage'
import { COMPACT_CHAT_HEADER_WIDTH, PANEL_EDGE_INSET, PANEL_STACK_VERTICAL_OVERFLOW } from '../app-shell/panel-constants'
import { residentNavigationAtom, residentOriginAtom, residentReturnFocusAtom, residentTaskPanelsAtom, updateResidentDockAtom } from './resident-navigation'

/** A focused assistant view; the previous workspace stays mounted for restoration. */
export function ResidentAssistantSurface() {
  const { t } = useTranslation()
  const parent = useAppShellContext()
  const store = useStore()
  const [presentation, setPresentation] = useAtom(residentNavigationAtom)
  const panels = useAtomValue(residentTaskPanelsAtom)
  const compact = !!parent.isCompactMode
  const origin = useAtomValue(residentOriginAtom)
  const primary = useAtomValue(primarySurfaceAtom)
  const primaryId = useAtomValue(primarySessionIdAtom)
  const [resizing, setResizing] = React.useState(false)
  const [chatSelected, setChatSelected] = React.useState(false)
  const metadata = useAtomValue(sessionMetaMapAtom)
  const surface = React.useRef<HTMLElement>(null)
  const reduce = React.useSyncExternalStore(React.useCallback(onChange => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, []), () => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const layer = 'calc(var(--z-panel) + 1)'
  const open = !!presentation?.open && presentation.workspaceId === parent.activeWorkspaceId
  const dock = open && presentation ? panels[presentation.workspaceId] : undefined
  const fullWidth = !!dock?.open && (compact || !!dock.expanded)
  const chatFocused = !dock?.open || (!fullWidth && chatSelected)
  const currentPage = presentation?.reader?.pages.at(-1)?.key
  React.useLayoutEffect(() => { setChatSelected(false) }, [dock?.open, dock?.activeItem, currentPage])
  const previousDock = React.useRef({ open: false, reading: false })
  React.useEffect(() => {
    const previous = previousDock.current
    previousDock.current = { open: !!dock?.open, reading: dock?.activeItem === 'files' && !!presentation?.reader }
    if (!open || dock?.open || !previous.open || previous.reading) return
    // The narrow menu becomes a direct sidebar button again as the chat widens.
    const host = surface.current
    if (!host) return
    const selector = host.clientWidth >= COMPACT_CHAT_HEADER_WIDTH ? '[data-testid="resident-details-trigger"]' : '[data-testid="session-header-overflow"]'
    const focus = () => {
      const trigger = host.querySelector<HTMLButtonElement>(selector)
      if (trigger) trigger.focus({ preventScroll: true })
      return !!trigger
    }
    if (focus()) return
    const observer = new MutationObserver(() => { if (focus()) observer.disconnect() })
    observer.observe(host, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [open, dock?.open, dock?.activeItem, presentation?.reader])
  const toggleWidth = () => {
    if (presentation) store.set(updateResidentDockAtom, presentation.workspaceId, { expanded: !dock?.expanded })
  }
  const primaryMeta = primaryId ? metadata.get(primaryId) : undefined

  React.useLayoutEffect(() => {
    // A navigation can close before the first commit, leaving no exit to finish.
    if (!open && presentation?.closing && !surface.current) setPresentation(current => current && !current.open ? { ...current, closing: false } : current)
  }, [open, presentation?.closing, setPresentation])

  React.useEffect(() => {
    if (primaryMeta?.sessionKind === 'resident_assistant' && primaryMeta.workspaceId === parent.activeWorkspaceId) navigate(primary.route)
  }, [primaryMeta?.sessionKind, primaryMeta?.workspaceId, parent.activeWorkspaceId, primary.route])
  React.useEffect(() => {
    if (presentation && presentation.workspaceId !== parent.activeWorkspaceId) setPresentation(null)
  }, [presentation, parent.activeWorkspaceId, setPresentation])

  const close = React.useCallback(() => {
    setPresentation(current => current ? { ...current, open: false, closing: true, returnFocus: true } : null)
  }, [setPresentation])
  const presentationContext = React.useMemo(() => ({
    residentAssistantPresentation: true,
    onCloseSurface: close,
    isFocusedPanel: open && chatFocused,
    trailingAction: <SessionHeaderIconButton tooltip={t('common.close')} data-testid="resident-close" onClick={close}><X /></SessionHeaderIconButton>,
  }), [open, chatFocused, t, close])
  const context = React.useMemo(() => ({
    ...parent,
    chatDisplayRef: undefined,
    sessionListSearchQuery: undefined,
    isSearchModeActive: false,
    onChatMatchInfoChange: undefined,
  }), [parent])
  if (!presentation || presentation.workspaceId !== parent.activeWorkspaceId) return null
  const rootStyle = getComputedStyle(document.documentElement)
  const topbarHeight = parseFloat(rootStyle.getPropertyValue('--topbar-height'))
  const inset = parent.isCompactMode ? 0 : PANEL_EDGE_INSET
  const expandedClip = dock?.open
    ? `inset(-${PANEL_STACK_VERTICAL_OVERFLOW}px)`
    : `inset(0px 0px 0px 0px round ${rootStyle.getPropertyValue('--shape-xl').trim()})`
  const clip = `inset(0px ${Math.max(0, window.innerWidth - inset - origin.left - origin.width)}px ${Math.max(0, window.innerHeight - topbarHeight - inset - origin.height)}px ${Math.max(0, origin.left - inset)}px round 8px)`
  return <DialogPrimitive.Root modal={false} disablePointerDismissal open={open} onOpenChange={(next, details) => {
    if (next) return
    if (details.reason === 'escape-key' && dock?.open) {
      details.cancel()
      if (dock.expanded && !compact) toggleWidth()
      else if (presentation.reader && dock.activeItem === 'files') store.set(closeReaderPageAtom)
      else store.set(updateResidentDockAtom, presentation.workspaceId, { open: false, expanded: false })
    } else close()
  }}>
    <DialogPrimitive.Portal keepMounted>
      <AnimatePresence onExitComplete={() => setPresentation(current => current && !current.open ? { ...current, closing: false } : current)}>
        {open && <DialogPrimitive.Popup aria-describedby={undefined} initialFocus={false}
          finalFocus={() => {
            if (store.get(residentNavigationAtom)?.returnFocus) store.set(residentReturnFocusAtom, value => value + 1)
            return false
          }}
          render={<motion.section ref={surface} key={`${presentation.workspaceId}:${presentation.sessionId}`} id="resident-assistant-surface" className="resident-surface"
            data-testid="resident-assistant-surface" data-docked={dock?.open || undefined} data-resident-route={presentation.route} data-shell-platform={isWebUI ? 'browser' : isMac ? 'macos' : isWindows ? 'windows' : 'linux'}
            style={{ zIndex: layer, '--resident-surface-inset': `${inset}px` } as React.CSSProperties}
            initial={{ clipPath: clip, opacity: 0 }} animate={{ clipPath: expandedClip, opacity: 1 }}
            exit={{ clipPath: clip, opacity: 0, transition: { clipPath: { duration: reduce ? 0 : 0.32, ease: [0.32, 0.72, 0, 1] }, opacity: { duration: reduce ? 0 : 0.1, delay: reduce ? 0 : 0.22 } } }}
            transition={{ clipPath: { duration: reduce ? 0 : 0.44, ease: [0.16, 1, 0.3, 1] }, opacity: { duration: reduce ? 0 : 0.1 } }} />}
        >
            <DialogPrimitive.Title className="sr-only">Phaneris</DialogPrimitive.Title>
            <PortalStackProvider layer={layer}>
                <StoplightProvider value={false}>
                  <SurfacePresentationContext.Provider value={presentationContext}>
                    <AppShellProvider value={context}>
                      <WorkbenchLayout entry={dock?.open ? dock : undefined} fullWidth={fullWidth} primaryWidth={dock?.primaryWidth ?? DEFAULT_COMPANION_PRIMARY_WIDTH} isResizing={resizing}
                        onDraggingChange={setResizing}
                        onResize={(width, limit) => store.set(updateResidentDockAtom, presentation.workspaceId, { primaryWidth: clampCompanionPrimaryWidth(width, limit) })}
                        primary={<SurfaceFrame id="resident-chat" label={t('residentAssistant.title')} hidden={fullWidth}
                          isFocusedPanel={chatFocused} isOnly={!dock?.open} isCompact={compact} isAtLeftEdge isAtRightEdge={!dock?.open}
                          onPointerDown={() => setChatSelected(true)}>
                          <motion.div className="resident-surface-chat relative h-full" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                            exit={{ opacity: 0, transition: { duration: reduce ? 0 : 0.1 } }} transition={{ duration: reduce ? 0 : 0.2, delay: reduce ? 0 : 0.1 }}>
                            <ChatPage sessionId={presentation.sessionId} />
                          </motion.div>
                        </SurfaceFrame>}
                        renderWorkbench={item => <ResidentWorkbench dock={item} workspaceId={presentation.workspaceId} sessionId={presentation.sessionId}
                          reader={presentation.reader} compact={compact} onToggleWidth={toggleWidth}
                          focused={!chatFocused} onSelect={() => setChatSelected(false)} />} />
                    </AppShellProvider>
                  </SurfacePresentationContext.Provider>
                </StoplightProvider>
            </PortalStackProvider>
          </DialogPrimitive.Popup>}
      </AnimatePresence>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
}
