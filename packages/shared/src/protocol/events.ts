/**
 * Typed event map for server → client push channels.
 * Keys are channel string literals, values are argument tuples.
 */

import type { ThemeOverrides, ThemePreferences } from '../config/index'
import type { LoadedSource } from '../sources/types'
import type { LoadedSkill } from '../skills/types'
import type { LoadedProject } from '../projects/types'
import type { LoadedPage } from '../pages/types'
import { RPC_CHANNELS } from './channels'
import type {
  SessionEvent,
  SessionFileScope,
  UnreadSummary,
  UpdateInfo,
  BrowserInstanceInfo,
  TerminalDataEvent,
  TerminalExitEvent,
  DeepLinkNavigation,
  TaskGenerateResult,
} from './dto'

export interface InputPreferences {
  autoCapitalisation: boolean
  sendMessageKey: 'enter' | 'cmd-enter'
  spellCheck: boolean
}

export interface BroadcastEventMap {
  [RPC_CHANNELS.drafts.READER_FOLLOW_UPS_CHANGED]: [sessionId: string, version: number]
  [RPC_CHANNELS.input.PREFERENCES_CHANGED]: [preferences: InputPreferences]
  [RPC_CHANNELS.assistantMemory.CHANGED]: [event: import('./assistant-memory').MemoryChanged]
  [RPC_CHANNELS.decisions.SESSION_CHANGED]: [sessionId: string, revision: number]
  [RPC_CHANNELS.terminal.DATA]: [event: TerminalDataEvent]
  [RPC_CHANNELS.terminal.EXIT]: [event: TerminalExitEvent]
  // Session events (workspace-scoped via broadcastToWorkspace)
  [RPC_CHANNELS.sessions.EVENT]: [event: SessionEvent]
  [RPC_CHANNELS.sessions.UNREAD_SUMMARY_CHANGED]: [summary: UnreadSummary]
  [RPC_CHANNELS.sessions.FILES_CHANGED]: [sessionId: string, scope?: SessionFileScope]

  // Domain change broadcasts (global via broadcastToAll)
  [RPC_CHANNELS.sources.CHANGED]: [workspaceId: string, sources: LoadedSource[]]
  [RPC_CHANNELS.labels.CHANGED]: [workspaceId: string]
  [RPC_CHANNELS.calendar.CHANGED]: [workspaceId: string]
  [RPC_CHANNELS.workItems.CHANGED]: [workspaceId: string]
  [RPC_CHANNELS.artifacts.CHANGED]: [workspaceId: string, sessionId?: string, artifactId?: string]
  [RPC_CHANNELS.residentAssistant.TASKS_CHANGED]: [workspaceId: string, taskId?: string]
  [RPC_CHANNELS.statuses.CHANGED]: [workspaceId: string]
  [RPC_CHANNELS.automations.CHANGED]: [workspaceId: string]
  [RPC_CHANNELS.skills.CHANGED]: [workspaceId: string, skills: LoadedSkill[]]
  [RPC_CHANNELS.projects.CHANGED]: [workspaceId: string, projects: LoadedProject[]]
  [RPC_CHANNELS.pages.CHANGED]: [workspaceId: string, pages: LoadedPage[]]
  [RPC_CHANNELS.tasks.GENERATED]: [workspaceId: string, result: TaskGenerateResult]
  [RPC_CHANNELS.llmConnections.CHANGED]: []
  [RPC_CHANNELS.permissions.DEFAULTS_CHANGED]: [value: null]

  // Theme broadcasts (global)
  [RPC_CHANNELS.theme.APP_CHANGED]: [theme: ThemeOverrides | null]
  [RPC_CHANNELS.theme.SYSTEM_CHANGED]: [isDark: boolean]
  [RPC_CHANNELS.theme.PREFERENCES_CHANGED]: [preferences: ThemePreferences]
  [RPC_CHANNELS.theme.USER_THEMES_CHANGED]: [data: { themeId: string }]
  [RPC_CHANNELS.theme.WORKSPACE_THEME_CHANGED]: [data: { workspaceId: string; themeId: string | null }]

  // Update broadcasts (global)
  [RPC_CHANNELS.update.AVAILABLE]: [info: UpdateInfo]
  [RPC_CHANNELS.update.DOWNLOAD_PROGRESS]: [progress: number]

  // Badge broadcasts (global)
  [RPC_CHANNELS.badge.DRAW]: [data: { count: number; iconDataUrl: string }]
  [RPC_CHANNELS.badge.DRAW_WINDOWS]: [data: { count: number }]

  // Window events (per-window)
  [RPC_CHANNELS.window.FOCUS_STATE]: [isFocused: boolean]
  [RPC_CHANNELS.window.CLOSE_REQUESTED]: []

  // Browser pane events (global)
  [RPC_CHANNELS.browserPane.STATE_CHANGED]: [info: BrowserInstanceInfo]
  [RPC_CHANNELS.browserPane.REMOVED]: [id: string]
  [RPC_CHANNELS.browserPane.INTERACTED]: [id: string]

  // Navigation events (per-window)
  [RPC_CHANNELS.notification.NAVIGATE]: [data: { workspaceId: string; sessionId: string }]
  [RPC_CHANNELS.deeplink.NAVIGATE]: [navigation: DeepLinkNavigation]

  // Copilot device code event (also used by the unified Pi OAuth flows: xAI/Kimi
  // device codes, OpenRouter auth URL + headless manual-code prompt)
  [RPC_CHANNELS.copilot.DEVICE_CODE]: [data: {
    userCode: string
    verificationUri: string
    /** OpenRouter headless hint / progress text from the SDK login flow. */
    instructions?: string
    progressMessage?: string
    /** True when the SDK login is waiting for a pasted authorization code. */
    manualCodeRequested?: boolean
    placeholder?: string
  }]

  // Menu events (per-window, no payload)
  [RPC_CHANNELS.menu.NEW_CHAT]: []
  [RPC_CHANNELS.menu.OPEN_SETTINGS]: []
  [RPC_CHANNELS.menu.KEYBOARD_SHORTCUTS]: []
  [RPC_CHANNELS.menu.TOGGLE_FOCUS_MODE]: []
  [RPC_CHANNELS.menu.TOGGLE_SIDEBAR]: []

  // Messaging gateway broadcasts
  [RPC_CHANNELS.messaging.BINDING_CHANGED]: [workspaceId: string]
  [RPC_CHANNELS.messaging.PLATFORM_STATUS]: [workspaceId: string, platform: string, connected: boolean]
}
