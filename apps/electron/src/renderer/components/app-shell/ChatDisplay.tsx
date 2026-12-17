import { FileReadingScope } from '@/components/content-panels/FileReadingScope'
import { getMessageStructureSource, userMessageText } from '@phaneris/core/utils'
import type { MessageReference } from '@phaneris/core/types'
import { useSessionCacheReader } from '@/hooks/useSessionCacheReader'
import { useInputPreferences } from '@/hooks/useInputPreferences'
import * as React from "react"
import { useTranslation } from "react-i18next"
import { useEffect, useState, useMemo, useCallback } from "react"
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleAlert,
  ExternalLink,
  Info,
  X,
} from "@phaneris/ui/icons"
import { motion, AnimatePresence } from "motion/react"
import { MOTION_DURATION, MOTION_EASE } from '@phaneris/ui/motion'
import { useScrollBehavior } from '@phaneris/ui/scroll-intent'
import { toast } from '@phaneris/ui/ui/toast'
import { useAtom, useSetAtom, useStore, type Atom } from "jotai"

import { ScrollArea } from "@/components/ui/scroll-area"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { isChatAtBottom, observeChatScrollAnchor } from '@/lib/chat-scroll-anchor'
import { contextBadgeUsage } from '@/lib/context-usage'
import { Markdown, CollapsibleMarkdownProvider, StreamingMarkdown, type RenderMode } from "@/components/markdown"
import { ContentSwap } from "@/components/ui/content-swap"
import {
  InlineExpand,
  Spinner,
  ThinkingIndicator,
  parseReadResult,
  parseBashResult,
  parseGrepResult,
  parseGlobResult,
  type ActivityItem,
} from "@phaneris/ui"
import { AssistantDispatchReceipt } from '@phaneris/ui/chat'
import type { AssistantTaskDispatch } from '@phaneris/core/types'
import { useFocusZone } from "@/hooks/keyboard"
import { useTheme } from "@/hooks/useTheme"
import type { Session, Message, FileAttachment, StoredAttachment, PermissionRequest, CredentialRequest, CredentialResponse, AskUserRequest, AskUserResponse, LoadedSource, LoadedSkill } from "../../../shared/types"
import type { PermissionMode } from "@phaneris/shared/agent/modes"
import type { ThinkingLevel } from "@phaneris/shared/agent/thinking-levels"
import {
  TurnCard,
  UserMessageBubble,
  groupImmutableMessagesByTurn,
  reuseStableTurns,
  getAssistantTurnUiKey,
  asRecord,
  getAnnotationNoteText,
  isAnnotationFollowUpSent,
  extractAnnotationSelectedText,
  normalizeFollowUpText,
  type Turn,
  type AssistantTurn,
  type UserTurn,
  type SystemTurn,
  type AuthRequestTurn,
} from "@phaneris/ui"
import { MemoizedAuthRequestCard } from "@/components/chat/AuthRequestCard"
import { NewSessionLanding } from "@/components/chat/NewSessionLanding"
import { ChatStarters } from "@/components/chat/ChatStarters"
import { resolveChatStarterAction } from "@/lib/chat-starter-action"
import { ChatInputZone } from "./input/ChatInputZone"
import type { StructuredInputState, StructuredResponse, PermissionResponse, AdminApprovalResponse, QuestionResponse } from "./input"
import type { RichTextInputHandle } from "@/components/ui/rich-text-input"
import { useBackgroundTasks } from "@/hooks/useBackgroundTasks"
import { useTurnCardExpansion } from "@/hooks/useTurnCardExpansion"
import { useNavigation } from "@/context/NavigationContext"
import { useSurfacePresentation } from '@/context/SurfacePresentationContext'
import { useAppShellContext } from "@/context/AppShellContext"
import { navigate, routes } from "@/lib/navigate"
import { CHAT_LAYOUT } from "@/config/layout"
import { collectFileChangesFromActivities, getFirstFileChangeIdForActivity } from "@/lib/file-changes"
import { handleErrorMessageAction } from "./error-message-actions"
import { ErrorMessage } from './ChatErrorMessage'
import { SessionTurnIndicator, ScrollOnMount } from './ChatProcessingIndicator'
import {
  MAX_HIGHLIGHT_RANGES,
  applyHighlightRanges,
  clearHighlightRanges,
  collectHighlightRanges,
  getCSSHighlights,
} from './transcript-highlights'
import { MemoizedMessageBubble } from './ChatMessageBubble'
import { nextMatchIndex, previousMatchIndex } from './search-navigation'
import { openReaderAtom, type ReadingSnapshot } from "@/atoms/file-reader"
import { accessReaderDraftAtom, useReaderDrafts, type SavedFollowUpRequest } from '@/atoms/reader-follow-ups'
import { useImageActions } from '@/components/artifacts/useImageActions'
import { ReaderFollowUpMenu } from '@/components/content-panels/ReaderFollowUpMenu'
import { readerSourceLabel } from '@/components/content-panels/reader-selection'
import { useMessageAnnotationActions } from '@/hooks/useMessageAnnotationActions'
import type { FollowUpInputItem } from './input/FreeFormInput'
import { chatFocusRequestAtom } from "@/atoms/content-panel-ui"
import { residentNavigationAtom } from "@/components/resident-assistant/resident-navigation"
import { useOpenFileChanges } from "@/lib/panel-triggers"
import { useArtifacts } from "@/hooks/useArtifacts"
import type { ArtifactEventSnapshot } from '@phaneris/shared/artifacts/browser'
import { ArtifactTurnCards } from "@/components/artifacts/ArtifactTurnCards"
import { artifactEventsForTurn, imageActivitiesForTurn } from "@/components/artifacts/artifact-events"
import { dedupeArtifactPreviews } from "@/components/artifacts/artifact-preview-dedupe"

// ============================================================================
// CSS Custom Highlight API: the helper lives in transcript-highlights.ts
// ============================================================================

// ============================================================================
// (Overlay types removed — overlays converged into workbench panels, Task 10)
// ============================================================================

// ============================================================================
// History-turn paint containment
// ============================================================================

/**
 * Class extent for turns that carry `content-visibility: auto` (`historyStyle`).
 *
 * `content-visibility: auto` implies paint containment, which clips descendant
 * paint to the wrapper's padding box. Every card frame in the chat is drawn by
 * `--shadow-minimal` — a 1px OUTER ring (`0 0 0 1px var(--border)`) painted
 * outside the border box — so a wrapper with no horizontal/bottom padding
 * shaves that ring off its left, right and bottom edges. The top edge only
 * survives because the wrapper pads it (`pt-2`/`pt-4`).
 *
 * One pixel of padding plus a matching negative horizontal margin puts the ring
 * back inside the clip without moving the card box (same shadow-room trick as
 * ActiveOptionBadges). No negative vertical margins on purpose: they would
 * fight the turn list's `space-y-2.5` margins.
 */
const HISTORY_SHADOW_ROOM = 'px-px -mx-px pb-px'
/** Same, for wrappers that carry no vertical padding of their own (system / auth). */
const HISTORY_SHADOW_ROOM_BOXED = 'px-px -mx-px py-px'

function getTurnKey(turn: Turn): string {
  if (turn.type === 'user') return `user-${turn.message.id}`
  if (turn.type === 'system') return `system-${turn.message.id}`
  if (turn.type === 'auth-request') return `auth-${turn.message.id}`
  return `turn-${turn.turnId}-${turn.timestamp}`
}

interface ChatDisplayProps {
  onShareMessage?: (messageId: string) => void
  shareSelectionBar?: React.ReactNode
  session: Session | null
  onRetrySend?: (inputId: string) => Promise<boolean>
  onSendMessage: (message: string, attachments?: FileAttachment[], skillSlugs?: string[], inputId?: string, review?: import('@phaneris/shared/protocol').SubmittedReferences) => void | Promise<boolean | void>
  onOpenFile: (path: string) => void
  onOpenUrl: (url: string) => void
  // Model selection
  currentModel: string
  onModelChange: (model: string, connection?: string) => void
  // Connection selection (switchable while the session is idle)
  /** Callback when LLM connection changes (only works when session is empty) */

  /** Ref for the input, used for external focus control */
  textareaRef?: React.RefObject<RichTextInputHandle>
  /** When true, disables input (e.g., when agent needs activation) */
  disabled?: boolean
  /** Pending permission request for this session */
  pendingPermission?: PermissionRequest
  /** Callback to respond to permission request */
  onRespondToPermission?: (
    sessionId: string,
    requestId: string,
    allowed: boolean,
    alwaysAllow: boolean,
    options?: import('../../../shared/types').PermissionResponseOptions
  ) => void
  /** Pending credential request for this session */
  pendingCredential?: CredentialRequest
  /** Callback to respond to credential request */
  onRespondToCredential?: (sessionId: string, requestId: string, response: CredentialResponse) => void
  /** Pending ask_user question for this session (the agent is blocked on the answer) */
  pendingQuestion?: AskUserRequest
  /** Callback to answer or dismiss a pending question */
  onRespondToAskUser?: (sessionId: string, requestId: string, response: AskUserResponse) => void
  // Thinking level (session-level setting)
  /** Current thinking level ('off', 'think', 'max') */
  thinkingLevel?: ThinkingLevel
  /** Callback when thinking level changes */
  onThinkingLevelChange?: (level: ThinkingLevel) => void
  // Advanced options
  /** Current permission mode */
  permissionMode?: PermissionMode
  previousPermissionMode?: PermissionMode
  onPermissionModeChange?: (mode: PermissionMode) => void
  /** Enabled permission modes for Shift+Tab cycling */
  enabledModes?: PermissionMode[]
  // Input value preservation (controlled from parent)
  inputDraft?: Atom<string>
  /** Current input value - preserved across mode switches and conversation changes */
  inputValue?: string
  /** Callback when input value changes */
  onInputChange?: (value: string) => void
  /** Persisted attachment draft for this session (hydrated from disk in ChatPage) */
  attachmentsValue?: FileAttachment[]
  /** Callback when attachment draft changes (add, remove, clear on send) */
  onAttachmentsChange?: (attachments: FileAttachment[]) => void
  // Source selection
  /** Available sources (enabled only) */
  sources?: LoadedSource[]
  /** Callback when source selection changes. Awaitable so a caller can wait for
   * the server to apply the selection before acting on it (chat starters). */
  onSourcesChange?: (slugs: string[]) => void | Promise<void>
  // Skill selection (for @mentions)
  /** Available skills for @mention autocomplete */
  skills?: LoadedSkill[]
  /** Workspace-level prompt chips shown on the new-chat screen (max 3) */
  chatStarters?: Array<{ label: string; prompt: string }>
  // Plugin bundles (for the `/` menu roster)
  /** Installed plugin bundles for this workspace */
  plugins?: import('../../../shared/types').PluginSummary[]
  /** Plugin bundle active for this session (D12 single slot) */
  activePlugin?: string
  /** Activate a plugin bundle by name; null clears the slot */
  onActivePluginChange?: (pluginName: string | null) => void
  // Label selection (for #labels)
  /** Available label configs (tree) for label menu and badge display */
  labels?: import('@phaneris/shared/labels').LabelConfig[]
  /** Callback when labels change */
  onLabelsChange?: (labels: string[]) => void
  // State/status selection (for # menu and ActiveOptionBadges)
  /** Available workflow states */
  sessionStatuses?: import('@/config/session-status-config').SessionStatus[]
  /** Callback when session state changes */
  onSessionStatusChange?: (stateId: string) => void
  /** Workspace ID for loading skill icons */
  workspaceId?: string
  // Working directory (per session)
  /** Current working directory for this session */
  workingDirectory?: string
  /** Callback when working directory changes */
  onWorkingDirectoryChange?: (path: string) => void
  /** Session folder path (for "Reset to Session Root" option) */
  sessionFolderPath?: string
  // Lazy loading
  /** When true, messages are still loading - show spinner in messages area */
  messagesLoading?: boolean
  /** Message load failure shown instead of an infinite spinner */
  messagesLoadError?: string | null
  /** Whether a retry is currently in flight */
  messagesRetrying?: boolean
  /** Retry lazy-loading the session transcript */
  onRetryMessagesLoad?: () => void
  onLoadEarlier?: () => Promise<void>
  // Tutorial
  /** Disable send action (for tutorial guidance) */
  disableSend?: boolean
  // Search highlighting (from session list search)
  /** Search query for highlighting matches - passed from session list */
  searchQuery?: string
  /** Whether search mode is active (prevents focus stealing to chat input) */
  isSearchModeActive?: boolean
  /** Callback when match info changes - for immediate UI updates */
  onMatchInfoChange?: (info: { count: number; index: number; isHighlighting: boolean; sessionId: string | null }) => void
  // Compact mode (for EditPopover embedding and auto-compact / WebUI mobile)
  /** Enable compact mode - hides non-essential UI elements for popover embedding */
  compactMode?: boolean
  /**
   * When compactMode is true, enable the compact (drawer-based) model selector
   * next to the permission-mode pill. Defaults to false so EditPopover keeps
   * its current behavior; ChatPage opts in when in auto-compact / mobile.
   */
  enableCompactModelPicker?: boolean
  /** Custom placeholder for input (used in compact mode for edit context) */
  placeholder?: string | string[]
  /** Selects the empty prompt independently of the layout width. */
  variant?: 'conversation' | 'edit'
  /** When true, the session's locked connection has been removed - disables send and shows unavailable state */
  connectionUnavailable?: boolean
}

import {
  snapshotReferences,
  readerImageAttachments,
  truncateForChipTooltip,
  type PendingFollowUpAnnotation,
} from './ChatDisplay.follow-ups'

/**
 * Imperative handle exposed via forwardRef for navigation between matches
 */
export interface ChatDisplayHandle {
  goToNextMatch: () => void
  goToPrevMatch: () => void
  matchCount: number
  currentMatchIndex: number
  isHighlighting: boolean
}

/**
 * Processing status messages - cycles through these randomly
 * Inspired by Claude Code's playful status messages
 */


/**
 * ChatDisplay - Main chat interface for a selected session
 *
 * Structure:
 * - Session Header: Avatar + workspace name
 * - Messages Area: Scrollable list of MessageBubble components
 * - Input Area: Textarea + Send button
 *
 * Shows empty state when no session is selected
 */
export const ChatDisplay = React.forwardRef<ChatDisplayHandle, ChatDisplayProps>(function ChatDisplay({
  onShareMessage,
  shareSelectionBar,
  session,
  onSendMessage,
  onRetrySend,
  onOpenFile,
  onOpenUrl,
  currentModel,
  onModelChange,

  textareaRef: externalTextareaRef,
  disabled = false,
  pendingPermission,
  onRespondToPermission,
  pendingCredential,
  onRespondToCredential,
  pendingQuestion,
  onRespondToAskUser,
  // Thinking level
  thinkingLevel = 'medium',
  onThinkingLevelChange,
  // Advanced options
  permissionMode = 'ask',
  previousPermissionMode,
  onPermissionModeChange,
  enabledModes,
  // Input value preservation
  inputDraft,
  inputValue,
  onInputChange,
  attachmentsValue,
  onAttachmentsChange,
  // Sources
  sources,
  onSourcesChange,
  // Skills (for @mentions)
  skills,
  // Workspace prompt chips on the new-chat screen
  chatStarters,
  // Plugins (for the `/` menu roster)
  plugins,
  activePlugin,
  onActivePluginChange,
  // Labels (for #labels)
  labels,
  onLabelsChange,
  // States (for # menu and badge)
  sessionStatuses,
  onSessionStatusChange,
  workspaceId,
  // Working directory
  workingDirectory,
  onWorkingDirectoryChange,
  sessionFolderPath,
  // Lazy loading
  messagesLoading = false,
  messagesLoadError,
  messagesRetrying = false,
  onRetryMessagesLoad,
  onLoadEarlier,
  // Tutorial
  disableSend = false,
  // Search highlighting
  searchQuery: externalSearchQuery,
  isSearchModeActive = false,
  onMatchInfoChange,
  // Compact mode (for EditPopover embedding and auto-compact / WebUI mobile)
  compactMode = false,
  enableCompactModelPicker = false,
  placeholder,
  variant = 'conversation',
  // Connection unavailable
  connectionUnavailable = false,
}, ref) {
  useSessionCacheReader(session?.id)
  const store = useStore()
  const { t } = useTranslation()
  const [chatFocusRequest, setChatFocusRequest] = useAtom(chatFocusRequestAtom)
  const [focusedTrajectoryTurnKey, setFocusedTrajectoryTurnKey] = useState<string | null>(null)

  // Surface focus state gates auto-scroll and input focus while Workbench is active.
  const appShellContext = useAppShellContext()
  const isFocusedPanel = useSurfacePresentation().isFocusedPanel ?? true

  // Input is only disabled when explicitly disabled (e.g., agent needs activation)
  // User can type during streaming - submitting will stop the stream and send
  const isSelectingShare = !!shareSelectionBar
  const isInputDisabled = disabled || isSelectingShare
  const messagesEndRef = React.useRef<HTMLDivElement>(null)
  const scrollViewportRef = React.useRef<HTMLDivElement>(null)
  // Programmatic scrolls resolve their behavior through the shared policy so an
  // explicit `behavior` argument can never outrun `prefers-reduced-motion`.
  const scrollBehavior = useScrollBehavior()
  const prevSessionIdRef = React.useRef<string | null>(null)
  // Reverse pagination: show last N turns initially, load more on scroll up
  const TURNS_PER_PAGE = 20
  const INITIAL_TAIL_TURNS = 8
  const [fullPageSession, setFullPageSession] = useState<string>()
  // A null end follows the live tail. Explicit jumps open a page around the
  // target; manual scrolling can extend it in either direction without gaps.
  const [historyWindow, setHistoryWindow] = useState<{ sessionId?: string; start: number; end: number | null } | null>(null)
  const searchOrigin = React.useRef<{ sessionId?: string; window: typeof historyWindow; top: number; following: boolean; anchor?: string; offset: number } | null>(null)
  // Sticky-bottom: When true, auto-scroll on content changes. Toggled by user scroll behavior.
  const isStickToBottomRef = React.useRef(true)
  // Mirror isFocusedPanel into a ref so the ResizeObserver closure reads the latest value
  const isFocusedPanelRef = React.useRef(isFocusedPanel)
  isFocusedPanelRef.current = isFocusedPanel
  // Skip smooth scroll briefly after session switch (instant scroll already happened)
  const skipSmoothScrollUntilRef = React.useRef(0)
  // Track message commit boundaries so we can auto-scroll when a new user message
  // actually lands in state (important when attachments delay optimistic insertion).
  const prevLastMessageIdRef = React.useRef<string | null>(null)
  const prevMessageCountRef = React.useRef(0)
  const prevSessionIdForCommitScrollRef = React.useRef<string | null>(null)
  const internalTextareaRef = React.useRef<RichTextInputHandle>(null)
  const textareaRef = externalTextareaRef || internalTextareaRef
  const { sendMessageKey } = useInputPreferences()
  const [openAnnotationRequest, setOpenAnnotationRequest] = React.useState<{
    messageId: string
    annotationId: string
    mode: 'view' | 'edit'
    anchorX?: number
    anchorY?: number
    nonce: number
  } | null>(null)
  const followUpOpenNonceRef = React.useRef(0)

  // Navigation for session branching
  const { navigate } = useNavigation()
  const openDispatchedSession = useCallback((task: AssistantTaskDispatch) => {
    setChatFocusRequest({ sessionId: task.sessionId, messageId: task.inputMessageId, nonce: Date.now() })
    navigate(routes.view.allSessions(task.sessionId))
  }, [navigate, setChatFocusRequest])

  // Get isDark from useTheme hook for overlay theme
  // This accounts for scenic themes (like Haze) that force dark mode
  const { isDark } = useTheme()

  // Register as focus zone - when zone gains focus, focus the textarea
  // Guard so only the focused surface responds.
  const { zoneRef, isFocused } = useFocusZone({
    zoneId: 'chat',
    enabled: isFocusedPanel,
    focusFirst: () => {
      if (isFocusedPanelRef.current) {
        textareaRef.current?.focus()
      }
    },
  })

  // Background tasks management
  const { tasks: backgroundTasks, killTask } = useBackgroundTasks(session?.id ?? '')

  // TurnCard expansion state — persisted to localStorage across session switches
  const {
    expandedTurns,
    toggleTurn,
    expandedActivityGroups,
    setExpandedActivityGroups,
  } = useTurnCardExpansion(session?.id)


  // ============================================================================
  // Search Highlighting (from session list search)
  // ============================================================================
  // Current match index for navigation (internal state, exposed via ref)
  const [currentMatchIndex, setCurrentMatchIndex] = useState(0)
  const turnRefs = React.useRef<Map<string, HTMLDivElement>>(new Map())
  // Inject ::highlight() styles at runtime to avoid LightningCSS build warnings
  // (the optimizer doesn't recognize ::highlight as a valid pseudo-element yet)
  React.useEffect(() => {
    const id = 'search-highlight-styles'
    if (document.getElementById(id)) return
    const style = document.createElement('style')
    style.id = id
    style.textContent = `
      ::highlight(search-passive) { background-color: rgb(253 224 71 / 0.3); color: inherit; }
      ::highlight(search-active) { background-color: rgb(253 224 71); color: rgb(0 0 0 / 0.9); }
    `
    document.head.appendChild(style)
  }, [])
  // Flag to control when scrolling to matches should happen
  // Only scroll when: session changes with search active, or user clicks navigation
  const shouldScrollToMatchRef = React.useRef(false)
  const prevSessionIdForScrollRef = React.useRef<string | null>(null)

  // Use the external search query from props
  const searchQuery = externalSearchQuery || ''
  // Require 2+ characters to activate in-chat search (aligned with session list isSearchMode)
  const isSearchActive = searchQuery.trim().length >= 2

  // Focus textarea when zone gains focus via keyboard (Tab, Cmd+3, ArrowRight)
  // Requires isFocused to be true - respects zone architecture
  // Does NOT auto-focus just because session changed (that would steal focus from SessionList)
  // Uses isSearchModeActive (prop) instead of isSearchActive (query-based) to prevent
  // focus stealing when search is open but query is empty
  // Only the focused surface should auto-focus its textarea.
  useEffect(() => {
    if (!session?.id || isSearchModeActive || !isFocused || !isFocusedPanel) return
    const assistant = store.get(residentNavigationAtom)
    if (assistant && assistant.workspaceId === workspaceId && assistant.sessionId !== session.id) {
      // The background chat can regain its focused flag while the assistant is restoring keyboard focus to its launcher.
      if (assistant.open || assistant.closing || (assistant.returnFocus && document.activeElement?.closest('.resident-entry'))) return
    }
    textareaRef.current?.focus()
  }, [session?.id, workspaceId, store, isFocused, isSearchModeActive, isFocusedPanel, textareaRef])

  // Reset match state when session or search query changes
  useEffect(() => {
    const isSessionSwitch = prevSessionIdForScrollRef.current !== null && prevSessionIdForScrollRef.current !== session?.id
    prevSessionIdForScrollRef.current = session?.id ?? null

    // If session switched with search active, trigger scroll to first match
    if (isSessionSwitch && isSearchActive) {
      shouldScrollToMatchRef.current = true
    }

    setCurrentMatchIndex(0)
  }, [session?.id, searchQuery, isSearchActive])

  // Helper to count occurrences of a substring
  const countOccurrences = useCallback((text: string, query: string): number => {
    const lowerText = text.toLowerCase()
    const lowerQuery = query.toLowerCase()
    let count = 0
    let pos = 0
    while ((pos = lowerText.indexOf(lowerQuery, pos)) !== -1) {
      count++
      pos += lowerQuery.length
    }
    return count
  }, [])

  // Streaming text updates reuse completed turns. Structural selectors below
  // do not need to traverse history again when only unannotated pending text changes.
  const structuralMessages = session?.messages ? getMessageStructureSource(session.messages) : undefined
  const turnMessages = session?.messages
  const turnProcessing = session?.isProcessing
  const previousTurnsRef = React.useRef<Turn[] | undefined>(undefined)
  const allTurns = React.useMemo(() => {
    if (!turnMessages) return []
    const grouped = groupImmutableMessagesByTurn(turnMessages, { isSessionProcessing: turnProcessing })
    // Reuse the previous object for every completed turn whose signature did
    // not move: an append or a streaming delta then leaves earlier rows with
    // identical `turn` props instead of re-rendering the whole transcript.
    const stable = reuseStableTurns(previousTurnsRef.current, grouped)
    previousTurnsRef.current = stable
    return stable
  }, [turnMessages, turnProcessing])

  // Find ALL individual match occurrences (not just turns)
  // Returns array with unique matchId for each occurrence
  const matchingOccurrences = useMemo(() => {
    if (!searchQuery.trim()) return []
    const query = searchQuery.toLowerCase()
    const matches: { matchId: string; turnId: string; turnIndex: number; matchIndexInTurn: number }[] = []

    for (let turnIndex = 0; turnIndex < allTurns.length; turnIndex++) {
      const turn = allTurns[turnIndex]
      let textContent = ''
      let turnId = ''

      // Use getTurnKey() for consistent IDs between text scan and DOM refs
      turnId = getTurnKey(turn)

      if (turn.type === 'user') {
        const content = turn.message.content as unknown
        if (typeof content === 'string') {
          textContent = userMessageText(turn.message)
        } else if (Array.isArray(content)) {
          textContent = content
            .filter((block: { type?: string }) => block.type === 'text')
            .map((block: { text?: string }) => block.text || '')
            .join('\n')
        }
      } else if (turn.type === 'assistant') {
        if (turn.response?.text) {
          textContent = turn.response.text
        }
      } else if (turn.type === 'system') {
        textContent = turn.message.content
      }

      // Count occurrences in this turn's text content
      const occurrenceCount = countOccurrences(textContent, query)
      for (let i = 0; i < occurrenceCount; i++) {
        matches.push({
          matchId: `${turnId}-match-${i}`,
          turnId,
          turnIndex,
          matchIndexInTurn: i,
        })
      }
    }
    return matches
  }, [searchQuery, allTurns, countOccurrences])

  const windowForSession = historyWindow?.sessionId === session?.id ? historyWindow : null
  const endIndex = Math.min(windowForSession?.end ?? allTurns.length, allTurns.length)
  // Long Markdown replies can occupy a viewport each. Mount a tail first,
  // then fill a short viewport from the same in-memory page. Once expanded
  // never shrink it again just because a new reply or a resize arrived.
  const shortTail = !windowForSession && !compactMode && variant === 'conversation'
    && !messagesLoading && allTurns.length > TURNS_PER_PAGE && fullPageSession !== session?.id
  const visibleLimit = shortTail ? INITIAL_TAIL_TURNS : TURNS_PER_PAGE
  const startIndex = Math.min(endIndex, windowForSession?.start ?? Math.max(0, endIndex - visibleLimit))
  // Explicit paging advances one complete page, independent of overscan.
  const pageStart = shortTail ? Math.max(0, endIndex - TURNS_PER_PAGE) : startIndex
  React.useEffect(() => {
    if (messagesLoading || !session?.id || !allTurns.length || windowForSession) return
    if (!shortTail || isSelectingShare) {
      setFullPageSession(session.id)
    }
  }, [messagesLoading, session?.id, allTurns.length, windowForSession, shortTail, isSelectingShare])
  const revealTurn = useCallback((index: number) => {
    if (index >= startIndex && index < endIndex && endIndex - startIndex <= 2 * TURNS_PER_PAGE) return false
    const end = Math.min(allTurns.length, Math.max(TURNS_PER_PAGE, index + TURNS_PER_PAGE / 2))
    setHistoryWindow({ sessionId: session?.id, start: Math.max(0, end - TURNS_PER_PAGE), end: end === allTurns.length ? null : end })
    return true
  }, [startIndex, endIndex, allTurns.length, session?.id])

  const searchOpen = isSearchModeActive || isSearchActive
  React.useLayoutEffect(() => {
    const viewport = scrollViewportRef.current
    if (!viewport) return
    const origin = searchOrigin.current
    if (searchOpen) {
      if (origin && origin.sessionId === session?.id) return
      const rect = viewport.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      const anchor = hit?.closest<HTMLElement>('[data-transcript-turn]')
      searchOrigin.current = {
        sessionId: session?.id, window: historyWindow, top: viewport.scrollTop,
        following: isStickToBottomRef.current && isChatAtBottom(viewport),
        anchor: anchor && viewport.contains(anchor) ? anchor.dataset.transcriptTurn : undefined,
        offset: anchor ? anchor.getBoundingClientRect().top - rect.top : 0,
      }
      return
    }
    if (!origin) return
    if (origin.sessionId === session?.id && historyWindow !== origin.window) {
      setHistoryWindow(origin.window)
      return
    }
    searchOrigin.current = null
    if (origin.sessionId !== session?.id) return
    isStickToBottomRef.current = origin.following
    viewport.scrollTop = origin.following ? viewport.scrollHeight : origin.top
    // Offscreen turns regain estimated heights when remounted. Restore the
    // visible turn's position after layout, even if the scrollbar offset changes.
    const anchor = !origin.following && origin.anchor ? turnRefs.current.get(origin.anchor) : undefined
    if (anchor) {
      const align = () => { viewport.scrollTop += anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top - origin.offset }
      align()
      const frame = requestAnimationFrame(align)
      return () => cancelAnimationFrame(frame)
    }
  }, [session?.id, searchOpen, historyWindow])

  // Extract unique turn IDs that have matches (for highlighting)
  const matchingTurnIds = useMemo(() => new Set(matchingOccurrences.map(m => m.turnId)), [matchingOccurrences])

  // With CSS Custom Highlight API, navigation is driven by logical matches — no DOM verification needed.
  const validMatches = matchingOccurrences

  // Auto-scroll to match ONLY when there's exactly one match
  // Multiple matches: user navigates with chevrons to avoid jarring scroll
  const onlyMatchId = validMatches.length === 1 ? validMatches[0]?.matchId : undefined
  useEffect(() => {
    if (onlyMatchId && isSearchActive) {
      shouldScrollToMatchRef.current = true
    }
  }, [onlyMatchId, isSearchActive, searchQuery])

  // Scroll to current match turn
  // Only scrolls when shouldScrollToMatchRef is true (single match auto-scroll or nav button click)
  useEffect(() => {
    if (!isSearchActive) {
      shouldScrollToMatchRef.current = false
      return
    }
    const match = validMatches[currentMatchIndex]
    if (!shouldScrollToMatchRef.current || !match || messagesLoading) return
    // Expanding history resizes the transcript. Relinquish bottom following
    // before the resize observer can move the viewport back to the latest turn.
    isStickToBottomRef.current = false
    if (revealTurn(match.turnIndex)) return

    const frame = requestAnimationFrame(() => {
      const viewport = scrollViewportRef.current
      const turn = turnRefs.current.get(match.turnId)
      if (!viewport || !turn || !viewport.contains(turn)) return
      const root = turn.querySelector('[data-search-root="response"]') ?? turn
      const range = collectHighlightRanges(root, searchQuery, 1, match.matchIndexInTurn)[0]
      const target = range?.getBoundingClientRect() ?? turn.getBoundingClientRect()
      const bounds = viewport.getBoundingClientRect()
      if (target.top < bounds.top + 32 || target.bottom > bounds.bottom - 32) {
        const offset = target.top - bounds.top + (target.height - viewport.clientHeight) / 2
        viewport.scrollTo({ top: viewport.scrollTop + offset, behavior: 'instant' })
      }
      shouldScrollToMatchRef.current = false
    })
    return () => cancelAnimationFrame(frame)
  }, [validMatches, currentMatchIndex, isSearchActive, messagesLoading, searchQuery, session?.id, revealTurn])

  // ---------------------------------------------------------------------------
  // CSS Custom Highlight API — non-destructive text highlighting
  // Creates browser-native highlight ranges over matching text without
  // modifying the DOM tree. Safe with React re-renders and streaming.
  // Uses cross-node matching: concatenates text across node boundaries
  // to find matches that span multiple DOM nodes (e.g. Shiki-split tokens).
  // ---------------------------------------------------------------------------

  // DOM ranges are local to mounted turns; the match ordinal is global.
  // Resolve the active range by (turn, occurrence) even when prior hits are offscreen.
  const selectedMatch = validMatches[currentMatchIndex]
  useEffect(() => {
    clearHighlightRanges()
    if (!isSearchActive || !getCSSHighlights()) return
    const frame = requestAnimationFrame(() => {
      const ranges: Range[] = []
      let activeRange: Range | undefined
      for (const [key, container] of turnRefs.current) {
        if (!matchingTurnIds.has(key)) continue
        const root = container.querySelector('[data-search-root="response"]') ?? container
        const local = collectHighlightRanges(root, searchQuery, MAX_HIGHLIGHT_RANGES - ranges.length)
        ranges.push(...local)
        if (selectedMatch?.turnId === key) {
          const ordinal = selectedMatch.matchIndexInTurn
          activeRange = local[ordinal] ?? collectHighlightRanges(root, searchQuery, 1, ordinal)[0]
        }
      }
      if (activeRange && !ranges.includes(activeRange)) {
        if (ranges.length === MAX_HIGHLIGHT_RANGES) ranges.pop()
        ranges.push(activeRange)
      }
      applyHighlightRanges(ranges, activeRange ? ranges.indexOf(activeRange) : -1)
    })
    return () => { cancelAnimationFrame(frame); clearHighlightRanges() }
  }, [searchQuery, isSearchActive, selectedMatch, matchingTurnIds, session?.id, startIndex, endIndex])

  // Navigate to next match (no looping - stops at last match). The policy lives in
  // search-navigation.ts so "it does not wrap" can be asserted without a transcript.
  const goToNextMatch = useCallback(() => {
    if (validMatches.length === 0) return
    setCurrentMatchIndex(prev => {
      const next = nextMatchIndex(prev, validMatches.length)
      if (next !== prev) shouldScrollToMatchRef.current = true
      return next
    })
  }, [validMatches])

  // Navigate to previous match (no looping - stops at first match)
  const goToPrevMatch = useCallback(() => {
    if (validMatches.length === 0) return
    setCurrentMatchIndex(prev => {
      const next = previousMatchIndex(prev, validMatches.length)
      if (next !== prev) shouldScrollToMatchRef.current = true
      return next
    })
  }, [validMatches])

  // With CSS Highlight API, highlighting is instant — no settling phase
  const isHighlighting = false

  // Expose navigation via imperative handle (for session list navigation controls)
  React.useImperativeHandle(ref, () => ({
    goToNextMatch,
    goToPrevMatch,
    matchCount: validMatches.length,
    currentMatchIndex,
    isHighlighting,
  }), [goToNextMatch, goToPrevMatch, validMatches.length, currentMatchIndex, isHighlighting])

  // Notify parent when match info (count, index, highlighting state) changes
  useEffect(() => {
    onMatchInfoChange?.({
      count: validMatches.length,
      index: currentMatchIndex,
      isHighlighting,
      sessionId: session?.id ?? null,
    })
  }, [validMatches.length, currentMatchIndex, isHighlighting, session?.id, onMatchInfoChange])

  // ============================================================================
  // Reader and inline file changes
  // ============================================================================

  const openReader = useSetAtom(openReaderAtom)
  const artifactStore = useArtifacts(workspaceId ?? session?.workspaceId ?? null, session?.id)

  const readerWorkspaceId = workspaceId ?? session?.workspaceId
  const accessReaderDraft = useSetAtom(accessReaderDraftAtom)
  const imageActions = useImageActions({ workspaceId: readerWorkspaceId, sessionId: session?.id, inputDraft, inputValue, onInputChange, textareaRef })
  const annotationActions = useMessageAnnotationActions(session?.id)
  const readerDrafts = useReaderDrafts(readerWorkspaceId, session?.id)
  const [editingFileNote, setEditingFileNote] = useState<{ id: string; anchor: { x: number; y: number } }>()
  const editingFileItem = readerDrafts.find(item => item.id === editingFileNote?.id)
  const openDiff = useOpenFileChanges(readerWorkspaceId, session?.id)
  const openArtifact = useCallback((event: Pick<ArtifactEventSnapshot, 'artifactId' | 'revision' | 'sessionId'>) => {
    if (readerWorkspaceId) openReader(readerWorkspaceId, {
      type: 'artifact', artifactId: event.artifactId, revision: event.revision ?? undefined, sessionId: event.sessionId,
    }, session?.id)
  }, [openReader, readerWorkspaceId, session?.id])

  const openPreviewEntry = useCallback((entry: Omit<ReadingSnapshot, 'sessionId'>) => {
    if (readerWorkspaceId && session) openReader(readerWorkspaceId, { ...entry, sessionId: session.id, type: 'snapshot' })
  }, [session, openReader, readerWorkspaceId])

  // Pop-out handler - a message shown read-only (read-only markdown preview)
  const handlePopOut = useCallback((message: Message) => {
    openPreviewEntry({ content: message.content, title: t('contentPanel.preview.message'), id: `msg:${message.id}` })
  }, [openPreviewEntry, t])

  // Latest message metadata (for commit-time auto-scroll)
  const messageCount = session?.messages.length ?? 0
  const lastMessage = messageCount > 0 ? session?.messages[messageCount - 1] : undefined
  const lastMessageId = lastMessage?.id
  const lastMessageRole = lastMessage?.role

  const pendingFollowUpAnnotations = useMemo<PendingFollowUpAnnotation[]>(() => {
    if (!structuralMessages?.length) return []

    const pending: PendingFollowUpAnnotation[] = []

    for (const message of structuralMessages) {
      if (message.role !== 'assistant' && message.role !== 'plan') continue
      if (!message.annotations?.length) continue

      for (const annotation of message.annotations) {
        const note = getAnnotationNoteText(annotation)
        if (!note) continue
        if (isAnnotationFollowUpSent(annotation)) continue

        pending.push({
          messageId: message.id,
          role: message.role,
          annotationId: annotation.id,
          note,
          selectedText: extractAnnotationSelectedText(annotation, message.content),
          createdAt: annotation.updatedAt ?? annotation.createdAt,
          color: annotation.style?.color,
          meta: asRecord(annotation.meta) ?? undefined,
        })
      }
    }

    return pending.sort((a, b) => a.createdAt - b.createdAt)
  }, [structuralMessages])

  const followUpInputItems = useMemo<FollowUpInputItem[]>(() => {
    const items: FollowUpInputItem[] = pendingFollowUpAnnotations.map((followUp, idx) => ({
      id: `${followUp.messageId}:${followUp.annotationId}`,
      messageId: followUp.messageId,
      annotationId: followUp.annotationId,
      index: idx + 1,
      noteLabel: normalizeFollowUpText(followUp.note),
      selectedText: truncateForChipTooltip(followUp.selectedText, 260),
      color: followUp.color,
    }))
    return [...items, ...readerDrafts.map((item, i) => ({
      id: item.id, readerFollowUpId: item.id, annotationId: item.id, index: items.length + i + 1,
      selectedText: truncateForChipTooltip([readerSourceLabel(item.source), item.quote].filter(Boolean).join(' · '), 260),
      noteLabel: item.note,
    }))]
  }, [pendingFollowUpAnnotations, readerDrafts])

  const earlierPosition = React.useRef<{ sessionId?: string; turn: string; offset: number } | null>(null)
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  const loadEarlier = React.useCallback(() => {
    const viewport = scrollViewportRef.current
    if (viewport && pageStart > 0) {
      const { scrollHeight, scrollTop } = viewport
      setHistoryWindow({ sessionId: session?.id, start: Math.max(0, pageStart - TURNS_PER_PAGE), end: windowForSession?.end ?? null })
      requestAnimationFrame(() => { viewport.scrollTop = viewport.scrollHeight - scrollHeight + scrollTop })
      return
    }
    const anchor = viewport?.querySelector<HTMLElement>('[data-transcript-turn]')
    if (!onLoadEarlier || loadingEarlier || !viewport) return
    earlierPosition.current = anchor?.dataset.transcriptTurn
      ? { sessionId: session?.id, turn: anchor.dataset.transcriptTurn, offset: anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top }
      : null
    setLoadingEarlier(true)
    void onLoadEarlier().finally(() => setLoadingEarlier(false))
  }, [onLoadEarlier, loadingEarlier, session?.id, pageStart, windowForSession?.end])

  React.useLayoutEffect(() => {
    const position = earlierPosition.current
    if (!position || position.sessionId !== session?.id) return
    const index = allTurns.findIndex(turn => getTurnKey(turn) === position.turn)
    if (index < 1) return
    earlierPosition.current = null
    const end = Math.min(allTurns.length, index + TURNS_PER_PAGE)
    setHistoryWindow({ sessionId: position.sessionId, start: Math.max(0, index - TURNS_PER_PAGE),
      end: end === allTurns.length ? null : end })
    const frame = requestAnimationFrame(() => {
      const viewport = scrollViewportRef.current
      if (!viewport) return
      const anchor = [...viewport.querySelectorAll<HTMLElement>('[data-transcript-turn]')]
        .find(row => row.dataset.transcriptTurn === position.turn)
      if (anchor) viewport.scrollTop += anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top - position.offset
    })
    return () => cancelAnimationFrame(frame)
  }, [allTurns, session?.id])

  // Track scroll position to toggle sticky-bottom behavior
  // - User scrolls up → unstick (stop auto-scrolling)
  // - User scrolls back to bottom → re-stick (resume auto-scrolling)
  // Also handles loading more turns when scrolling near top
  const handleScroll = React.useCallback(() => {
    const viewport = scrollViewportRef.current
    if (!viewport) return
    const { scrollTop } = viewport

    if (shouldScrollToMatchRef.current) return
    if (startIndex > 0 && scrollTop < (shortTail ? Math.max(100, viewport.clientHeight * 0.75) : 100)) {
      const height = viewport.scrollHeight
      const start = shortTail ? pageStart : Math.max(0, startIndex - TURNS_PER_PAGE)
      setHistoryWindow({ sessionId: session?.id, start, end: windowForSession?.end ?? null })
      requestAnimationFrame(() => { viewport.scrollTop = viewport.scrollHeight - height + scrollTop })
    } else if (scrollTop < 64 && viewport.scrollHeight - viewport.clientHeight > 128 && onLoadEarlier && !loadingEarlier) {
      loadEarlier()
    } else if (endIndex < allTurns.length && viewport.scrollHeight - viewport.clientHeight - scrollTop < 100) {
      const end = Math.min(allTurns.length, endIndex + TURNS_PER_PAGE)
      setHistoryWindow({ sessionId: session?.id, start: startIndex, end: end === allTurns.length ? null : end })
    }
  }, [startIndex, endIndex, allTurns.length, session?.id, windowForSession?.end, onLoadEarlier, loadingEarlier, loadEarlier, shortTail, pageStart])

  // Set up scroll event listener
  React.useEffect(() => {
    const viewport = scrollViewportRef.current
    if (!viewport) return
    viewport.addEventListener('scroll', handleScroll)
    return () => viewport.removeEventListener('scroll', handleScroll)
  }, [handleScroll, messagesLoading])

  // Follow layout changes without overriding the user's reading position.
  // Initial scroll is handled by ScrollOnMount (useLayoutEffect, before paint)
  React.useEffect(() => {
    if (messagesLoading || shouldScrollToMatchRef.current) return
    // Scroll to bottom when messages finish loading (session switch or lazy load).
    // This covers the case where ScrollOnMount fires before the loaded content
    // has fully rendered (e.g. AnimatePresence transition timing).
    messagesEndRef.current?.scrollIntoView({ behavior: 'instant' })
  }, [messagesLoading])
  React.useEffect(() => {
    const viewport = scrollViewportRef.current
    if (!viewport) return

    const isSessionSwitch = prevSessionIdRef.current !== session?.id
    prevSessionIdRef.current = session?.id ?? null

    // On session switch: reset UI state (scroll handled by ScrollOnMount)
    if (isSessionSwitch) {
      isStickToBottomRef.current = !isSearchActive
      setHistoryWindow(null)
    }

    const content = viewport.firstElementChild
    if (content && !isSelectingShare) {
      return observeChatScrollAnchor(viewport, content, isStickToBottomRef, shortTail ? () => {
        // Reuse the anchor observer. Keep an extra screen above the visible one.
        if (viewport.clientHeight > 0 && viewport.scrollHeight < 2 * viewport.clientHeight) {
          setFullPageSession(session?.id)
        }
      } : undefined)
    }
  }, [session?.id, isSelectingShare, isSearchActive, shortTail])

  // Commit-time auto-scroll for new user messages.
  // This complements submit-time scrolling and covers cases where attachments delay
  // optimistic message insertion (e.g., thumbnail generation/resizing).
  React.useEffect(() => {
    const currentSessionId = session?.id ?? null

    // Reset baseline on session switch; defer to ScrollOnMount/session-switch logic.
    if (prevSessionIdForCommitScrollRef.current !== currentSessionId) {
      prevSessionIdForCommitScrollRef.current = currentSessionId
      prevLastMessageIdRef.current = lastMessageId ?? null
      prevMessageCountRef.current = messageCount
      return
    }

    const previousCount = prevMessageCountRef.current
    const previousLastId = prevLastMessageIdRef.current
    const messageActuallyChanged = !!lastMessageId && lastMessageId !== previousLastId
    const countIncreased = messageCount > previousCount

    // Update baselines before early returns to keep refs consistent.
    prevLastMessageIdRef.current = lastMessageId ?? null
    prevMessageCountRef.current = messageCount

    if (!messageActuallyChanged || !countIncreased) return
    if (isSelectingShare) return
    if (lastMessageRole !== 'user') return

    // Sending a message should always re-stick to bottom.
    setHistoryWindow(null)
    searchOrigin.current = null
    isStickToBottomRef.current = true

    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({
        behavior: isFocusedPanelRef.current ? scrollBehavior('follow') : 'instant',
      })
    })
  }, [session?.id, messageCount, lastMessageId, lastMessageRole, scrollBehavior, isSelectingShare])

  // Handle message submission from InputContainer
  // Backend handles interruption and queueing if currently processing
  const handleSubmit = async (message: string, attachments?: FileAttachment[], skillSlugs?: string[], inputId?: string) => {
    // Compact is a control turn. The actual approval after compaction consumes the drafts.
    if (message === '/compact') return (await onSendMessage(message, attachments, skillSlugs, inputId)) === true
    const references = snapshotReferences(pendingFollowUpAnnotations, readerDrafts, attachments?.length ?? 0)
    const images = readerImageAttachments(readerDrafts)

    // Force stick-to-bottom when user sends a message
    isStickToBottomRef.current = true
    const submittedNotes = readerDrafts.map(({ id, note }) => ({ id, note }))
    if (await onSendMessage(message, images.length ? [...(attachments ?? []), ...images] : attachments,
      skillSlugs, inputId, references ? { references, readerFollowUps: submittedNotes.length ? submittedNotes : undefined } : undefined) !== true) return false
    if (readerDrafts.length && session && readerWorkspaceId) {
      await accessReaderDraft({ workspaceId: readerWorkspaceId, sessionId: session.id }, {
        type: 'remove', items: submittedNotes,
      }).catch(error => toast.error(t('fileReader.clearFailed'), { description: String(error) }))
    }
    setHistoryWindow(null)
    searchOrigin.current = null

    // Persist sent marker on follow-up annotations so TurnCard can distinguish
    // sent vs pending follow-ups. If user edits a follow-up later, TurnCard
    // clears these markers and the annotation becomes pending again.
    if (session && pendingFollowUpAnnotations.length > 0) {
      const sentAt = Date.now()
      void Promise.all(pendingFollowUpAnnotations.map((followUp) => {
        const currentMeta = followUp.meta ?? {}
        const currentFollowUpMeta = asRecord(currentMeta.followUp) ?? {}

        return window.electronAPI.sessionCommand(session.id, {
          type: 'updateAnnotation',
          messageId: followUp.messageId,
          annotationId: followUp.annotationId,
          patch: {
            meta: {
              ...currentMeta,
              followUp: {
                ...currentFollowUpMeta,
                text: followUp.note,
                lastSentAt: sentAt,
                lastSentText: followUp.note,
              },
            },
          },
        })
      })).catch((error) => {
        console.error('[ChatDisplay] Failed to mark follow-up annotations as sent:', error)
      })
    }

    // Immediately scroll to bottom after sending - use requestAnimationFrame
    // to ensure the DOM has updated with the new message
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: scrollBehavior('follow') })
    })
    return true
  }

  const [sendAfterSave, setSendAfterSave] = useState<SavedFollowUpRequest>()
  const handleSaveAndSendFollowUp = useCallback((target: {
    annotationId: string
  }) => {
    if (!session) return

    if (isInputDisabled || disableSend || connectionUnavailable) {
      toast.error(t('toast.cannotSendRightNow'), {
        description: 'Sending is currently disabled for this session.',
      })
      return
    }

    setSendAfterSave({ sessionId: session.id, annotationId: target.annotationId })
  }, [session, isInputDisabled, disableSend, connectionUnavailable, t])

  useEffect(() => {
    const receive = (event: Event) => {
      const request = event as CustomEvent<SavedFollowUpRequest>
      if (request.defaultPrevented || request.detail?.sessionId !== session?.id) return
      request.preventDefault()
      handleSaveAndSendFollowUp(request.detail)
    }
    window.addEventListener('craft:send-saved-follow-up', receive)
    return () => window.removeEventListener('craft:send-saved-follow-up', receive)
  }, [session?.id, handleSaveAndSendFollowUp])
  useEffect(() => {
    if (!sendAfterSave || sendAfterSave.sessionId !== session?.id ||
        !followUpInputItems.some(item => item.annotationId === sendAfterSave.annotationId)) return
    const timer = window.setTimeout(() => {
      setSendAfterSave(undefined)
      window.dispatchEvent(new CustomEvent('craft:submit-input', { detail: { sessionId: sendAfterSave.sessionId } }))
    }, 0)
    return () => window.clearTimeout(timer)
  }, [sendAfterSave, session?.id, followUpInputItems])

  // Handle stop request from InputContainer
  // silent=true when redirecting (sending new message), silent=false when user clicks Stop button
  const handleStop = (silent = false) => {
    if (starterRunRef.current) {
      starterRunRef.current.cancelled = true
      starterRunRef.current = null
      return
    }
    if (!session?.isProcessing) return

    window.electronAPI.cancelProcessing(session.id, silent).catch(error => {
      toast.error(String(error))
    })
  }

  // Per-frame scroll compensation during input height animation
  // Only compensate when user is "stuck to bottom" - otherwise let them control their scroll position
  const handleAnimatedHeightChange = React.useCallback((delta: number) => {
    if (!isStickToBottomRef.current) return
    const viewport = scrollViewportRef.current
    if (!viewport) return
    // Adjust scroll to maintain position relative to content
    viewport.scrollTop += delta
  }, [])

  // Handle structured input responses (permissions and credentials)
  const handleStructuredResponse = (response: StructuredResponse) => {
    if ((response.type === 'permission' || response.type === 'admin_approval') && pendingPermission && onRespondToPermission) {
      if (response.type === 'permission') {
        const permResponse = response as PermissionResponse
        onRespondToPermission(
          pendingPermission.sessionId,
          pendingPermission.requestId,
          permResponse.allowed,
          permResponse.alwaysAllow
        )
        return
      }

      const adminResponse = response as AdminApprovalResponse
      onRespondToPermission(
        pendingPermission.sessionId,
        pendingPermission.requestId,
        adminResponse.approved,
        false,
        { rememberForMinutes: adminResponse.rememberForMinutes }
      )
    } else if (response.type === 'credential' && pendingCredential && onRespondToCredential) {
      const credResponse = response as CredentialResponse
      onRespondToCredential(
        pendingCredential.sessionId,
        pendingCredential.requestId,
        credResponse
      )
    } else if (response.type === 'question' && pendingQuestion && onRespondToAskUser) {
      const questionResponse = response as QuestionResponse
      onRespondToAskUser(
        pendingQuestion.sessionId,
        pendingQuestion.requestId,
        { answers: questionResponse.answers, cancelled: questionResponse.cancelled }
      )
    }
  }

  // Build structured input state from pending requests.
  // Priority: permission > question > credential. A permission gate blocks the
  // tool that is about to run, so answering it first unblocks real work; a
  // question is the agent waiting on a decision; a credential request belongs
  // to auth setup and can wait behind both.
  const structuredInput: StructuredInputState | undefined = React.useMemo(() => {
    if (pendingPermission) {
      if (pendingPermission.type === 'admin_approval') {
        return {
          type: 'admin_approval',
          requestId: pendingPermission.requestId,
          data: {
            appName: pendingPermission.appName || pendingPermission.toolName || 'System action',
            reason: pendingPermission.reason || pendingPermission.description,
            impact: pendingPermission.impact,
            command: pendingPermission.command || '',
            requiresSystemPrompt: pendingPermission.requiresSystemPrompt ?? true,
            rememberForMinutes: pendingPermission.rememberForMinutes ?? 10,
          },
        }
      }
      return { type: 'permission', requestId: pendingPermission.requestId, data: pendingPermission }
    }
    if (pendingQuestion) {
      return { type: 'question', requestId: pendingQuestion.requestId, data: pendingQuestion }
    }
    if (pendingCredential) {
      return { type: 'credential', requestId: pendingCredential.requestId, data: pendingCredential }
    }
    return undefined
  }, [pendingPermission, pendingQuestion, pendingCredential])

  const turns = allTurns.slice(startIndex, endIndex)
  const lastUserTurnIndex = allTurns.findLastIndex(turn => turn.type === 'user')
  const hasMoreAbove = startIndex > 0

  const assistantTurnIndexByMessageId = useMemo(() => {
    const map = new Map<string, number>()
    const structuralTurns = structuralMessages ? groupImmutableMessagesByTurn(structuralMessages, { isSessionProcessing: session?.isProcessing }) : []
    structuralTurns.forEach((turn, index) => {
      if (turn.type !== 'assistant') return
      const messageId = turn.response?.messageId
      if (messageId) map.set(messageId, index)
    })
    return map
  }, [structuralMessages, session?.isProcessing])

  useEffect(() => {
    if (messagesLoading || !chatFocusRequest || chatFocusRequest.sessionId !== session?.id) return
    const targetIndex = allTurns.findIndex((turn) => {
      if (turn.type === 'assistant') return chatFocusRequest.turnId
        ? turn.turnId === chatFocusRequest.turnId
        : turn.response?.messageId === chatFocusRequest.messageId
      return 'message' in turn && turn.message.id === chatFocusRequest.messageId
    })
    if (targetIndex < 0) {
      setChatFocusRequest(null)
      return
    }

    const targetTurn = allTurns[targetIndex]
    const turnKey = getTurnKey(targetTurn)
    const reveal = () => {
      const element = turnRefs.current.get(turnKey)
      if (!element) return false
      const receipt = chatFocusRequest.dispatchId ? element.querySelector<HTMLElement>('[data-assistant-dispatch-receipt]') : null
      const target = receipt ?? element
      target.scrollIntoView({ behavior: scrollBehavior('reveal'), block: 'center' })
      if (receipt) {
        const workerButton = Array.from(receipt.querySelectorAll<HTMLButtonElement>('[data-dispatch-id]'))
          .find(button => button.dataset.dispatchId === chatFocusRequest.dispatchId)
        workerButton?.focus({ preventScroll: true })
      }
      setFocusedTrajectoryTurnKey(turnKey)
      window.setTimeout(() => setFocusedTrajectoryTurnKey(current => current === turnKey ? null : current), 1800)
      return true
    }

    revealTurn(targetIndex)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!reveal()) window.setTimeout(() => { void reveal() }, 80)
    }))
    setChatFocusRequest(null)
  }, [allTurns, chatFocusRequest, session?.id, messagesLoading, setChatFocusRequest, revealTurn, scrollBehavior])

  const scrollToFollowUpTurn = useCallback((item: {
    messageId: string
    annotationId: string
  }) => {
    const targetTurnIndex = assistantTurnIndexByMessageId.get(item.messageId)
    if (targetTurnIndex == null) return

    const scrollToTurn = () => {
      const targetTurn = allTurns[targetTurnIndex]
      if (!targetTurn) return false

      const turnKey = getTurnKey(targetTurn)
      const turnContainer = turnRefs.current.get(turnKey)
      if (!turnContainer) return false

      turnContainer.scrollIntoView({ behavior: scrollBehavior('reveal'), block: 'center' })
      return true
    }

    if (revealTurn(targetTurnIndex)) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (!scrollToTurn()) {
            setTimeout(() => {
              void scrollToTurn()
            }, 80)
          }
        })
      })
      return
    }

    if (!scrollToTurn()) {
      requestAnimationFrame(() => {
        void scrollToTurn()
      })
    }
  }, [assistantTurnIndexByMessageId, allTurns, revealTurn, scrollBehavior])

  const handleFollowUpChipClick = useCallback((item: FollowUpInputItem, anchor?: { x: number; y: number }) => {
    if (item.readerFollowUpId) {
      setEditingFileNote({ id: item.readerFollowUpId, anchor: anchor ?? { x: innerWidth / 2, y: innerHeight / 2 } })
      return
    }
    if (!item.messageId) return
    const targetTurnIndex = assistantTurnIndexByMessageId.get(item.messageId)
    if (targetTurnIndex != null) revealTurn(targetTurnIndex)

    followUpOpenNonceRef.current += 1
    setOpenAnnotationRequest({
      messageId: item.messageId,
      annotationId: item.annotationId,
      mode: 'view',
      anchorX: anchor?.x,
      anchorY: anchor?.y,
      nonce: followUpOpenNonceRef.current,
    })
  }, [assistantTurnIndexByMessageId, revealTurn])

  const openReference = useCallback((item: MessageReference) => {
    if (item.kind === 'message') {
      if (!assistantTurnIndexByMessageId.has(item.messageId)) { toast.info(t('common.unavailable')); return }
      scrollToFollowUpTurn({ messageId: item.messageId, annotationId: item.id })
      if (structuralMessages?.some(m => m.id === item.messageId && m.annotations?.some(a => a.id === item.id))) {
        setOpenAnnotationRequest({ messageId: item.messageId, annotationId: item.id, mode: 'view', nonce: ++followUpOpenNonceRef.current })
      }
      return
    }
    if (!readerWorkspaceId || !session?.id) return
    const { source } = item
    const location = { ...source, quote: item.quote }
    openReader(readerWorkspaceId, source.artifactId
      ? { type: 'artifact', artifactId: source.artifactId, revision: source.revision, sessionId: source.sourceSessionId, location }
      : { type: 'file', path: source.path, sessionId: source.sourceSessionId, location }, session.id)
  }, [assistantTurnIndexByMessageId, structuralMessages, scrollToFollowUpTurn, t, readerWorkspaceId, session?.id, openReader])

  const handleFollowUpIndexClick = useCallback((item: FollowUpInputItem) => {
    const draft = item.readerFollowUpId && readerDrafts.find(entry => entry.id === item.readerFollowUpId)
    if (draft) openReference({ ...draft, kind: 'file' })
    else if (item.messageId) scrollToFollowUpTurn({ messageId: item.messageId, annotationId: item.annotationId })
  }, [readerDrafts, openReference, scrollToFollowUpTurn])

  // Compute if we should skip scroll-to-bottom (when search is active on session switch)
  // At render time, prevSessionIdForScrollRef still has the OLD session ID, so we can detect the switch
  const isSessionSwitchForScroll = prevSessionIdForScrollRef.current !== null && prevSessionIdForScrollRef.current !== session?.id
  const skipScrollToBottom = isSessionSwitchForScroll && isSearchActive
  const hasUnrenderedLoadedMessages = !messagesLoading && !onLoadEarlier
    && turns.length === 0
    && ((session?.messages?.length ?? 0) > 0 || (session?.messageCount ?? 0) > 0)

  // Brand surface for a session with no messages yet.
  // All three guards matter: a session switch renders this component with the
  // previous session's messages still loaded (`messagesLoading` true) and with
  // lazy-loaded history not yet arrived, so a bare `messages.length === 0` test
  // would flash the hero over an existing conversation.
  // Edit sessions use their own prompt instead of the conversation landing.
  const showNewSessionLanding = !!session
    && variant === 'conversation'
    && !messagesLoading
    && !messagesLoadError
    && session.messages.length === 0
    && !session.messageCount

  /**
   * A starter behaves exactly like the same text typed into the composer: its
   * `[source:slug]` / `[skill:slug]` mentions are resolved against what this
   * workspace actually has, mentioned sources are enabled through the same
   * callback the @-mention flow uses, and mentioned skills ride along on the send
   * so the server can pre-enable their required sources. Unknown mentions are
   * ignored by `parseMentions`, so a stale starter cannot enable a deleted source.
   */
  // Deliberately not a useCallback: the send path (handleSubmit) closes over a
  // dozen live values and is not memoized, so memoizing this wrapper would only
  // add a dependency warning without stabilising anything.
  //
  // A starter click is an enable-then-send transaction, so it needs the state of
  // the moment it finishes, not of the moment it started: the refs below are
  // updated on every render and decide whether the click is still valid.
  const liveSessionRef = React.useRef(session)
  liveSessionRef.current = session
  const liveWorkspaceRef = React.useRef(workspaceId)
  liveWorkspaceRef.current = workspaceId
  const liveSendableRef = React.useRef(false)
  liveSendableRef.current = !(isInputDisabled || disableSend || connectionUnavailable)
  const mountedRef = React.useRef(true)
  React.useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])
  /** One enable-then-send at a time: a double click must not send twice. */
  const starterRunRef = React.useRef<{ sessionId: string; cancelled: boolean } | null>(null)
  React.useEffect(() => {
    const cancelPendingStarter = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      if (!starterRunRef.current || !zoneRef.current?.contains(event.target as Node)) return
      starterRunRef.current.cancelled = true
      starterRunRef.current = null
      event.preventDefault()
    }
    window.addEventListener('keydown', cancelPendingStarter)
    return () => window.removeEventListener('keydown', cancelPendingStarter)
  }, [zoneRef])

  const handleRunChatStarter = async (starter: { label: string; prompt: string }) => {
    if (!session) return
    if (isInputDisabled || disableSend || connectionUnavailable) {
      toast.error(t('toast.cannotSendRightNow'), {
        description: 'Sending is currently disabled for this session.',
      })
      return
    }
    if (starterRunRef.current !== null) return
    const runSessionId = session.id
    const runWorkspaceId = workspaceId ?? session.workspaceId
    const action = resolveChatStarterAction({
      prompt: starter.prompt,
      availableSources: (sources ?? []).map(source => source.config.slug),
      availableSkills: (skills ?? []).map(skill => skill.slug),
      enabledSources: session.enabledSourceSlugs ?? [],
    })
    const run = { sessionId: runSessionId, cancelled: false }
    starterRunRef.current = run
    try {
      if (action.enableSources.length > 0 && onSourcesChange) {
        // Wait for the server to apply the selection: a starter enables its source
        // and sends in the same click, and the send path reads the session's
        // enabled sources when the turn starts. Awaited, the empty-list case is a
        // no-op round trip and the mentioned case is ordered by construction.
        try {
          await onSourcesChange([...(session.enabledSourceSlugs ?? []), ...action.enableSources])
        } catch (error) {
          // The message must not go out when the source it depends on was not
          // enabled: report it and stop, rather than sending a prompt whose
          // context is missing.
          toast.error(t('toast.failedToEnableSource'), {
            description: t('toast.failedToEnableSourceDescription', { error: error instanceof Error ? error.message : String(error) }),
          })
          return
        }
        // The click is only still valid for the session, workspace and sendable
        // state it started with.
        if (run.cancelled || !mountedRef.current) return
        if (liveSessionRef.current?.id !== runSessionId) return
        if ((liveWorkspaceRef.current ?? liveSessionRef.current?.workspaceId) !== runWorkspaceId) return
        if (!liveSendableRef.current) return
      }
      await handleSubmit(action.prompt, undefined, action.skillSlugs.length > 0 ? action.skillSlugs : undefined)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    } finally {
      if (starterRunRef.current === run) starterRunRef.current = null
    }
  }

  /**
   * The composer's source toggles are fire-and-forget; now that the shell no
   * longer swallows the command's rejection, report it instead of letting it
   * surface as an unhandled rejection.
   */
  const handleComposerSourcesChange = React.useCallback((slugs: string[]) => {
    const pending = onSourcesChange?.(slugs)
    if (pending && typeof (pending as Promise<void>).then === 'function') {
      void (pending as Promise<void>).catch(error => {
        toast.error(t('toast.failedToEnableSource'), {
          description: t('toast.failedToEnableSourceDescription', { error: error instanceof Error ? error.message : String(error) }),
        })
      })
    }
  }, [onSourcesChange, t])

  return (
    <FileReadingScope sessionId={session?.id}>
    <div ref={zoneRef} className="flex h-full flex-col min-w-0" data-focus-zone="chat">
      {session ? (
        <div className="flex flex-1 flex-col min-h-0 min-w-0 relative">
          {/* Content layer */}
          <div className="flex flex-1 flex-col min-h-0 min-w-0 relative z-component-chrome">
          {/* Both the transcript and the landing occupy this same grid cell, so the
              landing is exactly the space above the composer and centres the mark
              against the room that is actually free — not against the full panel,
              which would push it below optical centre once the composer is counted. */}
          <div className="@container/transcript [container-type:size] grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] overflow-hidden">
          {/* === MESSAGES AREA: Scrollable list of message bubbles === */}
          {/* Left in flow (and left empty) when the landing shows: this cell is what
              reserves the height, and the landing overlays it. */}
          <div className="relative col-start-1 row-start-1 min-h-0">
            {/* Mask wrapper - fades content at top and bottom over transparent/image backgrounds */}
            <div
              className="h-full"
              style={{
                maskImage: 'linear-gradient(to bottom, transparent 0%, black 32px, black calc(100% - 32px), transparent 100%)',
                WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 32px, black calc(100% - 32px), transparent 100%)'
              }}
            >
              <ScrollArea className="h-full min-w-0" viewportRef={scrollViewportRef}>
              <div className={cn(
                CHAT_LAYOUT.maxWidth,
                "mx-auto min-w-0",
                compactMode ? [CHAT_LAYOUT.compactPaddingX, "py-4 space-y-2"] : [CHAT_LAYOUT.containerPadding, CHAT_LAYOUT.messageSpacing]
              )}>
                {/* Ready sessions replace immediately; never queue behind the old exit. */}
                <AnimatePresence mode="sync" initial={false}>
                  <motion.div
                    key={compactMode ? 'compact-session' : session?.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0 } }}
                    transition={compactMode ? { duration: 0 } : { duration: MOTION_DURATION.fast, ease: MOTION_EASE.enter }}
                  >
                    {/* Loading/Content AnimatePresence: sync mode avoids stale loading exits masking ready content */}
                    <AnimatePresence mode="sync" initial={false}>
                    {messagesLoading ? (
                      /* Loading State: Show spinner while messages are being lazy loaded */
                      <motion.div
                        key="loading"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={compactMode ? { duration: 0 } : { duration: MOTION_DURATION.fast, ease: MOTION_EASE.enter }}
                        className="flex items-center justify-center h-64"
                      >
                        <Spinner className="text-text-secondary" />
                      </motion.div>
                    ) : messagesLoadError ? (
                      <motion.div
                        key="load-error"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={compactMode ? { duration: 0 } : { duration: MOTION_DURATION.fast, ease: MOTION_EASE.enter }}
                        className="flex items-center justify-center h-64 px-4"
                      >
                        <div
                          className="max-w-sm rounded-shape-lg border border-destructive/20 px-4 py-3 text-center shadow-tinted"
                          style={{
                            backgroundColor: 'oklch(from var(--destructive) l c h / 0.03)',
                            '--shadow-color': 'var(--destructive)',
                          } as React.CSSProperties}
                        >
                          <AlertTriangle className="mx-auto mb-2 h-4 w-4 text-destructive" />
                          <div className="text-body font-medium text-destructive">{t("chat.failedToLoadConversation")}</div>
                          <p className="mt-1 break-words text-meta text-destructive-text">{messagesLoadError}</p>
                          {onRetryMessagesLoad && (
                            <button
                              type="button"
                              onClick={onRetryMessagesLoad}
                              disabled={messagesRetrying}
                              className="mt-3 rounded border border-destructive/20 px-2 py-0.5 text-meta text-destructive-text transition-colors hover:border-destructive/40 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {messagesRetrying ? t("common.retrying") : t("common.retry")}
                            </button>
                          )}
                        </div>
                      </motion.div>
                    ) : (
                    /* Turn-based Message Display - memoized to avoid re-grouping on every render */
                    /* AnimatePresence handles the fade-in animation when transitioning from loading */
                    <motion.div
                      key={compactMode ? 'loaded-compact' : `loaded-${session?.id}`}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={compactMode ? { duration: 0 } : { duration: MOTION_DURATION.fast, ease: MOTION_EASE.enter }}
                    >
                  {/* Scroll to bottom before paint - fires via useLayoutEffect */}
                  {/* Skip when search is active on session switch - scroll to first match instead */}
                  <ScrollOnMount
                    targetRef={messagesEndRef}
                    skip={skipScrollToBottom}
                    onScroll={() => {
                      skipSmoothScrollUntilRef.current = Date.now() + 500
                    }}
                  />
                  {/* Edit sessions ask what to change, even when the composer is narrow. */}
                  {variant === 'edit' && turns.length === 0 && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center select-none gap-1 pointer-events-none">
                      <span className="text-body text-muted-foreground">{t("editPopover.whatToChange")}</span>
                      <span className="text-meta text-text-secondary">{t("editPopover.justDescribe")}</span>
                    </div>
                  )}
                  {!compactMode && hasUnrenderedLoadedMessages && (
                    <div className="flex h-64 items-center justify-center px-4 text-center">
                      <div className="max-w-sm rounded-shape-lg border border-border/50 bg-foreground/[0.04] px-4 py-3">
                        <CircleAlert className="mx-auto mb-2 h-4 w-4 text-text-secondary" />
                        <div className="text-body font-medium text-text-secondary">Conversation loaded, but no renderable messages were found.</div>
                        <p className="mt-1 text-meta text-text-secondary">Try reloading the session. If this persists, the message history may contain an unsupported format.</p>
                      </div>
                    </div>
                  )}
                  {/* Load more indicator - shown when there are older messages */}
                  {hasMoreAbove && !onLoadEarlier && (
                    <div className="text-center text-text-secondary text-meta py-3 select-none">
                      ↑ {t('chat.scrollUpForEarlier', { count: startIndex })}
                    </div>
                  )}
                  {onLoadEarlier && (
                    <div className="flex justify-center py-3">
                      <Button variant="ghost" size="sm" disabled={loadingEarlier} onClick={loadEarlier} data-load-earlier-history>
                        {t('run.context.loadMore')}
                      </Button>
                    </div>
                  )}
                  {turns.map((turn, index) => {
                    // Compute turn key and check if it's a search match
                    const turnKey = getTurnKey(turn)
                    const isCurrentMatch = isSearchActive && validMatches[currentMatchIndex]?.turnId === turnKey
                    const isAnyMatch = isSearchActive && matchingTurnIds.has(turnKey)
                    // Chromium skips layout/paint for distant completed turns while
                    // keeping card state, text selection and find-in-page intact.
                    const historyStyle: React.CSSProperties | undefined = !isAnyMatch
                      && focusedTrajectoryTurnKey !== turnKey && !chatFocusRequest
                      && index < turns.length - 3 && (turn.type !== 'assistant' || turn.isComplete)
                      ? { contentVisibility: 'auto', containIntrinsicSize: 'auto 200px' }
                      : undefined

                    // User turns - render with MemoizedMessageBubble
                    // Extra padding creates visual separation from AI responses
                    if (turn.type === 'user') {
                      return (
                        <div
                          key={turnKey}
                          data-transcript-turn={turnKey}
                          style={historyStyle}
                          ref={el => { if (el) turnRefs.current.set(turnKey, el); else turnRefs.current.delete(turnKey) }}
                          className={cn(
                            compactMode ? "pt-2 pb-1" : CHAT_LAYOUT.userMessagePadding,
                            historyStyle && HISTORY_SHADOW_ROOM,
                            "motion-content rounded-lg transition-[box-shadow,background-color]",
                            isCurrentMatch && "ring-2 ring-info ring-offset-2 ring-offset-background",
                            isAnyMatch && !isCurrentMatch && "ring-1 ring-info/30",
                            focusedTrajectoryTurnKey === turnKey && "ring-2 ring-accent ring-offset-2 ring-offset-background"
                          )}
                        >
                          <MemoizedMessageBubble
                            message={turn.message}
                            onOpenFile={onOpenFile}
                            onOpenUrl={onOpenUrl}
                            sessionId={session?.id}
                            compactMode={compactMode}
                            foldUserMessage={variant === 'conversation' && !isSearchActive && !isSelectingShare}
                            revealReferences={isSearchActive || isSelectingShare}
                            onOpenReference={turn.message.references || turn.message.content?.includes('**File follow-ups**') ? openReference : undefined}
                            onRetry={turn.message.inputReception?.disposition === 'rejected' ? () => {
                              const input = turn.message
                              if (input.inputReception?.reason === 'client_send_failed' && onRetrySend) {
                                void onRetrySend(input.id)
                              } else {
                                void window.electronAPI.sessionCommand(session.id, { type: 'retrySavedInput', inputId: input.backendMessageId ?? input.id })
                                  .catch(error => toast.error(String(error)))
                              }
                            } : undefined}
                          />
                        </div>
                      )
                    }

                    // System turns share the conversation's file actions.
                    if (turn.type === 'system') {
                      const commission = turn.message.commission
                      if (commission?.kind === 'waiting' && session?.messages.some(message =>
                        message.commission?.kind === 'delivery' && message.commission.inputId === commission.inputId)) return null
                      const waiting = commission?.kind === 'delivery' ? session?.messages.filter(message =>
                        message.commission?.kind === 'waiting' && message.commission.inputId === commission.inputId) : undefined
                      return (
                        <div
                          key={turnKey}
                          data-transcript-turn={turnKey}
                          style={historyStyle}
                          ref={el => { if (el) turnRefs.current.set(turnKey, el); else turnRefs.current.delete(turnKey) }}
                          className={cn(
                            historyStyle && HISTORY_SHADOW_ROOM_BOXED,
                            "motion-content rounded-lg transition-[box-shadow,background-color]",
                            isCurrentMatch && "ring-2 ring-info ring-offset-2 ring-offset-background",
                            isAnyMatch && !isCurrentMatch && "ring-1 ring-info/30",
                            focusedTrajectoryTurnKey === turnKey && "ring-2 ring-accent ring-offset-2 ring-offset-background"
                          )}
                        >
                          <MemoizedMessageBubble
                            message={turn.message}
                            onOpenArtifact={openArtifact}
                            commissionHistory={waiting}
                            onOpenFile={onOpenFile}
                            onOpenUrl={onOpenUrl}
                            sessionId={session?.id}
                            onRetry={turn.message.retryInputId ? () => {
                              void window.electronAPI.sessionCommand(session.id, { type: 'retrySavedInput', inputId: turn.message.retryInputId! })
                                .catch(error => toast.error(String(error)))
                            } : undefined}
                          />
                        </div>
                      )
                    }

                    // Auth-request turns - render inline auth UI
                    // mt-2 matches ResponseCard spacing for visual consistency
                    if (turn.type === 'auth-request') {
                      // Interactive only if no user message follows
                      const isAuthInteractive = startIndex + index >= lastUserTurnIndex
                      return (
                        <div
                          key={turnKey}
                          data-transcript-turn={turnKey}
                          style={historyStyle}
                          ref={el => { if (el) turnRefs.current.set(turnKey, el); else turnRefs.current.delete(turnKey) }}
                          className={cn(
                            historyStyle && HISTORY_SHADOW_ROOM_BOXED,
                            "motion-content mt-2 rounded-lg transition-[box-shadow,background-color]",
                            isCurrentMatch && "ring-2 ring-info ring-offset-2 ring-offset-background",
                            isAnyMatch && !isCurrentMatch && "ring-1 ring-info/30",
                            focusedTrajectoryTurnKey === turnKey && "ring-2 ring-accent ring-offset-2 ring-offset-background"
                          )}
                        >
                          <MemoizedAuthRequestCard
                            message={turn.message}
                            sessionId={session.id}
                            onRespondToCredential={onRespondToCredential}
                            isInteractive={isAuthInteractive}
                          />
                        </div>
                      )
                    }

                    // Check if this is the last response (for Accept Plan button visibility)
                    const isLastResponse = startIndex + index >= lastUserTurnIndex

                    // Assistant turns - render with TurnCard (buffered streaming)
                    const assistantUiKey = getAssistantTurnUiKey(turn, index)
                    const turnArtifactEvents = artifactEventsForTurn(turn.activities).filter(event => event.sessionId === session.id)
                    const imageActivities = imageActivitiesForTurn(turn.activities, turn.isComplete)
                    const response = turn.response && turnArtifactEvents.length > 0
                      ? {
                          ...turn.response,
                          text: dedupeArtifactPreviews(
                            turn.response.text,
                            turnArtifactEvents,
                            artifactStore.artifacts,
                          ),
                        }
                      : turn.response
                    return (
                      <div
                        key={turnKey}
                        data-transcript-turn={turnKey}
                          style={historyStyle}
                        ref={el => { if (el) turnRefs.current.set(turnKey, el); else turnRefs.current.delete(turnKey) }}
                        className={cn(
                          "pt-2",
                          historyStyle && HISTORY_SHADOW_ROOM,
                          "motion-content rounded-lg transition-[box-shadow,background-color]",
                          isCurrentMatch && "ring-2 ring-info ring-offset-2 ring-offset-background",
                          isAnyMatch && !isCurrentMatch && "ring-1 ring-info/30",
                          focusedTrajectoryTurnKey === turnKey && "ring-2 ring-accent ring-offset-2 ring-offset-background"
                        )}
                      >
                      <TurnCard
                        onShare={onShareMessage}
                        sessionId={session.id}
                        sessionFolderPath={session.sessionFolderPath}
                        hasActiveFollowUpAnnotations={followUpInputItems.length > 0}
                        turnId={turn.turnId}
                        activities={turn.activities}
                        response={response}
                        responseSupplement={turnArtifactEvents.length > 0 || imageActivities.length > 0 ? (
                          <ArtifactTurnCards
                            events={turnArtifactEvents}
                            imageActivities={imageActivities}
                            {...imageActions}
                            artifacts={artifactStore.artifacts}
                            onOpen={openArtifact}
                          />
                        ) : undefined}
                        intent={turn.intent}
                        isStreaming={turn.isStreaming}
                        isComplete={turn.isComplete}
                        isExpanded={expandedTurns.has(assistantUiKey)}
                        onExpandedChange={(expanded) => toggleTurn(assistantUiKey, expanded)}
                        expandedActivityGroups={expandedActivityGroups}
                        onExpandedActivityGroupsChange={setExpandedActivityGroups}
                        todos={turn.todos}
                        onOpenFile={onOpenFile}
                        onOpenUrl={onOpenUrl}
                        isLastResponse={isLastResponse}
                        compactMode={compactMode}
                        sendMessageKey={sendMessageKey}
                        openAnnotationRequest={openAnnotationRequest}
                        onBranch={session?.supportsBranching ? async (messageId: string, _options?: { newPanel?: boolean }) => {
                          if (!session) return
                          try {
                            const child = await appShellContext.onCreateSession(
                              session.workspaceId,
                              {
                                branchFromMessageId: messageId,
                                branchFromSessionId: session.id,
                                name: `Branch of ${session.name || 'Untitled'}`,
                                // Keep branch on the same backend/provider by inheriting parent session settings.
                                llmConnection: session.llmConnection,
                                model: session.model,
                                permissionMode: session.permissionMode,
                                workingDirectory: session.workingDirectory,
                                enabledSourceSlugs: session.enabledSourceSlugs,
                              }
                            )
                            navigate(routes.view.allSessions(child.id))
                          } catch (error) {
                            const rawMessage = error instanceof Error ? error.message : 'Failed to create branch'
                            const message = rawMessage.includes('source and target providers must match')
                              || rawMessage.includes('same provider/backend')
                              ? 'Branching is only supported within the same provider/backend. Switch this session connection and try again.'
                              : rawMessage
                            toast.error(t('toast.couldNotCreateBranch'), { description: message })
                          }
                        } : undefined}
                        {...annotationActions}
                        onSaveAndSendFollowUp={handleSaveAndSendFollowUp}
                        onAcceptPlan={() => {
                          const planMessage = session?.messages.findLast(m => m.role === 'plan')

                          window.dispatchEvent(new CustomEvent('craft:approve-plan', {
                            detail: {
                              sessionId: session?.id,
                              planPath: planMessage?.planPath,
                              planSnapshot: planMessage ? { id: planMessage.id, content: planMessage.content } : undefined,
                              includeDraftInput: true,
                              source: 'plan-card',
                            },
                          }))
                        }}
                        onAcceptPlanWithCompact={() => {
                          const planMessage = session?.messages.findLast(m => m.role === 'plan')

                          window.dispatchEvent(new CustomEvent('craft:approve-plan-with-compact', {
                            detail: {
                              sessionId: session?.id,
                              planPath: planMessage?.planPath,
                              planSnapshot: planMessage ? { id: planMessage.id, content: planMessage.content } : undefined,
                              includeDraftInput: true,
                              source: 'plan-card',
                            },
                          }))
                        }}
                        onRead={(text, messageId) => {
                          openPreviewEntry({ content: text, title: t('contentPanel.preview.response'), id: `response:${messageId ?? assistantUiKey}`, messageId })
                        }}
                        onOpenDetails={() => openPreviewEntry({
                          content: turn, title: t('contentPanel.preview.turnDetails'), id: `turn:${assistantUiKey}`,
                        })}
                        onOpenActivityDetails={(activity) => {
                          // Write tool for .md/.txt → pop-out document rather than a
                          // diff, since these are better viewed as formatted documents
                          const isDocumentWrite = activity.toolName === 'Write' && (() => {
                            const actInput = activity.toolInput as Record<string, unknown> | undefined
                            const fp = (actInput?.file_path as string) || ''
                            const ext = fp.split('.').pop()?.toLowerCase()
                            return ext === 'md' || ext === 'txt'
                          })()

                          // Edit/Write tool → Files > Changed (focused on this change)
                          // Exception: Write to .md/.txt files goes to preview panel instead
                          if ((activity.toolName === 'Edit' || activity.toolName === 'Write') && !isDocumentWrite) {
                            const changes = collectFileChangesFromActivities(turn.activities)
                            const focusedChangeId = getFirstFileChangeIdForActivity(activity.id, changes)
                            if (changes.length > 0) {
                              openDiff(changes, focusedChangeId)
                            }
                          } else {
                            openPreviewEntry({
                              content: activity,
                              title: activity.type === 'thinking' ? t('turnCard.thinking') : activity.displayName || activity.toolName || t('contentPanel.preview.activity'),
                              id: `activity:${activity.id}`,
                            })
                          }
                        }}
                        hasEditOrWriteActivities={turn.activities.some(a =>
                          a.toolName === 'Edit' || a.toolName === 'Write'
                        )}
                        onOpenMultiFileDiff={() => {
                          const changes = collectFileChangesFromActivities(turn.activities)
                          if (changes.length > 0) {
                            openDiff(changes)
                          }
                        }}
                      />
                      {turn.assistantTaskDispatches && <AssistantDispatchReceipt tasks={turn.assistantTaskDispatches} onOpenWorker={openDispatchedSession} />}
                      </div>
                    )
                  })}
                    </motion.div>
                    )}
                    </AnimatePresence>
                  </motion.div>
                </AnimatePresence>
                <SessionTurnIndicator session={session} workspaceId={workspaceId} />
                {/* Scroll Anchor: For auto-scroll to bottom */}
                <div ref={messagesEndRef} />
              </div>
              </ScrollArea>
            </div>
          </div>

          {/* The landing shares the transcript's grid cell and follows submitted messages. */}
          {showNewSessionLanding && (
            <NewSessionLanding key={session.id} sessionId={session.id} composerRef={isInputDisabled ? undefined : textareaRef} />
          )}
          </div>

          {/* === INPUT CONTAINER: FreeForm or Structured Input === */}
          {/* Workspace prompt chips: only while the session is still empty, since a
              starter sends one message and then stops being relevant. */}
          {showNewSessionLanding && (chatStarters?.length ?? 0) > 0 && (
            <ChatStarters
              starters={chatStarters ?? []}
              disabled={isInputDisabled || disableSend || connectionUnavailable}
              onSelect={handleRunChatStarter}
            />
          )}
          <div className="relative shrink-0">
          <div style={{ visibility: shareSelectionBar ? 'hidden' : undefined }} inert={shareSelectionBar ? true : undefined} aria-hidden={shareSelectionBar ? true : undefined}>
          <ChatInputZone
            inputDraft={inputDraft}
            compactMode={compactMode}
            permissionMode={permissionMode}
            previousPermissionMode={previousPermissionMode}
            onPermissionModeChange={onPermissionModeChange}
            tasks={backgroundTasks}
            sessionId={session.id}
            sessionFolderPath={sessionFolderPath}
            onKillTask={killTask}
            onInsertMessage={onInputChange}
            sessionLabels={session.labels}
            labels={labels}
            onLabelsChange={onLabelsChange}
            sessionStatuses={sessionStatuses}
            currentSessionStatus={session.sessionStatus || 'todo'}
            onSessionStatusChange={onSessionStatusChange}
            activePlugin={activePlugin}
            onActivePluginChange={onActivePluginChange}
            inputProps={{
              placeholder,
              disabled: isInputDisabled,
              isProcessing: session.isProcessing,
              onAnimatedHeightChange: handleAnimatedHeightChange,
              onSubmit: handleSubmit,
              onStop: handleStop,
              textareaRef,
              currentModel,
              onModelChange,
              thinkingLevel,
              onThinkingLevelChange,
              enabledModes,
              enableCompactModelPicker,
              structuredInput,
              onStructuredResponse: handleStructuredResponse,
              inputValue,
              onInputChange,
              attachmentsValue,
              onAttachmentsChange,
              sources,
              enabledSourceSlugs: session.enabledSourceSlugs,
              onSourcesChange: handleComposerSourcesChange,
              skills,
              plugins,
              activePlugin,
              onActivePluginChange,
              workspaceId,
              workingDirectory,
              onWorkingDirectoryChange,
              disableSend: disableSend || connectionUnavailable,
              connectionUnavailable,
              isEmptySession: session.messages.length === 0,
              currentConnection: session.llmConnection,

              contextStatus: {
                isCompacting: session.currentStatus?.statusType === 'compacting',
                ...contextBadgeUsage(session.tokenUsage),
              },
              followUpItems: followUpInputItems,
              onFollowUpClick: handleFollowUpChipClick,
              onFollowUpIndexClick: handleFollowUpIndexClick,
            }}
          />
          </div>
          {shareSelectionBar && <div className="absolute inset-x-0 bottom-0">{shareSelectionBar}</div>}
          </div>
          </div>


        </div>
      ) : null}

    </div>
    {editingFileNote && editingFileItem && readerWorkspaceId && session && <ReaderFollowUpMenu key={editingFileItem.id}
      owner={{ workspaceId: readerWorkspaceId, sessionId: session.id }} item={editingFileItem} anchor={editingFileNote.anchor}
      existing onClose={() => setEditingFileNote(undefined)} />}
    </FileReadingScope>
  )
})

/**
 * MessageBubble - Renders a single message based on its role
 *
 * Message Roles & Styles:
 * - user:      Right-aligned, blue (bg-foreground), white text
 * - assistant: Left-aligned, gray (bg-muted), markdown rendered with clickable links
 * - error:     Left-aligned, red border/bg, warning icon + error message
 * - status:    Centered pill badge with pulsing dot (e.g., t("chat.processing.thinking"))
 *
 * Note: Tool messages are rendered by TurnCard, not MessageBubble
 */
