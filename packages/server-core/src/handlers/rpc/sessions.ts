import { readFile, writeFile, stat } from 'fs/promises'
import { join } from 'path'
import { RPC_CHANNELS, type FileAttachment, type SendMessageOptions, type SessionEvent, type SessionFileScope } from '@phaneris/shared/protocol'
import { validateSessionId } from '@phaneris/shared/sessions'
import type { StoredAttachment } from '@phaneris/core/types'
import { getWorkspaceByNameOrId } from '@phaneris/shared/config/workspace-selection';
import { accessReaderFollowUps } from '@phaneris/shared/sessions'
import { perf } from '@phaneris/shared/utils'
import { isValidThinkingLevel, THINKING_LEVEL_IDS } from '@phaneris/shared/agent/thinking-levels'

const VALID_THINKING_LEVELS_LIST = THINKING_LEVEL_IDS.map(id => `'${id}'`).join(', ')
import { pushTyped, type RequestContext, type RpcServer } from '@phaneris/server-core/transport'
import type { HandlerDeps } from '../handler-deps'
import type { ISessionManager } from '../session-manager-interface'
import { setTransferableHandler } from './transfer'
import { SessionReadStore } from './session-read-store'
import { projectLegacyAutomationRun } from '../../sessions/legacy-automation-run'
import type { SessionHistoryCursor, SessionReadCursor } from '@phaneris/shared/protocol'
import { cancelSessionSearchesForClient } from '../../services/search'

const sessionReads = new SessionReadStore()

interface ClientSessionWatchState {
  watcher: import('fs').FSWatcher
  sessionId: string
  scope: SessionFileScope
  debounceTimer: ReturnType<typeof setTimeout> | null
}

// Per-client and per-scope watcher state. The Info popover watches durable
// session assets while the Files workbench can simultaneously watch the work
// folder without either subscription replacing the other.
const clientSessionWatches = new Map<string, ClientSessionWatchState>()

function sessionFileWatchKey(clientId: string, scope: SessionFileScope): string {
  return `${clientId}:${scope}`
}

const SESSION_GET_LOG_ID_LIMIT = 25

function summarizeIds(ids: Iterable<string>, limit = SESSION_GET_LOG_ID_LIMIT) {
  const all = Array.from(ids)
  return {
    count: all.length,
    ids: all.slice(0, limit),
    truncated: all.length > limit,
  }
}

function sessionWorkspaceDistribution(sessions: Array<{ workspaceId?: string }>): Record<string, number> {
  const distribution: Record<string, number> = {}
  for (const session of sessions) {
    const key = session.workspaceId || '(missing)'
    distribution[key] = (distribution[key] ?? 0) + 1
  }
  return distribution
}

/**
 * Clean up session file watcher for a client.
 * Called from main process disconnect hooks to prevent watcher leaks.
 */
export function cleanupSessionFileWatchForClient(clientId: string): void {
  cancelSessionSearchesForClient(clientId)
  void sessionReads.closeForClient(clientId)
  for (const [key, state] of clientSessionWatches) {
    if (!key.startsWith(`${clientId}:`)) continue
    if (state.debounceTimer) {
      clearTimeout(state.debounceTimer)
      state.debounceTimer = null
    }
    state.watcher.close()
    clientSessionWatches.delete(key)
  }
}

// Recursive directory scanner for session files
// Filters out internal files (session.jsonl) and hidden files (. prefix)
// Returns only non-empty directories
const WORKING_DIRECTORY_SKIP_NAMES = new Set([
  'node_modules', '.git', '.svn', '.hg', 'dist', 'build', '.next', '.nuxt',
  '.cache', '__pycache__', 'vendor', '.idea', '.vscode', 'coverage',
  '.nyc_output', '.turbo', 'out',
])

async function scanSessionDirectory(
  dirPath: string,
  scope: SessionFileScope = 'session',
): Promise<import('@phaneris/shared/protocol').SessionFile[]> {
  const { readdir, stat } = await import('fs/promises')
  const entries = await readdir(dirPath, { withFileTypes: true })
  const files: import('@phaneris/shared/protocol').SessionFile[] = []

  for (const entry of entries) {
    // Skip internal and hidden files
    if (entry.name === 'session.jsonl') continue
    if (scope === 'session' && entry.name.startsWith('.')) continue
    if (scope === 'working' && WORKING_DIRECTORY_SKIP_NAMES.has(entry.name)) continue

    const fullPath = join(dirPath, entry.name)

    if (entry.isDirectory()) {
      // Recursively scan subdirectory
      const children = await scanSessionDirectory(fullPath, scope)
      // Only include non-empty directories
      if (children.length > 0) {
        files.push({
          name: entry.name,
          path: fullPath,
          type: 'directory',
          children,
        })
      }
    } else {
      const stats = await stat(fullPath)
      files.push({
        name: entry.name,
        path: fullPath,
        type: 'file',
        size: stats.size,
      })
    }
  }

  // Sort: directories first, then alphabetically
  return files.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1
    return a.name.localeCompare(b.name)
  })
}

export const HANDLED_CHANNELS = [
  RPC_CHANNELS.sessions.GET,
  RPC_CHANNELS.sessions.GET_UNREAD_SUMMARY,
  RPC_CHANNELS.sessions.MARK_ALL_READ,
  RPC_CHANNELS.sessions.CREATE,
  RPC_CHANNELS.sessions.DELETE,
  RPC_CHANNELS.sessions.GET_MESSAGES,
  RPC_CHANNELS.sessions.READ_MESSAGES,
  RPC_CHANNELS.sessions.READ_HISTORY,
  RPC_CHANNELS.sessions.CLOSE_MESSAGES_READ,
  RPC_CHANNELS.sessions.GET_RECOVERY_EVIDENCE,
  RPC_CHANNELS.sessions.GET_FILE_NET_CHANGES,
  RPC_CHANNELS.sessions.RECONCILE_TOOL,
  RPC_CHANNELS.sessions.QUERY_RECONCILE_TOOL,
  RPC_CHANNELS.sessions.RECONCILE_MODEL,
  RPC_CHANNELS.sessions.SEND_MESSAGE,
  RPC_CHANNELS.sessions.CANCEL,
  RPC_CHANNELS.sessions.KILL_SHELL,
  RPC_CHANNELS.tasks.GET_OUTPUT,
  RPC_CHANNELS.sessions.RESPOND_TO_PERMISSION,
  RPC_CHANNELS.sessions.RESPOND_TO_CREDENTIAL,
  RPC_CHANNELS.sessions.RESPOND_TO_ASK_USER,
  RPC_CHANNELS.sessions.COMMAND,
  RPC_CHANNELS.sessions.GET_PENDING_PLAN_EXECUTION,
  RPC_CHANNELS.sessions.GET_PERMISSION_MODE_STATE,
  RPC_CHANNELS.sessions.SEARCH_CONTENT,
  RPC_CHANNELS.sessions.GET_FILES,
  RPC_CHANNELS.sessions.GET_NOTES,
  RPC_CHANNELS.sessions.SET_NOTES,
  RPC_CHANNELS.sessions.WATCH_FILES,
  RPC_CHANNELS.sessions.UNWATCH_FILES,
  RPC_CHANNELS.sessions.EXPORT,
  RPC_CHANNELS.sessions.IMPORT,
  RPC_CHANNELS.sessions.EXPORT_REMOTE_TRANSFER,
  RPC_CHANNELS.sessions.IMPORT_REMOTE_TRANSFER,
] as const

/**
 * M-1: enforce session→workspace ownership at the RPC layer.
 *
 * When the calling client has a claimed workspace (ctx.workspaceId — set at
 * handshake and kept current by SWITCH_WORKSPACE via updateClientWorkspace),
 * reject access to sessions that belong to a different workspace. Clients
 * without a claimed workspace (null — e.g. legacy single-user desktop flows)
 * fall back to the previous behavior so they are never broken.
 *
 * Also validates the sessionId format (path-traversal defense) before use.
 */
function assertSessionWorkspaceOwnership(
  sessionManager: ISessionManager,
  ctx: RequestContext,
  sessionId: string,
): void {
  validateSessionId(sessionId)
  const claimedWorkspace = ctx.workspaceId
  if (!claimedWorkspace) return

  const sessionWorkspaceId = sessionManager.getSessionWorkspaceId(sessionId)
  if (sessionWorkspaceId !== null && sessionWorkspaceId !== claimedWorkspace) {
    throw new Error(`Session ${sessionId} does not belong to workspace ${claimedWorkspace}`)
  }
}

export function registerSessionsHandlers(server: RpcServer, deps: HandlerDeps): void {
  const { sessionManager, platform } = deps
  const log = platform.logger

  // Bound clients may only operate on their current workspace for these
  // commands. Unbound legacy clients retain explicit-target compatibility.
  const currentWorkspace = (ctx: RequestContext, requested?: string): string | undefined => {
    const bound = ctx.workspaceId ?? (ctx.webContentsId != null ? deps.windowManager?.getWorkspaceForWindow(ctx.webContentsId) : undefined)
    if (bound && requested && bound !== requested) throw new Error(`Request does not belong to workspace ${bound}`)
    return bound ?? requested
  }

  // Get all sessions for the calling window's workspace
  // Waits for initialization to complete so sessions are never returned empty during startup
  server.handle(RPC_CHANNELS.sessions.GET, async (ctx) => {
    try {
      await sessionManager.waitForInit()
    } catch (error) {
      log.error('GET_SESSIONS continuing after initialization failure:', error)
    }
    const end = perf.start('rpc.getSessions')
    const windowWorkspaceId = ctx.webContentsId != null
      ? deps.windowManager?.getWorkspaceForWindow(ctx.webContentsId)
      : undefined
    const workspaceId = ctx.workspaceId ?? windowWorkspaceId
    const sessions = sessionManager.getSessions(workspaceId ?? undefined)
    end()

    log.info('[sessions:get] result', {
      ctxWorkspaceId: ctx.workspaceId,
      webContentsId: ctx.webContentsId,
      windowWorkspaceId,
      resolvedWorkspaceId: workspaceId,
      returnedCount: sessions.length,
      returnedWorkspaceIds: sessionWorkspaceDistribution(sessions),
      returnedIds: summarizeIds(sessions.map(s => s.id)),
    })

    return sessions
  })

  // Get unread summary across all workspaces
  server.handle(RPC_CHANNELS.sessions.GET_UNREAD_SUMMARY, async () => {
    try {
      await sessionManager.waitForInit()
    } catch (error) {
      log.error('GET_UNREAD_SUMMARY continuing after initialization failure:', error)
    }
    return sessionManager.getUnreadSummary()
  })

  server.handle(RPC_CHANNELS.sessions.MARK_ALL_READ, async (ctx, workspaceId: string) => {
    return sessionManager.markAllSessionsRead(currentWorkspace(ctx, workspaceId)!)
  })

  // Get a single session with messages (for lazy loading)
  server.handle(RPC_CHANNELS.sessions.GET_MESSAGES, async (ctx, sessionId: string) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    const end = perf.start('rpc.getSessionMessages')
    const session = await projectLegacyAutomationRun(await sessionManager.getSession(sessionId))
    end()
    return session
  })

  server.handle(RPC_CHANNELS.sessions.READ_MESSAGES, async (ctx, sessionId: string, cursor?: SessionReadCursor) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    if (cursor) return sessionReads.read(ctx, sessionId, cursor.readId, cursor.offset)
    const session = await projectLegacyAutomationRun(await sessionManager.getSession(sessionId))
    return session ? sessionReads.start(ctx, session) : null
  })
  server.handle(RPC_CHANNELS.sessions.READ_HISTORY, async (ctx, sessionId: string, before?: SessionHistoryCursor) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    const page = await projectLegacyAutomationRun(await sessionManager.getSessionHistoryPage?.(sessionId, before ?? undefined))
    return page ? sessionReads.start(ctx, page) : null
  })
  server.handle(RPC_CHANNELS.sessions.CLOSE_MESSAGES_READ, async (ctx, sessionId: string, readId: string) => {
    await sessionReads.close(ctx, sessionId, readId)
  })

  // Read-only canonical evidence for a parked/settled tool operation. Session
  // ownership is checked before the runtime database is queried.
  server.handle(RPC_CHANNELS.sessions.GET_RECOVERY_EVIDENCE, async (
    ctx,
    sessionId: string,
    toolOperationId: string,
  ) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    return sessionManager.getRecoveryEvidence(sessionId, toolOperationId)
  })

  server.handle(RPC_CHANNELS.sessions.GET_FILE_NET_CHANGES, async (ctx, sessionId: string) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    return sessionManager.getFileNetChanges(sessionId)
  })

  server.handle(RPC_CHANNELS.sessions.RECONCILE_TOOL, async (
    ctx,
    sessionId: string,
    request: Omit<import('@phaneris/shared/durable-runtime').ToolReconciliationRequest, 'sessionId' | 'actor'>,
  ) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    return sessionManager.reconcileTool({
      ...request,
      sessionId,
      // Actor identity is transport-derived and cannot be forged by the client payload.
      actor: { type: 'user', id: ctx.clientId },
    })
  })

  server.handle(RPC_CHANNELS.sessions.QUERY_RECONCILE_TOOL, async (
    ctx,
    sessionId: string,
    toolOperationId: string,
  ) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    await sessionManager.waitForInit()
    return sessionManager.queryAndReconcileTool(
      sessionId,
      toolOperationId,
      { type: 'user', id: ctx.clientId },
    )
  })

  server.handle(RPC_CHANNELS.sessions.RECONCILE_MODEL, async (
    ctx,
    sessionId: string,
    request: Omit<import('@phaneris/shared/durable-runtime').ModelReconciliationRequest, 'sessionId' | 'actor'>,
  ) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    return sessionManager.reconcileModel({
      ...request,
      sessionId,
      actor: { type: 'user', id: ctx.clientId },
    })
  })

  // Create a new session
  server.handle(RPC_CHANNELS.sessions.CREATE, async (_ctx, workspaceId: string, options?: import('@phaneris/shared/protocol').CreateSessionOptions) => {
    const end = perf.start('rpc.createSession', { workspaceId })
    // The renderer adds the session synchronously from this return value (App.tsx handleCreateSession),
    // so suppress the broadcast to avoid a redundant hydrate round-trip.
    const session = await sessionManager.createSession(workspaceId, options, { emitCreatedEvent: false })
    end()
    return session
  })

  // Delete a session
  server.handle(RPC_CHANNELS.sessions.DELETE, async (ctx, sessionId: string) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    return sessionManager.deleteSession(sessionId)
  })

  // Send a message to a session (with optional file attachments).
  //
  // Behavior:
  //   - Awaits until the user message is persisted to disk, then returns
  //     `{ accepted: true, messageId }`. This guarantees the message survives
  //     a mid-stream crash (#616).
  //   - The actual model-streaming work continues in the background; results
  //     flow back via SESSION_EVENT as before.
  //   - Pre-persist errors (session not found, etc.) reject the RPC so the
  //     caller can show a synchronous error.
  //   - Post-persist errors (model API failures, etc.) are routed via the
  //     event stream as today.
  // attachments: FileAttachment[] for Claude (has content), storedAttachments: StoredAttachment[] for persistence (has thumbnailBase64)
  server.handle(RPC_CHANNELS.sessions.SEND_MESSAGE, async (ctx, sessionId: string, message: string, attachments?: FileAttachment[], storedAttachments?: StoredAttachment[], options?: SendMessageOptions) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    const { readerFollowUps, ...inputOptions } = options ?? {}
    const receipt = await sessionManager.submitInput(sessionId, { text: message, attachments, storedAttachments, options: options ? inputOptions : undefined },
      { kind: 'direct_user', channel: 'rpc', callerClientId: ctx.clientId }).accepted
    if (receipt.accepted && readerFollowUps?.length) {
      // The host also consumes on replay of an accepted input, even if the
      // originating window lost its connection before receiving the receipt.
      const workspaceId = sessionManager.getSessionWorkspaceId(sessionId)
      const workspace = workspaceId && getWorkspaceByNameOrId(workspaceId)
      if (workspace) {
        try {
          const state = accessReaderFollowUps(workspace.rootPath, sessionId, { type: 'remove', items: readerFollowUps })
          pushTyped(server, RPC_CHANNELS.drafts.READER_FOLLOW_UPS_CHANGED, { to: 'workspace', workspaceId: workspace.id }, sessionId, state.version)
        } catch (error) { log.warn('Could not clear submitted reader follow-ups', error) }
      }
    }
    return receipt
  })

  // Cancel processing
  server.handle(RPC_CHANNELS.sessions.CANCEL, async (ctx, sessionId: string, silent?: boolean) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    return sessionManager.cancelProcessing(sessionId, silent)
  })

  // Kill background shell
  server.handle(RPC_CHANNELS.sessions.KILL_SHELL, async (ctx, sessionId: string, shellId: string) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    return sessionManager.killShell(sessionId, shellId)
  })

  // Get background task output
  server.handle(RPC_CHANNELS.tasks.GET_OUTPUT, async (ctx, taskId: string) => {
    try {
      const output = await sessionManager.getTaskOutput(taskId, currentWorkspace(ctx))
      return output
    } catch (err) {
      log.error('Failed to get task output:', err)
      throw err
    }
  })

  // Respond to a permission request (bash command approval)
  // Returns true if the response was delivered, false if agent/session is gone
  server.handle(RPC_CHANNELS.sessions.RESPOND_TO_PERMISSION, async (ctx, sessionId: string, requestId: string, allowed: boolean, alwaysAllow: boolean, options?: import('@phaneris/shared/protocol').PermissionResponseOptions) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    return sessionManager.respondToPermission(sessionId, requestId, allowed, alwaysAllow, options)
  })

  // Respond to a credential request (secure auth input)
  // Returns true if the response was delivered, false if agent/session is gone
  server.handle(RPC_CHANNELS.sessions.RESPOND_TO_CREDENTIAL, async (ctx, sessionId: string, requestId: string, response: import('@phaneris/shared/protocol').CredentialResponse) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    return sessionManager.respondToCredential(sessionId, requestId, response)
  })

  // Respond to a pending ask_user question.
  // Returns true if the answer was delivered, false if the request is no longer pending.
  server.handle(RPC_CHANNELS.sessions.RESPOND_TO_ASK_USER, async (ctx, sessionId: string, requestId: string, response: import('@phaneris/shared/protocol').AskUserResponse) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    return sessionManager.respondToAskUser(sessionId, requestId, response)
  })

  // ==========================================================================
  // Consolidated Command Handlers
  // ==========================================================================

  // Session commands - consolidated handler for session operations
  server.handle(RPC_CHANNELS.sessions.COMMAND, async (
    ctx,
    sessionId: string,
    command: import('@phaneris/shared/protocol').SessionCommand
  ) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    switch (command.type) {
      case 'flag':
        return sessionManager.flagSession(sessionId)
      case 'unflag':
        return sessionManager.unflagSession(sessionId)
      case 'archive':
        return sessionManager.archiveSession(sessionId)
      case 'unarchive':
        return sessionManager.unarchiveSession(sessionId)
      case 'rename':
        return sessionManager.renameSession(sessionId, command.name)
      case 'setSessionStatus':
        return sessionManager.setSessionStatus(sessionId, command.state)
      case 'markRead':
        return sessionManager.markSessionRead(sessionId)
      case 'markUnread':
        return sessionManager.markSessionUnread(sessionId)
      case 'setActiveViewing':
        // Track which session user is actively viewing (for unread state machine)
        return sessionManager.setActiveViewingSession(sessionId, command.workspaceId, ctx.clientId)
      case 'setPermissionMode':
        return sessionManager.setSessionPermissionMode(sessionId, command.mode)
      case 'setContextPolicy':
        return sessionManager.setSessionContextPolicy(sessionId, command.policy)
      case 'getPendingInputRequests':
        return sessionManager.getPendingInputRequests(sessionId)
      case 'retrySavedInput':
        return sessionManager.retrySavedInput(sessionId, command.inputId)
      case 'retryContextHandoff':
        return sessionManager.retryContextHandoff(sessionId)
      case 'recoverImageContext':
        return sessionManager.recoverImageContext(sessionId)
      case 'setThinkingLevel':
        // Validate thinking level before passing to session manager
        if (!isValidThinkingLevel(command.level)) {
          throw new Error(`Invalid thinking level: ${command.level}. Valid values: ${VALID_THINKING_LEVELS_LIST}`)
        }
        return sessionManager.setSessionThinkingLevel(sessionId, command.level)
      case 'updateWorkingDirectory':
        return sessionManager.updateWorkingDirectory(sessionId, command.dir)
      case 'setSources':
        return sessionManager.setSessionSources(sessionId, command.sourceSlugs)
      case 'setActivePlugin':
        return sessionManager.setSessionActivePlugin(sessionId, command.pluginName)
      case 'setLabels':
        return sessionManager.setSessionLabels(sessionId, command.labels)
      case 'setProjectId':
        return sessionManager.setSessionProjectId(sessionId, command.projectId)
      case 'setKanbanColumn':
        return sessionManager.setKanbanColumn(sessionId, command.column)
      case 'updatePlanning':
        return sessionManager.updateSessionPlanning(sessionId, command.patch)
      case 'showInFinder': {
        const sessionPath = sessionManager.getSessionPath(sessionId)
        if (sessionPath) {
          deps.platform.showItemInFolder?.(sessionPath)
        }
        return
      }
      case 'copyPath': {
        // Return the session folder path for copying to clipboard
        const sessionPath = sessionManager.getSessionPath(sessionId)
        return sessionPath ? { success: true, path: sessionPath } : { success: false }
      }
      case 'shareToViewer':
        return sessionManager.shareToViewer(sessionId)
      case 'updateShare':
        return sessionManager.updateShare(sessionId)
      case 'revokeShare':
        return sessionManager.revokeShare(sessionId)
      case 'refreshTitle':
        log.info(`IPC: refreshTitle received for session ${sessionId}`)
        return sessionManager.refreshTitle(sessionId)
      // Connection selection (switchable while the session is idle)
      case 'setConnection':
        log.info(`IPC: setConnection received for session ${sessionId}, connection: ${command.connectionSlug}`)
        return sessionManager.setSessionConnection(sessionId, command.connectionSlug)
      // Pending plan execution (Accept & Compact flow)
      case 'setPendingPlanExecution':
        return sessionManager.setPendingPlanExecution(sessionId, command.planPath, command.draftInputSnapshot, command.planMessageId)
      case 'markCompactionComplete':
        return sessionManager.markCompactionComplete(sessionId)
      case 'markPendingPlanExecutionDispatched':
        return sessionManager.markPendingPlanExecutionDispatched(sessionId)
      case 'clearPendingPlanExecution':
        return sessionManager.clearPendingPlanExecution(sessionId)
      case 'addAnnotation':
      case 'removeAnnotation':
      case 'updateAnnotation':
        return sessionManager.applyMessageAnnotation(sessionId, command)
      default: {
        const _exhaustive: never = command
        throw new Error(`Unknown session command: ${JSON.stringify(command)}`)
      }
    }
  })

  // Get pending plan execution state (for reload recovery)
  server.handle(RPC_CHANNELS.sessions.GET_PENDING_PLAN_EXECUTION, async (
    ctx,
    sessionId: string
  ) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    return sessionManager.getPendingPlanExecution(sessionId)
  })

  // Get authoritative permission mode diagnostics for renderer reconciliation
  server.handle(RPC_CHANNELS.sessions.GET_PERMISSION_MODE_STATE, async (
    ctx,
    sessionId: string
  ) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    return sessionManager.getSessionPermissionModeState(sessionId)
  })

  // ============================================================
  // Session Content Search
  // ============================================================

  // Search session content using ripgrep
  server.handle(RPC_CHANNELS.sessions.SEARCH_CONTENT, async (ctx, workspaceId: string, query: string, searchId?: string) => {
    workspaceId = currentWorkspace(ctx, workspaceId)!
    const id = searchId || Date.now().toString(36)
    log.info('[search]','ipc:request', { searchId: id, query })

    const workspace = getWorkspaceByNameOrId(workspaceId)
    if (!workspace) {
      log.warn('SEARCH_SESSIONS: Workspace not found:', workspaceId)
      return []
    }

    const { searchSessions } = await import('@phaneris/server-core/services')
    const { getWorkspaceSessionsPath } = await import('@phaneris/shared/workspaces')

    const sessionsDir = getWorkspaceSessionsPath(workspace.rootPath)
    log.debug(`SEARCH_SESSIONS: Searching "${query}" in ${sessionsDir}`)

    const results = await searchSessions(query, sessionsDir, {
      timeout: 5000,
      maxMatchesPerSession: 3,
      maxSessions: 50,
      searchId: id,
      clientId: ctx.clientId,
    })

    // Filter out hidden sessions (e.g., mini edit sessions)
    const allSessions = sessionManager.getSessions(workspaceId)
    const hiddenSessionIds = new Set(
      allSessions.filter(s => s.hidden).map(s => s.id)
    )
    const filteredResults = results.filter(r => !hiddenSessionIds.has(r.sessionId))

    log.info('[search]','ipc:response', { searchId: id, resultCount: filteredResults.length, totalFound: results.length })
    return filteredResults
  })

  // ============================================================
  // Session Info Panel (files, notes, file watching)
  // ============================================================

  const resolveFileRoot = (sessionId: string, scope: SessionFileScope): string | null => {
    if (scope === 'working') {
      const workingDirectory = sessionManager.getSessionWorkingDirectory(sessionId)
      const sessionPath = sessionManager.getSessionPath(sessionId)
      return workingDirectory && workingDirectory !== sessionPath ? workingDirectory : null
    }
    return sessionManager.getSessionPath(sessionId)
  }

  const stopFileWatch = (clientId: string, scope: SessionFileScope) => {
    const key = sessionFileWatchKey(clientId, scope)
    const state = clientSessionWatches.get(key)
    if (!state) return
    if (state.debounceTimer) clearTimeout(state.debounceTimer)
    state.watcher.close()
    clientSessionWatches.delete(key)
  }

  // Get files from either the durable session folder (Info) or the active
  // working directory (Files workbench). Session scope remains the default for
  // compatibility with existing callers.
  server.handle(RPC_CHANNELS.sessions.GET_FILES, async (
    ctx,
    sessionId: string,
    scope: SessionFileScope = 'session',
  ) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    const rootPath = resolveFileRoot(sessionId, scope)
    if (!rootPath) return []

    try {
      return await scanSessionDirectory(rootPath, scope)
    } catch (error) {
      log.error(`Failed to get ${scope} files:`, error)
      return []
    }
  })

  // Start watching one file scope. Session and working scopes are independent
  // so the Info popover and Files workbench can stay open together.
  server.handle(RPC_CHANNELS.sessions.WATCH_FILES, async (
    ctx,
    sessionId: string,
    scope: SessionFileScope = 'session',
  ) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    const clientId = ctx.clientId
    stopFileWatch(clientId, scope)

    const rootPath = resolveFileRoot(sessionId, scope)
    if (!rootPath) return

    try {
      const { watch } = await import('fs')

      const state: ClientSessionWatchState = {
        watcher: null as unknown as import('fs').FSWatcher,
        sessionId,
        scope,
        debounceTimer: null,
      }

      state.watcher = watch(rootPath, { recursive: true }, (_eventType, filename) => {
        // Ignore internal/hidden files and high-churn dependency/build trees.
        const pathParts = filename?.split(/[\\/]/) ?? []
        if (filename && (
          filename.includes('session.jsonl')
          || (scope === 'session' && pathParts.some(part => part.startsWith('.')))
          || (scope === 'working' && pathParts.some(part => WORKING_DIRECTORY_SKIP_NAMES.has(part)))
        )) {
          return
        }

        // Debounce: wait 100ms before notifying to batch rapid changes
        if (state.debounceTimer) {
          clearTimeout(state.debounceTimer)
        }

        state.debounceTimer = setTimeout(() => {
          pushTyped(server, RPC_CHANNELS.sessions.FILES_CHANGED, { to: 'client', clientId }, state.sessionId, state.scope)
        }, 100)
      })

      clientSessionWatches.set(sessionFileWatchKey(clientId, scope), state)
    } catch (error) {
      log.error(`Failed to start ${scope} file watcher:`, error)
    }
  })

  // Stop one scope without disrupting another open file surface.
  server.handle(RPC_CHANNELS.sessions.UNWATCH_FILES, async (
    ctx,
    scope: SessionFileScope = 'session',
  ) => {
    stopFileWatch(ctx.clientId, scope)
  })

  // Get session notes (reads notes.md from session directory)
  server.handle(RPC_CHANNELS.sessions.GET_NOTES, async (ctx, sessionId: string) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    const sessionPath = sessionManager.getSessionPath(sessionId)
    if (!sessionPath) return ''

    try {
      const notesPath = join(sessionPath, 'notes.md')
      const content = await readFile(notesPath, 'utf-8')
      return content
    } catch {
      // File doesn't exist yet - return empty string
      return ''
    }
  })

  // Set session notes (writes to notes.md in session directory)
  server.handle(RPC_CHANNELS.sessions.SET_NOTES, async (ctx, sessionId: string, content: string) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    const sessionPath = sessionManager.getSessionPath(sessionId)
    if (!sessionPath) {
      throw new Error(`Session not found: ${sessionId}`)
    }

    try {
      const notesPath = join(sessionPath, 'notes.md')
      await writeFile(notesPath, content, 'utf-8')
    } catch (error) {
      log.error('Failed to save session notes:', error)
      throw error
    }
  })

  // ============================================
  // Export / Import / Dispatch
  // ============================================

  // Export a session as a portable bundle
  server.handle(RPC_CHANNELS.sessions.EXPORT, async (ctx, sessionId: string) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    await sessionManager.waitForInit()
    const workspaceId = ctx.workspaceId ?? deps.windowManager?.getWorkspaceForWindow(ctx.webContentsId!)
    if (!workspaceId) throw new Error('No workspace context')

    const bundle = await sessionManager.exportSession(sessionId, workspaceId)
    if (!bundle) throw new Error(`Failed to export session ${sessionId}`)
    return bundle
  })

  // Import a session bundle into a target workspace
  // targetWorkspaceId is passed explicitly (not from context) so the renderer
  // can import into any workspace the server manages, not just the active one.
  const importHandler = async (_ctx: RequestContext, targetWorkspaceId: string, bundle: unknown, mode: string) => {
    await sessionManager.waitForInit()
    if (!targetWorkspaceId || typeof targetWorkspaceId !== 'string') throw new Error('targetWorkspaceId is required')
    if (mode !== 'move' && mode !== 'fork') throw new Error(`Invalid dispatch mode: ${mode}`)

    return sessionManager.importSession(targetWorkspaceId, bundle as import('@phaneris/shared/sessions').SessionBundle, mode)
  }
  server.handle(RPC_CHANNELS.sessions.IMPORT, importHandler)
  // Also register as transferable so chunked transfer can invoke it on commit
  setTransferableHandler(RPC_CHANNELS.sessions.IMPORT, importHandler)

  // Export a session as a summarized remote-transfer payload.
  server.handle(RPC_CHANNELS.sessions.EXPORT_REMOTE_TRANSFER, async (ctx, sessionId: string) => {
    assertSessionWorkspaceOwnership(sessionManager, ctx, sessionId)
    await sessionManager.waitForInit()
    const workspaceId = ctx.workspaceId ?? deps.windowManager?.getWorkspaceForWindow(ctx.webContentsId!)
    if (!workspaceId) throw new Error('No workspace context')

    const payload = await sessionManager.exportRemoteSessionTransfer(sessionId, workspaceId)
    if (!payload) throw new Error(`Failed to export remote transfer for session ${sessionId}`)
    return payload
  })

  // Import a summarized remote-transfer payload into a target workspace.
  server.handle(RPC_CHANNELS.sessions.IMPORT_REMOTE_TRANSFER, async (_ctx, targetWorkspaceId: string, payload: import('@phaneris/shared/protocol').RemoteSessionTransferPayload) => {
    await sessionManager.waitForInit()
    if (!targetWorkspaceId || typeof targetWorkspaceId !== 'string') throw new Error('targetWorkspaceId is required')
    return sessionManager.importRemoteSessionTransfer(targetWorkspaceId, payload)
  })
}
