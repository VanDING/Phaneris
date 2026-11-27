/**
 * TopBar - Persistent top bar above all panels (Slack-style)
 *
 * Layout: [Sidebar] [Session list] [Menu] [Back] [Forward] [Workspace selector] ... [Browser strip] [+] [Help]
 *
 * Fixed at top of window, 48px tall.
 * macOS: offset left to avoid stoplight controls.
 */

import { useTranslation } from "react-i18next"
import { CheckCircle2, ChevronLeft, ChevronRight, DatabaseZap, ExternalLink, HelpCircle, List, MessageSquare, Settings, Webhook, Zap } from 'lucide-react'
import { Tooltip, TooltipTrigger, TooltipContent } from "@phaneris/ui"
import { PanelLeftRounded } from "../icons/PanelLeftRounded"
import { TopBarButton } from "../ui/TopBarButton"
import { cn } from "@/lib/utils"
import { isMac, isWebUI, isWindows } from "@/lib/platform"
import { useActionLabel } from "@/actions"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  StyledDropdownMenuContent,
  StyledDropdownMenuItem,
  StyledDropdownMenuSeparator,
} from "@/components/ui/styled-dropdown"
import type { SettingsMenuItem } from "../../../shared/menu-schema"

import { useEffect, useRef, useState } from "react"
import { BrowserTabStrip } from "../browser/BrowserTabStrip"
import { CompactSurfaceLaunchers } from './CompactSurfaceLaunchers'
import { SurfaceLauncherButtons } from "./SurfaceLauncherButtons"
import type { SurfaceLauncherKind } from "@/lib/surface-launchers"
import type { Workspace } from "../../../shared/types"
import { WorkspaceSwitcher } from "./WorkspaceSwitcher"
import { CompactWorkspaceSwitcher } from "./CompactWorkspaceSwitcher"
import { getDocSlug } from "@phaneris/shared/docs/doc-links"
import { openDocs } from "@/atoms/docs"
import { AppMenu } from "../AppMenu"
import { ResidentAssistantEntry } from '../resident-assistant/ResidentAssistantEntry'

const RIGHT_SLOT_FULL_BADGES_THRESHOLD = 420
const RIGHT_SLOT_TWO_BADGES_THRESHOLD = 300

interface TopBarProps {
  workspaces: Workspace[]
  activeWorkspaceId: string | null
  onSelectWorkspace: (workspaceId: string, openInNewWindow?: boolean) => void | Promise<void>
  workspaceUnreadMap?: Record<string, boolean>
  onWorkspaceCreated?: (workspace: Workspace) => void
  onWorkspaceRemoved?: () => void
  activeSessionId?: string | null
  onNewChat: () => void
  onNewWindow?: () => void
  onOpenSettings: () => void
  onOpenSettingsSubpage: (subpage: SettingsMenuItem['id']) => void
  onOpenKeyboardShortcuts: () => void
  onOpenStoredUserPreferences: () => void
  onBack: () => void
  onForward: () => void
  canGoBack: boolean
  canGoForward: boolean
  onToggleSidebar: () => void
  onToggleFocusMode: () => void
  onNewSessionFromToolbar: () => void
  onAddBrowserPanel: () => void
  /** When true, hides controls that don't apply in compact/mobile layout */
  isCompact?: boolean
  /** Navigate a Primary launcher or activate/create a Workbench item. */
  onOpenLauncher?: (kind: SurfaceLauncherKind) => void
  /** Focus an existing browser window or create a new one */
  onOpenBrowser?: () => void
  /** Toggle the navigator (session list) column visibility — decision #7 */
  onToggleSessionList?: () => void
  isNavigatorVisible?: boolean
}

export function TopBar({
  workspaces,
  activeWorkspaceId,
  onSelectWorkspace,
  workspaceUnreadMap,
  onWorkspaceCreated,
  onWorkspaceRemoved,
  activeSessionId,
  onNewChat,
  onNewWindow,
  onOpenSettings,
  onOpenSettingsSubpage,
  onOpenKeyboardShortcuts,
  onOpenStoredUserPreferences,
  onBack,
  onForward,
  canGoBack,
  canGoForward,
  onToggleSidebar,
  onToggleFocusMode,
  onNewSessionFromToolbar,
  onAddBrowserPanel,
  isCompact,
  onOpenLauncher,
  onOpenBrowser,
  onToggleSessionList,
  isNavigatorVisible,
}: TopBarProps) {
  const { t } = useTranslation()
  const [maxVisibleBrowserBadges, setMaxVisibleBrowserBadges] = useState(3)
  const [denseToolbar, setDenseToolbar] = useState(() => window.matchMedia('(max-width: 1400px), (pointer: coarse)').matches)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1400px), (pointer: coarse)')
    const update = () => setDenseToolbar(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const rightSlotRef = useRef<HTMLDivElement | null>(null)
  const workspaceSlotRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const workspaceButton = workspaceSlotRef.current?.querySelector('button')
    const topbar = workspaceButton?.closest<HTMLElement>('.resident-topbar')
    if (!workspaceButton || !topbar) return
    const syncHeight = () => topbar.style.setProperty('--resident-entry-height', `${workspaceButton.getBoundingClientRect().height}px`)
    const observer = new ResizeObserver(syncHeight)
    observer.observe(workspaceButton)
    syncHeight()
    return () => observer.disconnect()
  }, [isCompact])

  const goBackHotkey = useActionLabel('nav.goBackAlt').hotkey
  const goForwardHotkey = useActionLabel('nav.goForwardAlt').hotkey

  useEffect(() => {
    const slotEl = rightSlotRef.current
    if (!slotEl) return

    let frame = 0

    const updateBadgeDensity = () => {
      const slotWidth = slotEl.getBoundingClientRect().width
      const nextMaxVisibleBadges = slotWidth >= RIGHT_SLOT_FULL_BADGES_THRESHOLD
        ? 3
        : slotWidth >= RIGHT_SLOT_TWO_BADGES_THRESHOLD
          ? 2
          : 1

      setMaxVisibleBrowserBadges((prev) => (prev === nextMaxVisibleBadges ? prev : nextMaxVisibleBadges))
    }

    const schedule = () => {
      if (frame) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(updateBadgeDensity)
    }

    const observer = new ResizeObserver(schedule)
    observer.observe(slotEl)
    updateBadgeDensity()

    return () => {
      if (frame) cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [workspaces.length, activeWorkspaceId])

  // Stoplight padding clears macOS traffic-light controls, which only exist
  // in the Electron desktop window. The webui runs in a regular browser tab
  // and has no traffic lights regardless of host OS — collapse to a normal
  // 12px inset so the logo sits at the edge.
  const menuLeftPadding = isMac && !isWebUI ? 86 : 12

  return (
    // `role="banner"` (the `<header>` landmark at page level): this is the app's
    // global toolbar, not page content. Without a landmark every control in it —
    // the main-view switcher, the tool group, the workspace picker — was reported
    // as "content not contained by landmarks", which was the single largest source
    // of the `region` rule (23 nodes for the switcher group alone). It is also the
    // correct semantics: a fixed toolbar that owns the window's identity belongs in
    // the banner.
    <div
      role="banner"
      aria-label={t('topBar.label')}
      data-compact={isCompact || undefined}
      className="resident-topbar fixed top-0 left-0 right-0 z-panel titlebar-drag-region"
      style={{
        height: 'var(--topbar-height)',
        ...(isWindows && !isWebUI ? {
          left: 'env(titlebar-area-x, 0px)',
          right: 'auto',
          width: 'env(titlebar-area-width, 100%)',
        } : {}),
      }}
    >
      <div className="flex h-full w-full items-center justify-between gap-2">
      {/* === LEFT: App menu + Sidebar + Navigation + Workspace === */}
      {/* Keep this container draggable. Only individual interactive controls should use titlebar-no-drag. */}
      {/* In compact mode the right slot is hidden, so we add right padding here
          so the workspace pill doesn't run flush against the viewport edge. */}
      <div
        className="resident-topbar-start pointer-events-auto flex min-w-0 flex-1 items-center gap-0.5"
        style={{ paddingLeft: menuLeftPadding }}
      >
        <div className="flex items-center gap-0.5">
        <AppMenu
          onNewChat={onNewChat}
          onNewWindow={onNewWindow}
          onOpenSettings={onOpenSettings}
          onOpenSettingsSubpage={onOpenSettingsSubpage}
          onOpenKeyboardShortcuts={onOpenKeyboardShortcuts}
          onOpenStoredUserPreferences={onOpenStoredUserPreferences}
          onToggleSidebar={onToggleSidebar}
          onToggleFocusMode={onToggleFocusMode}
        />
        {!isCompact && (
        <>
          <Tooltip>
            <TooltipTrigger asChild>
              <TopBarButton onClick={onToggleSidebar} aria-label={t("menu.toggleSidebar")}>
                <PanelLeftRounded className="h-control-2xs w-[18px] text-text-secondary" />
              </TopBarButton>
            </TooltipTrigger>
            <TooltipContent side="bottom">{t("menu.toggleSidebar")}</TooltipContent>
          </Tooltip>

          {onToggleSessionList && (
            <Tooltip>
              <TooltipTrigger asChild>
                <TopBarButton
                  onClick={onToggleSessionList}
                  aria-label={t(isNavigatorVisible ? 'contentPanel.hideNavigator' : 'contentPanel.showNavigator')}
                  aria-expanded={isNavigatorVisible}
                >
                  <List className="h-control-2xs w-[18px] text-text-secondary" />
                </TopBarButton>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t(isNavigatorVisible ? 'contentPanel.hideNavigator' : 'contentPanel.showNavigator')}</TooltipContent>
            </Tooltip>
          )}
        </>
        )}

        </div>

        {/* Back / Forward / Workspace selector (moved from center).
            In compact mode the back/forward buttons are dropped — the iOS-style
            drill-in chevron in PanelHeader plus the browser's native back gesture
            cover that affordance, and the freed width lets the workspace pill
            actually fit on phone-width viewports. */}
        <div className={cn("ml-1 flex min-w-0 items-center gap-1", isCompact ? "flex-1" : "w-[clamp(220px,42vw,640px)]")}>
          {!isCompact && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <TopBarButton onClick={onBack} disabled={!canGoBack} aria-label={t("common.back")}>
                    <ChevronLeft className="h-control-2xs w-[18px] text-text-secondary" />
                  </TopBarButton>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t("common.back")} {goBackHotkey}</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <TopBarButton onClick={onForward} disabled={!canGoForward} aria-label={t("common.forward")}>
                    <ChevronRight className="h-control-2xs w-[18px] text-text-secondary" />
                  </TopBarButton>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t("common.forward")} {goForwardHotkey}</TooltipContent>
              </Tooltip>
            </>
          )}

          <div ref={workspaceSlotRef} className="resident-workspace-slot min-w-0 flex-1">
            {isCompact ? (
              <CompactWorkspaceSwitcher
                workspaces={workspaces}
                activeWorkspaceId={activeWorkspaceId}
                onSelect={onSelectWorkspace}
                onWorkspaceCreated={onWorkspaceCreated}
                onWorkspaceRemoved={onWorkspaceRemoved}
                workspaceUnreadMap={workspaceUnreadMap}
              />
            ) : (
              <WorkspaceSwitcher
                variant="topbar"
                workspaces={workspaces}
                activeWorkspaceId={activeWorkspaceId}
                onSelect={onSelectWorkspace}
                onWorkspaceCreated={onWorkspaceCreated}
                onWorkspaceRemoved={onWorkspaceRemoved}
                workspaceUnreadMap={workspaceUnreadMap}
              />
            )}
          </div>
        </div>
      </div>

      <ResidentAssistantEntry />

      {/* === RIGHT: Browser strip + add + help === */}
      {!isCompact && (
      <div ref={rightSlotRef} className="flex min-w-0 shrink-0 items-center justify-end gap-1" style={{ paddingRight: 12, maxWidth: 'max(0px, calc(env(titlebar-area-width, 100vw) + env(titlebar-area-x, 0px) - 50vw - var(--resident-entry-width) / 2 - 12px))' }}>
        {!denseToolbar && <div className="min-w-0">
          <BrowserTabStrip activeSessionId={activeSessionId} maxVisibleBadges={maxVisibleBrowserBadges} />
        </div>}
        {onOpenLauncher && onOpenBrowser && (
          denseToolbar ? <CompactSurfaceLaunchers onOpenLauncher={onOpenLauncher} onOpenBrowser={onOpenBrowser} onNewSession={onNewSessionFromToolbar} onNewBrowser={onAddBrowserPanel} /> : <SurfaceLauncherButtons
            onOpenLauncher={onOpenLauncher}
            onOpenBrowser={onOpenBrowser}
            onNewSession={onNewSessionFromToolbar}
            onNewBrowser={onAddBrowserPanel}
          />
        )}
        {/* Help button */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <TopBarButton aria-label={t("menu.helpAndDocs")} className="h-control-sm w-[26px] rounded-lg">
              <HelpCircle className="h-4 w-4 text-text-secondary" />
            </TopBarButton>
          </DropdownMenuTrigger>
          <StyledDropdownMenuContent align="end" minWidth="min-w-48">
            <StyledDropdownMenuItem onClick={() => openDocs(getDocSlug('sources'))}>
              <DatabaseZap className="h-3.5 w-3.5" />
              <span className="flex-1">{t("sidebar.sources")}</span>
              <ExternalLink className="h-3 w-3 text-muted-foreground" />
            </StyledDropdownMenuItem>
            <StyledDropdownMenuItem onClick={() => openDocs(getDocSlug('skills'))}>
              <Zap className="h-3.5 w-3.5" />
              <span className="flex-1">{t("sidebar.skills")}</span>
              <ExternalLink className="h-3 w-3 text-muted-foreground" />
            </StyledDropdownMenuItem>
            <StyledDropdownMenuItem onClick={() => openDocs(getDocSlug('statuses'))}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span className="flex-1">{t("sidebar.statuses")}</span>
              <ExternalLink className="h-3 w-3 text-muted-foreground" />
            </StyledDropdownMenuItem>
            <StyledDropdownMenuItem onClick={() => openDocs(getDocSlug('permissions'))}>
              <Settings className="h-3.5 w-3.5" />
              <span className="flex-1">{t("settings.permissions.title")}</span>
              <ExternalLink className="h-3 w-3 text-muted-foreground" />
            </StyledDropdownMenuItem>
            <StyledDropdownMenuItem onClick={() => openDocs(getDocSlug('automations'))}>
              <Webhook className="h-3.5 w-3.5" />
              <span className="flex-1">{t("sidebar.automations")}</span>
              <ExternalLink className="h-3 w-3 text-muted-foreground" />
            </StyledDropdownMenuItem>
            <StyledDropdownMenuItem onClick={() => openDocs(getDocSlug('messaging'))}>
              <MessageSquare className="h-3.5 w-3.5" />
              <span className="flex-1">{t("settings.messaging.title")}</span>
              <ExternalLink className="h-3 w-3 text-muted-foreground" />
            </StyledDropdownMenuItem>
            <StyledDropdownMenuSeparator />
            <StyledDropdownMenuItem onClick={() => openDocs()}>
              <ExternalLink className="h-3.5 w-3.5" />
              <span className="flex-1">{t("menu.allDocumentation")}</span>
            </StyledDropdownMenuItem>
          </StyledDropdownMenuContent>
        </DropdownMenu>
      </div>
      )}
      </div>
    </div>
  )
}
