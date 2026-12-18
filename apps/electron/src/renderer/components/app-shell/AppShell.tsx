import { useSessionNavigation } from './use-session-navigation'
import { DEFAULT_PERMISSION_MODES } from "@phaneris/shared/agent/modes"
import { DECISION_SETTINGS_CHANGED_EVENT, guardedModeAvailableAtom } from "@/atoms/permission-modes"
import * as React from "react"
import { useTranslation, Trans } from "react-i18next"
import { useRef, useState, useEffect, useCallback, useMemo } from "react"
import { useAtomValue, useStore } from "jotai"
import {
  Archive,
  Flag,
  ListFilter,
  Tag,
  Check,
  Search,
  Plus,
  Database,
  Inbox,
  Folder,
  Calendar,
  Layers,
  ListTodo,
  Info,
  MailOpen,
  FolderKanban,
  PanelsTopLeft,
  Blocks,
} from "@phaneris/ui/icons"
// SessionStatusIcons no longer used - icons come from dynamic sessionStatuses
import { TopBar } from "./TopBar"
import { ResidentAssistantSurface } from '../resident-assistant/ResidentAssistantSurface'
import { openResidentFilesAtom, residentNavigationAtom, residentTaskPanelsAtom, updateResidentDockAtom } from '../resident-assistant/resident-navigation'
import { SquarePenRounded } from "../icons/SquarePenRounded"
import { SessionFilterChips } from "./SessionFilterChips"
import { ResourceTabs, useResourceTabs } from "./ResourceTabs"
import { cn } from "@/lib/utils"
import { readAfterReconnect } from "@/lib/read-after-reconnect"
import { useWorkspaceResources } from "@/hooks/useWorkspaceResources"
import { isMac, isWindows, isWebUI } from "@/lib/platform"
import { Button } from "@/components/ui/button"
import { HeaderIconButton } from "@/components/ui/HeaderIconButton"
import { resolveInheritedFilterParams, type FilterMode } from "./inherited-filter-params"
import {
  AltExcludeTooltip,
  FilterLabelItems,
  FilterMenuRow,
  FilterModeBadge,
  FilterModeSubMenuItems,
} from './filter-menu-parts'
import { Tooltip, TooltipTrigger, TooltipContent, activateOnKey } from "@phaneris/ui"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuSub,
  StyledDropdownMenuContent,
  StyledDropdownMenuItem,
  StyledDropdownMenuSeparator,
  StyledDropdownMenuSubTrigger,
  StyledDropdownMenuSubContent,
} from "@/components/ui/styled-dropdown"
import {
  ContextMenu,
  ContextMenuTrigger,
  StyledContextMenuContent,
} from "@/components/ui/styled-context-menu"
import { ContextMenuProvider } from "@/components/ui/menu-context"
import { SidebarMenu } from "./SidebarMenu"
import { SessionList, type ChatGroupingMode } from "./SessionList"
import { SurfaceContainer } from "./SurfaceContainer"
import { CompactSessionListFilter } from "./CompactSessionListFilter"
import type { ChatDisplayHandle } from "./ChatDisplay"
import { LeftSidebar, isSeparatorItem, type SidebarItem } from "./LeftSidebar"
import { useSession } from "@/hooks/useSession"
import { AppShellProvider, type AppShellContextType } from "@/context/AppShellContext"
import { EscapeInterruptProvider, useEscapeInterrupt } from "@/context/EscapeInterruptContext"
import { useTheme } from "@/context/ThemeContext"
import { getResizeGradientStyle } from "@/hooks/useResizeGradient"
import { useAction, useActionLabel } from "@/actions"
import { useFocusZone } from "@/hooks/keyboard"
import { useFocusContext } from "@/context/FocusContext"
import { useSetAtom } from "jotai"
import type { LoadedSource, LoadedSkill, PermissionMode, PluginSummary } from "../../../shared/types"
import { sessionMetaMapAtom, sendToWorkspaceAtom } from "@/atoms/sessions"
import { projectsStateAtom } from "@/atoms/projects"
import { useCommitSessionAction, type SessionActionOptions } from "@/hooks/useCommitSessionAction"
import { sourcesAtom } from "@/atoms/sources"
import { skillsAtom } from "@/atoms/skills"
import { pluginsAtom, pluginLoadErrorsAtom } from "@/atoms/plugins"
import { activeSessionIdAtom } from "@/atoms/active-session"
import { filesPanelViewAtom, type FilesPanelView } from "@/atoms/content-panel-ui"
import {
  addForegroundSessionAtom,
  collapseWorkbenchAtom,
  foregroundSessionCountAtom,
  MAX_FOREGROUND_CONVERSATIONS,
  focusNextSurfaceAtom,
  focusPreviousSurfaceAtom,
  openWorkbenchItemAtom,
  activateForegroundSessionAtom,
  primarySessionIdAtom,
  renderedWorkbenchItemAtom,
  renderedSurfaceCountAtom,
  workbenchStateAtom,
  workbenchFullWidthAtom,
  navigatorRevealRequestAtom,
  setExpandedWorkbenchItemAtom,
} from "@/atoms/workbench"
import { browserInstancesAtom, activeBrowserInstanceIdAtom, filterInstancesForWorkspace } from "@/atoms/browser-pane"
import {
  SURFACE_LAUNCHER_ROUTES,
  isPrimarySurfaceKind,
  type SurfaceLauncherKind,
  type ContextWorkbenchLauncherKind,
} from "@/lib/surface-launchers"
import { type SessionStatusId, type SessionStatus, statusConfigsToSessionStatuses } from "@/config/session-status-config"
import { useStatuses } from "@/hooks/useStatuses"
import { useViews } from "@/hooks/useViews"
import { useContainerWidth } from "@/hooks/useContainerWidth"
import { useComputerViewerLifetime } from "@/hooks/useComputerWindow"
import { useCoarsePointer } from "@/hooks/useCoarsePointer"
import { LabelIcon } from "@/components/ui/label-icon"
import { filterSessionStatuses as filterLabelMenuStates } from "@/components/ui/label-menu"
import { createLabelMenuItems, filterItems as filterLabelMenuItems, type LabelMenuItem } from "@/components/ui/label-menu-utils"
import { getLabelDisplayName, findLabelById, sortLabelsForDisplay } from "@phaneris/shared/labels"
import * as storage from "@/lib/local-storage"
import { toast } from '@phaneris/ui/ui/toast'
import { navigate, routes } from "@/lib/navigate"
import { useWorkspaceChatStarters } from '@/hooks/useWorkspaceChatStarters'
import { InputPreferencesProvider } from '@/hooks/useInputPreferences'
import { buildNavigatorRootRoute, hasNavigator, fitNavigatorWidth } from "@/lib/nav-helpers"
import { navigatorOwnsHeadingOne as navigatorOwnsH1 } from "@/lib/navigator-heading"
import {
  ARCHIVED_FILTER_ID, FLAGGED_FILTER_ID, filterSessions, filtersForNewProjectSession,
  type FilterEntry, type StoredViewFilters,
} from "@/lib/session-filter-model"
import {
  useNavigation,
  isSessionsNavigation,
  isSourcesNavigation,
  isSettingsNavigation,
  isSkillsNavigation,
  isPluginsNavigation,
  isAutomationsNavigation,
  isProjectsNavigation,
  isPagesNavigation,
} from "@/context/NavigationContext"
import type { SettingsSubpage } from "../../../shared/types"
import { deleteSourceWithConfirmation } from "./delete-source"
import { SourcesListPanel } from "./SourcesListPanel"
import { SkillsListPanel } from "./SkillsListPanel"
import { PluginsListPanel } from "./PluginsListPanel"
import { AutomationsListPanel } from "../automations/AutomationsListPanel"
import { ProjectsListPanel } from "./ProjectsListPanel"
import { useAutomations } from "@/hooks/useAutomations"
import { useProjects } from "@/hooks/useProjects"
import { usePages } from "@/hooks/usePages"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { PanelHeader } from "./PanelHeader"
import { FabNewChat } from "./FabNewChat"
import { SendToWorkspaceDialog } from "./SendToWorkspaceDialog"
import { CreateProjectDialog } from "../projects/CreateProjectDialog"
import { MessagingDialogHost } from "@/components/messaging/MessagingDialogHost"
import { EditPopover, getEditConfig, type EditContextKey } from "@/components/ui/EditPopover"
import { SidebarProfile } from './SidebarProfile'
import SettingsNavigator from "@/pages/settings/SettingsNavigator"
import {
  PANEL_GAP,
  COMPACT_SHELL_WIDTH,
  SIDEBAR_RAIL_WIDTH,
  SIDEBAR_TOUCH_RAIL_WIDTH,
  PANEL_EDGE_INSET,
  PANEL_SASH_HALF_HIT_WIDTH,
  PANEL_SASH_HIT_WIDTH,
  PANEL_SASH_LINE_WIDTH,
} from "./panel-constants"
import { hasOpenOverlay } from "@/lib/overlay-detection"

import { dispatchFocusInputEvent } from "./input/focus-input-events"

/**
 * AppShellProps - Minimal props interface for AppShell component
 *
 * Data and callbacks come via contextValue (AppShellContextType).
 * Only UI-specific state is passed as separate props.
 *
 * Adding new features:
 * 1. Add to AppShellContextType in context/AppShellContext.tsx
 * 2. Update App.tsx to include in contextValue
 * 3. Use via useAppShellContext() hook in child components
 */
interface AppShellProps {
  /** All data and callbacks - passed directly to AppShellProvider */
  contextValue: AppShellContextType
  menuNewChatTrigger?: number
  /** Focused mode - hides sidebars, shows only the chat content */
  isFocusedMode?: boolean
}

/**
 * AppShell - Main 3-panel layout container
 *
 * Layout: [Icon rail] | [NavigatorPanel] | [MainContentPanel]
 */
export function AppShell(props: AppShellProps) {
  // Wrap with EscapeInterruptProvider so AppShellContent can use useEscapeInterrupt
  return (
    <EscapeInterruptProvider>
      <InputPreferencesProvider workspaceId={props.contextValue.activeWorkspaceId}>
        <AppShellContent {...props} />
      </InputPreferencesProvider>
    </EscapeInterruptProvider>
  )
}

/**
 * AppShellContent - Inner component that contains all the AppShell logic
 * Separated to allow useEscapeInterrupt hook to work (must be inside provider)
 */
function AppShellContent({
  contextValue,
  menuNewChatTrigger,
  isFocusedMode = false,
}: AppShellProps) {
  // Destructure commonly used values from context
  // Note: sessions is NOT destructured here - we use sessionMetaMapAtom instead
  // to prevent closures from retaining the full messages array
  const {
    workspaces,
    activeWorkspaceId,
    onCreateSession,
    sessionOptions,
    onSelectWorkspace,
    onRefreshWorkspaces,
    onDeleteSession,
    onFlagSession,
    onUnflagSession,
    onArchiveSession,
    onUnarchiveSession,
    onMarkSessionRead,
    onMarkSessionUnread,
    onSessionStatusChange,
    onRenameSession,
    onOpenSettings,
    onOpenKeyboardShortcuts,
    onOpenStoredUserPreferences,
    onReset,
    onSendMessage,
    openNewChat,
    pendingPermissions,
  } = contextValue

  const { t } = useTranslation()

  // Get hotkey labels from centralized action registry
  const newChatHotkey = useActionLabel('app.newChat').hotkey

  // The rail starts visible regardless of the old expanded-sidebar preference.
  const [isRailVisible, setIsRailVisible] = useState(true)
  // Navigator (session list) visibility — toggled independently of the rail
  // by the session-list button (decision #7).
  const [isNavigatorVisible, setIsNavigatorVisible] = React.useState(() => {
    return storage.get(storage.KEYS.navigatorVisible, true)
  })
  const [isManagementNavigatorVisible, setIsManagementNavigatorVisible] = useState(true)
  // Preserve the preferred width when the window has less space.
  const [sessionListWidth, setSessionListWidth] = React.useState(() => storage.get(storage.KEYS.sessionListWidth, 300))

  // Hides both sidebar and navigator (CMD+. toggle)
  // Seed from either focused window param or persisted preference, then keep it toggleable.
  const [isSidebarAndNavigatorHidden, setIsSidebarAndNavigatorHidden] = React.useState(() => {
    return isFocusedMode || storage.get(storage.KEYS.focusModeEnabled, false)
  })

  // Auto-compact mode: shell width below mobile threshold hides sidebar/navigator
  // and switches to single-panel mode. Works in both webui (narrow viewport) and
  // desktop (narrow window or small screen).
  const shellRef = useRef<HTMLDivElement>(null)
  const shellWidth = useContainerWidth(shellRef)
  const isAutoCompact = shellWidth > 0 && shellWidth < COMPACT_SHELL_WIDTH
  const primarySessionId = useAtomValue(primarySessionIdAtom)
  useComputerViewerLifetime()
  const workbenchItem = useAtomValue(renderedWorkbenchItemAtom)
  const besideSession = !!primarySessionId && !!workbenchItem && !isAutoCompact
  const [dockNavigation, setDockNavigation] = useState<{ sidebar?: boolean; list?: boolean; focusMode?: boolean }>({})
  useEffect(() => {
    if (!besideSession) setDockNavigation(current => Object.keys(current).length ? {} : current)
  }, [besideSession])

  const focusMode = besideSession ? dockNavigation.focusMode ?? isSidebarAndNavigatorHidden : isSidebarAndNavigatorHidden
  const effectiveSidebarAndNavigatorHidden = focusMode || isAutoCompact
  const toggleFocusMode = useCallback(() => {
    if (besideSession) setDockNavigation(current => ({ ...current, focusMode: !focusMode }))
    else setIsSidebarAndNavigatorHidden(value => !value)
  }, [besideSession, focusMode])
  const coarsePointer = useCoarsePointer()
  const sidebarRailWidth = coarsePointer ? SIDEBAR_TOUCH_RAIL_WIDTH : SIDEBAR_RAIL_WIDTH
  const showRail = besideSession ? dockNavigation.sidebar ?? isRailVisible : isRailVisible
  const effectiveSidebarWidth = effectiveSidebarAndNavigatorHidden || !showRail ? 0 : sidebarRailWidth
  const maxNavigatorWidth = fitNavigatorWidth(shellWidth, effectiveSidebarWidth, 480)
  const minNavigatorWidth = Math.min(240, maxNavigatorWidth)
  const [isResizing, setIsResizing] = useState(false)
  const [sessionListHandleY, setSessionListHandleY] = React.useState<number | null>(null)
  const sessionListHandleRef = React.useRef<HTMLDivElement>(null)
  const resizeStartRef = React.useRef({ x: 0, width: 0, preferredWidth: 0 })
  const [session, setSession] = useSession()
  const { resolvedMode, isDark, setMode, presetTheme } = useTheme()
  const hasThemedNavigatorSurface = presetTheme !== null && (
    isDark
      ? (presetTheme.dark?.navigator ?? presetTheme.navigator) !== undefined
      : presetTheme.navigator !== undefined
  )
  const { canGoBack, canGoForward, goBack, goForward, navigateToSession, labelConfigs } = useNavigation()

  // Double-Esc interrupt feature: first Esc shows warning, second Esc interrupts
  const { handleEscapePress } = useEscapeInterrupt()

  // UNIFIED NAVIGATION STATE - single source of truth from NavigationContext
  // Derived from the single Primary Surface; Workbench focus cannot change it.
  const { navState, sessionsContext, isSessionsListVisible } = useSessionNavigation()

  const store = useStore()
  const surfaceCount = useAtomValue(renderedSurfaceCountAtom)
  const residentPresentation = useAtomValue(residentNavigationAtom)
  const isWorkbenchFullWidth = useAtomValue(workbenchFullWidthAtom)
  const navigatorRevealRequest = useAtomValue(navigatorRevealRequestAtom)
  const sessionFilter = sessionsContext?.filter ?? null

  // Kanban/Calendar are full-width projections inside Project Management, so
  // its project-list navigator collapses while either projection is active.
  const isFullWidthView = isProjectsNavigation(navState) && (navState.view === 'board' || navState.view === 'calendar' || navState.view === 'gantt')

  // Pages behaves the same way: both the library grid and an open page render
  // full-width in the content area — there is no pages navigator list.
  const isPagesView = isPagesNavigation(navState)
  const isCurrentNavigatorVisible = besideSession ? !!dockNavigation.list : isSessionsListVisible ? isNavigatorVisible : isManagementNavigatorVisible
  const showDesktopNavigator = !effectiveSidebarAndNavigatorHidden && !isFullWidthView && !isPagesView && !isWorkbenchFullWidth && isCurrentNavigatorVisible
  const navigatorWidth = isAutoCompact ? sessionListWidth : showDesktopNavigator ? Math.min(sessionListWidth, maxNavigatorWidth) : 0
  const navigatorRoot = buildNavigatorRootRoute(navState)
  const previousNavigator = useRef({ root: navigatorRoot, kind: navState.navigator })
  const previousRevealRequest = useRef(navigatorRevealRequest)

  // Route restoration and history navigation also reveal management navigation.
  useEffect(() => {
    const previous = previousNavigator.current
    if (previous.root !== navigatorRoot && hasNavigator(navState)) {
      if (!isSessionsListVisible) {
        setIsManagementNavigatorVisible(true)
        setIsSidebarAndNavigatorHidden(false)
      } else if (previous.kind === 'sessions') {
        setIsNavigatorVisible(true)
        setIsSidebarAndNavigatorHidden(false)
      }
    }
    previousNavigator.current = { root: navigatorRoot, kind: navState.navigator }
  }, [navigatorRoot, navState, isSessionsListVisible])

  // Explicit roots may resolve to the same selected detail, so route changes
  // alone cannot capture a second click on a hidden list's launcher.
  useEffect(() => {
    if (previousRevealRequest.current === navigatorRevealRequest) return
    previousRevealRequest.current = navigatorRevealRequest
    if (isSessionsListVisible) setIsNavigatorVisible(true)
    else setIsManagementNavigatorVisible(true)
    setIsSidebarAndNavigatorHidden(false)
  }, [navigatorRevealRequest, isSessionsListVisible])

  // Per-view filter storage: each session list view (allSessions, flagged, state:X, label:X, view:X)
  // has its own independent set of status and label filters.
  // Each filter entry stores a mode ('include' or 'exclude') for tri-state filtering.
  type ViewFiltersMap = Record<string, StoredViewFilters>

  // Compute a stable key for the current chat filter view
  const sessionFilterKey = useMemo(() => {
    if (!sessionFilter) return null
    switch (sessionFilter.kind) {
      case 'allSessions': return 'allSessions'
      case 'flagged': return 'flagged'
      case 'archived': return 'archived'
      case 'state': return `state:${sessionFilter.stateId}`
      case 'label': return `label:${sessionFilter.labelId}`
      case 'view': return `view:${sessionFilter.viewId}`
      default: return 'allSessions'
    }
  }, [sessionFilter])

  const [viewFiltersMap, setViewFiltersMap] = React.useState<ViewFiltersMap>(() => {
    const saved = storage.get<ViewFiltersMap>(storage.KEYS.viewFilters, {})
    // Backward compat: migrate old format (arrays) into new format (Record<string, FilterMode>)
    if (saved.allSessions && Array.isArray((saved.allSessions as any).statuses)) {
      // Old format: { statuses: string[], labels: string[] } → new: { statuses: Record, labels: Record }
      for (const key of Object.keys(saved)) {
        const entry = saved[key] as any
        if (Array.isArray(entry.statuses)) {
          const newStatuses: FilterEntry = {}
          for (const id of entry.statuses) newStatuses[id] = 'include'
          const newLabels: FilterEntry = {}
          for (const id of entry.labels) newLabels[id] = 'include'
          saved[key] = { statuses: newStatuses, labels: newLabels }
        }
      }
    }
    // Also migrate legacy global filters if no allSessions entry exists
    if (!saved.allSessions) {
      const oldStatuses = storage.get<SessionStatusId[]>(storage.KEYS.listFilter, [])
      const oldLabels = storage.get<string[]>(storage.KEYS.labelFilter, [])
      if (oldStatuses.length > 0 || oldLabels.length > 0) {
        const statuses: FilterEntry = {}
        for (const id of oldStatuses) statuses[id] = 'include'
        const labels: FilterEntry = {}
        for (const id of oldLabels) labels[id] = 'include'
        saved.allSessions = { statuses, labels }
      }
    }
    return saved
  })

  // Derive current view's status filter as a Map<SessionStatusId, FilterMode>
  const listFilter = useMemo(() => {
    if (!sessionFilterKey) return new Map<SessionStatusId, FilterMode>()
    const entry = viewFiltersMap[sessionFilterKey]?.statuses ?? {}
    return new Map<SessionStatusId, FilterMode>(Object.entries(entry) as [SessionStatusId, FilterMode][])
  }, [viewFiltersMap, sessionFilterKey])

  // Derive current view's label filter as a Map<string, FilterMode>
  const labelFilter = useMemo(() => {
    if (!sessionFilterKey) return new Map<string, FilterMode>()
    const entry = viewFiltersMap[sessionFilterKey]?.labels ?? {}
    return new Map<string, FilterMode>(Object.entries(entry) as [string, FilterMode][])
  }, [viewFiltersMap, sessionFilterKey])

  // Derive current view's project filter as a Map<projectId, FilterMode>
  const projectFilter = useMemo(() => {
    if (!sessionFilterKey) return new Map<string, FilterMode>()
    const entry = viewFiltersMap[sessionFilterKey]?.projects ?? {}
    return new Map<string, FilterMode>(Object.entries(entry) as [string, FilterMode][])
  }, [viewFiltersMap, sessionFilterKey])

  // Setter for status filter — updates only the current view's entry in the map
  const setListFilter = useCallback((updater: Map<SessionStatusId, FilterMode> | ((prev: Map<SessionStatusId, FilterMode>) => Map<SessionStatusId, FilterMode>)) => {
    setViewFiltersMap(prev => {
      if (!sessionFilterKey) return prev
      const current = new Map<SessionStatusId, FilterMode>(Object.entries(prev[sessionFilterKey]?.statuses ?? {}) as [SessionStatusId, FilterMode][])
      const next = typeof updater === 'function' ? updater(current) : updater
      const existing = prev[sessionFilterKey]
      return {
        ...prev,
        [sessionFilterKey]: {
          statuses: Object.fromEntries(next),
          labels: existing?.labels ?? {},
          projects: existing?.projects ?? {},
          groupingMode: existing?.groupingMode,
        }
      }
    })
  }, [sessionFilterKey])

  // Setter for label filter — updates only the current view's entry in the map
  const setLabelFilter = useCallback((updater: Map<string, FilterMode> | ((prev: Map<string, FilterMode>) => Map<string, FilterMode>)) => {
    setViewFiltersMap(prev => {
      if (!sessionFilterKey) return prev
      const current = new Map<string, FilterMode>(Object.entries(prev[sessionFilterKey]?.labels ?? {}) as [string, FilterMode][])
      const next = typeof updater === 'function' ? updater(current) : updater
      const existing = prev[sessionFilterKey]
      return {
        ...prev,
        [sessionFilterKey]: {
          statuses: existing?.statuses ?? {},
          labels: Object.fromEntries(next),
          projects: existing?.projects ?? {},
          groupingMode: existing?.groupingMode,
        }
      }
    })
  }, [sessionFilterKey])

  // Setter for project filter — updates only the current view's entry in the map
  const setProjectFilter = useCallback((updater: Map<string, FilterMode> | ((prev: Map<string, FilterMode>) => Map<string, FilterMode>)) => {
    setViewFiltersMap(prev => {
      if (!sessionFilterKey) return prev
      const current = new Map<string, FilterMode>(Object.entries(prev[sessionFilterKey]?.projects ?? {}) as [string, FilterMode][])
      const next = typeof updater === 'function' ? updater(current) : updater
      const existing = prev[sessionFilterKey]
      return {
        ...prev,
        [sessionFilterKey]: {
          statuses: existing?.statuses ?? {},
          labels: existing?.labels ?? {},
          projects: Object.fromEntries(next),
          groupingMode: existing?.groupingMode,
        }
      }
    })
  }, [sessionFilterKey])

  // Jump to All Sessions filtered by a single project. Used by the Projects list
  // context menu — sets the allSessions view's project filter (preserving its
  // other filters), then navigates.
  const handleJumpToProjectSessions = useCallback((projectId: string) => {
    setViewFiltersMap(prev => {
      const existing = prev['allSessions']
      return {
        ...prev,
        allSessions: {
          statuses: existing?.statuses ?? {},
          labels: existing?.labels ?? {},
          projects: { [projectId]: 'include' },
          groupingMode: existing?.groupingMode,
        }
      }
    })
    navigate(routes.view.allSessions())
  }, [])

  // Jump to All Sessions scoped to a task: replace the allSessions view's label filter
  // (and project filter, when the task is bound to one) with the task's scope, then open
  // the session. These are the SAME user-clearable filters the list-header chips edit —
  // clearing them afterwards works exactly like any hand-set filter. Mirrors
  // handleJumpToProjectSessions; used by kanban tile/subtask clicks and post-create.
  const handleJumpToTaskSessions = useCallback(
    (sessionId: string, scope: { labelId: string; projectId?: string }) => {
      setViewFiltersMap(prev => {
        const existing = prev['allSessions']
        return {
          ...prev,
          allSessions: {
            statuses: existing?.statuses ?? {},
            labels: { [scope.labelId]: 'include' },
            projects: scope.projectId ? { [scope.projectId]: 'include' } : {},
            groupingMode: existing?.groupingMode,
          }
        }
      })
      navigate(routes.view.allSessions(sessionId))
    },
    []
  )

  // Search state for session list
  const [searchActive, setSearchActive] = React.useState(false)
  const [searchQuery, setSearchQuery] = React.useState('')

  // Grouping mode for chat list: per-view (stored in viewFiltersMap), forced to 'date' for state sub-views
  const isStateSubView = sessionFilter?.kind === 'state'

  const chatGroupingMode: ChatGroupingMode = isStateSubView
    ? 'date'
    : (viewFiltersMap[sessionFilterKey ?? '']?.groupingMode ?? 'date')

  const setChatGroupingMode = useCallback((mode: ChatGroupingMode) => {
    setViewFiltersMap(prev => {
      if (!sessionFilterKey) return prev
      const existing = prev[sessionFilterKey] ?? { statuses: {}, labels: {} }
      return {
        ...prev,
        [sessionFilterKey]: { ...existing, groupingMode: mode }
      }
    })
  }, [sessionFilterKey])

  // Ref for ChatDisplay navigation (exposed via forwardRef)
  const chatDisplayRef = React.useRef<ChatDisplayHandle>(null)
  // Track match count and index from ChatDisplay (for SessionList navigation UI)
  const [chatMatchInfo, setChatMatchInfo] = React.useState<{ sessionId: string | null; count: number; index: number; isHighlighting?: boolean }>({ sessionId: null, count: 0, index: 0 })

  // Callback for immediate match info updates from ChatDisplay
  // Memo guard prevents render feedback loops from identical updates
  const handleChatMatchInfoChange = React.useCallback((info: { sessionId: string | null; count: number; index: number; isHighlighting: boolean }) => {
    setChatMatchInfo(prev => {
      if (prev.sessionId === info.sessionId && prev.count === info.count && prev.index === info.index && prev.isHighlighting === info.isHighlighting) {
        return prev
      }
      return info
    })
  }, [])

  // Reset match info when search is deactivated
  React.useEffect(() => {
    if (!searchActive || !searchQuery) {
      setChatMatchInfo({ sessionId: null, count: 0, index: 0 })
    }
  }, [searchActive, searchQuery])

  // Filter dropdown: inline search query for filtering statuses/labels in a flat list.
  // When empty, the dropdown shows hierarchical submenus. When typing, shows a flat filtered list.
  const [filterDropdownQuery, setFilterDropdownQuery] = React.useState('')
  const [filterAltHeld, setFilterAltHeld] = React.useState(false)

  // Reset search only when navigator or filter changes (not when selecting sessions)
  const navFilterKey = React.useMemo(() => {
    if (isSessionsNavigation(navState)) {
      const filter = navState.filter
      return `chats:${filter.kind}:${filter.kind === 'state' ? filter.stateId : ''}`
    }
    return navState.navigator
  }, [navState])

  React.useEffect(() => {
    setSearchActive(false)
    setSearchQuery('')
  }, [navFilterKey])

  // Cmd+F to activate search
  useAction('app.search', () => setSearchActive(true))

  // Unified sidebar keyboard navigation state
  const [focusedSidebarItemId, setFocusedSidebarItemId] = React.useState<string | null>(null)
  const sidebarItemRefs = React.useRef<Map<string, HTMLElement>>(new Map())
  // Automations — state, handlers, loading, subscriptions
  const activeWorkspace = workspaces.find(w => w.id === activeWorkspaceId)

  // Send to Workspace dialog state (driven by sendToWorkspaceAtom set from SessionMenu/BatchSessionMenu)
  const sendToWorkspaceIds = useAtomValue(sendToWorkspaceAtom)
  const setSendToWorkspaceIds = useSetAtom(sendToWorkspaceAtom)
  const handleTransferComplete = useCallback((targetWorkspaceId: string, _newSessionIds: string[]) => {
    onSelectWorkspace(targetWorkspaceId)
  }, [onSelectWorkspace])
  const {
    automations, diagnostics: automationDiagnostics, automationTestResults, ready: automationsReady, failed: automationsFailed, reload: reloadAutomations,
    automationPendingDelete, pendingDeleteAutomation, setAutomationPendingDelete,
    handleTestAutomation, handleToggleAutomation, handleDuplicateAutomation, handleDeleteAutomation, confirmDeleteAutomation,
    getAutomationHistory, handleReplayAutomation,
  } = useAutomations(activeWorkspaceId)

  const { projects, status: projectsStatus, refresh: refreshProjects } = useProjects(activeWorkspaceId)
  usePages(activeWorkspaceId)
  const projectMenuOptions = useMemo(
    () => projects.map(({ config }) => ({
      id: config.id, slug: config.slug, name: config.name, color: config.color,
      workingDirectory: isWebUI || activeWorkspace?.remoteServer ? undefined : config.workingDirectory,
    })),
    [projects, activeWorkspace?.remoteServer],
  )

  // Whether local MCP servers are enabled (affects stdio source status)
  const [localMcpEnabled, setLocalMcpEnabled] = React.useState(true)

  // Enabled permission modes for Shift+Tab cycling (min 2 modes)
  const [enabledModes, setEnabledModes] = React.useState<PermissionMode[]>(['safe', 'ask', 'allow-all'])

  // Workspace prompt chips for the new-chat screen (max 3, validated server-side).
  // The loader owns the workspace-isolation rules; see the hook for why they are
  // not inline here.
  const chatStarters = useWorkspaceChatStarters(activeWorkspaceId, React.useCallback((settings) => {
    setLocalMcpEnabled(settings.localMcpEnabled ?? true)
    // Load cyclablePermissionModes from workspace settings
    if (settings.cyclablePermissionModes && settings.cyclablePermissionModes.length >= 2) {
      setEnabledModes(settings.cyclablePermissionModes)
    }
  }, []))


  // Guarded permission mode is offered while the decision layer and its `guardedMode` feature
  // are on, on the server this workspace talks to. Refreshed on workspace switch and when the AI
  // settings page saves decision model settings, connections change or the window regains focus.
  const guardedModeAvailable = useAtomValue(guardedModeAvailableAtom)
  const setGuardedModeAvailable = useSetAtom(guardedModeAvailableAtom)
  React.useEffect(() => {
    if (!activeWorkspaceId || typeof window.electronAPI?.getDecisionLayerStatus !== 'function') return
    let cancelled = false
    let revision = 0
    const refresh = () => {
      const requestedRevision = ++revision
      window.electronAPI.getDecisionLayerStatus().then((status) => {
        // Offered only when the check can actually run: switched on and a key (or keyless provider) to call it with.
        if (!cancelled && requestedRevision === revision) setGuardedModeAvailable(status.guardedMode?.available === true)
      }).catch((err) => {
        console.error('[AppShell] Failed to load decision model status:', err)
        if (!cancelled && requestedRevision === revision) setGuardedModeAvailable(false)
      })
    }
    refresh()
    const unsubscribeConnections = window.electronAPI.onLlmConnectionsChanged?.(refresh)
    window.addEventListener(DECISION_SETTINGS_CHANGED_EVENT, refresh)
    window.addEventListener('focus', refresh)
    return () => {
      cancelled = true
      unsubscribeConnections?.()
      window.removeEventListener(DECISION_SETTINGS_CHANGED_EVENT, refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [activeWorkspaceId, setGuardedModeAvailable])

  // Reset UI state when workspace changes
  // This prevents stale search queries, focused items, and filter state from persisting
  const previousWorkspaceRef = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (!activeWorkspaceId) return

    const previousWorkspaceId = previousWorkspaceRef.current

    // Clear transient UI state only on workspace SWITCH (not initial mount)
    if (previousWorkspaceId !== null && previousWorkspaceId !== activeWorkspaceId) {
      // Clear search state
      setSearchActive(false)
      setSearchQuery('')

      // Clear filter dropdown state
      setFilterDropdownQuery('')
      setFilterDropdownSelectedIdx(0)

      // Clear focused sidebar item
      setFocusedSidebarItemId(null)
    }

    // Load workspace-scoped state on BOTH initial mount AND workspace switch
    // This fixes CMD+R losing filters - previously only ran on workspace switch
    if (previousWorkspaceId !== activeWorkspaceId) {
      const newViewFilters = storage.get<ViewFiltersMap>(storage.KEYS.viewFilters, {}, activeWorkspaceId)
      setViewFiltersMap(newViewFilters)
    }

    previousWorkspaceRef.current = activeWorkspaceId
  }, [activeWorkspaceId])

  // Handle session source selection changes
  const handleSessionSourcesChange = React.useCallback(async (sessionId: string, sourceSlugs: string[]) => {
    // No try/catch here: the caller decides what a failed enable means. A chat
    // starter must not send its message when the source it mentions could not be
    // enabled, and swallowing the rejection here made that impossible to detect.
    await window.electronAPI.sessionCommand(sessionId, { type: 'setSources', sourceSlugs })
  }, [])

  // Handle plugin activation from the `/` menu (D12 — single slot, silent replace).
  // The backend pre-enables the plugin's sources and emits `active_plugin_changed`
  // + `sources_changed`; this call is fire-and-forget like the source selector.
  const handleSessionActivePluginChange = React.useCallback(async (sessionId: string, pluginName: string | null) => {
    try {
      await window.electronAPI.sessionCommand(sessionId, { type: 'setActivePlugin', pluginName })
    } catch (err) {
      console.error('[Chat] Failed to set active plugin:', err)
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }, [])

  const commitSessionAction = useCommitSessionAction()
  const handleSessionLabelsChange = React.useCallback((sessionId: string, labels: string[], options?: SessionActionOptions) =>
    commitSessionAction(sessionId, { type: 'setLabels', labels }, options), [commitSessionAction])


  // Load dynamic statuses from workspace config
  const { statuses: statusConfigs } = useStatuses(activeWorkspace?.id || null)
  const sessionStatuses = useMemo(() => activeWorkspace?.id
    ? statusConfigsToSessionStatuses(statusConfigs, activeWorkspace.id, isDark).map(status => {
        const key = `status.${status.id}`
        const defaultLabel = t(key, { lng: 'en', defaultValue: '' })
        return defaultLabel && status.label === defaultLabel ? { ...status, label: t(key) } : status
      })
    : [], [statusConfigs, activeWorkspace?.id, isDark, t])

  // Only the filter menus include these two attributes. Editors, grouping
  // and new-session defaults continue to use the workspace's real statuses.
  const attributeFilters = useMemo<SessionStatus[]>(() => [
    { id: FLAGGED_FILTER_ID, label: t('sidebar.flagged'), icon: <Flag className="size-3.5" />, iconColorable: false, resolvedColor: 'currentColor' },
    { id: ARCHIVED_FILTER_ID, label: t('sidebar.archived'), icon: <Archive className="size-3.5" />, iconColorable: false, resolvedColor: 'currentColor' },
  ], [t])
  const filterStatuses = useMemo(() => [...sessionStatuses, ...attributeFilters], [sessionStatuses, attributeFilters])

  // Load labels from workspace config
  const displayLabelConfigs = useMemo(() => sortLabelsForDisplay(labelConfigs), [labelConfigs])

  // Views: compiled once on config load, evaluated per session in list/chat
  const { evaluateSession: evaluateViews, viewConfigs } = useViews(activeWorkspace?.id || null)

  // Build flat LabelMenuItem[] from hierarchical labels for the filter dropdown's search mode.
  // Uses the same structure as the # inline menu so the two search surfaces stay aligned.
  const flatLabelMenuItems = useMemo(
    (): LabelMenuItem[] => createLabelMenuItems(displayLabelConfigs),
    [displayLabelConfigs],
  )

  // Filter dropdown keyboard navigation: tracks highlighted item index in flat search mode.
  // Unified index: [0..matchedStates-1] = statuses, [matchedStates..total-1] = labels.
  const [filterDropdownSelectedIdx, setFilterDropdownSelectedIdx] = React.useState(0)
  const filterDropdownListRef = React.useRef<HTMLDivElement>(null)
  const filterDropdownInputRef = React.useRef<HTMLInputElement>(null)

  // Compute filtered results for the dropdown's search mode (memoized for use in both
  // the keyboard handler and the JSX render).
  const filterDropdownResults = useMemo(() => {
    if (!filterDropdownQuery.trim()) return { states: [] as SessionStatus[], labels: [] as LabelMenuItem[] }
    return {
      states: filterLabelMenuStates(filterStatuses, filterDropdownQuery),
      labels: filterLabelMenuItems(flatLabelMenuItems, filterDropdownQuery),
    }
  }, [filterDropdownQuery, filterStatuses, flatLabelMenuItems])

  // Reset selected index when query changes
  React.useEffect(() => {
    setFilterDropdownSelectedIdx(0)
  }, [filterDropdownQuery])

  // Scroll keyboard-highlighted item into view
  React.useEffect(() => {
    if (!filterDropdownListRef.current) return
    const el = filterDropdownListRef.current.querySelector('[data-filter-selected="true"]')
    if (el) el.scrollIntoView({ block: 'nearest' })
  }, [filterDropdownSelectedIdx])

  // Handle selecting a source from the list (preserves current filter type)
  const handleSourceSelect = React.useCallback((source: LoadedSource) => {
    if (!activeWorkspaceId) return
    navigate(routes.view.sources({ sourceSlug: source.config.slug, type: source.config.type }))
  }, [activeWorkspaceId])

  // Handle selecting a skill from the list
  const handleSkillSelect = React.useCallback((skill: LoadedSkill) => {
    if (!activeWorkspaceId) return
    navigate(routes.view.skills(skill.slug))
  }, [activeWorkspaceId])

  // Handle selecting a plugin bundle — opens its own page, like a skill or source.
  const handlePluginSelect = React.useCallback((plugin: PluginSummary) => {
    if (!activeWorkspaceId) return
    navigate(routes.view.plugins(plugin.name))
  }, [activeWorkspaceId])

  // Focus zone management
  const { focusZone, focusNextZone, focusPreviousZone } = useFocusContext()

  // Register focus zones
  const { zoneRef: sidebarRef, isFocused: sidebarFocused } = useFocusZone({ zoneId: 'sidebar' })

  // Global keyboard shortcuts using centralized action registry
  // Actions are defined in @/actions/definitions.ts

  // Zone navigation - explicit keyboard intent, always move DOM focus
  useAction('nav.focusSidebar', () => {
    if (besideSession) setDockNavigation(current => ({ ...current, focusMode: false, sidebar: true }))
    else {
      setIsSidebarAndNavigatorHidden(false)
      setIsRailVisible(true)
    }
    requestAnimationFrame(() => focusZone('sidebar', { intent: 'keyboard' }))
  }, { enabled: () => !isAutoCompact })
  useAction('nav.focusNavigator', () => {
    if (!hasNavigator(navState)) return
    store.set(setExpandedWorkbenchItemAtom, null)
    if (besideSession) setDockNavigation(current => ({ ...current, focusMode: false, list: true }))
    else {
      setIsSidebarAndNavigatorHidden(false)
      if (isSessionsListVisible) setIsNavigatorVisible(true)
      else setIsManagementNavigatorVisible(true)
    }
    requestAnimationFrame(() => focusZone('navigator', { intent: 'keyboard' }))
  }, { enabled: () => !isAutoCompact })
  useAction('nav.focusChat', () => {
    if (isWorkbenchFullWidth) {
      shellRef.current?.querySelector<HTMLElement>('[data-panel-role="content"]:not([inert]) button')?.focus()
    } else {
      focusZone('chat', { intent: 'keyboard' })
    }
  })

  // F6 / Shift+F6 cycle zones; Tab belongs to the platform (see nav.nextZone).
  useAction('nav.nextZone', () => focusNextZone(), { enabled: () => !document.querySelector('[role="dialog"]') })
  useAction('nav.previousZone', () => focusPreviousZone(), { enabled: () => !document.querySelector('[role="dialog"]') })

  // Shift+Tab cycles permission mode through enabled modes (the textarea handles its own).
  const effectiveSessionId = primarySessionId ?? session.selected

  // Active session for bound content panels + TopBar session-bound affordances.
  // Sticky: follows the focused session, but holds the last focused session while
  // a non-session surface (projects/files/trajectory/terminal) is focused.
  const topBarActiveSessionId = useAtomValue(activeSessionIdAtom)

  // Focus chat input for the target session only.
  const focusChatInputForSession = useCallback((targetSessionId?: string | null) => {
    if (!targetSessionId) return
    dispatchFocusInputEvent({ sessionId: targetSessionId })
  }, [])

  useAction('chat.cyclePermissionMode', () => {
    if (effectiveSessionId) {
      const currentOptions = contextValue.sessionOptions.get(effectiveSessionId)
      const currentMode = currentOptions?.permissionMode ?? 'ask'
      // Cycle through enabled permission modes. An unavailable Guarded behaves as Ask, so it
      // stands in as Ask (never re-adding Execute the user left out of the cycle).
      const base = enabledModes.length >= 2 ? enabledModes : DEFAULT_PERMISSION_MODES
      const listed = base
        .map(mode => (mode === 'guarded' && !guardedModeAvailable ? 'ask' : mode))
        .filter((mode, index, all) => all.indexOf(mode) === index)
      const modes = listed.length >= 2 ? listed : (['safe', 'ask'] as PermissionMode[])
      const currentIndex = modes.indexOf(currentMode)
      // If current mode not in enabled list, jump to first enabled mode
      const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % modes.length
      const nextMode = modes[nextIndex]
      contextValue.onSessionOptionsChange(effectiveSessionId, { permissionMode: nextMode })
    }
  })

  const handleToggleSidebar = useCallback(() => {
    if (besideSession) {
      setDockNavigation(current => ({ ...current, focusMode: false, sidebar: focusMode || !showRail }))
    } else {
      setIsSidebarAndNavigatorHidden(false)
      setIsRailVisible(focusMode || !showRail)
    }
  }, [besideSession, focusMode, showRail])

  // Sidebar toggle (CMD+B)
  useAction('view.toggleSidebar', handleToggleSidebar)

  // Focus mode toggle (CMD+.) - hides both sidebars
  useAction('view.toggleFocusMode', toggleFocusMode)

  // Panel focus navigation (CMD+SHIFT+[ / ])
  const focusNextSurface = useSetAtom(focusNextSurfaceAtom)
  const focusPreviousSurface = useSetAtom(focusPreviousSurfaceAtom)
  useAction('panel.focusNext', focusNextSurface, { enabled: () => surfaceCount > 1 })
  useAction('panel.focusPrev', focusPreviousSurface, { enabled: () => surfaceCount > 1 })

  // New chat
  useAction('app.newChat', () => handleNewChat())
  useAction('app.newChatInPanel', () => handleNewChat(true))

  // Settings
  useAction('app.settings', onOpenSettings)

  // Keyboard shortcuts
  useAction('app.keyboardShortcuts', onOpenKeyboardShortcuts)

  // New window
  useAction('app.newWindow', () => window.electronAPI.menuNewWindow())

  // Quit (note: also handled by native menu on macOS)
  useAction('app.quit', () => window.electronAPI.menuQuit())

  // History navigation
  useAction('nav.goBack', goBack)
  useAction('nav.goForward', goForward)

  // History navigation (arrow key alternatives)
  useAction('nav.goBackAlt', goBack)
  useAction('nav.goForwardAlt', goForward)

  // Search match navigation (CMD+G next, CMD+SHIFT+G prev)
  useAction('chat.nextSearchMatch', () => chatDisplayRef.current?.goToNextMatch(), {
    enabled: () => searchActive && (chatMatchInfo.count ?? 0) > 0
  })
  useAction('chat.prevSearchMatch', () => chatDisplayRef.current?.goToPrevMatch(), {
    enabled: () => searchActive && (chatMatchInfo.count ?? 0) > 0
  })

  // ESC to stop processing: first press warns, second press interrupts.
  useAction('chat.stopProcessing', () => {
    if (effectiveSessionId) {
      const meta = sessionMetaMap.get(effectiveSessionId)
      if (meta?.isProcessing) {
        // handleEscapePress returns true on second press (within timeout)
        const shouldInterrupt = handleEscapePress()
        if (shouldInterrupt) {
          window.electronAPI.cancelProcessing(effectiveSessionId, false).catch(err => {
            console.error('[AppShell] Failed to cancel processing:', err)
          })
        }
      }
    }
  }, {
    // Only active when no overlay is open and session is processing
    // Overlays (dialogs, menus, popovers, etc.) should handle their own Escape
    enabled: () => {
      if (hasOpenOverlay()) return false
      if (!effectiveSessionId) return false
      const meta = sessionMetaMap.get(effectiveSessionId)
      return meta?.isProcessing ?? false
    }
  }, [effectiveSessionId, handleEscapePress])

  // Theme toggle (CMD+SHIFT+A)
  useAction('app.toggleTheme', () => setMode(resolvedMode === 'dark' ? 'light' : 'dark'))

  // Global paste listener for file attachments
  // Fires when Cmd+V is pressed anywhere in the app (not just textarea)
  React.useEffect(() => {
    const handleGlobalPaste = (e: ClipboardEvent) => {
      // Skip if a dialog or menu is open
      if (document.querySelector('[role="dialog"], [role="menu"]')) {
        return
      }

      // Skip if there are no files in the clipboard
      const files = e.clipboardData?.files
      if (!files || files.length === 0) return

      // Skip if the active element is an input/textarea/contenteditable (let it handle paste directly)
      const activeElement = document.activeElement as HTMLElement | null
      if (
        activeElement?.tagName === 'TEXTAREA' ||
        activeElement?.tagName === 'INPUT' ||
        activeElement?.isContentEditable
      ) {
        return
      }

      // Prevent default paste behavior
      e.preventDefault()

      // Dispatch custom event for FreeFormInput to handle (target focused session only)
      const filesArray = Array.from(files)
      const targetSessionId = primarySessionId ?? session.selected
      if (!targetSessionId) return
      window.dispatchEvent(new CustomEvent('craft:paste-files', {
        detail: { files: filesArray, sessionId: targetSessionId }
      }))
    }

    document.addEventListener('paste', handleGlobalPaste)
    return () => document.removeEventListener('paste', handleGlobalPaste)
  }, [primarySessionId, session.selected])

  // Only the navigator can be resized.
  React.useEffect(() => {
    if (!isResizing) return

    const handleMouseMove = (e: MouseEvent) => {
      const { x, width, preferredWidth } = resizeStartRef.current
      const newWidth = Math.min(Math.max(width + e.clientX - x, minNavigatorWidth), maxNavigatorWidth)
      setSessionListWidth(newWidth === width ? preferredWidth : newWidth)
      if (sessionListHandleRef.current) {
        const rect = sessionListHandleRef.current.getBoundingClientRect()
        setSessionListHandleY(e.clientY - rect.top)
      }
    }

    const handleMouseUp = () => {
      storage.set(storage.KEYS.sessionListWidth, sessionListWidth)
      setSessionListHandleY(null)
      setIsResizing(false)
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)

    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
    }
  }, [
    isResizing,
    sessionListWidth,
    minNavigatorWidth,
    maxNavigatorWidth,
  ])

  const beginResize = (event: React.MouseEvent) => {
    event.preventDefault()
    resizeStartRef.current = { x: event.clientX, width: navigatorWidth, preferredWidth: sessionListWidth }
    setIsResizing(true)
  }

  const resizeWithKeyboard = (event: React.KeyboardEvent) => {
    const width = navigatorWidth
    const minimum = minNavigatorWidth
    const maximum = maxNavigatorWidth
    let requested: number
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') requested = width - 16
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') requested = width + 16
    else if (event.key === 'Home') requested = minimum
    else if (event.key === 'End') requested = maximum
    else return
    event.preventDefault()
    event.stopPropagation()
    const next = Math.min(Math.max(requested, minimum), maximum)
    if (next !== width) {
      setSessionListWidth(next)
      storage.set(storage.KEYS.sessionListWidth, next)
    }
  }

  // Use session metadata from Jotai atom (lightweight, no messages)
  // This prevents closures from retaining full message arrays
  const sessionMetaMap = useAtomValue(sessionMetaMapAtom)

  const hasPendingPrompt = React.useCallback((sessionId: string) => {
    return (pendingPermissions.get(sessionId)?.length ?? 0) > 0
  }, [pendingPermissions])

  // Workspace-level unread indicators (needed for workspace selectors across all workspaces)
  const [workspaceUnreadMap, setWorkspaceUnreadMap] = useState<Record<string, boolean>>({})

  // Reload skills when active session's workingDirectory changes (for project-level skills)
  // Skills are loaded from: global (~/.agents/skills/), workspace, and project ({workingDirectory}/.agents/skills/)
  const activeSessionWorkingDirectory = session.selected
    ? sessionMetaMap.get(session.selected)?.workingDirectory
    : undefined

  // Workspace resources (sources, skills, plugins) — see useWorkspaceResources for
  // the loaded/empty distinction the list panels depend on.
  const resources = useWorkspaceResources(activeWorkspaceId, activeSessionWorkingDirectory)
  const sources = resources.sources.items
  const skills = resources.skills.items
  const plugins = resources.plugins.items
  const pluginLoadErrors = resources.pluginLoadErrors
  const reloadPlugins = resources.reloadPlugins

  const { active: resourceTab, sourceFilter, automationType, openSection, select: selectResourceTab } =
    useResourceTabs(activeWorkspaceId, navState, sources, automations, isAutoCompact)
  const handleAutomationSelect = useCallback((automationId: string) => {
    navigate(routes.view.automations({ automationId, type: automationType }))
  }, [automationType])

  // Filter session metadata by active workspace
  // Also exclude hidden sessions (mini-agent sessions) from all counts and lists
  // For remote workspaces, sessions have the remote workspace ID (not the local one),
  // so we match against both the local and remote workspace IDs.
  const remoteWorkspaceId = activeWorkspace?.remoteServer?.remoteWorkspaceId
  const workspaceSessionMetas = useMemo(() => {
    const metas = Array.from(sessionMetaMap.values())
    if (!activeWorkspaceId) return metas.filter(s => !s.hidden)
    return metas.filter(s =>
      !s.hidden && (s.workspaceId === activeWorkspaceId || (remoteWorkspaceId && s.workspaceId === remoteWorkspaceId))
    )
  }, [sessionMetaMap, activeWorkspaceId, remoteWorkspaceId])

  // Active sessions exclude archived - use this for all counts and filters except archived view
  const activeSessionMetas = useMemo(() => {
    return workspaceSessionMetas.filter(s => !s.isArchived)
  }, [workspaceSessionMetas])

  const unreadRefreshGeneration = useRef(0)
  const refreshWorkspaceUnreadMap = useCallback(async () => {
    const request = ++unreadRefreshGeneration.current
    if (!workspaces.length) {
      setWorkspaceUnreadMap(prev => Object.keys(prev).length ? {} : prev)
      return
    }
    try {
      const summary = await readAfterReconnect(() => window.electronAPI.getUnreadSummary())
      if (request !== unreadRefreshGeneration.current) return
      const next: Record<string, boolean> = {}

      for (const workspace of workspaces) {
        next[workspace.id] = !!summary.hasUnreadByWorkspace[workspace.id]
      }

      setWorkspaceUnreadMap(next)
    } catch (error) {
      if (request !== unreadRefreshGeneration.current) return
      console.error('[AppShell] Failed to refresh workspace unread indicators:', error)
    }
  }, [workspaces])

  // Initial + workspace-list refresh
  useEffect(() => {
    void refreshWorkspaceUnreadMap()
    return () => { unreadRefreshGeneration.current = unreadRefreshGeneration.current + 1 }
  }, [refreshWorkspaceUnreadMap])

  // Keep active workspace unread indicator in sync with live metadata updates
  useEffect(() => {
    if (!activeWorkspaceId) return
    const activeHasUnread = activeSessionMetas.some((session) => !!session.hasUnread)
    setWorkspaceUnreadMap((prev) => prev[activeWorkspaceId] === activeHasUnread ? prev : { ...prev, [activeWorkspaceId]: activeHasUnread })
  }, [activeWorkspaceId, activeSessionMetas])

  // Keep cross-workspace indicators in sync with global unread updates from main process
  useEffect(() => {
    const cleanup = window.electronAPI.onUnreadSummaryChanged((summary) => {
      const next: Record<string, boolean> = {}
      for (const workspace of workspaces) {
        next[workspace.id] = !!summary.hasUnreadByWorkspace[workspace.id]
      }
      setWorkspaceUnreadMap(next)
    })

    return cleanup
  }, [workspaces])

  // A single filtered set drives the navigator and the in-view search results.
  const filteredSessionMetas = useMemo(() => filterSessions({
    workspaceMetas: workspaceSessionMetas,
    activeMetas: activeSessionMetas,
    sessionFilter,
    listFilter,
    labelFilter,
    projectFilter,
    labelConfigs,
    evaluateViews,
  }), [workspaceSessionMetas, activeSessionMetas, sessionFilter, listFilter, labelFilter, projectFilter, labelConfigs, evaluateViews])

  // Derive "pinned" (non-removable) filters from the current sessionFilter path.
  // These represent filters that are implicit in the current deeplink/route and
  // should be displayed as fixed chips in the filter bar that users cannot remove.
  const pinnedFilters = useMemo(() => ({
    pinnedStatusId: sessionFilter?.kind === 'state' ? sessionFilter.stateId
      : sessionFilter?.kind === 'flagged' ? FLAGGED_FILTER_ID
      : sessionFilter?.kind === 'archived' ? ARCHIVED_FILTER_ID
      : null,
    pinnedLabelId: sessionFilter?.kind === 'label' && sessionFilter.labelId !== '__all__' ? sessionFilter.labelId : null,
  }), [sessionFilter])

  // Wrap delete handler to clear selection when deleting the currently selected session
  // This prevents stale state during re-renders that could cause crashes
  const handleDeleteSession = useCallback(async (sessionId: string): Promise<boolean> => {
    const deleted = await onDeleteSession(sessionId)
    if (deleted && session.selected === sessionId) {
      setSession({ selected: null })
    }
    return deleted
  }, [session.selected, setSession, onDeleteSession])

  // Ask for the name before creation because it determines the permanent project slug.
  const [createProjectDialogOpen, setCreateProjectDialogOpen] = useState(false)
  const openAddProject = useCallback(() => {
    if (!activeWorkspace?.id) return
    setCreateProjectDialogOpen(true)
  }, [activeWorkspace?.id])
  const handleCreateProjectSubmit = useCallback(async (name: string) => {
    if (!activeWorkspace?.id) return
    setCreateProjectDialogOpen(false)
    try {
      const project = await window.electronAPI.createProject(activeWorkspace.id, { name })
      navigate(routes.view.projects(project.slug))
    } catch (err) {
      console.error('[AppShell] Failed to create project:', err)
      toast.error(t('projectsList.createFailed'))
    }
  }, [activeWorkspace?.id, t])

  const sourcesReady = resources.sources.loaded && !resources.sources.failed
  const projectEmptyInMain = !isAutoCompact && projectsStatus === 'ready' && projects.length === 0
    && isProjectsNavigation(navState) && navState.view === 'overview' && !navState.details
  const sourceEmptyInMain = !isAutoCompact && sourcesReady && sources.length === 0
    && isSourcesNavigation(navState) && !navState.details && !navState.filter
  const automationEmptyInMain = !isAutoCompact && automationsReady && automations.length === 0
    && isAutomationsNavigation(navState) && !navState.details && !navState.filter

  // Persist navigator (session list) visibility to localStorage
  React.useEffect(() => {
    storage.set(storage.KEYS.navigatorVisible, isNavigatorVisible)
  }, [isNavigatorVisible])

  // Persist focus mode state to localStorage
  React.useEffect(() => {
    if (!isFocusedMode) storage.set(storage.KEYS.focusModeEnabled, isSidebarAndNavigatorHidden)
  }, [isSidebarAndNavigatorHidden, isFocusedMode])

  // Listen for focus mode toggle from menu (View → Focus Mode)
  React.useEffect(() => {
    const cleanup = window.electronAPI.onMenuToggleFocusMode?.(() => {
      setIsSidebarAndNavigatorHidden(v => !v)
    })
    return cleanup
  }, [])

  // Listen for sidebar toggle from menu (View → Toggle Sidebar)
  React.useEffect(() => {
    const cleanup = window.electronAPI.onMenuToggleSidebar?.(() => {
      handleToggleSidebar()
    })
    return cleanup
  }, [handleToggleSidebar])

  // Persist per-view filter map to localStorage (workspace-scoped)
  React.useEffect(() => {
    if (!activeWorkspaceId) return
    storage.set(storage.KEYS.viewFilters, viewFiltersMap, activeWorkspaceId)
  }, [viewFiltersMap, activeWorkspaceId])

  // Handler for settings view. With no arg → bare `settings` route (navigator-only
  // in compact mode, App fallback on desktop). With an arg → `settings/<subpage>`.
  const [profileCardOpen, setProfileCardOpen] = React.useState(false)
  const handleSettingsClick = useCallback((subpage?: SettingsSubpage) => {
    navigate(routes.view.settings(subpage))
  }, [])

  // ============================================================================
  // EDIT POPOVER STATE
  // ============================================================================
  // State to control which EditPopover is open (triggered from context menus).
  // We use controlled popovers instead of deep links so the user can type
  // their request in the popover UI before opening a new chat window.
  // add-source variants: add-source (generic), add-source-api, add-source-mcp, add-source-local
  const [editPopoverOpen, setEditPopoverOpen] = useState<'statuses' | 'labels' | 'views' | 'add-source' | 'add-source-api' | 'add-source-mcp' | 'add-source-local' | 'add-skill' | 'add-label' | 'automation-config' | 'add-project' | null>(null)

  // Stores the Y position of the last right-clicked sidebar item so the EditPopover
  // appears near it rather than at a fixed location. Updated synchronously before
  // the setTimeout that opens the popover, ensuring the ref is set before render.
  const editPopoverAnchorY = useRef<number>(120)
  // Tracks which label was right-clicked when opening label EditPopovers,
  // so the agent knows the target for commands like "make this red" or "add below this"
  const editLabelTargetId = useRef<string | undefined>(undefined)

  // Stores the trigger element (button) so we can keep it highlighted while the
  // EditPopover is open (after Base UI clears data-popup-open on context menu close).
  const editPopoverTriggerRef = useRef<Element | null>(null)

  // Captures the bounding rect of the currently-open context menu trigger (the button).
  // Base UI adds data-popup-open on the button (via ContextMenuTrigger asChild)
  // while the menu is visible, so we can locate it in the DOM at click time.
  const captureContextMenuPosition = useCallback(() => {
    const trigger = document.querySelector('.group\\/section > [data-popup-open]')
    if (trigger) {
      const rect = trigger.getBoundingClientRect()
      editPopoverAnchorY.current = rect.top
      editPopoverTriggerRef.current = trigger
    }
  }, [])

  // Sync data-edit-active attribute on the trigger element with EditPopover open state.
  // This keeps the sidebar item visually highlighted while the popover is shown,
  // since the trigger’s data-popup-open disappears when the context menu closes.
  useEffect(() => {
    const el = editPopoverTriggerRef.current
    if (!el) return
    if (editPopoverOpen) {
      el.setAttribute('data-edit-active', 'true')
    } else {
      el.removeAttribute('data-edit-active')
      editPopoverTriggerRef.current = null
    }
  }, [editPopoverOpen])

  // Handler for "Configure Statuses" context menu action
  // Opens the EditPopover for status configuration
  // Uses setTimeout to delay opening until after context menu closes,
  // preventing the popover from immediately closing due to focus shift
  const openConfigureStatuses = useCallback(() => {
    captureContextMenuPosition()
    setTimeout(() => setEditPopoverOpen('statuses'), 50)
  }, [captureContextMenuPosition])

  // Handler for "Configure Labels" context menu action
  // Opens the EditPopover for label configuration, storing which label was right-clicked
  const openConfigureLabels = useCallback((labelId?: string) => {
    editLabelTargetId.current = labelId
    captureContextMenuPosition()
    setTimeout(() => setEditPopoverOpen('labels'), 50)
  }, [captureContextMenuPosition])

  // Handler for "Edit Views" context menu action
  // Opens the EditPopover for view configuration
  const openConfigureViews = useCallback(() => {
    captureContextMenuPosition()
    setTimeout(() => setEditPopoverOpen('views'), 50)
  }, [captureContextMenuPosition])

  // Handler for "Delete View" context menu action
  // Removes the view from config by filtering it out and saving
  const handleDeleteView = useCallback(async (viewId: string) => {
    if (!activeWorkspace?.id) return
    try {
      const updated = viewConfigs.filter(v => v.id !== viewId)
      await window.electronAPI.saveViews(activeWorkspace.id, updated)
    } catch (err) {
      console.error('[AppShell] Failed to delete view:', err)
    }
  }, [activeWorkspace?.id, viewConfigs])

  // Handler for "Add New Label" context menu action
  // Opens the EditPopover with 'add-label' context, storing which label was right-clicked
  // so the agent knows to add the new label relative to it
  const handleAddLabel = useCallback((parentId?: string) => {
    editLabelTargetId.current = parentId
    captureContextMenuPosition()
    setTimeout(() => setEditPopoverOpen('add-label'), 50)
  }, [captureContextMenuPosition])

  // Handler for "Add Source" context menu action
  // Opens the EditPopover for adding a new source
  // Optional sourceType param allows filter-aware context (from subcategory menus or filtered views)
  const openAddSource = useCallback((sourceType?: 'api' | 'mcp' | 'local') => {
    captureContextMenuPosition()
    const key = sourceType ? `add-source-${sourceType}` as const : 'add-source' as const
    setTimeout(() => setEditPopoverOpen(key), 50)
  }, [captureContextMenuPosition])

  // Handler for "Add Skill" context menu action
  // Opens the EditPopover for adding a new skill
  const openAddSkill = useCallback(() => {
    captureContextMenuPosition()
    setTimeout(() => setEditPopoverOpen('add-skill'), 50)
  }, [captureContextMenuPosition])

  // Handler for "Add Automation" context menu action
  // Opens the EditPopover for adding a new automation
  const openAddAutomation = useCallback(() => {
    captureContextMenuPosition()
    setTimeout(() => setEditPopoverOpen('automation-config'), 50)
  }, [captureContextMenuPosition])

  /**
   * Resolve the "inherit sole active filter" rule for new sessions. Only
   * include-mode filters are candidates — an excluded status/label/project must
   * never be inherited (#970). See resolveInheritedFilterParams.
   */
  const resolveInheritedNewSessionParams = useCallback(
    () => resolveInheritedFilterParams(listFilter, labelFilter, projectFilter),
    [listFilter, labelFilter, projectFilter]
  )

  const clearAllSessionFilters = useCallback(() => {
    setViewFiltersMap(prev => prev.allSessions ? {
      ...prev,
      allSessions: { ...prev.allSessions, statuses: {}, labels: {}, projects: {} },
    } : prev)
    setSearchActive(false)
    setSearchQuery('')
  }, [])

  // Create a new chat in Primary, or explicitly add it beside the active chat.
  const handleNewChat = useCallback((newPanel = false) => {
    if (!activeWorkspace) return

    if (newPanel && store.get(foregroundSessionCountAtom) >= MAX_FOREGROUND_CONVERSATIONS) {
      toast.info(t('session.maxForegroundConversations'))
      return
    }

    if (newPanel && store.get(workbenchStateAtom).open) {
      store.set(collapseWorkbenchAtom)
    }

    // Resolve inheritance before clearing filters that could hide a new chat.
    const inherited = resolveInheritedNewSessionParams()
    clearAllSessionFilters()

    // Delegate to NavigationContext which handles session creation
    navigate(routes.action.newSession(inherited ?? undefined), newPanel ? { newPanel: true } : undefined)

    // Focus the chat input after navigation completes
    setTimeout(() => focusZone('chat', { intent: 'programmatic' }), 50)
  }, [activeWorkspace, clearAllSessionFilters, focusZone, resolveInheritedNewSessionParams, store, t])

  // A group action targets its own project once. It never changes global New Session.
  const creatingForWorkspace = useRef<string | null>(null)
  const [creatingProjectSession, setCreatingProjectSession] = useState(false)
  const [projectSessionToReveal, setProjectSessionToReveal] = useState<string | null>(null)
  const finishProjectReveal = useCallback(() => setProjectSessionToReveal(null), [])
  const createProjectSession = useCallback(async (projectId: string) => {
    if (!activeWorkspaceId || creatingForWorkspace.current || !projectId) return
    const isCurrentWorkspace = () => store.get(projectsStateAtom).workspaceId === activeWorkspaceId
    if (!isCurrentWorkspace()) return
    creatingForWorkspace.current = activeWorkspaceId
    setCreatingProjectSession(true)
    try {
      const created = await onCreateSession(activeWorkspaceId, { projectId })
      if (!isCurrentWorkspace()) return
      const meta = store.get(sessionMetaMapAtom).get(created.id)
      setViewFiltersMap(previous => {
        const current = previous.allSessions
        if (!current || !meta) return previous
        const next = filtersForNewProjectSession(current, meta, labelConfigs)
        return current === next ? previous : { ...previous, allSessions: next }
      })
      setSearchActive(false)
      setSearchQuery('')
      setProjectSessionToReveal(created.id)
      navigate(routes.view.allSessions(created.id))
      focusChatInputForSession(created.id)
    } catch (error) {
      if (!isCurrentWorkspace()) return
      console.error('[AppShell] Project session creation failed', error)
      toast.error(t('projectInfo.newSessionFailed'))
      void refreshProjects()
    } finally {
      creatingForWorkspace.current = null
      setCreatingProjectSession(false)
    }
  }, [activeWorkspaceId, store, onCreateSession, labelConfigs, focusChatInputForSession, refreshProjects, t])
  const projectSessionActions = useMemo(() => ({
    onCreate: createProjectSession, onFilter: handleJumpToProjectSessions, creating: creatingProjectSession,
  }), [createProjectSession, handleJumpToProjectSessions, creatingProjectSession])

  // Create a brand new dedicated browser window and focus it.
  // Intentionally unbound: this action should always create a NEW window.
  const handleNewBrowserWindow = useCallback(async () => {
    try {
      const instanceId = await window.electronAPI.browserPane.create({
        show: true,
      })
      await window.electronAPI.browserPane.focus(instanceId)
    } catch (error) {
      console.error('[Chat] Failed to create browser window:', error)
      toast.error(t('toast.failedToCreateBrowser'))
    }
  }, [t])

  // Focus an existing browser window for the workspace, or create a new one.
  const handleFocusOrCreateBrowser = useCallback(async () => {
    const pid = contextValue.activeWorkspaceId
    const activeWorkspace = workspaces.find((w) => w.id === pid)
    const remoteWorkspaceId = activeWorkspace?.remoteServer?.remoteWorkspaceId ?? null
    const instances = filterInstancesForWorkspace(
      store.get(browserInstancesAtom),
      pid,
      remoteWorkspaceId,
    )
    if (instances.length === 0) {
      await handleNewBrowserWindow()
      return
    }
    const activeId = store.get(activeBrowserInstanceIdAtom)
    const target = instances.find((i) => i.id === activeId) ?? instances[0]
    try {
      await window.electronAPI.browserPane.focus(target.id)
    } catch (error) {
      console.error('[Chat] Failed to focus browser window:', error)
      toast.error(t('toast.failedToCreateBrowser'))
    }
  }, [store, workspaces, contextValue.activeWorkspaceId, handleNewBrowserWindow, t])

  /** Primary launchers navigate; bound launchers activate a Workbench tab. */
  const lastWorkbenchKindRef = useRef<SurfaceLauncherKind>('files')
  const openSurfaceLauncher = useCallback((kind: SurfaceLauncherKind, filesView?: FilesPanelView) => {
    if (isPrimarySurfaceKind(kind)) {
      navigate(SURFACE_LAUNCHER_ROUTES[kind])
      return
    }

    if (kind === 'files' && store.set(openResidentFilesAtom, filesView)) return
    if (filesView) store.set(filesPanelViewAtom, filesView)
    lastWorkbenchKindRef.current = kind
    store.set(openWorkbenchItemAtom, SURFACE_LAUNCHER_ROUTES[kind])
  }, [store])

  const openSessionTool = useCallback((sessionId: string, kind: ContextWorkbenchLauncherKind) => {
    store.set(activateForegroundSessionAtom, sessionId)
    openSurfaceLauncher(kind)
  }, [store, openSurfaceLauncher])

  const openSessionBrowser = useCallback((newWindow: boolean) => {
    void (newWindow ? handleNewBrowserWindow() : handleFocusOrCreateBrowser())
  }, [handleNewBrowserWindow, handleFocusOrCreateBrowser])
  const browserAvailable = !isWebUI || window.electronAPI.isChannelAvailable('browser-pane:create')

  // Toggle the current navigator without changing routes or other pages' preferences.
  const handleToggleSessionList = useCallback(() => {
    if (besideSession) {
      setDockNavigation(current => ({ ...current, focusMode: false, list: focusMode || !current.list }))
      return
    }
    const next = isSidebarAndNavigatorHidden || !isCurrentNavigatorVisible
    setIsSidebarAndNavigatorHidden(false)
    if (isSessionsListVisible) setIsNavigatorVisible(next)
    else setIsManagementNavigatorVisible(next)
  }, [besideSession, focusMode, isSidebarAndNavigatorHidden, isCurrentNavigatorVisible, isSessionsListVisible])

  // panel.toggle collapses the dock without destroying its tabs; when closed,
  // it activates the last bound kind.
  const toggleWorkbench = useCallback(() => {
    const assistant = store.get(residentNavigationAtom)
    if (assistant?.open) {
      const dock = store.get(residentTaskPanelsAtom)[assistant.workspaceId]
      store.set(updateResidentDockAtom, assistant.workspaceId, { open: !dock?.open, expanded: false })
      return
    }
    const workbench = store.get(workbenchStateAtom)
    if (workbench.open) {
      store.set(collapseWorkbenchAtom)
      return
    }
    openSurfaceLauncher(lastWorkbenchKindRef.current)
  }, [store, openSurfaceLauncher])

  // Workbench panel hotkeys (definitions in actions/definitions.ts).
  useAction('panel.diff', () => openSurfaceLauncher('files', 'changed'))
  useAction('panel.files', () => openSurfaceLauncher('files', 'browse'))
  useAction('panel.context', () => openSurfaceLauncher('trajectory'))
  useAction('panel.artifacts', () => openSurfaceLauncher('files', 'artifacts'))
  useAction('panel.toggle', toggleWorkbench)

  const handleDeleteSource = useCallback(async (sourceSlug: string) => {
    const source = sources.find(item => item.config.slug === sourceSlug)
    if (activeWorkspaceId && source) await deleteSourceWithConfirmation(activeWorkspaceId, source.config, t)
  }, [activeWorkspaceId, sources, t])

  // Delete Skill
  const handleDeleteSkill = useCallback(async (skillSlug: string) => {
    if (!activeWorkspace) return
    try {
      await window.electronAPI.deleteSkill(activeWorkspace.id, skillSlug)
      toast.success(t('toast.deletedSkill', { slug: skillSlug }))
    } catch (error) {
      console.error('[Chat] Failed to delete skill:', error)
      toast.error(t('toast.failedToDeleteSkill'))
    }
  }, [activeWorkspace, t])

  // Respond to menu bar "New Chat" trigger
  const menuTriggerRef = useRef(menuNewChatTrigger)
  useEffect(() => {
    // Skip initial render
    if (menuTriggerRef.current === menuNewChatTrigger) return
    menuTriggerRef.current = menuNewChatTrigger
    handleNewChat()
  }, [menuNewChatTrigger, handleNewChat])

  // The visual rail and its roving keyboard order share the same destinations.
  const sidebarLinks = useMemo<SidebarItem[]>(() => [
    {
      id: 'nav:allSessions', title: t('sidebar.allSessions'), icon: Inbox,
      variant: isSessionsNavigation(navState) ? 'default' : 'ghost',
      onClick: () => {
        clearAllSessionFilters()
        navigate(routes.view.allSessions())
      },
      contextMenu: {
        type: 'allSessions',
        onConfigureStatuses: openConfigureStatuses,
        onConfigureLabels: openConfigureLabels,
        onAddLabel: handleAddLabel,
        onMarkAllRead: async () => {
          if (!activeWorkspaceId) return
          try {
            const result = await window.electronAPI.markAllSessionsRead(activeWorkspaceId)
            if (result?.failedIds.length) toast.error(t('toast.failedToUpdateReadStatus'))
          } catch {
            toast.error(t('toast.failedToUpdateReadStatus'))
          }
        },
      },
    },
    {
      id: 'nav:pages', title: t('sidebar.pages'), icon: PanelsTopLeft,
      variant: isPagesNavigation(navState) ? 'default' : 'ghost',
      onClick: () => navigate(routes.view.pages()),
    },
    { id: 'separator:chats-sources', type: 'separator' },
    {
      id: 'nav:sources', title: t('sidebar.sources'), icon: Database, dataTutorial: 'sources-nav',
      variant: isSourcesNavigation(navState) ? 'default' : 'ghost',
      onClick: () => openSection('sources'),
      contextMenu: { type: 'sources', onAddSource: () => openAddSource(sourceFilter?.sourceType) },
    },
    {
      id: 'nav:extensions', title: t('sidebar.extensions'), icon: Blocks,
      variant: isSkillsNavigation(navState) || isPluginsNavigation(navState) ? 'default' : 'ghost',
      onClick: () => openSection('extensions'),
      contextMenu: { type: 'skills', onAddSkill: openAddSkill },
    },
    {
      id: 'nav:projects', title: t('sidebar.projects'), icon: Folder,
      variant: isProjectsNavigation(navState) ? 'default' : 'ghost',
      onClick: () => navigate(routes.view.projectManagement('overview')),
      contextMenu: { type: 'projects', onAddProject: openAddProject },
    },
    {
      id: 'nav:automations', title: t('sidebar.automations'), icon: ListTodo,
      variant: isAutomationsNavigation(navState) ? 'default' : 'ghost',
      onClick: () => openSection('automations'),
      contextMenu: { type: 'automations', onAddAutomation: openAddAutomation },
    },
  ], [t, navState, activeWorkspaceId, clearAllSessionFilters, openConfigureStatuses, openConfigureLabels, handleAddLabel,
    openSection, openAddSource, sourceFilter, openAddSkill, openAddProject, openAddAutomation])

  const unifiedSidebarItems = useMemo(() => [
    ...sidebarLinks.flatMap(item => isSeparatorItem(item) ? [] : [{ id: item.id, action: item.onClick }]),
    { id: 'nav:profile', action: () => setProfileCardOpen(open => !open) },
    { id: 'nav:settings', action: () => handleSettingsClick() },
  ], [sidebarLinks, handleSettingsClick])

  // Get props for any sidebar item (unified roving tabindex pattern)
  const getSidebarItemProps = React.useCallback((id: string) => ({
    tabIndex: focusedSidebarItemId === id ? 0 : -1,
    'data-focused': focusedSidebarItemId === id,
    ref: (el: HTMLElement | null) => {
      if (el) {
        sidebarItemRefs.current.set(id, el)
      } else {
        sidebarItemRefs.current.delete(id)
      }
    },
  }), [focusedSidebarItemId])

  // Unified sidebar keyboard navigation
  const handleSidebarKeyDown = React.useCallback((e: React.KeyboardEvent) => {
    if (!sidebarFocused || unifiedSidebarItems.length === 0) return

    const currentIndex = unifiedSidebarItems.findIndex(item => item.id === focusedSidebarItemId)
    const currentItem = currentIndex >= 0 ? unifiedSidebarItems[currentIndex] : null

    switch (e.key) {
      case 'ArrowDown': {
        e.preventDefault()
        const nextIndex = currentIndex < unifiedSidebarItems.length - 1 ? currentIndex + 1 : 0
        const nextItem = unifiedSidebarItems[nextIndex]
        setFocusedSidebarItemId(nextItem.id)
        sidebarItemRefs.current.get(nextItem.id)?.focus()
        break
      }
      case 'ArrowUp': {
        e.preventDefault()
        const prevIndex = currentIndex > 0 ? currentIndex - 1 : unifiedSidebarItems.length - 1
        const prevItem = unifiedSidebarItems[prevIndex]
        setFocusedSidebarItemId(prevItem.id)
        sidebarItemRefs.current.get(prevItem.id)?.focus()
        break
      }
      case 'ArrowLeft': {
        e.preventDefault()
        // At boundary - do nothing (Left doesn't change zones from sidebar)
        break
      }
      case 'ArrowRight': {
        e.preventDefault()
        // Move to next zone (navigator) - keyboard navigation
        focusZone('navigator', { intent: 'keyboard' })
        break
      }
      case 'Enter':
      case ' ': {
        e.preventDefault()
        currentItem?.action?.()
        break
      }
      case 'Home': {
        e.preventDefault()
        if (unifiedSidebarItems.length > 0) {
          const firstItem = unifiedSidebarItems[0]
          setFocusedSidebarItemId(firstItem.id)
          sidebarItemRefs.current.get(firstItem.id)?.focus()
        }
        break
      }
      case 'End': {
        e.preventDefault()
        if (unifiedSidebarItems.length > 0) {
          const lastItem = unifiedSidebarItems[unifiedSidebarItems.length - 1]
          setFocusedSidebarItemId(lastItem.id)
          sidebarItemRefs.current.get(lastItem.id)?.focus()
        }
        break
      }
    }
  }, [sidebarFocused, unifiedSidebarItems, focusedSidebarItemId, focusZone])

  // Focus sidebar item when sidebar zone gains focus
  React.useEffect(() => {
    if (sidebarFocused && unifiedSidebarItems.length > 0) {
      // Set focused item if not already set
      const itemId = unifiedSidebarItems.some(item => item.id === focusedSidebarItemId) ? focusedSidebarItemId! : unifiedSidebarItems[0].id
      if (itemId !== focusedSidebarItemId) {
        setFocusedSidebarItemId(itemId)
      }
      // Actually focus the DOM element
      requestAnimationFrame(() => {
        sidebarItemRefs.current.get(itemId)?.focus()
      })
    }
  }, [sidebarFocused, focusedSidebarItemId, unifiedSidebarItems])



  // Get title based on navigation state
  const listTitle = React.useMemo(() => {
    // Sources navigator
    if (isSourcesNavigation(navState)) {
      return t("sidebar.sources")
    }

    if (isSkillsNavigation(navState) || isPluginsNavigation(navState)) {
      return t("sidebar.extensions")
    }

    // Projects navigator
    if (isProjectsNavigation(navState)) {
      return t("sidebar.allProjects")
    }

    // Pages navigator
    if (isPagesNavigation(navState)) {
      return t("sidebar.allPages")
    }

    // Automations navigator
    if (isAutomationsNavigation(navState)) {
      return t("sidebar.automations")
    }

    // Settings navigator
    if (isSettingsNavigation(navState)) return t("sidebar.settings")

    // Sessions navigator - use sessionFilter
    if (!sessionFilter) return t("sidebar.allSessions")

    switch (sessionFilter.kind) {
      case 'flagged':
        return t("sidebar.flagged")
      case 'archived':
        return t("sidebar.archived")
      case 'state': {
        const state = sessionStatuses.find(s => s.id === sessionFilter.stateId)
        return state ? state.label : t("sidebar.allSessions")
      }
      case 'label':
        return sessionFilter.labelId === '__all__' ? t("sidebar.labels") : getLabelDisplayName(labelConfigs, sessionFilter.labelId)
      case 'view':
        return sessionFilter.viewId === '__all__' ? t("sidebar.views") : viewConfigs.find(v => v.id === sessionFilter.viewId)?.name || t("sidebar.views")
      default:
        return t("sidebar.allSessions")
    }
  }, [navState, t, sessionFilter, labelConfigs, viewConfigs, sessionStatuses])

  // Extend context value with shell-local data and callbacks.
  const appShellContextValue = React.useMemo<AppShellContextType>(() => ({
    ...contextValue,
    onOpenSessionTool: openSessionTool,
    onOpenSessionBrowser: browserAvailable ? openSessionBrowser : undefined,
    onDeleteSession: handleDeleteSession,
    enabledSources: sources,
    skills,
    plugins,
    onActivePluginChange: handleSessionActivePluginChange,
    activeSessionWorkingDirectory,
    labels: displayLabelConfigs,
    onSessionLabelsChange: handleSessionLabelsChange,
    enabledModes,
    chatStarters,
    sessionStatuses,
    onSessionSourcesChange: handleSessionSourcesChange,
    onJumpToTaskSessions: handleJumpToTaskSessions,
    isCompactMode: isAutoCompact,
    sourcesReady,
    automationsReady,
    onAddProject: openAddProject,
    // Search state for ChatDisplay highlighting
    sessionListSearchQuery: searchActive ? searchQuery : undefined,
    isSearchModeActive: searchActive,
    chatDisplayRef,
    onChatMatchInfoChange: handleChatMatchInfoChange,
    onTestAutomation: handleTestAutomation,
    onToggleAutomation: handleToggleAutomation,
    onDuplicateAutomation: handleDuplicateAutomation,
    onDeleteAutomation: handleDeleteAutomation,
    automationTestResults,
    getAutomationHistory,
    onReplayAutomation: handleReplayAutomation,
  }), [contextValue, openSessionTool, openSessionBrowser, browserAvailable, handleDeleteSession, sources, skills, plugins, handleSessionActivePluginChange, activeSessionWorkingDirectory, displayLabelConfigs, handleSessionLabelsChange, enabledModes, sessionStatuses, handleSessionSourcesChange, handleJumpToTaskSessions, isAutoCompact, searchActive, searchQuery, handleChatMatchInfoChange, handleTestAutomation, handleToggleAutomation, handleDuplicateAutomation, handleDeleteAutomation, automationTestResults, getAutomationHistory, handleReplayAutomation, chatStarters, sourcesReady, automationsReady, openAddProject])

  return (
    <AppShellProvider value={appShellContextValue}>
        {/* === TOP BAR === */}
        <TopBar
          workspaces={workspaces}
          activeWorkspaceId={activeWorkspaceId}
          onSelectWorkspace={onSelectWorkspace}
          workspaceUnreadMap={workspaceUnreadMap}
          onWorkspaceCreated={() => onRefreshWorkspaces?.()}
          onWorkspaceRemoved={() => onRefreshWorkspaces?.()}
          activeSessionId={topBarActiveSessionId}
          onNewChat={() => handleNewChat()}
          onNewWindow={() => window.electronAPI.menuNewWindow()}
          onOpenSettings={onOpenSettings}
          onOpenSettingsSubpage={handleSettingsClick}
          onOpenKeyboardShortcuts={onOpenKeyboardShortcuts}
          onOpenStoredUserPreferences={onOpenStoredUserPreferences}
          onBack={goBack}
          onForward={goForward}
          canGoBack={canGoBack}
          canGoForward={canGoForward}
          onToggleSidebar={handleToggleSidebar}
          onToggleFocusMode={toggleFocusMode}
          onNewSessionFromToolbar={() => handleNewChat(true)}
          isCompact={isAutoCompact}
          onOpenLauncher={openSurfaceLauncher}
          onToggleSessionList={!isFullWidthView && !isPagesView && !isWorkbenchFullWidth ? handleToggleSessionList : undefined}
          isNavigatorVisible={isCurrentNavigatorVisible && !effectiveSidebarAndNavigatorHidden}
        />

      {/* === OUTER LAYOUT: Unified Panel Stack | Right Sidebar === */}
      <div
        ref={shellRef}
        inert={!!(residentPresentation?.open || residentPresentation?.closing) && residentPresentation?.workspaceId === activeWorkspaceId}
        data-shell-platform={isWebUI ? 'browser' : isMac ? 'macos' : isWindows ? 'windows' : 'linux'}
        className="resident-workspace-background flex items-stretch relative"
        style={{
          height: '100%',
          paddingRight: isAutoCompact ? 0 : PANEL_EDGE_INSET,
          paddingBottom: isAutoCompact ? 0 : PANEL_EDGE_INSET,
          paddingLeft: 0,
          gap: PANEL_GAP,
        }}
      >
        <SurfaceContainer
          sidebarSlot={
            <div
              ref={sidebarRef}
              style={{ width: '100%' }}
              className={cn(
                "h-full font-sans relative sidebar-navigation",
                hasThemedNavigatorSurface && "bg-navigator",
              )}
              data-collapsed="true"
              data-focus-zone="sidebar"
              tabIndex={sidebarFocused ? 0 : -1}
            >
            <div className="flex h-full flex-col select-none">
              {/* Sidebar Top Section */}
              <div className="sidebar-top flex-1 flex flex-col min-h-0">
                <div className="sidebar-first-row shrink-0">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div>
                        <ContextMenu modal={true}>
                          <ContextMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              onClick={() => handleNewChat()}
                              aria-label={t("session.newSession")}
                              className="sidebar-new-session text-body w-full justify-start gap-2 font-normal rounded-control"
                              data-tutorial="new-chat-button"
                            >
                              <SquarePenRounded className="h-3.5 w-3.5 shrink-0" />
                              <span className="sidebar-label">{t("session.newSession")}</span>
                            </Button>
                          </ContextMenuTrigger>
                          <StyledContextMenuContent>
                            <ContextMenuProvider>
                              <SidebarMenu type="newSession" />
                            </ContextMenuProvider>
                          </StyledContextMenuContent>
                        </ContextMenu>
                      </div>
                    </TooltipTrigger>
                    <TooltipContent side="right">{t("session.newSession")} {newChatHotkey}</TooltipContent>
                  </Tooltip>
                </div>
                <div className="sidebar-scroll flex-1 overflow-y-auto min-h-0 mask-fade-bottom pb-4">
                  <LeftSidebar
                    isCollapsed
                    getItemProps={getSidebarItemProps}
                    focusedItemId={focusedSidebarItemId}
                    links={sidebarLinks}
                  />
                </div>
              </div>

              {/* Personal identity and settings, pinned to the sidebar footer. */}
              <div className="sidebar-footer shrink-0 pt-2">
                <SidebarProfile
                  isCollapsed
                  open={profileCardOpen}
                  onOpenChange={setProfileCardOpen}
                  onOpenProfile={() => handleSettingsClick('preferences')}
                  onOpenSettings={() => handleSettingsClick()}
                  profileButtonProps={getSidebarItemProps('nav:profile')}
                  settingsButtonProps={getSidebarItemProps('nav:settings')}
                />
              </div>
            </div>
          </div>
          }
          sidebarWidth={effectiveSidebarWidth}
          onSidebarKeyDown={handleSidebarKeyDown}
          navigatorSlot={
            <div className="h-full w-full flex flex-col min-w-0 relative z-panel">
            <PanelHeader
              title={listTitle}
              centerTitleInPanel={!!resourceTab}
              headingLevel={navigatorOwnsH1(navState, { isSessionsListVisible, isWorkbenchFullWidth }) ? 1 : 2}
              compensateForStoplight={effectiveSidebarWidth === 0}
              badge={automationType === 'scheduled' ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="text-text-secondary cursor-default flex items-center titlebar-no-drag">
                      <Info className="h-3 w-3" />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="max-w-[220px]">
                    Scheduling requires your machine to be running. It can be locked, but must be powered on.
                  </TooltipContent>
                </Tooltip>
              ) : undefined}
              actions={
                <>
                  {/* Filter dropdown - available in ALL chat views.
                      Shows user-added filters (removable) and pinned filters (non-removable, derived from route).
                      Pinned filters: state views pin a status, label views pin a label, flagged pins the flag.
                      Also shown while Workbench owns focus (Primary still owns navigation). */}
                  {isSessionsListVisible && (
                    isAutoCompact ? (
                      <CompactSessionListFilter
                        listFilter={listFilter}
                        setListFilter={setListFilter}
                        labelFilter={labelFilter}
                        setLabelFilter={setLabelFilter}
                        hasProjects={projectMenuOptions.length > 0}
                        hasProjectFilter={projectFilter.size > 0}
                        onClearProjectFilter={() => setProjectFilter(new Map())}
                        pinnedFilters={pinnedFilters}
                        effectiveSessionStatuses={filterStatuses}
                        displayLabelConfigs={displayLabelConfigs}
                        labelConfigs={labelConfigs}
                        chatGroupingMode={chatGroupingMode}
                        setChatGroupingMode={setChatGroupingMode}
                        isStateSubView={isStateSubView}
                        onOpenSearch={() => setSearchActive(true)}
                      />
                    ) : (
                    <DropdownMenu onOpenChange={(open) => { if (!open) { setFilterDropdownQuery(''); setFilterAltHeld(false) } }}>
                      <DropdownMenuTrigger asChild>
                        <HeaderIconButton
                          icon={<ListFilter className="h-4 w-4" />}
                          tooltip={t("sidebar.filterChats")}
                          className={(listFilter.size > 0 || labelFilter.size > 0 || projectFilter.size > 0) ? "bg-accent/5 text-accent rounded-shape-lg shadow-tinted" : "rounded-shape-lg"}
                          style={(listFilter.size > 0 || labelFilter.size > 0 || projectFilter.size > 0) ? { '--shadow-color': 'var(--accent)' } as React.CSSProperties : undefined}
                        />
                      </DropdownMenuTrigger>
                      <StyledDropdownMenuContent
                        align="end"
                        light
                        minWidth="min-w-[200px]"
                        onKeyDown={(e: React.KeyboardEvent) => {
                          if (e.key === 'Alt') setFilterAltHeld(true)
                          // When on the first menu item and pressing Up, refocus the search input
                          if (e.key === 'ArrowUp' && !filterDropdownQuery.trim()) {
                            const menu = (e.target as HTMLElement).closest('[role="menu"]')
                            const items = menu?.querySelectorAll('[role="menuitem"]')
                            if (items && items.length > 0 && document.activeElement === items[0]) {
                              e.preventDefault()
                              e.stopPropagation()
                              filterDropdownInputRef.current?.focus()
                            }
                          }
                        }}
                        onKeyUp={(e: React.KeyboardEvent) => {
                          if (e.key === 'Alt') setFilterAltHeld(false)
                        }}
                      >
                        {/* Header with title and clear button (only clears user-added filters, never pinned) */}
                        <div className="flex items-center justify-between px-2 py-1.5">
                          <span className="text-meta font-medium text-muted-foreground">{t("sidebar.filterChats")}</span>
                          {(listFilter.size > 0 || labelFilter.size > 0 || projectFilter.size > 0) && (
                            <button
                              onClick={(e) => {
                                e.preventDefault()
                                setListFilter(new Map())
                                setLabelFilter(new Map())
                                setProjectFilter(new Map())
                              }}
                              className="text-meta text-muted-foreground hover:text-foreground"
                            >
                              Clear
                            </button>
                          )}
                        </div>

                        {/* Search input — typing switches from hierarchical submenus to a flat filtered list.
                            stopPropagation prevents Radix from intercepting keys. Arrow/Enter handled for navigation. */}
                        <div className="px-1 pb-3 border-b border-foreground/5">
                          <div className="bg-background rounded-shape-md shadow-minimal px-2 py-1.5">
                            <input
                              ref={filterDropdownInputRef}
                              type="text"
                              value={filterDropdownQuery}
                              onChange={(e) => setFilterDropdownQuery(e.target.value)}
                              onKeyDown={(e) => {
                                // When input is empty, let ArrowDown/ArrowUp blur the input
                                // so Radix's native menu keyboard navigation takes over
                                if (!filterDropdownQuery.trim() && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                                  e.preventDefault()
                                  ;(e.target as HTMLInputElement).blur()
                                  // Focus the first menu item so Radix's keyboard navigation activates
                                  const menu = (e.target as HTMLElement).closest('[role="menu"]')
                                  const firstItem = menu?.querySelector('[role="menuitem"]') as HTMLElement | null
                                  firstItem?.focus()
                                  return
                                }
                                e.stopPropagation()
                                const { states: ms, labels: ml } = filterDropdownResults
                                const total = ms.length + ml.length
                                if (total === 0) return
                                switch (e.key) {
                                  case 'ArrowDown':
                                    e.preventDefault()
                                    setFilterDropdownSelectedIdx(prev => (prev < total - 1 ? prev + 1 : 0))
                                    break
                                  case 'ArrowUp':
                                    e.preventDefault()
                                    setFilterDropdownSelectedIdx(prev => (prev > 0 ? prev - 1 : total - 1))
                                    break
                                  case 'Enter': {
                                    e.preventDefault()
                                    const mode: FilterMode = e.altKey ? 'exclude' : 'include'
                                    const idx = filterDropdownSelectedIdx
                                    if (idx < ms.length) {
                                      // Toggle a status filter
                                      const state = ms[idx]
                                      if (state.id !== pinnedFilters.pinnedStatusId) {
                                        setListFilter(prev => {
                                          const next = new Map(prev)
                                          if (next.has(state.id)) next.delete(state.id)
                                          else next.set(state.id, mode)
                                          return next
                                        })
                                      }
                                    } else {
                                      // Toggle a label filter
                                      const item = ml[idx - ms.length]
                                      if (item && item.id !== pinnedFilters.pinnedLabelId) {
                                        setLabelFilter(prev => {
                                          const next = new Map(prev)
                                          if (next.has(item.id)) next.delete(item.id)
                                          else next.set(item.id, mode)
                                          return next
                                        })
                                      }
                                    }
                                    break
                                  }
                                }
                              }}
                              placeholder={t("sidebar.searchStatusesLabels")}
                              className="w-full bg-transparent text-body text-foreground placeholder:text-muted-foreground outline-none"
                            />
                          </div>
                        </div>

                        {/* ── Conditional body: hierarchical (no query) vs flat filtered list (has query) ── */}
                        {filterDropdownQuery.trim() === '' ? (
                          <>
                            {/* === HIERARCHICAL MODE (default) === */}

                            {/* Active filter chips: pinned (non-removable) + user-added (removable) */}
                            {(pinnedFilters.pinnedStatusId || pinnedFilters.pinnedLabelId || listFilter.size > 0 || labelFilter.size > 0 || projectFilter.size > 0) && (
                              <>
                                {/* Pinned: status from state view */}
                                {(() => {
                                  if (!pinnedFilters.pinnedStatusId) return null
                                  const state = filterStatuses.find(s => s.id === pinnedFilters.pinnedStatusId)
                                  if (!state) return null
                                  return (
                                    <StyledDropdownMenuItem disabled key={`pinned-status-${state.id}`}>
                                      <FilterMenuRow
                                        icon={state.icon}
                                        label={state.label}
                                        accessory={<Check className="h-3 w-3 text-muted-foreground" />}
                                        iconStyle={state.iconColorable ? { color: state.resolvedColor } : undefined}
                                        noIconContainer
                                      />
                                    </StyledDropdownMenuItem>
                                  )
                                })()}
                                {/* Pinned: label from label view */}
                                {(() => {
                                  if (!pinnedFilters.pinnedLabelId) return null
                                  const label = findLabelById(labelConfigs, pinnedFilters.pinnedLabelId)
                                  if (!label) return null
                                  return (
                                    <StyledDropdownMenuItem disabled key={`pinned-label-${label.id}`}>
                                      <FilterMenuRow
                                        icon={<LabelIcon label={label} size="lg" />}
                                        label={label.name}
                                        accessory={<Check className="h-3 w-3 text-muted-foreground" />}
                                      />
                                    </StyledDropdownMenuItem>
                                  )
                                })()}
                                {/* User-added: selected statuses with mode pill (include/exclude) */}
                                {filterStatuses.filter(s => listFilter.has(s.id)).map(state => {
                                  const applyColor = state.iconColorable
                                  const mode = listFilter.get(state.id)!
                                  return (
                                    <DropdownMenuSub key={`sel-status-${state.id}`}>
                                      <StyledDropdownMenuSubTrigger onClick={(e) => { e.preventDefault(); setListFilter(prev => { const next = new Map(prev); next.delete(state.id); return next }) }}>
                                        <FilterMenuRow
                                          icon={state.icon}
                                          label={state.label}
                                          accessory={<FilterModeBadge mode={mode} />}
                                          iconStyle={applyColor ? { color: state.resolvedColor } : undefined}
                                          noIconContainer
                                        />
                                      </StyledDropdownMenuSubTrigger>
                                      <StyledDropdownMenuSubContent minWidth="min-w-[140px]">
                                        <FilterModeSubMenuItems
                                          mode={mode}
                                          onChangeMode={(newMode) => setListFilter(prev => {
                                            const next = new Map(prev)
                                            next.set(state.id, newMode)
                                            return next
                                          })}
                                          onRemove={() => setListFilter(prev => {
                                            const next = new Map(prev)
                                            next.delete(state.id)
                                            return next
                                          })}
                                        />
                                      </StyledDropdownMenuSubContent>
                                    </DropdownMenuSub>
                                  )
                                })}
                                {/* User-added: selected labels with mode pill (include/exclude) */}
                                {Array.from(labelFilter).map(([labelId, mode]) => {
                                  const label = findLabelById(labelConfigs, labelId)
                                  if (!label) return null
                                  return (
                                    <DropdownMenuSub key={`sel-label-${labelId}`}>
                                      <StyledDropdownMenuSubTrigger onClick={(e) => { e.preventDefault(); setLabelFilter(prev => { const next = new Map(prev); next.delete(labelId); return next }) }}>
                                        <FilterMenuRow
                                          icon={<LabelIcon label={label} size="lg" />}
                                          label={label.name}
                                          accessory={<FilterModeBadge mode={mode} />}
                                        />
                                      </StyledDropdownMenuSubTrigger>
                                      <StyledDropdownMenuSubContent minWidth="min-w-[140px]">
                                        <FilterModeSubMenuItems
                                          mode={mode}
                                          onChangeMode={(newMode) => setLabelFilter(prev => {
                                            const next = new Map(prev)
                                            next.set(labelId, newMode)
                                            return next
                                          })}
                                          onRemove={() => setLabelFilter(prev => {
                                            const next = new Map(prev)
                                            next.delete(labelId)
                                            return next
                                          })}
                                        />
                                      </StyledDropdownMenuSubContent>
                                    </DropdownMenuSub>
                                  )
                                })}
                                {/* User-added: selected projects with mode pill (include/exclude) */}
                                {Array.from(projectFilter).map(([projectId, mode]) => {
                                  const project = projectMenuOptions.find(p => p.id === projectId)
                                  if (!project) return null
                                  return (
                                    <DropdownMenuSub key={`sel-project-${projectId}`}>
                                      <StyledDropdownMenuSubTrigger onClick={(e) => { e.preventDefault(); setProjectFilter(prev => { const next = new Map(prev); next.delete(projectId); return next }) }}>
                                        <FilterMenuRow
                                          icon={<FolderKanban className="h-3.5 w-3.5" />}
                                          label={project.name}
                                          accessory={<FilterModeBadge mode={mode} />}
                                        />
                                      </StyledDropdownMenuSubTrigger>
                                      <StyledDropdownMenuSubContent minWidth="min-w-[140px]">
                                        <FilterModeSubMenuItems
                                          mode={mode}
                                          onChangeMode={(newMode) => setProjectFilter(prev => {
                                            const next = new Map(prev)
                                            next.set(projectId, newMode)
                                            return next
                                          })}
                                          onRemove={() => setProjectFilter(prev => {
                                            const next = new Map(prev)
                                            next.delete(projectId)
                                            return next
                                          })}
                                        />
                                      </StyledDropdownMenuSubContent>
                                    </DropdownMenuSub>
                                  )
                                })}
                                <StyledDropdownMenuSeparator />
                              </>
                            )}

                            {/* Statuses submenu - hierarchical with toggle selection */}
                            <DropdownMenuSub>
                              <StyledDropdownMenuSubTrigger>
                                <Inbox className="h-3.5 w-3.5" />
                                <span className="flex-1">{t("sidebar.statuses")}</span>
                              </StyledDropdownMenuSubTrigger>
                              <StyledDropdownMenuSubContent minWidth="min-w-[180px]">
                                {[...sessionStatuses, null, ...attributeFilters].map(state => {
                                  if (!state) return <StyledDropdownMenuSeparator key="attributes" />
                                  const applyColor = state.iconColorable
                                  const isPinned = state.id === pinnedFilters.pinnedStatusId
                                  const currentMode = listFilter.get(state.id)
                                  const isActive = !!currentMode && !isPinned
                                  // Active status → DropdownMenuSub with mode options (Radix safe-triangle hover)
                                  if (isActive) {
                                    return (
                                      <DropdownMenuSub key={state.id}>
                                        <StyledDropdownMenuSubTrigger onClick={(e) => { e.preventDefault(); setListFilter(prev => { const next = new Map(prev); next.delete(state.id); return next }) }}>
                                          <FilterMenuRow
                                            icon={state.icon}
                                            label={state.label}
                                            accessory={<FilterModeBadge mode={currentMode} />}
                                            iconStyle={applyColor ? { color: state.resolvedColor } : undefined}
                                            noIconContainer
                                          />
                                        </StyledDropdownMenuSubTrigger>
                                        <StyledDropdownMenuSubContent minWidth="min-w-[140px]">
                                          <FilterModeSubMenuItems
                                            mode={currentMode}
                                            onChangeMode={(newMode) => setListFilter(prev => {
                                              const next = new Map(prev)
                                              next.set(state.id, newMode)
                                              return next
                                            })}
                                            onRemove={() => setListFilter(prev => {
                                              const next = new Map(prev)
                                              next.delete(state.id)
                                              return next
                                            })}
                                          />
                                        </StyledDropdownMenuSubContent>
                                      </DropdownMenuSub>
                                    )
                                  }
                                  // Inactive / pinned status → simple toggleable item
                                  return (
                                    <AltExcludeTooltip key={state.id} show={filterAltHeld && !isPinned}>
                                      <StyledDropdownMenuItem
                                        disabled={isPinned}
                                        onClick={(e) => {
                                          if (isPinned) return
                                          e.preventDefault()
                                          setListFilter(prev => {
                                            const next = new Map(prev)
                                            if (next.has(state.id)) next.delete(state.id)
                                            else next.set(state.id, e.altKey ? 'exclude' : 'include')
                                            return next
                                          })
                                        }}
                                      >
                                        <FilterMenuRow
                                          icon={state.icon}
                                          label={state.label}
                                          accessory={isPinned ? <Check className="h-3 w-3 text-muted-foreground" /> : null}
                                          iconStyle={applyColor ? { color: state.resolvedColor } : undefined}
                                          noIconContainer
                                        />
                                      </StyledDropdownMenuItem>
                                    </AltExcludeTooltip>
                                  )
                                })}
                              </StyledDropdownMenuSubContent>
                            </DropdownMenuSub>

                            {/* Labels submenu - hierarchical tree with recursive submenus */}
                            <DropdownMenuSub>
                              <StyledDropdownMenuSubTrigger>
                                <Tag className="h-3.5 w-3.5" />
                                <span className="flex-1">{t("sidebar.labels")}</span>
                              </StyledDropdownMenuSubTrigger>
                              <StyledDropdownMenuSubContent minWidth="min-w-[180px]">
                                {labelConfigs.length === 0 ? (
                                  <StyledDropdownMenuItem disabled>
                                    <span className="text-muted-foreground">{t("table.noLabelsConfigured")}</span>
                                  </StyledDropdownMenuItem>
                                ) : (
                                  <FilterLabelItems
                                    labels={displayLabelConfigs}
                                    labelFilter={labelFilter}
                                    setLabelFilter={setLabelFilter}
                                    pinnedLabelId={pinnedFilters.pinnedLabelId}
                                    altHeld={filterAltHeld}
                                  />
                                )}
                              </StyledDropdownMenuSubContent>
                            </DropdownMenuSub>

                            {/* Projects submenu - flat list of workspace projects */}
                            {projectMenuOptions.length > 0 && (
                              <DropdownMenuSub>
                                <StyledDropdownMenuSubTrigger>
                                  <FolderKanban className="h-3.5 w-3.5" />
                                  <span className="flex-1">{t("sidebar.projects")}</span>
                                </StyledDropdownMenuSubTrigger>
                                <StyledDropdownMenuSubContent minWidth="min-w-[180px]">
                                  {projectMenuOptions.map(project => {
                                    const currentMode = projectFilter.get(project.id)
                                    const isActive = !!currentMode
                                    if (isActive) {
                                      return (
                                        <DropdownMenuSub key={project.id}>
                                          <StyledDropdownMenuSubTrigger onClick={(e) => { e.preventDefault(); setProjectFilter(prev => { const next = new Map(prev); next.delete(project.id); return next }) }}>
                                            <FilterMenuRow
                                              icon={<FolderKanban className="h-3.5 w-3.5" />}
                                              label={project.name}
                                              accessory={<FilterModeBadge mode={currentMode} />}
                                            />
                                          </StyledDropdownMenuSubTrigger>
                                          <StyledDropdownMenuSubContent minWidth="min-w-[140px]">
                                            <FilterModeSubMenuItems
                                              mode={currentMode}
                                              onChangeMode={(newMode) => setProjectFilter(prev => {
                                                const next = new Map(prev)
                                                next.set(project.id, newMode)
                                                return next
                                              })}
                                              onRemove={() => setProjectFilter(prev => {
                                                const next = new Map(prev)
                                                next.delete(project.id)
                                                return next
                                              })}
                                            />
                                          </StyledDropdownMenuSubContent>
                                        </DropdownMenuSub>
                                      )
                                    }
                                    return (
                                      <AltExcludeTooltip key={project.id} show={filterAltHeld}>
                                        <StyledDropdownMenuItem
                                          onClick={(e) => {
                                            e.preventDefault()
                                            setProjectFilter(prev => {
                                              const next = new Map(prev)
                                              if (next.has(project.id)) next.delete(project.id)
                                              else next.set(project.id, e.altKey ? 'exclude' : 'include')
                                              return next
                                            })
                                          }}
                                        >
                                          <FilterMenuRow
                                            icon={<FolderKanban className="h-3.5 w-3.5" />}
                                            label={project.name}
                                          />
                                        </StyledDropdownMenuItem>
                                      </AltExcludeTooltip>
                                    )
                                  })}
                                </StyledDropdownMenuSubContent>
                              </DropdownMenuSub>
                            )}

                            {/* Group by submenu - hidden in state sub-views (always date there) */}
                            {!isStateSubView && (
                              <>
                                <StyledDropdownMenuSeparator />
                                <DropdownMenuSub>
                                  <StyledDropdownMenuSubTrigger>
                                    <Layers className="h-3.5 w-3.5" />
                                    <span className="flex-1">{t("sidebar.group")}</span>
                                  </StyledDropdownMenuSubTrigger>
                                  <StyledDropdownMenuSubContent minWidth="min-w-[140px]">
                                    <StyledDropdownMenuItem onClick={() => setChatGroupingMode('date')}>
                                      <Calendar className="h-3.5 w-3.5" />
                                      <span className="flex-1">{t("sidebar.groupByDate")}</span>
                                      {chatGroupingMode === 'date' && <Check className="h-3 w-3 text-muted-foreground" />}
                                    </StyledDropdownMenuItem>
                                    <StyledDropdownMenuItem onClick={() => setChatGroupingMode('status')}>
                                      <Inbox className="h-3.5 w-3.5" />
                                      <span className="flex-1">{t("sidebar.groupByStatus")}</span>
                                      {chatGroupingMode === 'status' && <Check className="h-3 w-3 text-muted-foreground" />}
                                    </StyledDropdownMenuItem>
                                    <StyledDropdownMenuItem onClick={() => setChatGroupingMode('unread')}>
                                      <MailOpen className="h-3.5 w-3.5" />
                                      <span className="flex-1">{t("sidebar.groupByUnread")}</span>
                                      {chatGroupingMode === 'unread' && <Check className="h-3 w-3 text-muted-foreground" />}
                                    </StyledDropdownMenuItem>
                                    {projectMenuOptions.length > 0 && (
                                      <StyledDropdownMenuItem onClick={() => setChatGroupingMode('project')}>
                                        <FolderKanban className="h-3.5 w-3.5" />
                                        <span className="flex-1">{t("sidebar.groupByProject")}</span>
                                        {chatGroupingMode === 'project' && <Check className="h-3 w-3 text-muted-foreground" />}
                                      </StyledDropdownMenuItem>
                                    )}
                                  </StyledDropdownMenuSubContent>
                                </DropdownMenuSub>
                              </>
                            )}

                            <StyledDropdownMenuSeparator />
                            <StyledDropdownMenuItem
                              onClick={() => {
                                setSearchActive(true)
                              }}
                            >
                              <Search className="h-3.5 w-3.5" />
                              <span className="flex-1">{t("sidebar.search")}</span>
                            </StyledDropdownMenuItem>
                          </>
                        ) : (
                          <>
                            {/* === FLAT FILTERED MODE (has query) ===
                                Uses the same filter/score logic as the # inline menu.
                                Shows matching statuses and labels in a single flat list.
                                Supports keyboard navigation (ArrowUp/Down/Enter in input). */}
                            {filterDropdownResults.states.length === 0 && filterDropdownResults.labels.length === 0 ? (
                              <div className="px-3 py-4 text-center text-meta text-muted-foreground">
                                No matching statuses or labels
                              </div>
                            ) : (
                              <div ref={filterDropdownListRef} className="max-h-[240px] overflow-y-auto py-1">
                                {/* Matched statuses */}
                                {filterDropdownResults.states.length > 0 && (
                                  <>
                                    <div className="px-3 pt-1.5 pb-1 text-meta font-medium text-text-secondary uppercase tracking-wider">
                                      Statuses
                                    </div>
                                    {filterDropdownResults.states.map((state, index) => {
                                      const applyColor = state.iconColorable
                                      const isPinned = state.id === pinnedFilters.pinnedStatusId
                                      const currentMode = listFilter.get(state.id)
                                      const isHighlighted = index === filterDropdownSelectedIdx
                                      const isActive = !!currentMode && !isPinned
                                      // Active status → DropdownMenuSub with mode options
                                      if (isActive) {
                                        return (
                                          <DropdownMenuSub key={`flat-status-${state.id}`}>
                                            <StyledDropdownMenuSubTrigger
                                              data-filter-selected={isHighlighted}
                                              onMouseEnter={() => setFilterDropdownSelectedIdx(index)}
                                              className={cn("mx-1", isHighlighted && "bg-foreground/5")}
                                              onClick={(e) => { e.preventDefault(); setListFilter(prev => { const next = new Map(prev); next.delete(state.id); return next }) }}
                                            >
                                              <FilterMenuRow
                                                icon={state.icon}
                                                label={state.label}
                                                accessory={<FilterModeBadge mode={currentMode} />}
                                                iconStyle={applyColor ? { color: state.resolvedColor } : undefined}
                                                noIconContainer
                                              />
                                            </StyledDropdownMenuSubTrigger>
                                            <StyledDropdownMenuSubContent minWidth="min-w-[140px]">
                                              <FilterModeSubMenuItems
                                                mode={currentMode}
                                                onChangeMode={(newMode) => setListFilter(prev => {
                                                  const next = new Map(prev)
                                                  next.set(state.id, newMode)
                                                  return next
                                                })}
                                                onRemove={() => setListFilter(prev => {
                                                  const next = new Map(prev)
                                                  next.delete(state.id)
                                                  return next
                                                })}
                                              />
                                            </StyledDropdownMenuSubContent>
                                          </DropdownMenuSub>
                                        )
                                      }
                                      // Inactive / pinned status → plain div with click-to-toggle
                                      return (
                                        <AltExcludeTooltip key={`flat-status-${state.id}`} show={filterAltHeld && !isPinned}>
                                          <div
                                            role="menuitem"
                                            tabIndex={-1}
                                            onKeyDown={activateOnKey}
                                            data-filter-selected={isHighlighted}
                                            onMouseEnter={() => setFilterDropdownSelectedIdx(index)}
                                            onClick={(e) => {
                                              if (isPinned) return
                                              e.preventDefault()
                                              setListFilter(prev => {
                                                const next = new Map(prev)
                                                if (next.has(state.id)) next.delete(state.id)
                                                else next.set(state.id, e.altKey ? 'exclude' : 'include')
                                                return next
                                              })
                                            }}
                                            className={cn(
                                              // SVG sizing matches StyledDropdownMenuSubTrigger so icons render at the same size
                                              "flex cursor-pointer select-none items-center gap-2 rounded-shape-sm mx-1 px-2 py-1.5 text-body [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0",
                                              isHighlighted && "bg-foreground/5",
                                              isPinned && "opacity-50 pointer-events-none",
                                            )}
                                          >
                                            <FilterMenuRow
                                              icon={state.icon}
                                              label={state.label}
                                              accessory={isPinned ? <Check className="h-3 w-3 text-muted-foreground" /> : null}
                                              iconStyle={applyColor ? { color: state.resolvedColor } : undefined}
                                              noIconContainer
                                            />
                                          </div>
                                        </AltExcludeTooltip>
                                      )
                                    })}
                                  </>
                                )}
                                {/* Separator between sections */}
                                {filterDropdownResults.states.length > 0 && filterDropdownResults.labels.length > 0 && (
                                  <div className="my-1 mx-2 border-t border-border/50" />
                                )}
                                {/* Matched labels — flat list with parent breadcrumbs */}
                                {filterDropdownResults.labels.length > 0 && (
                                  <>
                                    <div className="px-3 pt-1.5 pb-1 text-meta font-medium text-text-secondary uppercase tracking-wider">
                                      Labels
                                    </div>
                                    {filterDropdownResults.labels.map((item, index) => {
                                      // Offset by state count for unified index
                                      const flatIndex = filterDropdownResults.states.length + index
                                      const isPinned = item.id === pinnedFilters.pinnedLabelId
                                      const currentMode = labelFilter.get(item.id)
                                      const isHighlighted = flatIndex === filterDropdownSelectedIdx
                                      const isActive = !!currentMode && !isPinned
                                      const labelDisplay = item.parentPath
                                        ? <><span className="text-muted-foreground">{item.parentPath}</span>{item.label}</>
                                        : item.label
                                      // Active label → DropdownMenuSub with mode options
                                      if (isActive) {
                                        return (
                                          <DropdownMenuSub key={`flat-label-${item.id}`}>
                                            <StyledDropdownMenuSubTrigger
                                              data-filter-selected={isHighlighted}
                                              onMouseEnter={() => setFilterDropdownSelectedIdx(flatIndex)}
                                              className={cn("mx-1", isHighlighted && "bg-foreground/5")}
                                              onClick={(e) => { e.preventDefault(); setLabelFilter(prev => { const next = new Map(prev); next.delete(item.id); return next }) }}
                                            >
                                              <FilterMenuRow
                                                icon={<LabelIcon label={item.config} size="lg" />}
                                                label={labelDisplay}
                                                accessory={<FilterModeBadge mode={currentMode} />}
                                              />
                                            </StyledDropdownMenuSubTrigger>
                                            <StyledDropdownMenuSubContent minWidth="min-w-[140px]">
                                              <FilterModeSubMenuItems
                                                mode={currentMode}
                                                onChangeMode={(newMode) => setLabelFilter(prev => {
                                                  const next = new Map(prev)
                                                  next.set(item.id, newMode)
                                                  return next
                                                })}
                                                onRemove={() => setLabelFilter(prev => {
                                                  const next = new Map(prev)
                                                  next.delete(item.id)
                                                  return next
                                                })}
                                              />
                                            </StyledDropdownMenuSubContent>
                                          </DropdownMenuSub>
                                        )
                                      }
                                      // Inactive / pinned label → plain div with click-to-toggle
                                      return (
                                        <AltExcludeTooltip key={`flat-label-${item.id}`} show={filterAltHeld && !isPinned}>
                                          <div
                                            role="menuitem"
                                            tabIndex={-1}
                                            onKeyDown={activateOnKey}
                                            data-filter-selected={isHighlighted}
                                            onMouseEnter={() => setFilterDropdownSelectedIdx(flatIndex)}
                                            onClick={(e) => {
                                              if (isPinned) return
                                              e.preventDefault()
                                              setLabelFilter(prev => {
                                                const next = new Map(prev)
                                                if (next.has(item.id)) next.delete(item.id)
                                                else next.set(item.id, e.altKey ? 'exclude' : 'include')
                                                return next
                                              })
                                            }}
                                            className={cn(
                                              // SVG sizing matches StyledDropdownMenuSubTrigger so icons render at the same size
                                              "flex cursor-pointer select-none items-center gap-2 rounded-shape-sm mx-1 px-2 py-1.5 text-body [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0",
                                              isHighlighted && "bg-foreground/5",
                                              isPinned && "opacity-50 pointer-events-none",
                                            )}
                                          >
                                            <FilterMenuRow
                                              icon={<LabelIcon label={item.config} size="lg" />}
                                              label={labelDisplay}
                                              accessory={isPinned ? <Check className="h-3 w-3 text-muted-foreground" /> : null}
                                            />
                                          </div>
                                        </AltExcludeTooltip>
                                      )
                                    })}
                                  </>
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </StyledDropdownMenuContent>
                    </DropdownMenu>
                    )
                  )}
                  {/* Add Source button (only for sources mode) - uses filter-aware edit config */}
                  {isSourcesNavigation(navState) && activeWorkspace && (
                    <EditPopover
                      trigger={
                        <HeaderIconButton
                          icon={<Plus className="h-4 w-4" />}
                          tooltip={t("sidebarMenu.addSource")}
                          data-tutorial="add-source-button"
                        />
                      }
                      {...getEditConfig(
                        sourceFilter?.kind === 'type' ? `add-source-${sourceFilter.sourceType}` as EditContextKey : 'add-source',
                        activeWorkspace.rootPath
                      )}
                    />
                  )}
                  {/* Add Skill button (only for skills mode) */}
                  {isSkillsNavigation(navState) && activeWorkspace && (
                    <EditPopover
                      trigger={
                        <HeaderIconButton
                          icon={<Plus className="h-4 w-4" />}
                          tooltip={t("sidebarMenu.addSkill")}
                          data-tutorial="add-skill-button"
                        />
                      }
                      {...getEditConfig('add-skill', activeWorkspace.rootPath)}
                    />
                  )}
                  {/* Add Automation button (only for automations mode) */}
                  {isAutomationsNavigation(navState) && activeWorkspace && (
                    <EditPopover
                      trigger={
                        <HeaderIconButton
                          icon={<Plus className="h-4 w-4" />}
                          tooltip={t("sidebarMenu.addAutomation")}
                        />
                      }
                      {...getEditConfig('automation-config', activeWorkspace.rootPath)}
                    />
                  )}
                  {/* Add Project button (only for projects mode) */}
                  {isProjectsNavigation(navState) && activeWorkspace && (
                    <HeaderIconButton
                      icon={<Plus className="h-4 w-4" />}
                      tooltip={t("sidebarMenu.addProject")}
                      onClick={openAddProject}
                    />
                  )}
                </>
              }
            />
            {resourceTab && <ResourceTabs ariaLabel={listTitle} value={resourceTab} onChange={selectResourceTab} />}
            {isSessionsListVisible && (listFilter.size > 0 || labelFilter.size > 0 || projectFilter.size > 0) && (
              <SessionFilterChips
                statuses={filterStatuses}
                labels={labelConfigs}
                projects={projectMenuOptions}
                statusGroup={{ filters: listFilter, update: setListFilter }}
                labelGroup={{ filters: labelFilter, update: setLabelFilter }}
                projectGroup={{ filters: projectFilter, update: setProjectFilter }}
              />
            )}
            {isSourcesNavigation(navState) && (
              <SourcesListPanel
                sources={sources}
                loading={!resources.sources.loaded}
                loadFailed={resources.sources.failed}
                onRetry={resources.sources.retry}
                emptyInMain={sourceEmptyInMain}
                sourceFilter={sourceFilter}
                workspaceRootPath={activeWorkspace?.rootPath}
                onDeleteSource={handleDeleteSource}
                onSourceClick={handleSourceSelect}
                selectedSourceSlug={isSourcesNavigation(navState) && navState.details ? navState.details.sourceSlug : null}
                localMcpEnabled={localMcpEnabled}
              />
            )}
            {isSkillsNavigation(navState) && activeWorkspaceId && (
              /* Skills List */
              <SkillsListPanel
                skills={skills}
                loading={!resources.skills.loaded}
                workspaceId={activeWorkspaceId}
                workspaceRootPath={activeWorkspace?.rootPath}
                onSkillClick={handleSkillSelect}
                onDeleteSkill={handleDeleteSkill}
                selectedSkillSlug={isSkillsNavigation(navState) && navState.details?.type === 'skill' ? navState.details.skillSlug : null}
              />
            )}
            {isPluginsNavigation(navState) && activeWorkspaceId && (
              /* Plugins List — installed bundles, including ones that failed to load */
              <PluginsListPanel
                workspaceId={activeWorkspaceId}
                plugins={plugins}
                loadErrors={pluginLoadErrors}
                onReload={() => reloadPlugins(activeWorkspaceId)}
                onPluginClick={handlePluginSelect}
                selectedPluginName={isPluginsNavigation(navState) && navState.details?.type === 'plugin' ? navState.details.pluginName : null}
              />
            )}
            {isProjectsNavigation(navState) && activeWorkspaceId && (
              /* Projects List */
              <ProjectsListPanel
                projects={projects}
                status={projectsStatus}
                onRetry={refreshProjects}
                workspaceId={activeWorkspaceId}
                onProjectClick={(slug) => navigate(routes.view.projects(slug))}
                onAddProject={openAddProject}
                emptyInMain={projectEmptyInMain}
                onJumpToSessions={handleJumpToProjectSessions}
                selectedProjectSlug={isProjectsNavigation(navState) && navState.details?.type === 'project' ? navState.details.projectSlug : null}
              />
            )}
            {isAutomationsNavigation(navState) && (
              <AutomationsListPanel
                automations={automations}
                diagnostics={automationDiagnostics}
                emptyInMain={automationEmptyInMain}
                loading={!automationsReady && !automationsFailed}
                loadFailed={automationsFailed}
                onRetry={reloadAutomations}
                automationType={automationType}
                onAutomationClick={handleAutomationSelect}
                onTestAutomation={handleTestAutomation}
                onToggleAutomation={handleToggleAutomation}
                onDuplicateAutomation={handleDuplicateAutomation}
                onDeleteAutomation={handleDeleteAutomation}
                selectedAutomationId={isAutomationsNavigation(navState) && navState.details ? navState.details.automationId : null}
                workspaceRootPath={activeWorkspace?.rootPath}
              />
            )}
            {isSettingsNavigation(navState) && (
              /* Settings Navigator */
              <SettingsNavigator
                selectedSubpage={navState.subpage ?? (isAutoCompact ? null : 'app')}
                onSelectSubpage={(subpage) => handleSettingsClick(subpage)}
              />
            )}
            {isSessionsListVisible && (
              /* Sessions List remains rendered while Workbench owns focus;
                 Workbench focus never replaces Primary navigation. */
              <>
                {/* SessionList: Scrollable list of session cards */}
                {/* Key on sidebarMode forces full remount when switching views, skipping animations */}
                <SessionList
                  key={sessionFilter?.kind}
                  items={filteredSessionMetas}
                  searchItems={workspaceSessionMetas}
                  viewFilters={sessionFilterKey ? viewFiltersMap[sessionFilterKey] : undefined}
                  onDelete={handleDeleteSession}
                  onFlag={onFlagSession}
                  onUnflag={onUnflagSession}
                  onArchive={onArchiveSession}
                  onUnarchive={onUnarchiveSession}
                  onMarkUnread={onMarkSessionUnread}
                  onSessionStatusChange={onSessionStatusChange}
                  onRename={onRenameSession}
                  onFocusChatInput={(targetSessionId) => {
                    focusChatInputForSession(targetSessionId ?? primarySessionId ?? session.selected)
                  }}
                  onOpenSideBySide={(selectedMeta) => {
                    if (!store.get(primarySessionIdAtom)) {
                      navigateToSession(selectedMeta.id)
                      return
                    }
                    const opened = store.set(addForegroundSessionAtom, selectedMeta.id)
                    if (!opened) {
                      toast.info(t('session.maxForegroundConversations'))
                      return
                    }
                    if (store.get(workbenchStateAtom).open) store.set(collapseWorkbenchAtom)
                  }}
                  onOpenInNewWindow={(selectedMeta) => {
                    if (activeWorkspaceId) {
                      window.electronAPI.openSessionInNewWindow(activeWorkspaceId, selectedMeta.id)
                    }
                  }}
                  sessionOptions={sessionOptions}
                  searchActive={searchActive}
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
                  onSearchClose={() => {
                    setSearchActive(false)
                    setSearchQuery('')
                  }}
                  sessionStatuses={sessionStatuses}
                  labels={displayLabelConfigs}
                  onLabelsChange={handleSessionLabelsChange}
                  projects={projectMenuOptions}
                  projectActions={projectSessionActions}
                  emptyProjectFilter={sessionFilter?.kind === 'allSessions' && !listFilter.size && !labelFilter.size ? projectFilter : undefined}
                  projectSessionToReveal={projectSessionToReveal}
                  onProjectSessionRevealed={finishProjectReveal}
                  groupingMode={chatGroupingMode}
                  workspaceId={activeWorkspaceId ?? undefined}
                  focusedSessionId={primarySessionId ?? undefined}
                  hasPendingPrompt={hasPendingPrompt}
                  activeChatMatchInfo={chatMatchInfo}
                />
              </>
            )}
            {/* Mobile/compact-only FAB for starting a new chat — only on the
                session list itself, not when a chat is open (it would overlap
                the chat input). */}
            {isAutoCompact && isSessionsNavigation(navState) && !navState.details && (
              <FabNewChat onClick={() => handleNewChat()} />
            )}
            </div>
          }
          navigatorWidth={navigatorWidth}
          navigatorResizeHandle={showDesktopNavigator && maxNavigatorWidth > minNavigatorWidth && (
            <div
              ref={sessionListHandleRef}
              role="slider"
              aria-orientation="horizontal"
              aria-label={t('sidebar.resizeNavigator')}
              aria-valuemin={minNavigatorWidth}
              aria-valuemax={maxNavigatorWidth}
              aria-valuenow={navigatorWidth}
              tabIndex={0}
              onKeyDown={resizeWithKeyboard}
              onMouseDown={beginResize}
              onMouseMove={(e) => {
                if (sessionListHandleRef.current) {
                  const rect = sessionListHandleRef.current.getBoundingClientRect()
                  setSessionListHandleY(e.clientY - rect.top)
                }
              }}
              onMouseLeave={() => { if (!isResizing) setSessionListHandleY(null) }}
              className="craft-row-focus absolute inset-y-0 cursor-col-resize z-panel flex justify-center"
              style={{
                width: PANEL_SASH_HIT_WIDTH,
                right: -(PANEL_GAP / 2 + PANEL_SASH_HALF_HIT_WIDTH),
              }}
            >
              <div
                className="h-full"
                style={{
                  ...getResizeGradientStyle(sessionListHandleY, sessionListHandleRef.current?.clientHeight ?? null),
                  width: PANEL_SASH_LINE_WIDTH,
                }}
              />
            </div>
          )}
          isSidebarAndNavigatorHidden={effectiveSidebarAndNavigatorHidden}
          isCompact={isAutoCompact}
          isResizing={isResizing}
        />

      </div>

      {/* ============================================================================
       * CONTEXT MENU TRIGGERED EDIT POPOVERS
       * ============================================================================
       * These EditPopovers are opened programmatically from sidebar context menus.
       * They use controlled state (editPopoverOpen) and invisible anchors for positioning.
       * The anchor Y position is captured from the right-clicked item (editPopoverAnchorY ref)
       * so the popover appears near the triggering item rather than at a fixed location.
       * modal={true} prevents auto-close when focus shifts after context menu closes.
       */}
      {activeWorkspace && (
        <>
          {/* Configure Statuses EditPopover - anchored near sidebar */}
          <EditPopover
            open={editPopoverOpen === 'statuses'}
            onOpenChange={(isOpen) => setEditPopoverOpen(isOpen ? 'statuses' : null)}
            modal={true}
            trigger={
              <div
                className="fixed w-0 h-0 pointer-events-none"
                style={{ left: effectiveSidebarWidth + 20, top: editPopoverAnchorY.current }}
                aria-hidden="true"
              />
            }
            side="bottom"
            align="start"
            secondaryAction={{
              label: 'Edit File',
              filePath: `${activeWorkspace.rootPath}/statuses/config.json`,
            }}
            {...getEditConfig('edit-statuses', activeWorkspace.rootPath)}
          />
          {/* Configure Labels EditPopover - anchored near sidebar */}
          <EditPopover
            open={editPopoverOpen === 'labels'}
            onOpenChange={(isOpen) => setEditPopoverOpen(isOpen ? 'labels' : null)}
            modal={true}
            trigger={
              <div
                className="fixed w-0 h-0 pointer-events-none"
                style={{ left: effectiveSidebarWidth + 20, top: editPopoverAnchorY.current }}
                aria-hidden="true"
              />
            }
            side="bottom"
            align="start"
            secondaryAction={{
              label: 'Edit File',
              filePath: `${activeWorkspace.rootPath}/labels/config.json`,
            }}
            {...(() => {
              // Spread base config, override context to include which label was right-clicked
              const config = getEditConfig('edit-labels', activeWorkspace.rootPath)
              const targetLabel = editLabelTargetId.current
                ? findLabelById(labelConfigs, editLabelTargetId.current)
                : undefined
              if (!targetLabel) return config
              return {
                ...config,
                context: {
                  ...config.context,
                  context: (config.context.context || '') +
                    ` The user right-clicked on the label "${targetLabel.name}" (id: "${targetLabel.id}"). ` +
                    'If they refer to "this label" or "this", they mean this specific label.',
                },
              }
            })()}
          />
          {/* Edit Views EditPopover - anchored near sidebar */}
          <EditPopover
            open={editPopoverOpen === 'views'}
            onOpenChange={(isOpen) => setEditPopoverOpen(isOpen ? 'views' : null)}
            modal={true}
            trigger={
              <div
                className="fixed w-0 h-0 pointer-events-none"
                style={{ left: effectiveSidebarWidth + 20, top: editPopoverAnchorY.current }}
                aria-hidden="true"
              />
            }
            side="bottom"
            align="start"
            secondaryAction={{
              label: 'Edit File',
              filePath: `${activeWorkspace.rootPath}/views.json`,
            }}
            {...getEditConfig('edit-views', activeWorkspace.rootPath)}
          />
          {/* Add Source EditPopovers - one for each variant (generic + filter-specific)
           * editPopoverOpen can be: 'add-source', 'add-source-api', 'add-source-mcp', 'add-source-local'
           * Each variant uses its corresponding EditContextKey for filter-aware agent context */}
          {(['add-source', 'add-source-api', 'add-source-mcp', 'add-source-local'] as const).map((variant) => (
            <EditPopover
              key={variant}
              open={editPopoverOpen === variant}
              onOpenChange={(isOpen) => setEditPopoverOpen(isOpen ? variant : null)}
              modal={true}
              trigger={
                <div
                  className="fixed w-0 h-0 pointer-events-none"
                  style={{ left: effectiveSidebarWidth + 20, top: editPopoverAnchorY.current }}
                  aria-hidden="true"
                />
              }
              side="bottom"
              align="start"
              {...getEditConfig(variant, activeWorkspace.rootPath)}
            />
          ))}
          {/* Add Skill EditPopover */}
          <EditPopover
            open={editPopoverOpen === 'add-skill'}
            onOpenChange={(isOpen) => setEditPopoverOpen(isOpen ? 'add-skill' : null)}
            modal={true}
            trigger={
              <div
                className="fixed w-0 h-0 pointer-events-none"
                style={{ left: effectiveSidebarWidth + 20, top: editPopoverAnchorY.current }}
                aria-hidden="true"
              />
            }
            side="bottom"
            align="start"
            {...getEditConfig('add-skill', activeWorkspace.rootPath)}
          />
          {/* Add Automation EditPopover - triggered from "Add Automation" context menu in automations */}
          <EditPopover
            open={editPopoverOpen === 'automation-config'}
            onOpenChange={(isOpen) => setEditPopoverOpen(isOpen ? 'automation-config' : null)}
            modal={true}
            trigger={
              <div
                className="fixed w-0 h-0 pointer-events-none"
                style={{ left: effectiveSidebarWidth + 20, top: editPopoverAnchorY.current }}
                aria-hidden="true"
              />
            }
            side="bottom"
            align="start"
            {...getEditConfig('automation-config', activeWorkspace.rootPath)}
          />
          {/* Add Label EditPopover - triggered from "Add New Label" context menu on labels */}
          <EditPopover
            open={editPopoverOpen === 'add-label'}
            onOpenChange={(isOpen) => setEditPopoverOpen(isOpen ? 'add-label' : null)}
            modal={true}
            trigger={
              <div
                className="fixed w-0 h-0 pointer-events-none"
                style={{ left: effectiveSidebarWidth + 20, top: editPopoverAnchorY.current }}
                aria-hidden="true"
              />
            }
            side="bottom"
            align="start"
            secondaryAction={{
              label: 'Edit File',
              filePath: `${activeWorkspace.rootPath}/labels/config.json`,
            }}
            {...(() => {
              // Spread base config, override context to include which label was right-clicked
              const config = getEditConfig('add-label', activeWorkspace.rootPath)
              const targetLabel = editLabelTargetId.current
                ? findLabelById(labelConfigs, editLabelTargetId.current)
                : undefined
              if (!targetLabel) return config
              return {
                ...config,
                context: {
                  ...config.context,
                  context: (config.context.context || '') +
                    ` The user right-clicked on the label "${targetLabel.name}" (id: "${targetLabel.id}"). ` +
                    'The new label should be added as a sibling after this label, or as a child if the user specifies.',
                },
              }
            })()}
          />
        </>
      )}

      {/* Delete automation confirmation dialog */}
      <Dialog open={!!automationPendingDelete} onOpenChange={(open) => { if (!open) setAutomationPendingDelete(null) }}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t("dialog.deleteAutomation.title")}</DialogTitle>
            <DialogDescription>
              <Trans
                i18nKey="dialog.deleteAutomation.description"
                values={{ name: pendingDeleteAutomation?.name }}
                components={{ strong: <strong /> }}
              />
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAutomationPendingDelete(null)}>{t("common.cancel")}</Button>
            <Button variant="destructive" onClick={confirmDeleteAutomation}>{t("common.delete")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Send to Workspace dialog (driven by sendToWorkspaceAtom) */}
      <SendToWorkspaceDialog
        open={sendToWorkspaceIds.length > 0}
        onOpenChange={(open) => { if (!open) setSendToWorkspaceIds([]) }}
        sessionIds={sendToWorkspaceIds}
        workspaces={workspaces}
        activeWorkspaceId={activeWorkspaceId}
        onTransferComplete={handleTransferComplete}
      />

      {/* Create Project dialog — prompts for a name so slugs stay meaningful */}
      <CreateProjectDialog
        open={createProjectDialogOpen}
        onCancel={() => setCreateProjectDialogOpen(false)}
        onSubmit={handleCreateProjectSubmit}
      />

      {/* Messaging dialogs survive context-menu / dropdown close. */}
      <MessagingDialogHost />
      <ResidentAssistantSurface />
    </AppShellProvider>
  )
}










