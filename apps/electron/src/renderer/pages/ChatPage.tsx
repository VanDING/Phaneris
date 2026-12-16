/**
 * ChatPage
 *
 * Displays a single session's chat with a consistent PanelHeader.
 * Extracted from MainContentPanel for consistency with other pages.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { atom, useAtomValue, useSetAtom, useStore } from 'jotai'
import { selectAtom } from 'jotai/utils'
import { AlertCircle, Globe, Copy, RefreshCw, Link2Off, Info, Pencil, MoreHorizontal, Send, CloudUpload, X, ChevronUp, ChevronDown } from '@phaneris/ui/icons'
import { ChatDisplay, type ChatDisplayHandle } from '@/components/app-shell/ChatDisplay'
import { ResidentAssistantControls } from '@/components/resident-assistant/ResidentAssistantControls'
import { useFocusContext } from '@/context/FocusContext'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { SessionMenu } from '@/components/app-shell/SessionMenu'
import { SessionHeaderIconButton } from '@/components/app-shell/SessionHeaderIconButton'
import { SessionToolButtons } from '@/components/app-shell/SessionToolButtons'
import { COMPACT_CHAT_HEADER_WIDTH } from '@/components/app-shell/panel-constants'
import { CompactSessionMenu } from '@/components/app-shell/CompactSessionMenu'
import { SessionInfoPopover } from '@/components/app-shell/SessionInfoPopover'
import { InlineSessionTitle } from '@/components/chat/InlineSessionTitle'
import { RenameDialog } from '@/components/ui/rename-dialog'
import { collectShareMessages, type ShareMessage } from '@/lib/share-messages'
import { ShareSelectionContext } from '@phaneris/ui'
import { Button } from '@/components/ui/button'
import { DEFAULT_SHARE_OPTIONS, type ShareOptions } from '../../shared/share-image'
import '@/components/chat/share-images.css'
const SharePanel = React.lazy(() => import('@/components/chat/SharePanel'))
import { toast } from '@phaneris/ui/ui/toast'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { StyledDropdownMenuContent, StyledDropdownMenuItem, StyledDropdownMenuSeparator } from '@/components/ui/styled-dropdown'
import { useSurfacePresentation } from '@/context/SurfacePresentationContext'
import { useAppShellContext, usePendingPermission, usePendingCredential, usePendingQuestion, useSessionOptionsFor } from '@/context/AppShellContext'
import { rendererPerf } from '@/lib/perf'
import { navigate, routes } from '@/lib/navigate'
import { coerceInputText } from '@/lib/input-text'
import { deriveSessionMessagesLoadState, formatSessionLoadFailure } from '@/lib/session-load'
import { ensureSessionMessagesLoadedAtom, forceSessionMessagesReloadAtom, loadedSessionsAtom, sessionMetaMapAtom, sessionAtomFamily, loadSessionHistoryWindowAtom, sessionHistoryWindowsAtom } from '@/atoms/sessions'
import { chatFocusRequestAtom } from '@/atoms/content-panel-ui'
import { selectChatSession, equalChatSessions } from '@/lib/chat-session-view'
import { kanbanEditorTargetAtom } from '@/atoms/kanban'
import { getSessionTitle } from '@/utils/session'
// Model resolution: connection.defaultModel (no hardcoded defaults)
import { resolveEffectiveConnectionSlug, isSessionConnectionUnavailable } from '@config/llm-connections'
import { getModelDisplayName } from '@config/models'

export interface ChatPageProps {
  sessionId: string
}

const ChatPage = React.memo(function ChatPage({ sessionId }: ChatPageProps) {
  const { t } = useTranslation()
  // Diagnostic: mark when component runs
  React.useLayoutEffect(() => {
    rendererPerf.markSessionSwitch(sessionId, 'panel.mounted')
  }, [sessionId])

  const {
    activeWorkspaceId,
    llmConnections,
    workspaceDefaultLlmConnection,
    onSendMessage,
    onRetrySend,
    llmConnectionsLoaded,
    onOpenFile,
    onOpenUrl,
    workspaces,
    onRespondToPermission,
    onRespondToCredential,
    onRespondToAskUser,
    onMarkSessionRead,
    onMarkSessionUnread,
    onSetActiveViewingSession,
    getDraft,
    hydrateDraftAttachments,
    onInputChange,
    onAttachmentsChange,
    enabledSources,
    skills,
    plugins,
    onActivePluginChange,
    labels,
    onSessionLabelsChange,
    enabledModes,
    chatStarters,
    sessionStatuses,
    onSessionSourcesChange,
    onRenameSession,
    onFlagSession,
    onUnflagSession,
    onArchiveSession,
    onUnarchiveSession,
    onSessionStatusChange,
    onDeleteSession,
    isCompactMode,
    sessionListSearchQuery: listQuery,
    isSearchModeActive: listSearching,
    chatDisplayRef: listChatRef,
    onChatMatchInfoChange: onListMatchChange,
  } = useAppShellContext()
  const { trailingAction, onCloseSurface, leadingAction, isFocusedPanel, residentAssistantPresentation } = useSurfacePresentation()
  const [findOpen, setFindOpen] = React.useState(false)
  const [findQuery, setFindQuery] = React.useState('')
  const [findMatch, setFindMatch] = React.useState({ count: 0, index: 0 })
  const findInput = React.useRef<HTMLInputElement>(null)
  const assistantChatRef = React.useRef<ChatDisplayHandle>(null)
  const sessionListSearchQuery = residentAssistantPresentation ? findQuery : listQuery
  const isSearchModeActive = residentAssistantPresentation ? findOpen : listSearching
  const chatDisplayRef = residentAssistantPresentation ? assistantChatRef : listChatRef
  const onChatMatchInfoChange = residentAssistantPresentation ? setFindMatch : onListMatchChange
  const openFind = React.useCallback(() => {
    setFindOpen(true)
    requestAnimationFrame(() => { findInput.current?.focus(); findInput.current?.select() })
  }, [])
  const closeFind = () => { setFindOpen(false); setFindQuery('') }
  React.useEffect(() => {
    if (!residentAssistantPresentation) return
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'f') return
      if (!document.querySelector('#resident-assistant-surface [data-focus-zone="chat"]')?.getClientRects().length ||
          (event.target as Element)?.closest?.('[data-testid="file-reader"], [data-ca-annotation-island], [aria-modal="true"]')) return
      event.preventDefault()
      event.stopImmediatePropagation()
      openFind()
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  }, [residentAssistantPresentation, openFind])

  // Use the unified session options hook for clean access
  const {
    options: sessionOpts,
    setOption,
    setPermissionMode,
  } = useSessionOptionsFor(sessionId)

  // Search reads the live transcript; the normal buffered view need not render
  // invisible text deltas.
  const displaySessionAtom = React.useMemo(() => {
    const source = sessionAtomFamily(sessionId)
    return isSearchModeActive ? source : selectAtom(source, selectChatSession, equalChatSessions)
  }, [sessionId, isSearchModeActive])
  const session = useAtomValue(displaySessionAtom)

  // Track if messages are loaded for this session (for lazy loading)
  const loadedSessions = useAtomValue(loadedSessionsAtom)
  const messagesLoaded = loadedSessions.has(sessionId)
  const historyWindow = useAtomValue(sessionHistoryWindowsAtom).get(sessionId)
  const transcriptLoaded = messagesLoaded || !!historyWindow
  const chatFocusRequest = useAtomValue(chatFocusRequestAtom)

  // Check if session exists in metadata (for loading state detection)
  const sessionMetaMap = useAtomValue(sessionMetaMapAtom)
  const sessionMeta = sessionMetaMap.get(sessionId)
  const resident = (session?.sessionKind ?? sessionMeta?.sessionKind) === 'resident_assistant'
  const displayedPermissionMode = resident ? session?.workerPermissionMode ?? sessionMeta?.workerPermissionMode ?? sessionOpts.permissionMode : sessionOpts.permissionMode
  const changeExecutionMode = React.useCallback((mode: typeof displayedPermissionMode) => {
    if (resident && activeWorkspaceId) void window.electronAPI.changeResidentExecutionMode(activeWorkspaceId, mode).catch(error => toast.error(String(error)))
    else setPermissionMode(mode)
  }, [resident, activeWorkspaceId, setPermissionMode])
  const { focusZone } = useFocusContext()
  const focusedResidentOnEntry = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (!resident || !transcriptLoaded || !residentAssistantPresentation || focusedResidentOnEntry.current === sessionId) return
    if (isFocusedPanel === false) {
      focusedResidentOnEntry.current = sessionId
      return
    }
    const timer = window.setTimeout(() => {
      focusedResidentOnEntry.current = sessionId
      focusZone('chat', { intent: 'programmatic', moveFocus: true })
    }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200)
    return () => clearTimeout(timer)
  }, [resident, transcriptLoaded, residentAssistantPresentation, isFocusedPanel, sessionId, focusZone])

  // Fallback: ensure messages are loaded when session is viewed
  const ensureMessagesLoaded = useSetAtom(ensureSessionMessagesLoadedAtom)
  const loadHistoryWindow = useSetAtom(loadSessionHistoryWindowAtom)
  const forceMessagesReload = useSetAtom(forceSessionMessagesReloadAtom)
  const [messagesLoadError, setMessagesLoadError] = React.useState<string | null>(null)
  const [messagesRetrying, setMessagesRetrying] = React.useState(false)
  const autoForcedReloadSessionRef = React.useRef<string | null>(null)
  const needsFullHistory = (isSearchModeActive && (sessionListSearchQuery?.trim().length ?? 0) >= 2)
    || chatFocusRequest?.sessionId === sessionId
  const shouldForceInitialMessagesReload = React.useMemo(() => {
    const expectedMessageCount = session?.messageCount ?? sessionMeta?.messageCount ?? 0
    return messagesLoaded
      && !!session
      && (session.messages?.length ?? 0) === 0
      && (expectedMessageCount > 0 || !!session.lastFinalMessageId || !!sessionMeta?.lastFinalMessageId)
  }, [messagesLoaded, session, sessionMeta])

  React.useEffect(() => {
    let cancelled = false
    setMessagesLoadError(null)
    setMessagesRetrying(false)

    if (shouldForceInitialMessagesReload && autoForcedReloadSessionRef.current === sessionId) {
      setMessagesLoadError('Session messages are not available')
      return () => {
        cancelled = true
      }
    }

    const useForceReload = shouldForceInitialMessagesReload
    if (useForceReload) {
      autoForcedReloadSessionRef.current = sessionId
    }

    const load = useForceReload ? forceMessagesReload : needsFullHistory ? ensureMessagesLoaded : loadHistoryWindow
    const loadPromise = load(sessionId)

    loadPromise
      .then((loadedSession) => {
        if (!cancelled && !loadedSession) {
          setMessagesLoadError('Session messages are not available')
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setMessagesLoadError(formatSessionLoadFailure(error))
        }
      })

    return () => {
      cancelled = true
    }
  }, [sessionId, ensureMessagesLoaded, forceMessagesReload, loadHistoryWindow, needsFullHistory, shouldForceInitialMessagesReload])

  const loadEarlier = React.useCallback(async () => {
    try { await loadHistoryWindow(sessionId, true) }
    catch (error) { toast.error(formatSessionLoadFailure(error)) }
  }, [sessionId, loadHistoryWindow])

  const handleRetryMessagesLoad = React.useCallback(async () => {
    setMessagesLoadError(null)
    setMessagesRetrying(true)

    try {
      const loadedSession = await forceMessagesReload(sessionId)
      if (!loadedSession) {
        setMessagesLoadError('Session messages are not available')
      }
    } catch (error) {
      setMessagesLoadError(formatSessionLoadFailure(error))
    } finally {
      setMessagesRetrying(false)
    }
  }, [forceMessagesReload, sessionId])

  const messageLoadState = React.useMemo(() => deriveSessionMessagesLoadState({
    session,
    sessionMeta,
    messagesLoaded,
    loadError: messagesLoadError,
  }), [session, sessionMeta, messagesLoaded, messagesLoadError])

  // Perf: Mark when session data is available
  const sessionLoadedMarkedRef = React.useRef<string | null>(null)
  React.useLayoutEffect(() => {
    if (session && sessionLoadedMarkedRef.current !== sessionId) {
      sessionLoadedMarkedRef.current = sessionId
      rendererPerf.markSessionSwitch(sessionId, 'session.loaded')
    }
  }, [sessionId, session])

  // Track window focus state for marking session as read when app regains focus
  const [isWindowFocused, setIsWindowFocused] = React.useState(true)
  React.useEffect(() => {
    window.electronAPI.getWindowFocusState().then(setIsWindowFocused)
    const cleanup = window.electronAPI.onWindowFocusChange(setIsWindowFocused)
    return cleanup
  }, [])

  // Track which session user is viewing (for unread state machine).
  // This tells main process user is looking at this session, so:
  // 1. If not processing → clear hasUnread immediately
  // 2. If processing → when it completes, main process will clear hasUnread
  // The main process handles all the logic; we just report viewing state.
  React.useEffect(() => {
    if (session && isWindowFocused && isFocusedPanel !== false) {
      onSetActiveViewingSession(session.id)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id, isWindowFocused, isFocusedPanel, onSetActiveViewingSession])

  // Get pending permission, credential, and ask_user question for this session
  const pendingPermission = usePendingPermission(sessionId)
  const pendingCredential = usePendingCredential(sessionId)
  const pendingQuestion = usePendingQuestion(sessionId)

  // The input zone is the sole subscriber. Typing must not walk the transcript.
  // Keep the atom local to this page, including when two panes show one session.
  const draftStore = useStore()
  const inputDraft = React.useMemo(() => atom(coerceInputText(getDraft(sessionId))), [getDraft, sessionId])
  const setInputValue = useSetAtom(inputDraft)

  // Sync when draft is set externally (e.g., from notifications or shortcuts)
  // PERFORMANCE NOTE: This bounded polling (max 10 attempts × 50ms = 500ms)
  // handles external draft injection. Drafts use a ref for typing performance,
  // so they're not directly reactive. This polling only runs on session switch,
  // not continuously. Alternative: Add a Jotai atom for draft changes.
  React.useEffect(() => {
    let attempts = 0
    const maxAttempts = 10
    const interval = setInterval(() => {
      const currentDraft = coerceInputText(getDraft(sessionId))
      if (currentDraft !== draftStore.get(inputDraft) && currentDraft !== '') {
        setInputValue(currentDraft)
        clearInterval(interval)
      }
      attempts++
      if (attempts >= maxAttempts) {
        clearInterval(interval)
      }
    }, 50)

    return () => clearInterval(interval)
  }, [sessionId, getDraft, draftStore, inputDraft, setInputValue])

  // Listen for restore-input events (queued messages restored to input on abort)
  React.useEffect(() => {
    const handler = (e: Event) => {
      const { sessionId: targetId, text } = (e as CustomEvent).detail ?? {}
      if (targetId === sessionId) {
        const nextText = coerceInputText(text)
        setInputValue(nextText)
      }
    }
    window.addEventListener('craft:restore-input', handler)
    return () => window.removeEventListener('craft:restore-input', handler)
  }, [sessionId, setInputValue])

  const handleInputChange = React.useCallback((value: string) => {
    const nextText = coerceInputText(value)
    setInputValue(nextText)
    onInputChange(sessionId, nextText)
  }, [sessionId, onInputChange, setInputValue])

  // Attachments draft state — hydrated async from persisted refs on session switch.
  // `[]` is the safe default while hydration is in flight; FreeFormInput seeds its
  // local state from this prop and swaps in the restored list when ready.
  const [attachmentsValue, setAttachmentsValue] = React.useState<import('../../shared/types').FileAttachment[]>([])

  React.useEffect(() => {
    let cancelled = false
    setAttachmentsValue([])
    hydrateDraftAttachments(sessionId).then((atts) => {
      if (!cancelled) setAttachmentsValue(atts)
    })
    return () => { cancelled = true }
  }, [sessionId, hydrateDraftAttachments])

  const handleAttachmentsChange = React.useCallback((attachments: import('../../shared/types').FileAttachment[]) => {
    setAttachmentsValue(attachments)
    onAttachmentsChange(sessionId, attachments)
  }, [sessionId, onAttachmentsChange])

  // Session model change handler - persists per-session model and connection
  const handleModelChange = React.useCallback((model: string, connection?: string) => {
    if (activeWorkspaceId) {
      window.electronAPI.setSessionModel(sessionId, activeWorkspaceId, model, connection)
    }
  }, [sessionId, activeWorkspaceId])

  // Check if session's locked connection has been removed
  const connectionUnavailable = React.useMemo(() =>
    !!llmConnectionsLoaded && isSessionConnectionUnavailable(session?.llmConnection ?? sessionMeta?.llmConnection, llmConnections),
    [llmConnectionsLoaded, session?.llmConnection, sessionMeta?.llmConnection, llmConnections]
  )

  // Effective model for this session (session-specific or global fallback)
  const effectiveModel = React.useMemo(() => {
    if (session?.model) return session.model

    // When connection is unavailable, don't resolve through a different connection
    if (connectionUnavailable) return session?.model ?? ''

    const connectionSlug = resolveEffectiveConnectionSlug(
      session?.llmConnection, workspaceDefaultLlmConnection, llmConnections
    )
    const connection = connectionSlug ? llmConnections.find(c => c.slug === connectionSlug) : null

    return connection?.defaultModel ?? ''
  }, [session?.model, session?.llmConnection, workspaceDefaultLlmConnection, llmConnections, connectionUnavailable])

  // Working directory for this session
  const workingDirectory = session?.workingDirectory
  const activeWorkspace = React.useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) || null,
    [workspaces, activeWorkspaceId]
  )
  const handleWorkingDirectoryChange = React.useCallback(async (path: string) => {
    if (!session) return
    await window.electronAPI.sessionCommand(session.id, { type: 'updateWorkingDirectory', dir: path })
  }, [session])

  const handleOpenFile = React.useCallback(
    (path: string) => onOpenFile(path, sessionId),
    [onOpenFile, sessionId],
  )

  const handleOpenUrl = React.useCallback(
    (url: string) => {
      onOpenUrl(url)
    },
    [onOpenUrl]
  )

  // Perf: Mark when data is ready
  const dataReadyMarkedRef = React.useRef<string | null>(null)
  React.useLayoutEffect(() => {
    if (messageLoadState.messagesReady && session && dataReadyMarkedRef.current !== sessionId) {
      dataReadyMarkedRef.current = sessionId
      rendererPerf.markSessionSwitch(sessionId, 'data.ready')
    }
  }, [sessionId, messageLoadState.messagesReady, session])

  // Perf: Mark render complete after paint
  React.useEffect(() => {
    if (session) {
      const rafId = requestAnimationFrame(() => {
        rendererPerf.endSessionSwitch(sessionId)
      })
      return () => cancelAnimationFrame(rafId)
    }
  }, [sessionId, session])

  // Get display title for header - use getSessionTitle for consistent fallback logic with SessionList
  // Priority: name > first user message > preview > "New chat"
  const displayTitle = residentAssistantPresentation ? 'Phaneris' : resident ? t('residentAssistant.title') : session ? getSessionTitle(session) : (sessionMeta ? getSessionTitle(sessionMeta) : t('chat.session'))
  const isFlagged = session?.isFlagged || sessionMeta?.isFlagged || false
  const isArchived = session?.isArchived || sessionMeta?.isArchived || false
  const sharedUrl = session?.sharedUrl || sessionMeta?.sharedUrl || null
  const currentSessionStatus = session?.sessionStatus || sessionMeta?.sessionStatus || 'todo'
  const hasMessages = !!(session?.messages?.length || sessionMeta?.lastFinalMessageId)
  const hasUnreadMessages = sessionMeta
    ? !!(sessionMeta.lastFinalMessageId && sessionMeta.lastFinalMessageId !== sessionMeta.lastReadMessageId)
    : false
  // Use isAsyncOperationOngoing for shimmer effect (sharing, updating share, revoking, title regeneration)
  const isAsyncOperationOngoing = session?.isAsyncOperationOngoing || sessionMeta?.isAsyncOperationOngoing || false

  const isDesktopClient = window.electronAPI.getRuntimeEnvironment?.() === 'electron'
  const canShareImages = isDesktopClient && !!window.electronAPI.shareImages
  const [editingTitle, setEditingTitle] = React.useState(false)
  const [renameName, setRenameName] = React.useState('')
  const [shareSnapshot, setShareSnapshot] = React.useState<{
    sessionId: string; title: string; messages: ShareMessage[]; initialMessageId?: string
    modelName?: string; createdAt: number
  } | null>(null)
  const [shareSelected, setShareSelected] = React.useState<ReadonlySet<string>>(new Set())
  const [sharePreview, setSharePreview] = React.useState(false)
  const [shareOptions, setShareOptions] = React.useState<ShareOptions>(DEFAULT_SHARE_OPTIONS)
  const shareRoot = React.useRef<HTMLDivElement>(null)
  const [narrowHeader, setNarrowHeader] = React.useState(false)
  const bindChatRoot = React.useCallback((node: HTMLDivElement | null) => {
    shareRoot.current = node
    if (!node) return
    // The chat can narrow independently of the window when a workbench or peer chat opens.
    // The unpadded root reports its initial width after the rest of the chat
    // has mounted. Avoid forcing layout from the ref callback on every switch.
    const observer = new ResizeObserver(([entry]) => {
      if (entry && shareRoot.current === node) {
        setNarrowHeader(Math.round(entry.contentRect.width) < COMPACT_CHAT_HEADER_WIDTH)
      }
    })
    observer.observe(node)
    return () => { observer.disconnect(); shareRoot.current = null }
  }, [])
  const selectedShareMessages = React.useMemo(() => shareSnapshot?.messages.filter(message => shareSelected.has(message.id)) ?? [], [shareSnapshot, shareSelected])
  const shareSelection = React.useMemo(() => shareSnapshot ? {
    eligible: new Set(shareSnapshot.messages.map(message => message.id)), selected: shareSelected,
    onToggle: (id: string) => setShareSelected(previous => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    }),
  } : null, [shareSnapshot, shareSelected])
  React.useEffect(() => {
    if (!shareSnapshot || sharePreview) return
    const frame = requestAnimationFrame(() => {
      const target = shareSnapshot.initialMessageId
        ? shareRoot.current?.querySelector<HTMLInputElement>(`[data-share-select-id="${CSS.escape(shareSnapshot.initialMessageId)}"] input`)
        : shareRoot.current?.querySelector<HTMLButtonElement>('.share-selection-actions button')
      target?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [shareSnapshot, sharePreview])
  const shareOrigin = React.useRef<HTMLElement | null>(null)
  const shareModelName = React.useMemo(() => {
    if (!effectiveModel) return undefined
    const connectionSlug = resolveEffectiveConnectionSlug(
      session?.llmConnection, workspaceDefaultLlmConnection, llmConnections,
    )
    const connection = connectionSlug ? llmConnections.find(item => item.slug === connectionSlug) : null
    const entry = connection?.models?.find(model => (typeof model === 'string' ? model : model.id) === effectiveModel)
    if (entry && typeof entry !== 'string' && entry.name) {
      return entry.name.replace(/\s*\((?:latest|default)\)\s*$/i, '').trim()
    }
    return getModelDisplayName(effectiveModel)
  }, [effectiveModel, session?.llmConnection, workspaceDefaultLlmConnection, llmConnections])
  const shareContext = React.useRef({
    session, sessionId, displayTitle, messagesReady: messageLoadState.messagesReady,
    modelName: shareModelName, createdAt: session?.createdAt ?? sessionMeta?.createdAt ?? Date.now(),
  })
  shareContext.current = {
    session, sessionId, displayTitle, messagesReady: messageLoadState.messagesReady,
    modelName: shareModelName, createdAt: session?.createdAt ?? sessionMeta?.createdAt ?? Date.now(),
  }
  const handleRename = React.useCallback(() => { setRenameName(displayTitle); setEditingTitle(true) }, [displayTitle])
  React.useEffect(() => { setEditingTitle(false); setShareSnapshot(null); setSharePreview(false); setShareSelected(new Set()) }, [sessionId])
  const openImageShare = React.useCallback(async (initialMessageId?: string) => {
    const { session, sessionId, displayTitle, messagesReady, modelName, createdAt } = shareContext.current
    if (!session || !messagesReady) return
    const complete = await ensureMessagesLoaded(sessionId).catch(error => {
      toast.error(formatSessionLoadFailure(error))
      return null
    })
    if (!complete || shareContext.current.sessionId !== sessionId || !shareRoot.current) return
    const messages = collectShareMessages(complete.messages, !!complete.isProcessing)
    if (!messages.length) return
    shareOrigin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setShareSnapshot({ sessionId, title: displayTitle, messages, modelName, createdAt,
      initialMessageId: messages.some(message => message.id === initialMessageId) ? initialMessageId : undefined })
    setShareSelected(new Set(messages.some(message => message.id === initialMessageId) ? [initialMessageId!] : []))
    setSharePreview(false)
    setShareOptions(DEFAULT_SHARE_OPTIONS)
  }, [ensureMessagesLoaded])
  const closeImageShare = React.useCallback(() => {
    setShareSnapshot(null)
    setSharePreview(false)
    setShareSelected(new Set())
    requestAnimationFrame(() => shareOrigin.current?.focus({ preventScroll: true }))
  }, [])
  React.useEffect(() => {
    if (!shareSnapshot || sharePreview) return
    const node = shareRoot.current
    if (!node) return
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) { event.preventDefault(); closeImageShare() }
    }
    node.addEventListener('keydown', escape)
    return () => node.removeEventListener('keydown', escape)
  }, [shareSnapshot, sharePreview, closeImageShare])

  const handleFlag = React.useCallback(() => {
    onFlagSession(sessionId)
  }, [sessionId, onFlagSession])

  const handleUnflag = React.useCallback(() => {
    onUnflagSession(sessionId)
  }, [sessionId, onUnflagSession])

  const handleArchive = React.useCallback(() => {
    onArchiveSession(sessionId)
  }, [sessionId, onArchiveSession])

  const handleUnarchive = React.useCallback(() => {
    onUnarchiveSession(sessionId)
  }, [sessionId, onUnarchiveSession])

  const handleMarkUnread = React.useCallback(() => {
    onMarkSessionUnread(sessionId)
  }, [sessionId, onMarkSessionUnread])

  const handleSessionStatusChange = React.useCallback((state: string) => {
    onSessionStatusChange(sessionId, state)
  }, [sessionId, onSessionStatusChange])

  const handleLabelsChange = React.useCallback((newLabels: string[]) => {
    onSessionLabelsChange?.(sessionId, newLabels)
  }, [sessionId, onSessionLabelsChange])

  // Task orchestrator sessions (spec-backed, top-level) get an "Edit task" header action
  // that opens the board's full-pane Task editor prefilled from task.yaml — the same
  // surface as creation, so goal/acceptance criteria/subtasks can change and the whole
  // task can be re-run (Save & Run mints a fresh Conductor run).
  const taskSlug = sessionMeta?.taskSlug
  const isTaskOrchestrator = !!taskSlug && !sessionMeta?.parentSessionId
  const setKanbanEditorTarget = useSetAtom(kanbanEditorTargetAtom)
  const handleEditTask = React.useCallback(() => {
    if (!taskSlug) return
    setKanbanEditorTarget({
      mode: 'edit',
      sessionId,
      taskSlug,
      initialTitle: sessionMeta ? getSessionTitle(sessionMeta) : undefined,
    })
    navigate(routes.view.kanban())
  }, [taskSlug, sessionId, sessionMeta, setKanbanEditorTarget])

  const handleDelete = React.useCallback(async () => {
    await onDeleteSession(sessionId)
  }, [sessionId, onDeleteSession])

  const handleOpenInNewWindow = React.useCallback(async () => {
    const route = routes.view.allSessions(sessionId)
    const separator = route.includes('?') ? '&' : '?'
    const url = `phaneris://${route}${separator}window=focused`
    try {
      await window.electronAPI?.openUrl(url)
    } catch (error) {
      console.error('[ChatPage] openUrl failed:', error)
    }
  }, [sessionId])

  // Published-share handlers
  const handleOpenInBrowser = React.useCallback(() => {
    if (sharedUrl) window.electronAPI.openUrl(sharedUrl)
  }, [sharedUrl])

  const handleCopyLink = React.useCallback(async () => {
    if (sharedUrl) {
      await navigator.clipboard.writeText(sharedUrl)
      toast.success(t('toast.linkCopied'))
    }
  }, [sharedUrl, t])

  const handleUpdateShare = React.useCallback(async () => {
    const result = await window.electronAPI.sessionCommand(sessionId, { type: 'updateShare' }) as { success: boolean; error?: string } | undefined
    if (result?.success) {
      toast.success(t('chat.shareUpdated'))
    } else {
      toast.error(t('chat.failedToUpdateShare'), { description: result?.error })
    }
  }, [sessionId, t])

  const handleRevokeShare = React.useCallback(async () => {
    const result = await window.electronAPI.sessionCommand(sessionId, { type: 'revokeShare' }) as { success: boolean; error?: string } | undefined
    if (result?.success) {
      toast.success(t('chat.sharingStopped'))
    } else {
      toast.error(t('chat.failedToStopSharing'), { description: result?.error })
    }
  }, [sessionId, t])

  // Published-share options. Sharing to the hosted viewer is closed in this
  // build, so there is no create-share entry — and no header button at all
  // unless the session already carries a publication worth managing.
  const sharedLinkItems = sharedUrl && <>
          <StyledDropdownMenuItem onClick={handleOpenInBrowser}>
            <Globe className="h-3.5 w-3.5" />
            <span className="flex-1">{t('sessionMenu.openInBrowser')}</span>
          </StyledDropdownMenuItem>
          <StyledDropdownMenuItem onClick={handleCopyLink}>
            <Copy className="h-3.5 w-3.5" />
            <span className="flex-1">{t('sessionMenu.copyLink')}</span>
          </StyledDropdownMenuItem>
          <StyledDropdownMenuItem onClick={handleUpdateShare}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="flex-1">{t('sessionMenu.updateShare')}</span>
          </StyledDropdownMenuItem>
          <StyledDropdownMenuSeparator />
          <StyledDropdownMenuItem onClick={handleRevokeShare} variant="destructive">
            <Link2Off className="h-3.5 w-3.5" />
            <span className="flex-1">{t('sessionMenu.stopSharing')}</span>
          </StyledDropdownMenuItem>
  </>
  const shareButton = sharedLinkItems && <DropdownMenu>
    <DropdownMenuTrigger asChild><SessionHeaderIconButton tooltip={t('sessionMenu.shared')}><CloudUpload /></SessionHeaderIconButton></DropdownMenuTrigger>
    <StyledDropdownMenuContent align="end" sideOffset={8}>{sharedLinkItems}</StyledDropdownMenuContent>
  </DropdownMenu>

  const compactInfoButton = React.useMemo(() => {
    if (!isCompactMode || !sessionMeta) return undefined

    return (
      <SessionInfoPopover
        sessionId={sessionId}
        sessionFolderPath={session?.sessionFolderPath}
        presentation="drawer"
        trigger={(
          <SessionHeaderIconButton tooltip={t('chat.sessionInfo')}><Info /></SessionHeaderIconButton>
        )}
      />
    )
  }, [isCompactMode, sessionId, session?.sessionFolderPath, sessionMeta, t])

  // Pencil opens the Task editor for orchestrator sessions; rendered before the
  // share/info action. The slot div has no gap of its own, so compose with one here.
  const editTaskButton = React.useMemo(() => {
    if (!isTaskOrchestrator) return undefined
    return (
      <SessionHeaderIconButton tooltip={t('kanban.editTask')} onClick={handleEditTask}><Pencil /></SessionHeaderIconButton>
    )
  }, [isTaskOrchestrator, handleEditTask, t])

  const primaryHeaderAction = isCompactMode ? compactInfoButton : shareButton
  const legacyHeaderActions = editTaskButton ? (
    <div className="flex items-center gap-1">
      {editTaskButton}
      {primaryHeaderAction}
    </div>
  ) : primaryHeaderAction

  // Build title menu content for chat sessions using shared SessionMenu.
  // Desktop uses Radix DropdownMenu via PanelHeader; compact mode uses a
  // vaul Drawer (CompactSessionMenu) so submenus aren't clipped by the
  // panel container query on narrow viewports.
  const titleMenu = React.useMemo(() => (!resident && sessionMeta && (!isCompactMode || isDesktopClient)) ? (
    <SessionMenu
      item={sessionMeta}
      sessionStatuses={sessionStatuses ?? []}
      labels={labels ?? []}
      onLabelsChange={handleLabelsChange}
      onRename={handleRename}
      onFlag={handleFlag}
      onUnflag={handleUnflag}
      onArchive={handleArchive}
      onUnarchive={handleUnarchive}
      onMarkUnread={handleMarkUnread}
      onSessionStatusChange={handleSessionStatusChange}
      onOpenInNewWindow={handleOpenInNewWindow}
      onDelete={handleDelete}
    />
  ) : null, [
    resident,
    sessionMeta,
    isCompactMode,
    isDesktopClient,
    sessionStatuses,
    labels,
    handleLabelsChange,
    handleRename,
    handleFlag,
    handleUnflag,
    handleArchive,
    handleUnarchive,
    handleMarkUnread,
    handleSessionStatusChange,
    handleOpenInNewWindow,
    handleDelete,
  ])

  const compactTitleMenu = React.useMemo(() => (!resident && sessionMeta && isCompactMode) ? (
    <CompactSessionMenu
      title={displayTitle}
      isRegeneratingTitle={isAsyncOperationOngoing}
      item={sessionMeta}
      sessionStatuses={sessionStatuses ?? []}
      labels={labels ?? []}
      onLabelsChange={handleLabelsChange}
      onRename={handleRename}
      onFlag={handleFlag}
      onUnflag={handleUnflag}
      onArchive={handleArchive}
      onUnarchive={handleUnarchive}
      onMarkUnread={handleMarkUnread}
      onSessionStatusChange={handleSessionStatusChange}
      onOpenInNewWindow={handleOpenInNewWindow}
      onDelete={handleDelete}
    />
  ) : null, [
    resident,
    sessionMeta,
    isCompactMode,
    displayTitle,
    isAsyncOperationOngoing,
    sessionStatuses,
    labels,
    handleLabelsChange,
    handleRename,
    handleFlag,
    handleUnflag,
    handleArchive,
    handleUnarchive,
    handleMarkUnread,
    handleSessionStatusChange,
    handleOpenInNewWindow,
    handleDelete,
  ])

  const inlineTitle = isDesktopClient && !resident ? (
    <InlineSessionTitle title={displayTitle} editing={editingTitle} onEditingChange={setEditingTitle}
      onRename={name => onRenameSession(sessionId, name)} />
  ) : undefined
  const legacyRenameDialog = !isDesktopClient && <RenameDialog open={editingTitle} onOpenChange={setEditingTitle}
    title={t('chat.renameSession')} value={renameName} onValueChange={setRenameName} placeholder={t('chat.enterSessionName')}
    onSubmit={() => {
      if (renameName.trim() && renameName.trim() !== displayTitle) onRenameSession(sessionId, renameName.trim())
      setEditingTitle(false)
    }} />
  const imageShareButton = canShareImages && <SessionHeaderIconButton tooltip={t('chat.imageShare.share')} aria-pressed={!!shareSnapshot}
    disabled={!messageLoadState.messagesReady || !session?.messages.length} onClick={() => shareSnapshot ? closeImageShare() : openImageShare()}>
    <Send />
  </SessionHeaderIconButton>
  const headerActions = narrowHeader ? <DropdownMenu>
    <DropdownMenuTrigger asChild><SessionHeaderIconButton data-testid="session-header-overflow" tooltip={t('common.moreActions')}><MoreHorizontal /></SessionHeaderIconButton></DropdownMenuTrigger>
    <StyledDropdownMenuContent align="end" sideOffset={8} onCloseAutoFocus={event => { if (editingTitle) event.preventDefault() }}>
      {resident && activeWorkspaceId ? <ResidentAssistantControls workspaceId={activeWorkspaceId} onFind={openFind} menu /> : <SessionToolButtons sessionId={sessionId} menu />}
      {canShareImages && <StyledDropdownMenuItem disabled={!messageLoadState.messagesReady || !session?.messages.length} onClick={() => shareSnapshot ? closeImageShare() : openImageShare()}>
        <Send />{t('chat.imageShare.share')}
      </StyledDropdownMenuItem>}
      {sharedLinkItems}
      {titleMenu && <><StyledDropdownMenuSeparator />{titleMenu}</>}
      {isTaskOrchestrator && <StyledDropdownMenuItem onClick={handleEditTask}><Pencil />{t('kanban.editTask')}</StyledDropdownMenuItem>}
      {isCompactMode && compactInfoButton}
      {onCloseSurface && <><StyledDropdownMenuSeparator /><StyledDropdownMenuItem onClick={onCloseSurface}><X />{t('common.close')}</StyledDropdownMenuItem></>}
    </StyledDropdownMenuContent>
  </DropdownMenu> : resident && activeWorkspaceId ? <div className="flex items-center gap-1"><ResidentAssistantControls workspaceId={activeWorkspaceId} onFind={openFind} />{imageShareButton || shareButton}</div> : isDesktopClient && !resident ? (
    <div className="flex items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SessionHeaderIconButton tooltip={t('chat.imageShare.more')}><MoreHorizontal aria-hidden="true" /></SessionHeaderIconButton>
        </DropdownMenuTrigger>
        <StyledDropdownMenuContent align="end" sideOffset={8} onCloseAutoFocus={event => { if (editingTitle) event.preventDefault() }}>
          {titleMenu}
          {isTaskOrchestrator && <><StyledDropdownMenuSeparator /><StyledDropdownMenuItem onClick={handleEditTask}><Pencil className="w-3.5 h-3.5" />{t('kanban.editTask')}</StyledDropdownMenuItem></>}
          {isCompactMode && compactInfoButton}
        </StyledDropdownMenuContent>
      </DropdownMenu>
      <SessionToolButtons sessionId={sessionId} />
      {imageShareButton}
    </div>
  ) : !resident ? (
    <div className="flex items-center gap-1">
      <SessionToolButtons sessionId={sessionId} />
      {legacyHeaderActions}
    </div>
  ) : legacyHeaderActions
  const pageChrome = residentAssistantPresentation
    ? <><div className="resident-conversation-actions gap-1">{headerActions}{!narrowHeader && trailingAction}</div>
        {findOpen && <div role="search" className={'flex shrink-0 items-center gap-1 border-b py-1 pl-3 ' + (narrowHeader ? 'pr-12' : 'pr-44')}>
          <input ref={findInput} type="search" className="craft-control min-w-0 flex-1 rounded-control bg-transparent px-2 text-body"
            aria-label={t('fileReader.findInChat')} placeholder={t('fileReader.findInChat')} value={findQuery}
            onChange={e => setFindQuery(e.target.value)} onKeyDown={e => {
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind() }
              else if (e.key === 'Enter') { e.preventDefault(); if (e.shiftKey) assistantChatRef.current?.goToPrevMatch(); else assistantChatRef.current?.goToNextMatch() }
            }} />
          <span aria-live="polite" className="text-meta tabular-nums text-muted-foreground">{findMatch.count ? findMatch.index + 1 : 0}/{findMatch.count}</span>
          <SessionHeaderIconButton tooltip={t('shortcuts.action.prevSearchMatch')} disabled={!findMatch.count || findMatch.index <= 0} onClick={() => assistantChatRef.current?.goToPrevMatch()}><ChevronUp /></SessionHeaderIconButton>
          <SessionHeaderIconButton tooltip={t('shortcuts.action.nextSearchMatch')} disabled={findMatch.index >= findMatch.count - 1} onClick={() => assistantChatRef.current?.goToNextMatch()}><ChevronDown /></SessionHeaderIconButton>
          <SessionHeaderIconButton tooltip={t('common.close')} onClick={closeFind}><X /></SessionHeaderIconButton>
        </div>}</>
    : <PanelHeader title={displayTitle} titleContent={inlineTitle} titleAlignment={isDesktopClient || (isCompactMode && !resident) ? "start" : "center"} titleMenu={isDesktopClient ? undefined : titleMenu} compactTitleMenu={isDesktopClient ? undefined : compactTitleMenu} leadingAction={leadingAction} actions={headerActions} trailingAction={narrowHeader ? false : trailingAction} isRegeneratingTitle={isAsyncOperationOngoing} className={resident ? undefined : "gap-1"} />

  const sharedChatProps = {
    onOpenFile: handleOpenFile,
    onOpenUrl: handleOpenUrl,
    currentModel: effectiveModel,
    onModelChange: handleModelChange,
    onRespondToPermission: onRespondToPermission,
    onRespondToCredential: onRespondToCredential,
    onRespondToAskUser: onRespondToAskUser,
    thinkingLevel: sessionOpts.thinkingLevel,
    onThinkingLevelChange: (level) => setOption('thinkingLevel', level),
    permissionMode: displayedPermissionMode,
    previousPermissionMode: sessionOpts.previousPermissionMode,
    onPermissionModeChange: changeExecutionMode,
    enabledModes: enabledModes,
    inputDraft,
    onInputChange: handleInputChange,
    attachmentsValue: attachmentsValue,
    onAttachmentsChange: handleAttachmentsChange,
    sources: enabledSources,
    skills: skills,
    chatStarters: chatStarters,
    plugins: plugins,
    sessionStatuses: sessionStatuses,
    onSessionStatusChange: handleSessionStatusChange,
    workspaceId: activeWorkspaceId || undefined,
    onSourcesChange: (slugs) => onSessionSourcesChange?.(sessionId, slugs),
    onWorkingDirectoryChange: handleWorkingDirectoryChange,
    messagesLoading: messageLoadState.messagesLoading || (messagesRetrying && !messageLoadState.messagesReady)
      || (chatFocusRequest?.sessionId === sessionId && !messagesLoaded && !messagesLoadError),
    messagesLoadError: messageLoadState.error,
    messagesRetrying: messagesRetrying,
    onRetryMessagesLoad: handleRetryMessagesLoad,
    searchQuery: needsFullHistory && !messagesLoaded ? '' : sessionListSearchQuery,
    onLoadEarlier: historyWindow?.older && !needsFullHistory ? loadEarlier : undefined,
    isSearchModeActive: isSearchModeActive,
    onMatchInfoChange: onChatMatchInfoChange,
    connectionUnavailable: connectionUnavailable,
    onRetrySend: onRetrySend ? (inputId: string) => onRetrySend(sessionId, inputId) : undefined,
    compactMode: Boolean(isCompactMode),
    enableCompactModelPicker: Boolean(isCompactMode),
  } satisfies Partial<React.ComponentProps<typeof ChatDisplay>>

  // Handle missing session - loading or deleted
  if (!session) {
    if (sessionMeta) {
      // Session exists in metadata but not loaded yet - show loading state
      const skeletonSession = {
        id: sessionMeta.id,
        workspaceId: sessionMeta.workspaceId,
        workspaceName: '',
        name: sessionMeta.name,
        preview: sessionMeta.preview,
        lastMessageAt: sessionMeta.lastMessageAt || 0,
        messages: [],
        isProcessing: sessionMeta.isProcessing || false,
        isFlagged: sessionMeta.isFlagged,
        workingDirectory: sessionMeta.workingDirectory,
        enabledSourceSlugs: sessionMeta.enabledSourceSlugs,
      }

      return (
        <>
          {legacyRenameDialog}
          <div ref={bindChatRoot} className="h-full flex flex-col relative" data-resident-presentation={residentAssistantPresentation || undefined}>
            {pageChrome}
            <div className="flex-1 flex flex-col min-h-0">
              <ChatDisplay
                {...sharedChatProps}
                ref={chatDisplayRef}
                session={skeletonSession}
                onSendMessage={(message, attachments, skillSlugs, inputId, readerFollowUps) => onSendMessage(sessionId, message, attachments, skillSlugs, undefined, inputId, readerFollowUps)}

                pendingPermission={undefined}
                pendingCredential={undefined}
                pendingQuestion={undefined}
                workingDirectory={sessionMeta.workingDirectory}
              />
            </div>
          </div>
        </>
      )
    }

    // Session truly doesn't exist
    return (
      <div className="h-full flex flex-col relative">
        {residentAssistantPresentation ? pageChrome : <PanelHeader title={t('chat.session')} leadingAction={leadingAction} trailingAction={trailingAction} />}
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-muted-foreground">
          <AlertCircle className="h-10 w-10" />
          <p className="text-body">{t('chat.sessionNoLongerExists')}</p>
        </div>
      </div>
    )
  }

  return (
    <>
      <ShareSelectionContext.Provider value={shareSelection}>
      <div ref={bindChatRoot} data-session-kind={resident ? 'resident_assistant' : undefined} data-resident-presentation={residentAssistantPresentation || undefined} className="h-full flex flex-col relative">
        <div className="h-full flex flex-col min-h-0" inert={sharePreview ? true : undefined}>
        {pageChrome}
        <div className="flex-1 flex flex-col min-h-0">
          <ChatDisplay
            {...sharedChatProps}
            ref={chatDisplayRef}
            session={session}
            onShareMessage={canShareImages ? openImageShare : undefined}
            shareSelectionBar={shareSnapshot && <footer className="share-selection-bar" aria-label={t('chat.imageShare.select')}>
              <span className="text-label font-medium tabular-nums" aria-live="polite">{t('chat.imageShare.selected', { count: shareSelected.size })}</span>
              <div className="share-selection-actions">
                <Button variant="ghost" size="sm" onClick={() => setShareSelected(new Set(shareSnapshot.messages.map(message => message.id)))}>{t('chat.imageShare.all')}</Button>
                <Button variant="ghost" size="sm" onClick={() => setShareSelected(new Set())}>{t('chat.imageShare.clear')}</Button>
                <Button variant="ghost" size="sm" onClick={closeImageShare}>{t('common.cancel')}</Button>
                <Button size="sm" disabled={!shareSelected.size} onClick={() => setSharePreview(true)}>{t('chat.imageShare.preview')}</Button>
              </div>
            </footer>}
            onSendMessage={(message, attachments, skillSlugs, inputId, readerFollowUps) => {
              if (session) {
                return onSendMessage(session.id, message, attachments, skillSlugs, undefined, inputId, readerFollowUps)
              }
            }}

            pendingPermission={pendingPermission}
            pendingCredential={pendingCredential}
            pendingQuestion={pendingQuestion}
            activePlugin={session?.activePlugin}
            onActivePluginChange={(name) => onActivePluginChange?.(sessionId, name)}
            labels={labels}
            onLabelsChange={(newLabels) => onSessionLabelsChange?.(sessionId, newLabels)}
            workingDirectory={workingDirectory}
            sessionFolderPath={session?.sessionFolderPath}
          />
        </div>
        </div>
        {shareSnapshot?.sessionId === sessionId && sharePreview && (
          <React.Suspense fallback={<div className="absolute inset-0 bg-background" aria-busy="true" />}>
            <SharePanel {...shareSnapshot} messages={selectedShareMessages} options={shareOptions} onOptionsChange={setShareOptions} onBack={() => setSharePreview(false)} onClose={closeImageShare} />
          </React.Suspense>
        )}
      </div>
      </ShareSelectionContext.Provider>
      {legacyRenameDialog}
    </>
  )
})

export default ChatPage
