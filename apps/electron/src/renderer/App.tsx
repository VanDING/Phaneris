import { resolveFileFormat } from '@phaneris/shared/artifacts/browser'
import { flushSync } from 'react-dom'
import { FileText } from 'lucide-react'
import { FilePreviewContent } from '@/components/content-panels/FilePreviewContent'
import { MarkdownPopoutOverlay } from '@/components/content-panels/MarkdownPopoutOverlay'
import { PreviewOverlay } from '@phaneris/ui'
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/context/ThemeContext'
import { useSetAtom, useStore, useAtomValue, useAtom } from 'jotai'
import type { Session, Workspace, SessionEvent, Message, FileAttachment, StoredAttachment, PermissionRequest, CredentialRequest, CredentialResponse, AskUserRequest, AskUserResponse, SetupNeeds, SessionStatus, NewChatActionParams, ContentBadge, LlmConnectionWithStatus, PermissionModeState } from '../shared/types'
import { generateMessageId, MAX_MESSAGE_PAYLOAD_BYTES, MAX_MESSAGE_PAYLOAD_MARGIN_BYTES } from '../shared/types'
import type { SessionDraft, DraftAttachmentRef } from '@phaneris/shared/config/persisted-types';
import type { SessionOptions, SessionOptionUpdates } from './hooks/useSessionOptions'
import { defaultSessionOptions, mergeSessionOptions } from './hooks/useSessionOptions'
import { useEventProcessor } from './event-processor'
import type { AgentEvent, Effect } from './event-processor'
import { AppShell } from '@/components/app-shell/AppShell'
import type { AppShellContextType } from '@/context/AppShellContext'
import { OnboardingWizard, ReauthScreen } from '@/components/onboarding'
import { WorkspacePicker } from '@/components/workspace'
import { ResetConfirmationDialog } from '@/components/ResetConfirmationDialog'
import { RtkUpdatePrompt } from '@/components/RtkUpdateDialog'
import { TooltipProvider } from '@phaneris/ui'
import { FocusProvider } from '@/context/FocusContext'
import { ModalProvider } from '@/context/ModalContext'
import { ConfirmDialogHost, confirmDialog } from '@/components/ConfirmDialogHost'
import { DismissibleLayerProvider } from '@/context/DismissibleLayerContext'
import { useWindowCloseHandler } from '@/hooks/useWindowCloseHandler'
import { useOnboarding } from '@/hooks/useOnboarding'
import { useNotifications } from '@/hooks/useNotifications'
import { useSession } from '@/hooks/useSession'
import { useDraftPersistence } from '@/hooks/use-draft-persistence'
import { flushInputDrafts } from '@/lib/input-draft-flush'
import { useUpdateChecker } from '@/hooks/useUpdateChecker'
import { NavigationProvider } from '@/context/NavigationContext'
import { isDefaultAssistantRoute } from '@/context/navigation-history'
import { navigate, routes } from './lib/navigate'
import { useRestorePendingInputRequests } from './hooks/useRestorePendingInputRequests'
import { attachmentFromContentRef, toDraftRef } from './lib/drafts'
import { stripMarkdown } from './utils/text'
import { coerceInputText } from './lib/input-text'
import { getSessionsToRefreshAfterStaleReconnect } from './lib/reconnect-recovery'
import { formatSessionLoadFailure, shouldTreatSessionLoadFailureAsTransportFallback } from './lib/session-load'
import { extractWorkspaceSlugFromPath } from '@phaneris/shared/utils/workspace-slug'
import { DEFAULT_THINKING_LEVEL } from '@phaneris/shared/agent/thinking-levels'
import { initRendererPerf, rendererPerf } from './lib/perf'
import {
  initializeSessionsAtom,
  pruneSessionCacheAtom,
  addSessionAtom,
  removeSessionAtom,
  updateSessionAtom,
  replaceLoadedSessionAtom,
  refreshSessionsMetadataAtom,
  sessionAtomFamily,
  sessionMetaMapAtom,
  sessionIdsAtom,
  loadedSessionsAtom,
  forceSessionMessagesReloadAtom,
  backgroundTasksAtomFamily,
  extractSessionMeta,
  windowWorkspaceIdAtom,
  type SessionMeta,
  type BackgroundTask,
} from '@/atoms/sessions'
import { sourcesAtom } from '@/atoms/sources'
import { DocsOverlay } from '@/components/docs/DocsOverlay'
import { useTitlebarControlsInset } from '@/hooks/useTitlebarControlsInset'
import { activeSessionIdAtom } from '@/atoms/active-session'
import { skillsAtom } from '@/atoms/skills'
import {
  showBackgroundFinishedChipAtom,
  pushBackgroundFinishedAtom,
} from '@/atoms/background-finished'
import { visibleSessionIdsAtom } from '@/atoms/workbench'
import { getSessionTitle } from '@/utils/session'
import { extractBadges } from '@/lib/mentions'
import { getDefaultStore } from 'jotai'
import {
  ShikiThemeProvider,
  PlatformProvider,
} from '@phaneris/ui'
import { useLinkInterceptor, type FilePreviewState } from '@/hooks/useLinkInterceptor'
import { useTransportConnectionState } from '@/hooks/useTransportConnectionState'
import { useStaleSessionRecovery } from '@/hooks/useStaleSessionRecovery'
import { TransportConnectionBanner, shouldShowTransportConnectionBanner } from '@/components/app-shell/TransportConnectionBanner'
import {
  markBackgroundTaskSignal,
  markLiveBackgroundTasksOrphaned,
} from '@/components/app-shell/background-task-chip-state'
import { getFileManagerName } from '@/lib/platform'
import { rendererLog } from '@/lib/logger'
import { ActionRegistryProvider } from '@/actions'
import { toast } from '@phaneris/ui/ui/toast'

type AppState = 'loading' | 'onboarding' | 'reauth' | 'workspace-picker' | 'ready'

/** Type for the Jotai store returned by useStore() */
type JotaiStore = ReturnType<typeof getDefaultStore>

type SessionListRefreshOptions = {
  removeMissing?: boolean
  reason?: string
  selectedSessionId?: string | null
}

const SESSION_REFRESH_LOG_ID_LIMIT = 25

/**
 * UTF-8 byte size of the serialized RPC args (the wire payload minus the
 * fixed envelope overhead). Used to pre-flight attachment sends: oversized
 * envelopes make the server close the connection (1009), which otherwise
 * surfaces as a misleading "Not connected" on the follow-up sendMessage.
 */
function wireBytesOf(values: unknown[]): number {
  let total = 0
  for (const value of values) {
    const json = JSON.stringify(value)
    if (json) total += new TextEncoder().encode(json).length
  }
  return total
}

function summarizeIds(ids: Iterable<string>, limit = SESSION_REFRESH_LOG_ID_LIMIT) {
  const all = Array.from(ids)
  return {
    count: all.length,
    ids: all.slice(0, limit),
    truncated: all.length > limit,
  }
}

function workspaceDistribution(sessions: Iterable<{ workspaceId?: string }>): Record<string, number> {
  const distribution: Record<string, number> = {}
  for (const session of sessions) {
    const key = session.workspaceId || '(missing)'
    distribution[key] = (distribution[key] ?? 0) + 1
  }
  return distribution
}

/**
 * Helper to handle background task events from the agent.
 * Updates the backgroundTasksAtomFamily based on event type.
 * Extracted to avoid code duplication between streaming and non-streaming paths.
 */
function handleBackgroundTaskEvent(
  store: JotaiStore,
  sessionId: string,
  event: { type: string },
  agentEvent: unknown
): void {
  // Type guard for accessing properties
  const evt = agentEvent as Record<string, unknown>
  const backgroundTasksAtom = backgroundTasksAtomFamily(sessionId)

  if (event.type === 'task_backgrounded' && 'taskId' in evt && 'toolUseId' in evt) {
    const currentTasks = store.get(backgroundTasksAtom)
    const exists = currentTasks.some(t => t.toolUseId === evt.toolUseId)
    if (!exists) {
      const isWorkflow = evt.kind === 'workflow'
      const startTime = Date.now()
      store.set(backgroundTasksAtom, [
        ...currentTasks,
        {
          id: evt.taskId as string,
          type: isWorkflow ? ('workflow' as const) : ('agent' as const),
          toolUseId: evt.toolUseId as string,
          startTime,
          elapsedSeconds: 0,
          lastSignalAt: startTime,
          intent: evt.intent as string | undefined,
          status: 'running' as const,
          ...(isWorkflow ? { workflowId: evt.workflowId as string | undefined, agentsCompleted: 0 } : {}),
        },
      ])
    }
  } else if (event.type === 'workflow_agent_completed' && 'workflowId' in evt) {
    // One sub-agent of a running Workflow finished — bump the owning chip's count
    // and treat it as evidence that a stale workflow is still alive.
    const currentTasks = store.get(backgroundTasksAtom)
    const now = Date.now()
    store.set(backgroundTasksAtom, currentTasks.map(t =>
      t.type === 'workflow' && t.workflowId === evt.workflowId
        ? { ...markBackgroundTaskSignal(t, now), agentsCompleted: (t.agentsCompleted ?? 0) + 1 }
        : t
    ))
  } else if (event.type === 'shell_backgrounded' && 'shellId' in evt && 'toolUseId' in evt) {
    const currentTasks = store.get(backgroundTasksAtom)
    const exists = currentTasks.some(t => t.toolUseId === evt.toolUseId)
    if (!exists) {
      const startTime = Date.now()
      store.set(backgroundTasksAtom, [
        ...currentTasks,
        {
          id: evt.shellId as string,
          type: 'shell' as const,
          toolUseId: evt.toolUseId as string,
          startTime,
          elapsedSeconds: 0,
          lastSignalAt: startTime,
          intent: evt.intent as string | undefined,
          status: 'running' as const,
        },
      ])
    }
  } else if (event.type === 'task_progress' && 'toolUseId' in evt && 'elapsedSeconds' in evt) {
    const currentTasks = store.get(backgroundTasksAtom)
    const now = Date.now()
    store.set(backgroundTasksAtom, currentTasks.map(t =>
      t.toolUseId === evt.toolUseId
        ? { ...markBackgroundTaskSignal(t, now), elapsedSeconds: evt.elapsedSeconds as number }
        : t
    ))
  } else if (event.type === 'task_completed' && 'taskId' in evt) {
    // Transition the chip to a terminal status (keep it visible with a terminal
    // icon + click-through to output). The ActiveTasksBar auto-expiry ticker
    // prunes it after a short linger — we no longer remove it instantly, so the
    // user sees that the task finished rather than the chip just vanishing.
    const status = (evt.status as BackgroundTask['status']) ?? 'completed'
    const currentTasks = store.get(backgroundTasksAtom)
    store.set(backgroundTasksAtom, currentTasks.map(t =>
      t.id === evt.taskId
        ? {
            ...t,
            status,
            completedAt: Date.now(),
            outputFile: (evt.outputFile as string | undefined) ?? t.outputFile,
            summary: (evt.summary as string | undefined) ?? t.summary,
          }
        : t
    ))
  } else if (event.type === 'shell_killed' && 'shellId' in evt) {
    // Mark shell stopped (lingers briefly, then auto-expires) instead of vanishing.
    const currentTasks = store.get(backgroundTasksAtom)
    store.set(backgroundTasksAtom, currentTasks.map(t =>
      t.id === evt.shellId
        ? { ...t, status: 'stopped' as const, completedAt: Date.now() }
        : t
    ))
  } else if (event.type === 'tool_result' && 'toolUseId' in evt) {
    // Remove task when it completes - but NOT if this is the initial backgrounding result
    // Background tasks return immediately with agentId/shell_id/backgroundTaskId,
    // we should only remove when the task actually completes
    const result = typeof evt.result === 'string' ? evt.result : JSON.stringify(evt.result)
    const isBackgroundingResult = result && (
      /agentId:\s*[a-zA-Z0-9_-]+/.test(result) ||
      /shell_id:\s*[a-zA-Z0-9_-]+/.test(result) ||
      /"backgroundTaskId":\s*"[a-zA-Z0-9_-]+"/.test(result)
    )
    if (!isBackgroundingResult) {
      const currentTasks = store.get(backgroundTasksAtom)
      store.set(backgroundTasksAtom, currentTasks.filter(t => t.toolUseId !== evt.toolUseId))
    }
  } else if (event.type === 'complete' || event.type === 'interrupted' || event.type === 'error') {
    // Orphan backstop: without keep-alive, turn teardown is authoritative evidence
    // that both running and uncertain/stale background tasks died with the SDK
    // subprocess. With keep-alive they may genuinely survive, so preserve them for
    // a later progress or task_completed signal.
    if (evt.backgroundTasksAlive === true) {
      return
    }
    const currentTasks = store.get(backgroundTasksAtom)
    const nextTasks = markLiveBackgroundTasksOrphaned(currentTasks, Date.now())
    if (nextTasks !== currentTasks) {
      store.set(backgroundTasksAtom, nextTasks)
    }
  }
}

function SessionLoadErrorScreen({
  message,
  onRetry,
}: {
  message: string
  onRetry: () => void
}) {
  const { t } = useTranslation()

  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="max-w-lg rounded-xl border border-border/50 bg-background shadow-minimal p-6 text-center">
        <h2 className="text-title font-semibold text-foreground">{t("errors.failedToLoadSessions")}</h2>
        <p className="mt-2 text-body text-text-secondary">
          {t("errors.failedToLoadSessionsDesc")}
        </p>
        <p className="mt-3 rounded-lg bg-foreground/5 px-3 py-2 text-left text-meta text-text-secondary break-words">
          {message}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex h-8 items-center justify-center rounded-shape-lg bg-foreground text-background px-3 text-body font-medium hover:opacity-90 transition-opacity"
        >
          {t("errors.retryLoadingSessions")}
        </button>
      </div>
    </div>
  )
}

export default function App({ onReady }: { onReady?: () => void }) {
  const { t } = useTranslation()
  const startupTranslateRef = useRef(t)
  useEffect(() => { startupTranslateRef.current = t }, [t])

  // Publishes --titlebar-controls-inset so surfaces that put controls in the
  // window's top-right corner can clear the Windows caption buttons.
  useTitlebarControlsInset()

  // Initialize renderer perf tracking early (debug mode = running from source)
  // Uses useEffect with empty deps to run once on mount before any session switches
  useEffect(() => {
    window.electronAPI.isDebugMode().then((isDebug) => {
      initRendererPerf(isDebug)
    })
  }, [])

  // App state: loading -> check auth -> onboarding or ready
  const [appState, setAppState] = useState<AppState>('loading')
  const [workspaceDraftRestore, setWorkspaceDraftRestore] = useState<'idle' | 'loading' | 'failed'>('idle')
  const [setupNeeds, setSetupNeeds] = useState<SetupNeeds | null>(null)

  // Per-session Jotai atom setters for isolated updates
  // NOTE: No sessionsAtom - we don't store a Session[] array anywhere to prevent memory leaks
  // Instead we use:
  // - sessionMetaMapAtom for lightweight listing
  // - sessionAtomFamily(id) for individual session data
  const initializeSessions = useSetAtom(initializeSessionsAtom)
  const addSession = useSetAtom(addSessionAtom)
  const removeSession = useSetAtom(removeSessionAtom)
  const updateSessionDirect = useSetAtom(updateSessionAtom)
  const replaceLoadedSession = useSetAtom(replaceLoadedSessionAtom)
  const store = useStore()
  useEffect(() => {
    const timer = setInterval(() => store.set(pruneSessionCacheAtom), 60_000)
    return () => clearInterval(timer)
  }, [store])

  // Helper to update a session by ID with partial fields
  // Uses per-session atom directly instead of updating an array
  const updateSessionById = useCallback((
    sessionId: string,
    updates: Partial<Session> | ((session: Session) => Partial<Session>)
  ) => {
    updateSessionDirect(sessionId, (prev) => {
      if (!prev) return prev
      const partialUpdates = typeof updates === 'function' ? updates(prev) : updates
      return { ...prev, ...partialUpdates }
    })
  }, [updateSessionDirect])

  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  // Window's workspace ID — shared atom so Root/ThemeProvider stays in sync on switch
  const [windowWorkspaceId, setWindowWorkspaceId] = useAtom(windowWorkspaceIdAtom)

  // Derive workspace slug for SDK skill qualification
  const windowWorkspaceSlug = useMemo(() => {
    if (!windowWorkspaceId) return null
    const workspace = workspaces.find(w => w.id === windowWorkspaceId)
    return workspace?.slug ?? windowWorkspaceId
  }, [windowWorkspaceId, workspaces])

  // Get initial sessionId and focused mode from URL params (for "Open in New Window" feature)
  const { initialSessionId, isFocusedMode } = useMemo(() => {
    const params = new URLSearchParams(window.location.search)
    return {
      initialSessionId: params.get('sessionId'),
      isFocusedMode: params.get('focused') === 'true',
    }
  }, [])

  // Derive remote workspace ID for session matching in NavigationContext
  const windowRemoteWorkspaceId = useMemo(() => {
    if (!windowWorkspaceId) return null
    const workspace = workspaces.find(w => w.id === windowWorkspaceId)
    return workspace?.remoteServer?.remoteWorkspaceId ?? null
  }, [windowWorkspaceId, workspaces])

  // LLM connections with authentication status (for provider selection)
  const [llmConnections, setLlmConnections] = useState<LlmConnectionWithStatus[]>([])
  const [llmConnectionsLoaded, setLlmConnectionsLoaded] = useState(false)
  // Workspace default LLM connection (for new sessions)
  const [workspaceDefaultLlmConnection, setWorkspaceDefaultLlmConnection] = useState<string | undefined>()
  // Global default LLM connection slug (from app config)
  const [defaultLlmConnectionSlug, setDefaultLlmConnectionSlug] = useState<string | undefined>()

  // Derive connection default model override from the default LLM connection
  const defaultConnection = useMemo(() => {
    return llmConnections.find(c => c.slug === defaultLlmConnectionSlug) ?? null
  }, [llmConnections, defaultLlmConnectionSlug])

  const [menuNewChatTrigger, setMenuNewChatTrigger] = useState(0)
  // Permission requests per session (queue to handle multiple concurrent requests)
  const [pendingPermissions, setPendingPermissions] = useState<Map<string, PermissionRequest[]>>(new Map())
  const notifiedPermissionRequests = useRef(new Set<string>())
  // Credential requests per session (queue to handle multiple concurrent requests)
  const [pendingCredentials, setPendingCredentials] = useState<Map<string, CredentialRequest[]>>(new Map())
  // ask_user questions per session (queue; the agent's tool call stays open until answered)
  const [pendingQuestions, setPendingQuestions] = useState<Map<string, AskUserRequest[]>>(new Map())
  const requestRevisions = useRef(new Map<string, number>())
  const resolvePendingInput = useCallback((sessionId: string, requestId: string) => {
    const remove = <T extends { requestId: string },>(current: Map<string, T[]>) => {
      const items = current.get(sessionId)
      if (!items?.some(item => item.requestId === requestId)) return current
      const remaining = items.filter(item => item.requestId !== requestId)
      const next = new Map(current)
      if (remaining.length) next.set(sessionId, remaining)
      else next.delete(sessionId)
      return next
    }
    setPendingPermissions(remove)
    setPendingCredentials(remove)
    setPendingQuestions(remove)
  }, [])
  // Draft composer state per session (text + attachment refs), preserved across mode
  // switches, conversation changes, and app restarts. Using a ref avoids re-renders
  // during typing; attachments are stored as lightweight refs (path + name) and
  // hydrated via readFileAttachment() on session switch.
  const sessionDraftsRef = useRef<Map<string, SessionDraft>>(new Map())
  const readDraftSnapshot = useCallback((id: string): SessionDraft =>
    sessionDraftsRef.current.get(id) ?? { text: '' }, [])
  const { schedule: schedulePersistDraft, flush: flushDrafts } = useDraftPersistence(readDraftSnapshot)
  const restoreWorkspaceDrafts = useCallback(async () => {
    setWorkspaceDraftRestore('loading')
    try {
      const drafts = await window.electronAPI.getAllDrafts()
      sessionDraftsRef.current = new Map(Object.entries(drafts))
      setWorkspaceDraftRestore('idle')
    } catch {
      // Binding is already acknowledged. Keep composers unmounted until a read retry succeeds.
      setWorkspaceDraftRestore('failed')
    }
  }, [])

  const handleInputChange = useCallback((sessionId: string, value: string) => {
    const text = coerceInputText(value)
    const existing = sessionDraftsRef.current.get(sessionId)
    const existingAttachments = Array.isArray(existing?.attachments) ? existing.attachments : []
    const nextDraft: SessionDraft = {
      text,
      ...(existingAttachments.length > 0
        ? { attachments: existingAttachments }
        : {}),
    }
    const isEmpty = !nextDraft.text && (!nextDraft.attachments || nextDraft.attachments.length === 0)
    if (isEmpty) {
      sessionDraftsRef.current.delete(sessionId)
    } else {
      sessionDraftsRef.current.set(sessionId, nextDraft)
    }
    schedulePersistDraft(sessionId)
  }, [schedulePersistDraft])

  // Unified session options for all session-scoped settings
  const [sessionOptions, setSessionOptions] = useState<Map<string, SessionOptions>>(new Map())

  // Reset confirmation dialog
  const [showResetDialog, setShowResetDialog] = useState(false)

  // Auto-update state
  const updateChecker = useUpdateChecker()

  // Splash screen state - tracks when app is fully ready (all data loaded)
  const [sessionsLoaded, setSessionsLoaded] = useState(false)
  const [initialViewReady, setInitialViewReady] = useState(() => !!initialSessionId || !isDefaultAssistantRoute(new URLSearchParams(location.search)))
  const markInitialViewReady = useCallback(() => setInitialViewReady(true), [])
  const [sessionLoadError, setSessionLoadError] = useState<string | null>(null)

  // Notifications enabled state (from app settings)
  const [notificationsEnabled, setNotificationsEnabled] = useState(true)

  // Sources and skills for badge extraction
  const sources = useAtomValue(sourcesAtom)
  const skills = useAtomValue(skillsAtom)
  const { shikiTheme, isDark, snapshot: themeSnapshot, startupReady: themeStartupReady, font: themeFont } = useTheme()
  const [themeFontsReady, setThemeFontsReady] = useState(false)
  useEffect(() => {
    setThemeFontsReady(false)
    if (!themeStartupReady) return
    let cancelled = false
    void (async () => {
      // Let the committed font family request its faces before waiting for them.
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      await document.fonts.ready
      if (!cancelled) setThemeFontsReady(true)
    })()
    return () => { cancelled = true }
  }, [themeStartupReady, themeSnapshot.revision, themeFont])

  // Reveal only after final theme geometry and its fonts have settled. The
  // startup cache can differ from config.json or the workspace's theme.
  const workspaceReady = sessionsLoaded && (initialViewReady || !windowWorkspaceId || !!sessionLoadError)
  const isFullyReady = themeStartupReady && themeFontsReady && workspaceDraftRestore !== 'loading'
    && (workspaceDraftRestore === 'failed' || (appState !== 'loading' && (appState !== 'ready' || workspaceReady)))

  // Readiness belongs to the UI, not the first paint or a simulated startup timer.
  useEffect(() => {
    if (isFullyReady) onReady?.()
  }, [isFullyReady, onReady])

  // Ref for sessionOptions to access current value in event handlers without re-registering
  const sessionOptionsRef = useRef(sessionOptions)
  // Keep ref in sync with state
  useEffect(() => {
    sessionOptionsRef.current = sessionOptions
  }, [sessionOptions])

  const applyPermissionModeState = useCallback((sessionId: string, state: PermissionModeState, source: 'event' | 'reconcile') => {
    setSessionOptions(prev => {
      const next = new Map(prev)
      const current = next.get(sessionId) ?? defaultSessionOptions
      const currentVersion = current.permissionModeVersion ?? -1

      if (state.modeVersion < currentVersion) {
        window.electronAPI.debugLog(
          '[ModeSync] Ignoring stale permission mode update',
          { sessionId, source, incoming: state.modeVersion, current: currentVersion }
        )
        return prev
      }

      if (state.modeVersion === currentVersion && current.permissionMode === state.permissionMode &&
        current.previousPermissionMode === state.previousPermissionMode) return prev

      if (
        state.modeVersion === currentVersion &&
        current.permissionMode !== state.permissionMode
      ) {
        window.electronAPI.debugLog(
          '[ModeSync] Equal modeVersion with differing mode detected, applying and requesting reconciliation',
          {
            sessionId,
            source,
            modeVersion: state.modeVersion,
            currentMode: current.permissionMode,
            incomingMode: state.permissionMode,
          }
        )
      }

      next.set(sessionId, {
        ...current,
        permissionMode: state.permissionMode,
        permissionModeVersion: state.modeVersion,
        previousPermissionMode: state.previousPermissionMode,
      })
      return next
    })
  }, [])

  const loadPermissionModeState = useCallback(async (sessionId: string) => {
    try {
      return await window.electronAPI.getSessionPermissionModeState(sessionId)
    } catch (error) {
      window.electronAPI.debugLog('[ModeSync] Failed to reconcile permission mode', {
        sessionId,
        error: error instanceof Error ? error.message : String(error),
      })
      return null
    }
  }, [])

  const reconcilePermissionModeState = useCallback(async (sessionId: string) => {
    const state = await loadPermissionModeState(sessionId)
    if (state) applyPermissionModeState(sessionId, state, 'reconcile')
  }, [applyPermissionModeState, loadPermissionModeState])

  // Event processor hook - handles all agent events through pure functions
  const { processAgentEvent, clearStreamingState } = useEventProcessor()

  const syncSessionOptionsFromSession = useCallback((session: Session) => {
    setSessionOptions(prev => {
      const next = new Map(prev)
      const current = next.get(session.id)
      const merged = {
        ...defaultSessionOptions,
        ...current,
        permissionMode: session.permissionMode ?? defaultSessionOptions.permissionMode,
        thinkingLevel: session.thinkingLevel ?? DEFAULT_THINKING_LEVEL,
      }

      const hasNonDefaultMode = merged.permissionMode !== defaultSessionOptions.permissionMode
      const hasNonDefaultThinking = merged.thinkingLevel !== DEFAULT_THINKING_LEVEL

      if (!hasNonDefaultMode && !hasNonDefaultThinking && merged.permissionModeVersion == null) {
        next.delete(session.id)
      } else {
        next.set(session.id, merged)
      }

      return next
    })
  }, [])

  const refreshSessionFromServer = useCallback(async (sessionId: string): Promise<'refreshed' | 'preserved_stale_messages' | 'failed'> => {
    try {
      const fresh = await window.electronAPI.getSessionMessages(sessionId)
      if (!fresh) return 'failed'

      const prevSession = store.get(sessionAtomFamily(sessionId))
      const preservedStaleMessages = !!prevSession && prevSession.messages.length > 0 && (!fresh.messages || fresh.messages.length === 0)
      const nextSession = preservedStaleMessages
        ? { ...fresh, messages: prevSession.messages }
        : fresh

      clearStreamingState(sessionId)
      replaceLoadedSession(nextSession)
      syncSessionOptionsFromSession(nextSession)
      void reconcilePermissionModeState(sessionId)
      return preservedStaleMessages ? 'preserved_stale_messages' : 'refreshed'
    } catch (err) {
      console.error(`[App] Failed to refresh session ${sessionId}:`, err)
      return 'failed'
    }
  }, [clearStreamingState, replaceLoadedSession, syncSessionOptionsFromSession, reconcilePermissionModeState, store])

  const loadSessionsFromServer = useCallback(async () => {
    setSessionLoadError(null)

    try {
      const loadedSessions = await window.electronAPI.getSessions()

      // Initialize per-session atoms and metadata map
      // NOTE: No sessionsAtom used - sessions are only in per-session atoms
      initializeSessions(loadedSessions)

      // Initialize unified sessionOptions from session data
      const optionsMap = new Map<string, SessionOptions>()
      for (const s of loadedSessions) {
        const hasNonDefaultMode = s.permissionMode && s.permissionMode !== 'ask'
        const hasNonDefaultThinking = s.thinkingLevel && s.thinkingLevel !== DEFAULT_THINKING_LEVEL
        if (hasNonDefaultMode || hasNonDefaultThinking) {
          optionsMap.set(s.id, {
            permissionMode: s.permissionMode ?? 'ask',
            thinkingLevel: s.thinkingLevel ?? DEFAULT_THINKING_LEVEL,
          })
        }
      }
      setSessionOptions(optionsMap)

      setSessionsLoaded(true)

      if (initialSessionId && windowWorkspaceId) {
        const session = loadedSessions.find(s => s.id === initialSessionId)
        if (session) {
          navigate(routes.view.allSessions(session.id))
        }
      }
    } catch (err) {
      console.error('[App] Failed to load sessions:', err)
      const transportState = await window.electronAPI.getTransportConnectionState().catch(() => null)

      if (shouldTreatSessionLoadFailureAsTransportFallback(transportState)) {
        console.error('[App] Treating session load failure as transport fallback:', transportState)
        markInitialViewReady()
        setSessionsLoaded(true)
        setSessionLoadError(null)
        return
      }

      setSessionLoadError(formatSessionLoadFailure(err))
      setSessionsLoaded(true)
    }
  }, [initializeSessions, initialSessionId, windowWorkspaceId, markInitialViewReady])

  const refreshSessionListMetadataFromServer = useCallback(async (options: SessionListRefreshOptions = {}): Promise<Map<string, SessionMeta> | null> => {
    const {
      removeMissing = true,
      reason = 'manual-or-authoritative',
      selectedSessionId = null,
    } = options
    const beforeMetaMap = store.get(sessionMetaMapAtom)
    const beforeIds = new Set(beforeMetaMap.keys())
    const transportState = await window.electronAPI.getTransportConnectionState().catch(() => null)

    try {
      const sessions = await window.electronAPI.getSessions()
      const returnedIds = new Set(sessions.map(s => s.id))
      const missingIds = Array.from(beforeIds).filter(id => !returnedIds.has(id))
      const addedIds = sessions.map(s => s.id).filter(id => !beforeIds.has(id))
      const logPayload = {
        reason,
        removeMissing,
        windowWorkspaceId,
        windowRemoteWorkspaceId,
        selectedSessionId,
        beforeCount: beforeIds.size,
        returnedCount: sessions.length,
        beforeIds: summarizeIds(beforeIds),
        returnedIds: summarizeIds(returnedIds),
        missingIds: summarizeIds(missingIds),
        addedIds: summarizeIds(addedIds),
        beforeWorkspaceIds: workspaceDistribution(beforeMetaMap.values()),
        returnedWorkspaceIds: workspaceDistribution(sessions),
        transportState,
      }

      rendererLog.info('[App] Session list metadata refresh result', logPayload)
      if (!removeMissing && missingIds.length > 0) {
        rendererLog.warn('[App] Non-destructive refresh preserved sessions omitted by getSessions(); this indicates a partial backend response or workspace-context mismatch', logPayload)
      }

      const loadedSessionIds = store.get(loadedSessionsAtom)

      // Single transactional atom write — all cross-atom mutations happen
      // inside one Jotai write function so React subscribers see one
      // consistent update instead of intermediate states.
      const nextMetaMap = store.set(refreshSessionsMetadataAtom, { sessions, loadedSessionIds, removeMissing })

      // Sync app-level state (React hooks / non-atom concerns) after the atom transaction
      for (const session of sessions) {
        syncSessionOptionsFromSession(session)
      }

      return nextMetaMap
    } catch (err) {
      rendererLog.error('[App] Failed to refresh session list metadata after reconnect:', {
        reason,
        removeMissing,
        windowWorkspaceId,
        windowRemoteWorkspaceId,
        selectedSessionId,
        beforeCount: beforeIds.size,
        beforeIds: summarizeIds(beforeIds),
        beforeWorkspaceIds: workspaceDistribution(beforeMetaMap.values()),
        transportState,
        error: err,
      })
      return null
    }
  }, [store, syncSessionOptionsFromSession, windowWorkspaceId, windowRemoteWorkspaceId])

  // Stale session watchdog — catches stuck sessions that the reconnect protocol misses
  const { trackSessionActivity } = useStaleSessionRecovery({
    store,
    refreshSessionFromServer,
  })

  const resolveDefaultConnectionSlug = useCallback((connections: LlmConnectionWithStatus[]) => {
    return connections.find(c => c.isDefault)?.slug ?? connections[0]?.slug
  }, [])

  // Refresh LLM connections from config (called on workspace change and after connection updates)
  const connectionRefreshSequence = useRef(0)
  const connectionRefreshWorkspace = useRef(windowWorkspaceId)
  connectionRefreshWorkspace.current = windowWorkspaceId
  const refreshLlmConnections = useCallback(async () => {
    const request = ++connectionRefreshSequence.current
    const [connections, settings] = await Promise.all([
      window.electronAPI.listLlmConnectionsWithStatus(),
      windowWorkspaceId ? window.electronAPI.getWorkspaceSettings(windowWorkspaceId) : Promise.resolve(null),
    ]).catch(error => {
      if (request === connectionRefreshSequence.current && windowWorkspaceId === connectionRefreshWorkspace.current) setLlmConnectionsLoaded(false)
      throw error
    })
    if (request !== connectionRefreshSequence.current || windowWorkspaceId !== connectionRefreshWorkspace.current) return
    // Commit one complete snapshot; a failed or superseded read retains the
    // previous values instead of mixing connections with another workspace.
    setLlmConnections(connections)
    setLlmConnectionsLoaded(true)
    setDefaultLlmConnectionSlug(resolveDefaultConnectionSlug(connections))
    setWorkspaceDefaultLlmConnection(settings?.defaultLlmConnection)
  }, [resolveDefaultConnectionSlug, windowWorkspaceId])

  // Handle onboarding completion
  const handleOnboardingComplete = useCallback(async () => {
    try {
      // Reload workspaces after onboarding
      const ws = await window.electronAPI.getWorkspaces()
      if (ws.length > 0) {
        // Switch to workspace in-place (no window close/reopen)
        await window.electronAPI.switchWorkspace(ws[0].id)
        setWindowWorkspaceId(ws[0].id)
        setWorkspaces(ws)
      } else {
        setWorkspaces(ws)
      }
    } catch (error) {
      console.error('[App] Failed to load workspaces after onboarding:', error)
      // Still transition to ready — the app can recover via reconnect
    }
    setAppState('ready')
  }, [setWindowWorkspaceId])

  // Onboarding hook — onConfigSaved fires immediately when billing is saved,
  // ensuring connection state updates before the wizard closes.
  const onboarding = useOnboarding({
    onComplete: handleOnboardingComplete,
    onConfigSaved: refreshLlmConnections,
    initialSetupNeeds: setupNeeds || undefined,
  })

  // Reauth login handler - placeholder (reauth is not currently used)
  const handleReauthLogin = useCallback(async () => {
    // Re-check setup needs
    const needs = await window.electronAPI.getSetupNeeds()
    if (needs.isFullyConfigured) {
      setAppState('ready')
    } else {
      setSetupNeeds(needs)
      setAppState('onboarding')
    }
  }, [])

  // Reauth reset handler - open reset confirmation dialog
  const handleReauthReset = useCallback(() => {
    setShowResetDialog(true)
  }, [])

  // Check auth state and get window's workspace ID on mount
  useEffect(() => {
    const initialize = async () => {
      try {
        // Get this window's workspace ID (passed via URL query param from main process)
        const wsId = await window.electronAPI.getWindowWorkspace()
        setWindowWorkspaceId(wsId)

        const needs = await window.electronAPI.getSetupNeeds()
        setSetupNeeds(needs)

        if (needs.isFullyConfigured) {
          // If no workspace is selected (thin client without PHANERIS_WORKSPACE_ID),
          // show workspace picker before entering the main app
          if (!wsId) {
            setAppState('workspace-picker')
          } else {
            setAppState('ready')
          }
        } else {
          // New user or needs setup - show onboarding
          setAppState('onboarding')
        }
      } catch (error) {
        console.error('Failed to check auth state:', error)
        // If check fails, show onboarding to be safe
        setAppState('onboarding')
      }
    }

    initialize()
  }, [setWindowWorkspaceId])

  // Session selection state
  const [sessionSelection, setSession] = useSession()

  // Notification system - shows native OS notifications and badge count
  const handleNavigateToSession = useCallback((sessionId: string) => {
    // Navigate to the session via central routing (uses allSessions filter)
    navigate(routes.view.allSessions(sessionId))
  }, [])

  const { isWindowFocused, showSessionNotification } = useNotifications({
    workspaceId: windowWorkspaceId,
    // NOTE: sessions removed - hook now uses sessionMetaMapAtom internally
    // to prevent closures from retaining full message arrays
    onNavigateToSession: handleNavigateToSession,
    enabled: notificationsEnabled,
  })

  // Load workspaces, sessions, model, notifications setting, and drafts when app is ready
  useEffect(() => {
    if (appState !== 'ready') return

    window.electronAPI.getWorkspaces().then(setWorkspaces).catch(error => console.warn('Workspace refresh failed; retaining current workspaces:', error))
    window.electronAPI.getNotificationsEnabled().then(setNotificationsEnabled).catch(() => {})

    // Show actionable toast for missing system dependencies (Windows only)
    window.electronAPI.getSystemWarnings().then((warnings) => {
      if (warnings.vcredistMissing) {
        toast.warning(startupTranslateRef.current('toast.vcRedistNotFound'), {
          description: startupTranslateRef.current('toast.vcRedistNotFoundDesc'),
          duration: Infinity,
          action: {
            label: 'Install',
            onClick: () => window.electronAPI.openUrl(warnings.downloadUrl ?? 'https://aka.ms/vs/17/release/vc_redist.x64.exe'),
          },
        })
      }
    }).catch(() => { /* non-fatal startup check */ })
    void loadSessionsFromServer()
    // Load LLM connections with authentication status
    window.electronAPI.listLlmConnectionsWithStatus().then((connections) => {
      setLlmConnections(connections)
      setLlmConnectionsLoaded(true)
      setDefaultLlmConnectionSlug(resolveDefaultConnectionSlug(connections))
    }).catch(error => console.warn('Connection refresh failed; retaining current connections:', error))
    // Load persisted input drafts into ref (no re-render needed).
    // Attachment files are not read here — hydration happens lazily when the session
    // is opened so app startup isn't delayed by reading potentially large files.
    window.electronAPI.getAllDrafts().then((drafts) => {
      if (Object.keys(drafts).length > 0) {
        sessionDraftsRef.current = new Map(Object.entries(drafts))
      }
    }).catch(error => console.warn('Draft loading failed; retaining pending drafts:', error))
  }, [appState, loadSessionsFromServer, resolveDefaultConnectionSlug])

  // Background reads can be interrupted by reconnects. Keep their rejection
  // handled here; callers that explicitly await a refresh still receive errors.
  const refreshLlmConnectionsInBackground = useCallback(() => {
    void refreshLlmConnections().catch(error => {
      console.warn('Connection refresh failed; retaining current connections and workspace default:', error)
    })
  }, [refreshLlmConnections])

  // Refresh again after reconnect even when event replay is current: a pending
  // settings RPC may have failed before the old socket closed.
  useEffect(() => {
    const cleanup = window.electronAPI.onLlmConnectionsChanged(refreshLlmConnectionsInBackground)
    const reconnectCleanup = window.electronAPI.onReconnected(refreshLlmConnectionsInBackground)
    return () => {
      connectionRefreshSequence.current = connectionRefreshSequence.current + 1
      cleanup()
      reconnectCleanup()
    }
  }, [refreshLlmConnectionsInBackground])

  // Refresh LLM connections and workspace default when workspace changes
  useEffect(() => {
    if (windowWorkspaceId) {
      refreshLlmConnectionsInBackground()
    }
  }, [windowWorkspaceId, refreshLlmConnectionsInBackground])

  // Listen for session events - uses centralized event processor for consistent state transitions
  //
  // SOURCE OF TRUTH LOGIC:
  // - During streaming (atom.isProcessing = true): Atom is source of truth
  //   All events read from and write to atom. This preserves streaming data.
  // - When not streaming: React state is source of truth
  //   Events read/write React state, which syncs to atoms via useEffect.
  // - Handoff events (complete, error, etc.): End streaming, sync atom → React state
  //
  // This is simpler and more robust than checking event types - we just ask
  // "is this session currently streaming?" and route accordingly.
  useEffect(() => {
    // Handoff events signal end of streaming - need to sync back to React state
    // Also includes todo_state_changed so status updates immediately reflect in sidebar
    // async_operation included so shimmer effect on session titles updates in real-time
    const handoffEventTypes = new Set(['complete', 'error', 'interrupted', 'typed_error', 'session_status_changed', 'session_metadata_changed', 'session_flagged', 'session_unflagged', 'name_changed', 'labels_changed', 'project_id_changed', 'title_generated', 'async_operation'])

    // Helper to handle side effects (same logic for both paths)
    const handleEffects = (effects: Effect[], sessionId: string, eventType: string) => {
      for (const effect of effects) {
        switch (effect.type) {
          case 'permission_request': {
            setPendingPermissions(prevPerms => {
              const next = new Map(prevPerms)
              const existingQueue = next.get(sessionId) || []
              const index = existingQueue.findIndex(request => request.requestId === effect.request.requestId)
              next.set(sessionId, index < 0 ? [...existingQueue, effect.request]
                : existingQueue.map((request, i) => i === index ? effect.request : request))
              return next
            })

            // Native notification for approval-required pauses (same gating as completion notifications)
            const notificationKey = `${sessionId}:${effect.request.requestId}`
            const firstPrompt = !notifiedPermissionRequests.current.has(notificationKey)
            notifiedPermissionRequests.current.add(notificationKey)
            if (notifiedPermissionRequests.current.size > 1024) {
              const oldest = notifiedPermissionRequests.current.values().next().value
              if (oldest !== undefined) notifiedPermissionRequests.current.delete(oldest)
            }
            const notifySession = store.get(sessionAtomFamily(sessionId))
            if (notifySession && !notifySession.hidden && firstPrompt) {
              const isAdminPrompt = effect.request.type === 'admin_approval'
              const promptBody = isAdminPrompt
                ? `Admin approval required: ${effect.request.appName || effect.request.toolName}`
                : `Permission required: ${effect.request.toolName}`
              showSessionNotification(notifySession, promptBody)
            }
            break
          }
          case 'permission_mode_changed': {
            if (typeof effect.modeVersion === 'number' && effect.changedAt && effect.changedBy) {
              applyPermissionModeState(effect.sessionId, {
                permissionMode: effect.permissionMode,
                previousPermissionMode: effect.previousPermissionMode,
                modeVersion: effect.modeVersion,
                changedAt: effect.changedAt,
                changedBy: effect.changedBy,
              }, 'event')
            } else {
              // Backward compatibility: apply mode optimistically then reconcile authoritative state.
              setSessionOptions(prevOpts => {
                const next = new Map(prevOpts)
                const current = next.get(effect.sessionId) ?? defaultSessionOptions
                next.set(effect.sessionId, { ...current, permissionMode: effect.permissionMode })
                return next
              })
              void reconcilePermissionModeState(effect.sessionId)
            }
            break
          }
          case 'credential_request': {
            setPendingCredentials(prevCreds => {
              const next = new Map(prevCreds)
              const existingQueue = next.get(sessionId) || []
              next.set(sessionId, [...existingQueue, effect.request])
              return next
            })
            break
          }
          case 'ask_user_request': {
            setPendingQuestions(prevQuestions => {
              const next = new Map(prevQuestions)
              const existingQueue = next.get(sessionId) || []
              next.set(sessionId, [...existingQueue, effect.request])
              return next
            })

            // The agent's turn is still running and blocked on this answer — a
            // missing notification would leave it waiting silently.
            const questionSession = store.get(sessionAtomFamily(sessionId))
            if (questionSession && !questionSession.hidden) {
              const first = effect.request.questions[0]?.question ?? ''
              showSessionNotification(questionSession, `Question: ${first}`)
            }
            break
          }
          case 'restore_input': {
            // Queued messages were removed from chat on abort — restore their text to the input field.
            // Append to existing draft (user may have started typing) rather than overwrite.
            const existingDraft = sessionDraftsRef.current.get(sessionId)
            const existingText = coerceInputText(existingDraft?.text)
            const restoredText = coerceInputText(effect.text)
            const restored = existingText
              ? `${existingText}\n\n${restoredText}`
              : restoredText
            handleInputChange(sessionId, restored)
            // handleInputChange updates the ref but ChatPage has local state.
            // Dispatch a custom event so ChatPage re-reads the draft.
            window.dispatchEvent(new CustomEvent('craft:restore-input', {
              detail: { sessionId, text: restored },
            }))
            break
          }
          case 'toast_error': {
            toast.error(effect.message, { duration: 5000 })
            break
          }
        }
      }

      // Clear pending permissions and credentials on complete
      if (eventType === 'complete') {
        setPendingPermissions(prevPerms => {
          if (prevPerms.has(sessionId)) {
            const next = new Map(prevPerms)
            next.delete(sessionId)
            return next
          }
          return prevPerms
        })
        setPendingCredentials(prevCreds => {
          if (prevCreds.has(sessionId)) {
            const next = new Map(prevCreds)
            next.delete(sessionId)
            return next
          }
          return prevCreds
        })
        // A pending question cannot survive its turn: the tool call it belonged
        // to was settled (answered or aborted) when the turn ended.
        setPendingQuestions(prevQuestions => {
          if (prevQuestions.has(sessionId)) {
            const next = new Map(prevQuestions)
            next.delete(sessionId)
            return next
          }
          return prevQuestions
        })
      }
    }

    const cleanup = window.electronAPI.onSessionEvent((event: SessionEvent) => {
      if (!('sessionId' in event)) return
      if (event.type === 'input_started' || event.type === 'input_settled') return

      const sessionId = event.sessionId
      const workspaceId = windowWorkspaceId ?? ''

      // Session lifecycle events are handled explicitly (not by the agent event processor).
      if (event.type === 'session_created') {
        window.electronAPI.getSessionMessages(sessionId)
          .then((createdSession: Session | null) => {
            if (createdSession) {
              const existingMeta = store.get(sessionMetaMapAtom).has(sessionId)
              if (existingMeta) {
                replaceLoadedSession(createdSession)
              } else {
                addSession(createdSession)
              }
              syncSessionOptionsFromSession(createdSession)
              return
            }
            return window.electronAPI.getSessions().then(initializeSessions)
          })
          .catch((error: unknown) => console.error('Failed to handle session_created event:', error))
        return
      }

      if (event.type === 'input_request_resolved' || event.type === 'permission_request' || event.type === 'ask_user_request'
        || event.type === 'credential_request' || event.type === 'complete' || event.type === 'interrupted') {
        requestRevisions.current.set(sessionId, (requestRevisions.current.get(sessionId) ?? 0) + 1)
        if (event.type === 'input_request_resolved') {
          resolvePendingInput(sessionId, event.requestId)
          return
        }
      }

      if (event.type === 'session_deleted') {
        requestRevisions.current.delete(sessionId)
        removeSession(sessionId)
        return
      }

      const agentEvent = event as unknown as AgentEvent
      const eventReceivedAt = performance.now()
      const recordEventPerformance = () => {
        rendererPerf.recordSample('agentEvent.process', performance.now() - eventReceivedAt)
        if (event.type === 'text_delta' || event.type === 'text_complete') {
          requestAnimationFrame(() => {
            rendererPerf.recordSample('stream.eventToPaint', performance.now() - eventReceivedAt)
          })
        }
      }

      // Track activity for stale session watchdog
      trackSessionActivity(sessionId)

      // Dispatch window event when compaction completes
      // This allows FreeFormInput to sequence the plan execution message after compaction
      // Note: markCompactionComplete is called on the backend (sessions.ts) to ensure
      // it happens even if CMD+R occurs during compaction
      if (event.type === 'info' && event.statusType === 'compaction_complete') {
        window.dispatchEvent(new CustomEvent('craft:compaction-complete', {
          detail: { sessionId }
        }))
      }

      // Check if session is currently streaming (atom is source of truth)
      const atomSession = store.get(sessionAtomFamily(sessionId))
      const isStreaming = atomSession?.isProcessing === true
      const isHandoff = handoffEventTypes.has(event.type)

      // During streaming OR for handoff events: use atom as source of truth
      // This ensures all events during streaming see the complete state
      if (isStreaming || isHandoff) {
        const currentSession = atomSession ?? null

        // Process the event
        const { session: updatedSession, effects } = processAgentEvent(
          agentEvent,
          currentSession,
          workspaceId
        )

        // Update atom directly (UI sees update immediately)
        updateSessionDirect(sessionId, () => updatedSession)

        // Handle side effects
        handleEffects(effects, sessionId, event.type)

        // Handle background task events
        handleBackgroundTaskEvent(store, sessionId, event, agentEvent)

        // For handoff events, update metadata map for list display
        // NOTE: No sessionsAtom to sync - atom and metadata are the source of truth
        if (isHandoff) {
          // Update metadata map
          const metaMap = store.get(sessionMetaMapAtom)
          const newMetaMap = new Map(metaMap)
          newMetaMap.set(sessionId, extractSessionMeta(updatedSession))
          store.set(sessionMetaMapAtom, newMetaMap)

          // Show notification on complete (when window is not focused)
          // Skip hidden sessions (mini-agent sessions) - they shouldn't trigger notifications
          if (event.type === 'complete' && !updatedSession.hidden) {
            // Get the last assistant/plan message as preview
            const lastMessage = updatedSession.messages.findLast(
              m => (m.role === 'assistant' || m.role === 'plan') && !m.isIntermediate
            )
            // Strip markdown so OS notifications display clean plain text
            const rawPreview = lastMessage?.content?.substring(0, 200) || undefined
            const preview = rawPreview ? stripMarkdown(rawPreview).substring(0, 100) || undefined : undefined
            showSessionNotification(updatedSession, preview)

            // In-app complement to the OS notification: when a *background*
            // session (one not shown in any open panel) finishes, queue a chip
            // above the chat. The OS notification above is suppressed while the
            // window is focused, so the chip is the only completion signal then.
            if (
              store.get(showBackgroundFinishedChipAtom) &&
              !store.get(visibleSessionIdsAtom).has(sessionId)
            ) {
              store.set(pushBackgroundFinishedAtom, {
                sessionId,
                title: getSessionTitle(updatedSession),
                finishedAt: Date.now(),
              })
            }
          }
        }

        recordEventPerformance()
        return
      }

      // Not streaming: use per-session atoms directly (no sessionsAtom)
      const currentSession = store.get(sessionAtomFamily(sessionId))

      const { session: updatedSession, effects } = processAgentEvent(
        agentEvent,
        currentSession,
        workspaceId
      )

      // Handle side effects
      handleEffects(effects, sessionId, event.type)

      // Handle background task events
      handleBackgroundTaskEvent(store, sessionId, event, agentEvent)

      // Update per-session atom
      updateSessionDirect(sessionId, () => updatedSession)

      // Update metadata map
      const metaMap = store.get(sessionMetaMapAtom)
      const newMetaMap = new Map(metaMap)
      newMetaMap.set(sessionId, extractSessionMeta(updatedSession))
      store.set(sessionMetaMapAtom, newMetaMap)
      recordEventPerformance()
    })

    return cleanup
  }, [
    processAgentEvent,
    trackSessionActivity,
    windowWorkspaceId,
    store,
    updateSessionDirect,
    replaceLoadedSession,
    showSessionNotification,
    initializeSessions,
    addSession,
    removeSession,
    syncSessionOptionsFromSession,
    applyPermissionModeState,
    reconcilePermissionModeState,
    resolvePendingInput,
    handleInputChange,
  ])

  useRestorePendingInputRequests({ ready: appState === 'ready', workspaceId: windowWorkspaceId,
    selectedSessionId: sessionSelection.selected, revisions: requestRevisions,
    setPendingPermissions, setPendingCredentials, setPendingQuestions })

  // Transport reconnect recovery — refresh session metadata plus active/processing
  // session content after stale reconnects.
  useEffect(() => {
    const cleanup = window.electronAPI.onReconnected(async (isStale: boolean) => {
      if (!isStale) {
        // Server replayed buffered events — we're caught up, nothing to do
        console.info('[App] Reconnected with event replay — no refresh needed')
        return
      }

      console.warn('[App] Stale reconnect — refreshing session metadata and active/processing sessions')

      const refreshedMetaMap = await refreshSessionListMetadataFromServer({
        removeMissing: false,
        reason: 'stale-reconnect',
        selectedSessionId: sessionSelection.selected,
      })
      const metaMap = refreshedMetaMap ?? store.get(sessionMetaMapAtom)
      const refreshIds = getSessionsToRefreshAfterStaleReconnect(metaMap, sessionSelection.selected)

      console.info(`[App] Stale reconnect — refreshing ${refreshIds.length} session(s):`, refreshIds)

      // Refresh full message content only for the active session plus any
      // session still marked processing after the metadata refresh.
      for (const sessionId of refreshIds) {
        let refreshResult = await refreshSessionFromServer(sessionId)
        if (refreshResult !== 'refreshed') {
          // Server may need time to restart session subprocess after reconnect,
          // or it may still be lazily loading session messages.
          for (const delay of [2000, 4000]) {
            console.warn(`[App] Retrying session refresh for ${sessionId} after ${delay}ms (${refreshResult})`)
            await new Promise(r => setTimeout(r, delay))
            refreshResult = await refreshSessionFromServer(sessionId)
            if (refreshResult === 'refreshed') break
          }
        }
      }

      // Final fallback: if the active session is still empty, force a reload
      // even when the session is already marked loaded.
      if (sessionSelection.selected) {
        const session = store.get(sessionAtomFamily(sessionSelection.selected))
        if (session && (!session.messages || session.messages.length === 0)) {
          console.warn('[App] Active session still has no messages after stale reconnect refresh — forcing message reload')
          await store.set(forceSessionMessagesReloadAtom, sessionSelection.selected)
        } else if (session) {
          console.info(`[App] Stale reconnect recovery complete — active session has ${session.messages?.length ?? 0} messages`)
        }
      }

    })

    return cleanup
  }, [store, sessionSelection.selected, refreshSessionFromServer, refreshSessionListMetadataFromServer])

  // Listen for menu bar events
  // Audit L-14: the [] deps captured first-render closures (navigate/handleOpenSettings
  // are workspace-dependent). Route through refs so menu events always use the
  // current handlers. The refs are re-pointed below (after handleOpenSettings
  // is declared).
  const menuNavigateRef = useRef(navigate)
  const menuOpenSettingsRef = useRef<() => void>(() => {})
  useEffect(() => {
    const unsubNewChat = window.electronAPI.onMenuNewChat(() => {
      setMenuNewChatTrigger(n => n + 1)
    })
    const unsubSettings = window.electronAPI.onMenuOpenSettings(() => {
      menuOpenSettingsRef.current()
    })
    const unsubShortcuts = window.electronAPI.onMenuKeyboardShortcuts(() => {
      menuNavigateRef.current(routes.view.settings('shortcuts'))
    })
    return () => {
      unsubNewChat()
      unsubSettings()
      unsubShortcuts()
    }
  }, [])

  const handleCreateSession = useCallback(async (workspaceId: string, options?: import('../shared/types').CreateSessionOptions): Promise<Session> => {
    const session = await window.electronAPI.createSession(workspaceId, options)
    // Add to per-session atom and metadata map (no sessionsAtom)
    addSession(session)
    syncSessionOptionsFromSession(session)

    return session
  }, [addSession, syncSessionOptionsFromSession])

  // Deep link navigation is initialized later after handleInputChange is defined

  const handleDeleteSession = useCallback(async (sessionId: string): Promise<boolean> => {
    // Check if session has any messages using session metadata from Jotai store
    // We use store.get() instead of closing over sessions to prevent memory leaks
    // (closures would retain the full sessions array with all messages)
    const metaMap = store.get(sessionMetaMapAtom)
    const meta = metaMap.get(sessionId)
    // Session is empty if it has no lastFinalMessageId (no assistant responses) and no name (set on first user message)
    const isEmpty = !meta || (!meta.lastFinalMessageId && !meta.name)

    if (!isEmpty) {
      const confirmed = await window.electronAPI.showDeleteSessionConfirmation(meta?.name || 'Untitled')
      if (!confirmed) return false
    }

    await window.electronAPI.deleteSession(sessionId)
    // Remove from per-session atom and metadata map (no sessionsAtom)
    removeSession(sessionId)
    return true
  }, [store, removeSession])

  const batchDeleteInProgress = useRef(false)
  const handleDeleteSessions = useCallback(async (ids: string[]): Promise<boolean> => {
    if (ids.length === 0 || batchDeleteInProgress.current) return false
    batchDeleteInProgress.current = true

    try {
      const metadata = store.get(sessionMetaMapAtom)
      const names = ids.slice(0, 3).map(id => metadata.get(id)?.name || t('settings.workspace.untitled'))
      const confirmed = await confirmDialog({
        title: t('dialog.deleteSessions.title', { count: ids.length }),
        description: (
          <span className="block break-words">
            {names.join(' · ')}{ids.length > names.length ? ' …' : ''}
            <span className="mt-2 block">{t('dialog.deleteSession.detail')}</span>
          </span>
        ),
        confirmLabel: t('common.delete'),
      })
      if (!confirmed) return false

      let remaining = ids
      while (remaining.length > 0) {
        const failed: string[] = []
        for (const id of remaining) {
          try {
            await window.electronAPI.deleteSession(id)
            removeSession(id)
          } catch (error) {
            console.error('[Sessions] Failed to delete session:', error)
            failed.push(id)
          }
        }
        remaining = failed
        if (remaining.length === 0) {
          toast.success(t('dialog.deleteSessions.completed', { count: ids.length }))
          break
        }
        const retry = await confirmDialog({
          title: t('dialog.deleteSessions.incomplete', { deleted: ids.length - remaining.length, failed: remaining.length }),
          confirmLabel: t('common.retry'),
          variant: 'default',
        })
        if (!retry) break
      }
      return true
    } finally {
      batchDeleteInProgress.current = false
    }
  }, [store, removeSession, t])

  // Auto-delete handler for empty sessions (fire-and-forget, no confirmation)
  const handleAutoDeleteEmptySession = useCallback((sessionId: string) => {
    window.electronAPI.deleteSession(sessionId)
    removeSession(sessionId)
  }, [removeSession])

  const handleFlagSession = useCallback((sessionId: string) => {
    updateSessionById(sessionId, { isFlagged: true })
    window.electronAPI.sessionCommand(sessionId, { type: 'flag' })
  }, [updateSessionById])

  const handleUnflagSession = useCallback((sessionId: string) => {
    updateSessionById(sessionId, { isFlagged: false })
    window.electronAPI.sessionCommand(sessionId, { type: 'unflag' })
  }, [updateSessionById])

  const handleArchiveSession = useCallback((sessionId: string) => {
    updateSessionById(sessionId, { isArchived: true, archivedAt: Date.now() })
    window.electronAPI.sessionCommand(sessionId, { type: 'archive' })
  }, [updateSessionById])

  const handleUnarchiveSession = useCallback((sessionId: string) => {
    updateSessionById(sessionId, { isArchived: false, archivedAt: undefined })
    window.electronAPI.sessionCommand(sessionId, { type: 'unarchive' })
  }, [updateSessionById])

  /**
   * Set which session user is actively viewing (for unread state machine).
   * Called when user navigates to a session. Main process uses this to determine
   * whether to mark new assistant messages as unread.
   */
  const handleSetActiveViewingSession = useCallback((sessionId: string) => {
    // Optimistic UI update: clear hasUnread immediately
    updateSessionById(sessionId, { hasUnread: false })
    // Tell main process user is viewing this session
    window.electronAPI.sessionCommand(sessionId, { type: 'setActiveViewing', workspaceId: windowWorkspaceId ?? '' })
  }, [updateSessionById, windowWorkspaceId])

  const handleMarkSessionRead = useCallback((sessionId: string) => {
    // Update hasUnread flag (primary source of truth for NEW badge)
    // Also update lastReadMessageId for backwards compatibility
    updateSessionById(sessionId, (s) => {
      const lastFinalId = s.messages.findLast(
        m => (m.role === 'assistant' || m.role === 'plan') && !m.isIntermediate
      )?.id
      return {
        hasUnread: false,
        ...(lastFinalId ? { lastReadMessageId: lastFinalId } : {}),
      }
    })
    window.electronAPI.sessionCommand(sessionId, { type: 'markRead' })
  }, [updateSessionById])

  const handleMarkSessionUnread = useCallback((sessionId: string) => {
    // Set hasUnread flag (primary source of truth for NEW badge)
    updateSessionById(sessionId, { hasUnread: true, lastReadMessageId: undefined })
    window.electronAPI.sessionCommand(sessionId, { type: 'markUnread' })
  }, [updateSessionById])

  const handleSessionStatusChange = useCallback((sessionId: string, state: SessionStatus) => {
    updateSessionById(sessionId, { sessionStatus: state })
    window.electronAPI.sessionCommand(sessionId, { type: 'setSessionStatus', state })
  }, [updateSessionById])

  const handleRenameSession = useCallback((sessionId: string, name: string) => {
    updateSessionById(sessionId, { name })
    window.electronAPI.sessionCommand(sessionId, { type: 'rename', name })
  }, [updateSessionById])

  const selectionAtReceipt = useRef(sessionSelection.selected)
  selectionAtReceipt.current = sessionSelection.selected
  const failedSubmissions = useRef(new Map<string, { sessionId: string; message: string; attachments?: FileAttachment[];
    skillSlugs?: string[]; badges?: ContentBadge[] }>())
  const handleSendMessage = useCallback(async (sessionId: string, message: string, attachments?: FileAttachment[], skillSlugs?: string[], externalBadges?: ContentBadge[], inputId = generateMessageId()) => {
    let storedAttachments: StoredAttachment[] | undefined
    try {
      // Capture pre-send processing state so we can flag mid-stream sends
      // for the queued badge (#616 follow-up — covers Pi steer path which
      // returns status 'accepted', not 'queued').
      const sendingMidStream = store.get(sessionAtomFamily(sessionId))?.isProcessing === true

      // Step 0: Pre-flight attachment sizes against the transport limit.
      // The server closes the connection (1009) for oversized envelopes,
      // which would make the follow-up sendMessage fail with a misleading
      // "Not connected". Check the per-attachment store payloads and the
      // combined sendMessage payload before any RPC is issued.
      if (attachments?.length) {
        const maxBytes = MAX_MESSAGE_PAYLOAD_BYTES - MAX_MESSAGE_PAYLOAD_MARGIN_BYTES
        const storePayloadBytes = (a: FileAttachment) => wireBytesOf(['file:storeAttachment', sessionId, a])
        const oversizedStore = attachments.find((a) => storePayloadBytes(a) > maxBytes)
        if (oversizedStore) {
          throw new Error(
            `Attachment "${oversizedStore.name}" is too large to send (${(oversizedStore.size / 1024 / 1024).toFixed(1)} MB). Maximum message size is ${Math.floor(maxBytes / 1024 / 1024)} MB.`,
          )
        }
      }

      // Step 1: Store attachments and get persistent metadata
      let processedAttachments: FileAttachment[] | undefined

      if (attachments?.length) {
        // Finish every store before acknowledging dispatch or retaining the draft.
        const storeResults = await Promise.allSettled(
          attachments.map(a => window.electronAPI.storeAttachment(sessionId, a))
        )

        // A failed attachment must not silently turn an illustrated request into
        // a text-only send. The composer keeps its draft until this acknowledges
        // dispatch, so reject the whole submission before creating a user turn.
        const failedStore = storeResults.find(result => result.status === 'rejected')
        if (failedStore?.status === 'rejected') {
          throw failedStore.reason instanceof Error ? failedStore.reason : new Error(String(failedStore.reason))
        }

        storedAttachments = storeResults.map(result => {
          if (result.status === 'rejected') throw result.reason
          return result.value
        })

        // Step 2: Create processed attachments for Claude
        // - Office files: Convert to text with markdown content
        // - Others: Use original FileAttachment
        // - All: Include storedPath so agent knows where files are stored
        // - Resized images: Use resizedBase64 instead of original large base64
        processedAttachments = await Promise.all(
          attachments.map(async (att, i) => {
            const stored = storedAttachments?.[i]
            if (!stored) {
              console.error(`Missing stored attachment at index ${i}`)
              return att // Fall back to original
            }
            // Include storedPath and markdownPath for all attachment types
            // Agent will use Read tool to access text/office files via these paths
            // The server may re-encode an image (HEIC/HEIF -> JPEG, or a resize that
            // changes the format), so its metadata describes the stored artifact and
            // is authoritative for what the model is sent.
            return {
              ...att,
              type: stored.type,
              name: stored.name,
              storedPath: stored.storedPath,
              markdownPath: stored.markdownPath,
              // Reflect the server's final format so the model receives a supported
              // media type instead of silently dropping the image.
              mimeType: stored.mimeType ?? att.mimeType,
              // Keep the reported size in step with those bytes.
              size: stored.size ?? att.size,
              // The normalized/resized bytes when the store produced them
              base64: stored.resizedBase64 ?? att.base64,
            }
          })
        )
      }

      // Step 3: Extract badges from mentions (sources/skills) with embedded icons
      // Badges are self-contained for display in UserMessageBubble and viewer
      // Merge with any externally provided badges (e.g., from EditPopover context badges)
      // Use workspace slug (not UUID) for skill qualification - SDK expects "workspaceSlug:skillSlug"
      const mentionBadges: ContentBadge[] = windowWorkspaceSlug
        ? extractBadges(message, skills, sources, windowWorkspaceSlug)
        : []
      const badges: ContentBadge[] = [...(externalBadges || []), ...mentionBadges]

      // Step 4.1: Detect SDK slash commands (e.g., /compact) and create command badges
      // This makes /compact render as an inline badge rather than raw text
      const commandMatch = message.match(/^\/([a-z]+)(\s|$)/i)
      if (commandMatch && commandMatch[1].toLowerCase() === 'compact') {
        const commandText = commandMatch[0].trimEnd() // "/compact" without trailing space
        badges.unshift({
          type: 'command',
          label: 'Compact',
          rawText: commandText,
          start: 0,
          end: commandText.length,
        })
      }

      // Step 4.2: Detect plan execution messages and create file badges
      // Pattern: "Read the plan at <path> and execute it."
      // This is sent after compaction when accepting a plan, displays as clickable file badge
      // Only the file path is replaced with a badge - surrounding text remains visible
      const planExecuteMatch = message.match(/^(Read the plan at )(.+?)( and execute it\.?)$/i)
      if (planExecuteMatch) {
        const prefix = planExecuteMatch[1]      // "Read the plan at "
        const filePath = planExecuteMatch[2]    // the actual path
        const fileName = filePath.split('/').pop() || 'plan.md'
        badges.push({
          type: 'file',
          label: fileName,
          rawText: filePath,
          filePath: filePath,
          start: prefix.length,
          end: prefix.length + filePath.length,
        })
      }

      // Step 5: Create user message with StoredAttachments (for UI display)
      // Mark as isPending for optimistic UI — will be confirmed by user_message
      // event. Flag mid-stream sends as queued so the bubble renders with the
      // dashed-draft treatment immediately. Applies to both backends:
      // Pi steers (server emits status: 'accepted' but the renderer preserves
      // isQueued through that update) and Claude queues (server emits 'queued'
      // which confirms it). Cleared by 'processing' status or when the current
      // turn ends.
      const userMessage: Message = {
        id: inputId,
        role: 'user',
        content: message,
        timestamp: Date.now(),
        attachments: storedAttachments,
        badges: badges.length > 0 ? badges : undefined,
        isPending: true,  // Optimistic - will be confirmed by backend
        isQueued: sendingMidStream,
      }

      updateSessionById(sessionId, (s) => ({
        messages: s.messages.some(item => item.id === inputId)
          ? s.messages.map(item => item.id === inputId && !item.backendMessageId ? userMessage : item)
          : [...s.messages, userMessage],
        lastMessageAt: Date.now()
      }))

      // Step 6: Send to Claude with processed attachments + stored attachments for persistence
      // Pre-flight the combined envelope: all attachments travel in one request here.
      if (processedAttachments?.length || storedAttachments?.length) {
        const maxBytes = MAX_MESSAGE_PAYLOAD_BYTES - MAX_MESSAGE_PAYLOAD_MARGIN_BYTES
        const sendBytes = wireBytesOf(['sessions:sendMessage', sessionId, message, processedAttachments, storedAttachments, {}])
        if (sendBytes > maxBytes) {
          throw new Error(
            `Message with attachments is too large to send (${Math.ceil(sendBytes / 1024 / 1024)} MB). Maximum message size is ${Math.floor(maxBytes / 1024 / 1024)} MB — attach fewer or smaller files.`,
          )
        }
      }
      const receipt = await window.electronAPI.sendMessage(sessionId, message, processedAttachments, storedAttachments, {
        skillSlugs,
        badges: badges.length > 0 ? badges : undefined,
        optimisticMessageId: userMessage.id,
        clientInputId: inputId,
      })
      if (!receipt?.accepted) throw new Error('Host did not acknowledge the input')
      updateSessionById(sessionId, current => ({
        messages: current.messages.map(item => item.id === inputId && item.isPending
          ? { ...item, isPending: false, backendMessageId: receipt.messageId } : item),
      }))
      if (receipt.sessionId && selectionAtReceipt.current === sessionId) {
        navigate(routes.view.allSessions(receipt.sessionId))
      }
      failedSubmissions.current.delete(inputId)
      return true
    } catch (error) {
      const confirmed = store.get(sessionAtomFamily(sessionId))?.messages.some(item => item.id === inputId && item.backendMessageId)
      if (confirmed) {
        failedSubmissions.current.delete(inputId)
        return true
      }
      console.error('Failed to send message:', error)
      failedSubmissions.current.set(inputId, { sessionId, message, attachments, skillSlugs, badges: externalBadges })
      updateSessionById(sessionId, (s) => ({
        messages: [
          ...s.messages.filter(item => item.id !== inputId || item.backendMessageId),
          ...(!s.messages.some(item => item.id === inputId && item.backendMessageId) ? [{
            id: inputId, role: 'user' as const, content: message, timestamp: Date.now(), skillSlugs, attachments: storedAttachments,
            inputReception: { disposition: 'rejected' as const, reason: 'client_send_failed' },
          }] : []),
          {
            id: generateMessageId(),
            role: 'error' as const,
            content: `Failed to send message: ${error instanceof Error ? error.message : 'Unknown error'}`,
            timestamp: Date.now()
          }
        ]
      }))
      return false
    }
  }, [updateSessionById, skills, sources, windowWorkspaceSlug, store])

  const handleRetrySend = useCallback(async (sessionId: string, inputId: string) => {
    const failed = failedSubmissions.current.get(inputId)
    if (!failed || failed.sessionId !== sessionId) return false
    return handleSendMessage(sessionId, failed.message, failed.attachments, failed.skillSlugs, failed.badges, inputId)
  }, [handleSendMessage])

  /**
   * Unified handler for all session option changes.
   * Handles persistence and backend sync for each option type.
   */
  const handleSessionOptionsChange = useCallback((sessionId: string, updates: SessionOptionUpdates) => {
    setSessionOptions(prev => {
      const next = new Map(prev)
      const current = next.get(sessionId) ?? defaultSessionOptions
      next.set(sessionId, mergeSessionOptions(current, updates))
      return next
    })

    // Handle persistence/backend for specific options
    if (updates.permissionMode !== undefined) {
      // Sync permission mode change with backend
      window.electronAPI.sessionCommand(sessionId, { type: 'setPermissionMode', mode: updates.permissionMode })
    }
    if (updates.thinkingLevel !== undefined) {
      // Sync thinking level change with backend (session-level, persisted)
      window.electronAPI.sessionCommand(sessionId, { type: 'setThinkingLevel', level: updates.thinkingLevel })
    }
  }, [])

  // Getter for draft text - reads from ref without triggering re-renders
  const getDraft = useCallback((sessionId: string): string => {
    const draft = sessionDraftsRef.current.get(sessionId) as unknown
    const text = draft && typeof draft === 'object'
      ? (draft as { text?: unknown }).text
      : draft
    return coerceInputText(text)
  }, [])

  // Getter for persisted attachment refs (path + name only — not hydrated files).
  // Consumers that need FileAttachment objects should call hydrateDraftAttachments.
  const getDraftAttachmentRefs = useCallback((sessionId: string): DraftAttachmentRef[] => {
    const attachments = sessionDraftsRef.current.get(sessionId)?.attachments
    return Array.isArray(attachments) ? attachments : []
  }, [])

  // Hydrate persisted attachment refs into full FileAttachment objects.
  //  - Track C (ref.content set): reconstruct directly from the inlined bytes.
  //  - Track P (path-only): re-read from disk via the readUserAttachment RPC.
  // Missing/moved files on Track P are silently dropped with a console warn — same
  // UX as any other editor draft restore when the backing file is gone.
  const hydrateDraftAttachments = useCallback(async (sessionId: string): Promise<FileAttachment[]> => {
    const attachments = sessionDraftsRef.current.get(sessionId)?.attachments
    const refs = Array.isArray(attachments) ? attachments : []
    if (refs.length === 0) return []
    const results = await Promise.all(
      refs.map(async (ref) => {
        if (ref.content) {
          return attachmentFromContentRef(ref)
        }
        try {
          const attachment = await window.electronAPI.readUserAttachment(ref.path)
          if (!attachment) {
            console.warn('[drafts] Attachment missing on restore, dropping:', ref.path)
            return null
          }
          return attachment
        } catch (err) {
          console.warn('[drafts] Failed to restore attachment, dropping:', ref.path, err)
          return null
        }
      })
    )
    return results.filter((a): a is FileAttachment => a !== null)
  }, [])

  const handleAttachmentsChange = useCallback((sessionId: string, attachments: FileAttachment[]) => {
    const existing = sessionDraftsRef.current.get(sessionId)
    const refs: DraftAttachmentRef[] = []
    for (const a of attachments) {
      const ref = toDraftRef(a)
      if (ref) {
        refs.push(ref)
      } else {
        console.warn('[drafts] attachment exceeds per-draft size cap, not persisted:', a.name, a.size)
      }
    }
    const nextDraft: SessionDraft = {
      text: coerceInputText(existing?.text),
      ...(refs.length > 0 ? { attachments: refs } : {}),
    }
    const isEmpty = !nextDraft.text && (!nextDraft.attachments || nextDraft.attachments.length === 0)
    if (isEmpty) {
      sessionDraftsRef.current.delete(sessionId)
    } else {
      sessionDraftsRef.current.set(sessionId, nextDraft)
    }
    schedulePersistDraft(sessionId)
  }, [schedulePersistDraft])

  // Open new chat - creates session and selects it
  // Used by components via AppShellContext and for programmatic navigation
  const openNewChat = useCallback(async (params: NewChatActionParams = {}) => {
    if (!windowWorkspaceId) {
      console.warn('[App] Cannot open new chat: no workspace ID')
      return
    }

    const session = await handleCreateSession(windowWorkspaceId)

    if (params.name) {
      await window.electronAPI.sessionCommand(session.id, { type: 'rename', name: params.name })
    }

    // Navigate to the chat view - this sets both selectedSession and activeView
    navigate(routes.view.allSessions(session.id))

    // Pre-fill input if provided (after a small delay to ensure component is mounted)
    if (params.input) {
      setTimeout(() => handleInputChange(session.id, params.input!), 100)
    }
  }, [windowWorkspaceId, handleCreateSession, handleInputChange])

  const handleRespondToPermission = useCallback(async (
    sessionId: string,
    requestId: string,
    allowed: boolean,
    alwaysAllow: boolean,
    options?: import('../shared/types').PermissionResponseOptions,
  ) => {
    try {
      await window.electronAPI.respondToPermission(sessionId, requestId, allowed, alwaysAllow, options)
      resolvePendingInput(sessionId, requestId)
    } catch (error) { toast.error(String(error)) }
  }, [resolvePendingInput])

  const handleRespondToCredential = useCallback(async (sessionId: string, requestId: string, response: CredentialResponse) => {
    try {
      await window.electronAPI.respondToCredential(sessionId, requestId, response)
      resolvePendingInput(sessionId, requestId)
    } catch (error) { toast.error(String(error)) }
  }, [resolvePendingInput])

  const handleRespondToAskUser = useCallback(async (sessionId: string, requestId: string, response: AskUserResponse) => {
    try {
      await window.electronAPI.respondToAskUser(sessionId, requestId, response)
      resolvePendingInput(sessionId, requestId)
    } catch (error) { toast.error(String(error)) }
  }, [resolvePendingInput])

  // Shared fallback panel state and explicit external-open actions.
  const linkInterceptor = useLinkInterceptor({
    openFileExternal: async (path) => {
      try {
        await window.electronAPI.openFile(path)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error'
        console.error('Failed to open file:', error)
        toast.error(t('toast.failedToOpenFile'), {
          description: message,
        })
      }
    },
    openUrl: async (url) => {
      try {
        await window.electronAPI.openUrl(url)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error'
        console.error('Failed to open URL:', error)
        // The blocked-URL classifier already explains WHY and (for file:)
        // points the user at preview blocks. Don't append the generic
        // "use Open File instead" hint when the message already carries
        // that guidance.
        const hasRichGuidance = /URL blocked/.test(message)
        const tail = hasRichGuidance ? '' : '. If this is a local path, use Open File instead.'
        toast.error(t('toast.failedToOpenLink'), {
          description: `${message}${tail}`,
        })
      }
    },

  })

  const connectionState = useTransportConnectionState()
  const showTransportConnectionBanner = shouldShowTransportConnectionBanner(connectionState)

  const handleReconnectTransport = useCallback(() => {
    void window.electronAPI.reconnectTransport().catch((error) => {
      const message = error instanceof Error ? error.message : 'Unknown error'
      toast.error(t('toast.reconnectFailed'), { description: message })
    })
  }, [t])

  // Existing files enter the same durable Artifact/Workbench model as Agent
  // drafts. Markdown turn/activity pop-outs still use the lightweight Preview
  // panel; ordinary files no longer accumulate an unbounded sibling tab stack.
  const activeSessionId = useAtomValue(activeSessionIdAtom)

  const fileOpenRequest = useRef(0)
  const handleOpenFile = useCallback((path: string, sessionId?: string) => {
    const request = ++fileOpenRequest.current
    const targetSessionId = sessionId ?? activeSessionId
    void (async () => {
      try {
        const target = await window.electronAPI.resolveFileTarget(path, targetSessionId ?? undefined)
        if (request !== fileOpenRequest.current) return
        if (target.type === 'directory') {
          linkInterceptor.openFileExternal(target.path)
          return
        }
        const format = resolveFileFormat(target.path, target.mimeType)
        const previewable = format.preview !== 'external' || ['audio', 'video'].includes(format.artifactKind)
        // Do not snapshot arbitrarily large binaries just to open a metadata view.
        if (previewable && target.size <= 50 * 1024 * 1024 && targetSessionId && windowWorkspaceId) {
          try {
            const artifact = await window.electronAPI.registerCurrentArtifact(windowWorkspaceId, {
              sessionId: targetSessionId, sourcePath: target.path,
            })
            if (request === fileOpenRequest.current) {
              linkInterceptor.closePreview()
              navigate(routes.view.artifact(artifact.artifact.id))
            }
            return
          } catch (error) {
            console.warn('Artifact registration unavailable; opening validated file directly:', error)
          }
        }
        if (request === fileOpenRequest.current) linkInterceptor.handleOpenFile(target.path, target.mimeType, target.size)
      } catch (error) {
        if (request === fileOpenRequest.current) {
          toast.error(t('toast.failedToOpenFile'), { description: error instanceof Error ? error.message : String(error) })
        }
      }
    })()
  }, [activeSessionId, linkInterceptor, windowWorkspaceId, t])

  const handleOpenUrl = linkInterceptor.handleOpenUrl

  const handleOpenSettings = useCallback(() => {
    navigate(routes.view.settings())
  }, [])
  // Audit L-14: re-point menu refs at the current handlers every render.
  menuNavigateRef.current = navigate
  menuOpenSettingsRef.current = handleOpenSettings

  const handleOpenKeyboardShortcuts = useCallback(() => {
    navigate(routes.view.settings('shortcuts'))
  }, [])

  const handleOpenStoredUserPreferences = useCallback(() => {
    navigate(routes.view.settings('preferences'))
  }, [])

  // Show reset confirmation dialog
  const handleReset = useCallback(() => {
    setShowResetDialog(true)
  }, [])

  // Execute reset after user confirms in dialog
  const executeReset = useCallback(async () => {
    try {
      // confirm: true is required server-side (M-8) — the dialog above is the
      // user-facing confirmation; this flag authorizes the wire-level wipe.
      await window.electronAPI.logout({ confirm: true })
      // Reset all state
      // Clear session atoms - initialize with empty array clears all per-session atoms
      initializeSessions([])
      setWorkspaces([])
      setWindowWorkspaceId(null)
      // Reset setupNeeds to force fresh onboarding start
      setSetupNeeds({
        needsBillingConfig: true,
        needsCredentials: true,
        isFullyConfigured: false,
      })
      // Reset onboarding hook state
      onboarding.reset()
      setAppState('onboarding')
    } catch (error) {
      console.error('Reset failed:', error)
    } finally {
      setShowResetDialog(false)
    }
  }, [onboarding, initializeSessions, setWindowWorkspaceId])

  // Handle workspace selection
  // - Default: switch workspace in same window (in-window switching)
  // - With openInNewWindow=true: open in new window (or focus existing)
  const handleSelectWorkspace = useCallback(async (workspaceId: string, openInNewWindow = false) => {
    // If selecting current workspace, do nothing
    if (workspaceId === windowWorkspaceId) return

    if (openInNewWindow) {
      // Open (or focus) the window for the selected workspace
      try { await window.electronAPI.openWorkspace(workspaceId) }
      catch { toast.error(t('toast.failedToSwitchWorkspace')) }
    } else {
      // A failed draft flush must leave the mounted session and its subscriptions intact.
      try { flushInputDrafts(); await flushDrafts() }
      catch { toast.error(t('toast.failedToSwitchWorkspace')); return }
      // Dispose the old session's listeners before changing its RPC scope.
      const oldSelection = sessionSelection.selected
      const oldMetadata = store.get(sessionMetaMapAtom)
      const oldIds = store.get(sessionIdsAtom)
      flushSync(() => {
        setSession({ selected: null })
        store.set(sessionMetaMapAtom, new Map())
        store.set(sessionIdsAtom, [])
      })
      try {
        await window.electronAPI.switchWorkspace(workspaceId)
      } catch {
        flushSync(() => {
          store.set(sessionMetaMapAtom, oldMetadata)
          store.set(sessionIdsAtom, oldIds)
          setSession({ selected: oldSelection })
        })
        toast.error(t('toast.failedToSwitchWorkspace'))
        return
      }

      // Restore drafts before the target workspace can mount a composer.
      // 2. Update React state to trigger re-renders
      setWindowWorkspaceId(workspaceId)
      await restoreWorkspaceDrafts()

      // 3. Clear selected session - the old session belongs to the previous workspace
      // and should not remain selected when switching to a new workspace.
      // This prevents showing stale session data from the wrong workspace.
      setSession({ selected: null })

      // 4. Clear pending permissions/credentials (not relevant to new workspace)
      setPendingPermissions(new Map())
      setPendingCredentials(new Map())
      setPendingQuestions(new Map())

      // 5. Clear session options from previous workspace
      // (session IDs are unique UUIDs, but clearing prevents unbounded memory growth
      // and ensures no stale state from old workspace persists)
      setSessionOptions(new Map())

      // 6. The draft snapshot above belongs to the accepted workspace binding.

      // 7. Reset sources and skills atoms to empty
      // (prevents stale data flash during workspace switch - AppShell will reload)
      store.set(sourcesAtom, [])
      store.set(skillsAtom, [])

      // 8. Clear session atoms BEFORE workspace switch
      // This prevents stale session data from the previous workspace being visible.
      store.set(sessionMetaMapAtom, new Map())
      store.set(sessionIdsAtom, [])

      // Note: NavigationContext detects the workspaceId change and handles
      // panel restoration from the stored workspace URL (or defaults to allSessions).
      // Sessions and theme will reload automatically due to windowWorkspaceId dependency
      // in useEffect hooks.
    }
  }, [windowWorkspaceId, sessionSelection.selected, setSession, store, flushDrafts, setWindowWorkspaceId, restoreWorkspaceDrafts, t])

  // Handle workspace switch by slug (called by NavigationContext on popstate when ?ws= changes)
  const handleSwitchWorkspaceBySlug = useCallback((slug: string) => {
    const target = workspaces.find(w => w.slug === slug)
    if (target) {
      handleSelectWorkspace(target.id)
    }
  }, [workspaces, handleSelectWorkspace])

  // Handle workspace refresh (e.g., after icon upload)
  const handleRefreshWorkspaces = useCallback(() => {
    window.electronAPI.getWorkspaces().then(setWorkspaces).catch(error => console.warn('Workspace refresh failed; retaining current workspaces:', error))
  }, [])

  // Handle cancel during onboarding
  const handleOnboardingCancel = useCallback(() => {
    onboarding.handleCancel()
  }, [onboarding])

  // Build context value for AppShell component
  // This is memoized to prevent unnecessary re-renders
  // IMPORTANT: Must be before early returns to maintain consistent hook order
  const appShellContextValue = useMemo<AppShellContextType>(() => ({
    // Data
    // NOTE: sessions is NOT included - use sessionMetaMapAtom for listing
    // and useSession(id) hook for individual sessions. This prevents memory leaks.
    workspaces,
    activeWorkspaceId: windowWorkspaceId,
    activeWorkspaceSlug: windowWorkspaceSlug,
    llmConnections,
    llmConnectionsLoaded,
    workspaceDefaultLlmConnection,
    refreshLlmConnections,
    pendingPermissions,
    pendingCredentials,
    pendingQuestions,
    getDraft,
    getDraftAttachmentRefs,
    hydrateDraftAttachments,
    sessionOptions,
    // Session callbacks
    onCreateSession: handleCreateSession,
    onSendMessage: handleSendMessage,
    onRetrySend: handleRetrySend,
    onRenameSession: handleRenameSession,
    onFlagSession: handleFlagSession,
    onUnflagSession: handleUnflagSession,
    onArchiveSession: handleArchiveSession,
    onUnarchiveSession: handleUnarchiveSession,
    onMarkSessionRead: handleMarkSessionRead,
    onMarkSessionUnread: handleMarkSessionUnread,
    onSetActiveViewingSession: handleSetActiveViewingSession,
    onSessionStatusChange: handleSessionStatusChange,
    onDeleteSession: handleDeleteSession,
    onDeleteSessions: handleDeleteSessions,
    onRespondToPermission: handleRespondToPermission,
    onRespondToCredential: handleRespondToCredential,
    onRespondToAskUser: handleRespondToAskUser,
    // File/URL handlers
    onOpenFile: handleOpenFile,
    onOpenUrl: handleOpenUrl,
    // Workspace
    onSelectWorkspace: handleSelectWorkspace,
    onRefreshWorkspaces: handleRefreshWorkspaces,
    // App actions
    onOpenSettings: handleOpenSettings,
    onOpenKeyboardShortcuts: handleOpenKeyboardShortcuts,
    onOpenStoredUserPreferences: handleOpenStoredUserPreferences,
    onReset: handleReset,
    // Session options
    onSessionOptionsChange: handleSessionOptionsChange,
    onInputChange: handleInputChange,
    onAttachmentsChange: handleAttachmentsChange,
    // New chat (via deep link navigation)
    openNewChat,
  }), [
    // NOTE: sessions removed to prevent memory leaks - components use atoms instead
    workspaces,
    windowWorkspaceId,
    windowWorkspaceSlug,
    llmConnections,
    llmConnectionsLoaded,
    workspaceDefaultLlmConnection,
    refreshLlmConnections,
    pendingPermissions,
    pendingCredentials,
    pendingQuestions,
    getDraft,
    getDraftAttachmentRefs,
    hydrateDraftAttachments,
    sessionOptions,
    handleCreateSession,
    handleSendMessage,
    handleRetrySend,
    handleRenameSession,
    handleFlagSession,
    handleUnflagSession,
    handleArchiveSession,
    handleUnarchiveSession,
    handleMarkSessionRead,
    handleMarkSessionUnread,
    handleSetActiveViewingSession,
    handleSessionStatusChange,
    handleDeleteSession,
    handleDeleteSessions,
    handleRespondToPermission,
    handleRespondToCredential,
    handleRespondToAskUser,
    handleOpenFile,
    handleOpenUrl,
    handleSelectWorkspace,
    handleRefreshWorkspaces,
    handleOpenSettings,
    handleOpenKeyboardShortcuts,
    handleOpenStoredUserPreferences,
    handleReset,
    handleSessionOptionsChange,
    handleInputChange,
    handleAttachmentsChange,
    openNewChat,
  ])

  // Platform actions for @phaneris/ui components (overlays, etc.)
  // Memoized to prevent re-renders when these callbacks don't change
  // NOTE: Must be defined before early returns to maintain consistent hook order
  const platformActions = useMemo(() => ({
    onOpenFile: handleOpenFile,
    onOpenUrl: handleOpenUrl,
    // Bypass link interceptor — opens file directly in system editor.
    // Used by overlay header badges (when already viewing a file, "Open" should launch editor).
    onOpenFileExternal: linkInterceptor.openFileExternal,
    // Read file contents as UTF-8 string (used by datatable/spreadsheet/html-preview src fields)
    onReadFile: (path: string) => window.electronAPI.readFile(path),
    // Read file as data URL (used by image-preview blocks)
    onReadFileDataUrl: (path: string) => window.electronAPI.readFileDataUrl(path),
    // Read file as binary Uint8Array (used by PDF preview blocks)
    onReadFileBinary: (path: string) => window.electronAPI.readFileBinary(path),
    // Reveal a file in the system file manager (Finder on macOS, Explorer on Windows, etc.)
    onRevealInFinder: (path: string) => {
      window.electronAPI.showInFolder(path).catch(() => {})
    },
    // Platform-specific file manager name for UI labels
    fileManagerName: getFileManagerName(),
    // Hide/show macOS traffic lights when fullscreen overlays are open
    onSetTrafficLightsVisible: (visible: boolean) => {
      window.electronAPI.setTrafficLightsVisible(visible)
    },
  }), [handleOpenFile, handleOpenUrl, linkInterceptor.openFileExternal])

  // Loading state - show splash screen
  if (workspaceDraftRestore === 'failed') {
    return <div className="h-full flex flex-col items-center justify-center gap-4">
      <p>{t('toast.failedToSwitchWorkspace')}</p>
      <button type="button" onClick={() => { void restoreWorkspaceDrafts() }}>{t('common.retry')}</button>
    </div>
  }
  if (appState === 'loading' || workspaceDraftRestore === 'loading') {
    return null
  }

  // Reauth state - session expired, need to re-login
  // ModalProvider + WindowCloseHandler ensures X button works on Windows
  if (appState === 'reauth') {
    return (
      <DismissibleLayerProvider>
        <ModalProvider>
          <WindowCloseHandler />
          <ReauthScreen
            onLogin={handleReauthLogin}
            onReset={handleReauthReset}
          />
          <ResetConfirmationDialog
            open={showResetDialog}
            onConfirm={executeReset}
            onCancel={() => setShowResetDialog(false)}
          />
        </ModalProvider>
      </DismissibleLayerProvider>
    )
  }

  // Onboarding state
  // ModalProvider + WindowCloseHandler ensures X button works on Windows
  // (without this, the close IPC message has no listener and window stays open)
  if (appState === 'onboarding') {
    return (
      <DismissibleLayerProvider>
        <ModalProvider>
          <WindowCloseHandler />
          <OnboardingWizard
            state={onboarding.state}
            onContinue={onboarding.handleContinue}
            onBack={onboarding.handleBack}
            onSelectProvider={onboarding.handleSelectProvider}
            onSkipSetup={onboarding.handleSkipSetup}
            onSelectApiSetupMethod={onboarding.handleSelectApiSetupMethod}
            onSubmitCredential={onboarding.handleSubmitCredential}
            onSubmitLocalModel={onboarding.handleSubmitLocalModel}
            onStartOAuth={onboarding.handleStartOAuth}
            onFinish={onboarding.handleFinish}
            isWaitingForCode={onboarding.isWaitingForCode}
            onSubmitAuthCode={onboarding.handleSubmitAuthCode}
            onSubmitPiOAuthCode={onboarding.handleSubmitPiOAuthCode}
            onCancelOAuth={onboarding.handleCancelOAuth}
            copilotDeviceCode={onboarding.copilotDeviceCode}
            onBrowseGitBash={onboarding.handleBrowseGitBash}
            onUseGitBashPath={onboarding.handleUseGitBashPath}
            onRecheckGitBash={onboarding.handleRecheckGitBash}
            onClearError={onboarding.handleClearError}
          />
        </ModalProvider>
      </DismissibleLayerProvider>
    )
  }

  // Workspace picker — thin client with no workspace selected
  if (appState === 'workspace-picker') {
    return (
      <DismissibleLayerProvider>
        <ModalProvider>
          <WindowCloseHandler />
          <WorkspacePicker
            onSelectWorkspace={async (id) => {
              await window.electronAPI.switchWorkspace(id)
              setWindowWorkspaceId(id)
              setAppState('ready')
            }}
          />
        </ModalProvider>
      </DismissibleLayerProvider>
    )
  }

  // Ready state - main app with splash overlay during data loading
  return (
    <PlatformProvider actions={platformActions}>
    <ShikiThemeProvider shikiTheme={shikiTheme} revision={themeSnapshot.revision}>
      <ActionRegistryProvider>
      <FocusProvider>
        <DismissibleLayerProvider>
        <ModalProvider>
        <TooltipProvider delayDuration={0}>
        <NavigationProvider
          workspaceId={windowWorkspaceId}
          workspaceSlug={windowWorkspaceSlug}
          onSwitchWorkspaceBySlug={handleSwitchWorkspaceBySlug}
          onCreateSession={handleCreateSession}
          onInputChange={handleInputChange}
          getDraft={getDraft}
          onAutoDeleteEmptySession={handleAutoDeleteEmptySession}
          isReady={appState === 'ready'}
          isSessionsReady={sessionsLoaded}
          onInitialViewReady={markInitialViewReady}
          remoteWorkspaceId={windowRemoteWorkspaceId}
        >
          {/* Handle window close requests (X button, Cmd+W) - close modal first if open */}
          <WindowCloseHandler />

          {/*
            The app's single in-app confirmation surface: renderer-local
            `confirmDialog()` prompts, plus the server-requested ones the main
            process relays down from the `client:confirmDialog` capability.
            Mounted here (not in main.tsx) so it sits inside `ModalProvider` and
            Cmd+W closes the dialog before the window.
          */}
          <ConfirmDialogHost />

          {/* Main UI - always rendered, splash fades away to reveal it */}
          <div
            className="h-full flex flex-col text-foreground"
            style={{ paddingTop: 'var(--topbar-height)' }}
          >
            {showTransportConnectionBanner && connectionState && (
              <TransportConnectionBanner
                state={connectionState}
                onRetry={handleReconnectTransport}
              />
            )}
            <div className="flex-1 min-h-0">
              {sessionLoadError ? (
                <SessionLoadErrorScreen
                  message={sessionLoadError}
                  onRetry={() => { void loadSessionsFromServer() }}
                />
              ) : (
                <AppShell
                  contextValue={appShellContextValue}
                  menuNewChatTrigger={menuNewChatTrigger}
                  isFocusedMode={isFocusedMode}
                />
              )}
            </div>
            <ResetConfirmationDialog
              open={showResetDialog}
              onConfirm={executeReset}
              onCancel={() => setShowResetDialog(false)}
            />
          </div>

          {/* File preview overlay — rendered by the link interceptor when a previewable file is clicked */}
          {linkInterceptor.previewState && (
            <FilePreviewRenderer
              state={linkInterceptor.previewState}
              onClose={linkInterceptor.closePreview}
              isDark={isDark}
              onOpenFile={handleOpenFile}
              onOpenUrl={handleOpenUrl}
            />
          )}

          {/* Chat pop-outs (message / response / turn details) — read-only documents */}
          <MarkdownPopoutOverlay isDark={isDark} onOpenUrl={handleOpenUrl} onOpenFile={handleOpenFile} />

          {/* Documentation overlay — the target of every in-app help link */}
          <DocsOverlay />
          <RtkUpdatePrompt workspaceId={windowWorkspaceId} />
        </NavigationProvider>
        </TooltipProvider>
        </ModalProvider>
        </DismissibleLayerProvider>
      </FocusProvider>
      </ActionRegistryProvider>
    </ShikiThemeProvider>
    </PlatformProvider>
  )
}

/**
 * Component that handles window close requests.
 * Must be inside ModalProvider to access the modal registry.
 */
function WindowCloseHandler() {
  useWindowCloseHandler()
  return null
}

/** Global fallback uses exactly the same renderer and actions as Workbench. */
function FilePreviewRenderer({ state, onClose, isDark, onOpenFile, onOpenUrl }: {
  state: FilePreviewState
  onClose: () => void
  isDark: boolean
  onOpenFile: (path: string) => void
  onOpenUrl: (url: string) => void
}) {
  const { t } = useTranslation()
  return (
    <PreviewOverlay isOpen onClose={onClose} filePath={state.filePath} theme={isDark ? 'dark' : 'light'}
      typeBadge={{ icon: FileText, label: t('filePreview.preview'), variant: 'default' }}>
      <FilePreviewContent {...state} onFileClick={onOpenFile} onOpenUrl={onOpenUrl} />
    </PreviewOverlay>
  )
}
