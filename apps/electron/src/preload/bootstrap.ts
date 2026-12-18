/**
 * WS-mode preload — replaces the full IPC preload (index.ts).
 *
 * Normal mode (local server):
 *   Creates a RoutedClient that routes LOCAL_ONLY channels to the local
 *   Electron server and REMOTE_ELIGIBLE channels to whichever server owns
 *   the active workspace (local or remote). Workspace switches swap the
 *   workspace client transparently.
 *
 * Thin-client mode (PHANERIS_SERVER_URL):
 *   Creates a single WsRpcClient connected to the remote server.
 *   All channels go to the remote server.
 *
 * On localhost the WS handshake completes in <1ms. The React app takes >100ms
 * to initialise, so by the time any component calls an API method, the
 * connection is established.
 */

import '@sentry/electron/preload'
import { contextBridge, ipcRenderer, shell, webUtils } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type { WindowBridge, WindowState } from '../shared/computer-use'
import { WsRpcClient, type TransportConnectionState } from '@phaneris/server-core/transport/client'
import { RoutedClient } from '../transport/routed-client'
import { buildClientApi } from '../transport/build-api'
import { CHANNEL_MAP } from '../transport/channel-map'
import { createSignInRunner, waitForJoinedOAuthFlow, raceDeadline, DEFAULT_OAUTH_FLOW_TTL_MS,
  SIGN_IN_RESTARTED, SIGN_IN_TIMED_OUT, type OAuthStartResult } from '../transport/source-oauth'
import { classifyExternalUrl, formatBlockedUrlError } from '@phaneris/shared/utils/url-safety'
import { createCallbackServer } from '@phaneris/shared/auth/callback-server'
import { CHATGPT_OAUTH_CONFIG } from '@phaneris/shared/auth/chatgpt-oauth-config'
import {
  CLIENT_OPEN_EXTERNAL,
  CLIENT_OPEN_PATH,
  CLIENT_SHOW_IN_FOLDER,
  CLIENT_CONFIRM_DIALOG,
  CLIENT_OPEN_FILE_DIALOG,
  CLIENT_BROWSER_INVOKE,
  LOCAL_CLIENT_CAPABILITIES,
} from '@phaneris/server-core/transport'
import type { ConfirmDialogSpec, FileDialogSpec, BrowserCapabilityRequest } from '@phaneris/server-core/transport'
import type { RpcClient } from '@phaneris/server-core/transport'
import type { RemoteServerConfig } from '@phaneris/core/types'
import type { ElectronAPI } from '../shared/types'
import type { ConfirmDialogRequestPayload } from '../shared/confirm-dialog'

// ---------------------------------------------------------------------------
// Client interface — common surface for both RoutedClient and WsRpcClient
// ---------------------------------------------------------------------------

interface TransportClient extends RpcClient {
  isChannelAvailable(channel: string): boolean
  getConnectionState(): TransportConnectionState
  onConnectionStateChanged(callback: (state: TransportConnectionState) => void): () => void
  reconnectNow(): void
}

// ---------------------------------------------------------------------------
// Connection setup
// ---------------------------------------------------------------------------

const webContentsId: number = ipcRenderer.sendSync('__get-web-contents-id')
const isClientOnly = !!process.env.PHANERIS_SERVER_URL

let client: TransportClient

if (isClientOnly) {
  // ── Thin-client mode ───────────────────────────────────────────────────
  // Single WsRpcClient connected directly to the remote server.
  // No local server, no routing — all channels go to remote.

  const wsUrl = process.env.PHANERIS_SERVER_URL!
  const wsToken = process.env.PHANERIS_SERVER_TOKEN ?? ''

  // Block unencrypted ws:// to non-localhost servers — tokens would be sent in cleartext
  const parsed = new URL(wsUrl)
  const isLocalhost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1'
  if (parsed.protocol === 'ws:' && !isLocalhost) {
    throw new Error(
      `Refusing to connect to remote server over unencrypted ws://. ` +
      `Use wss:// (TLS) for non-localhost connections. ` +
      `Set PHANERIS_RPC_TLS_CERT/KEY on the server to enable TLS.`
    )
  }

  // Workspace ID is optional — if missing, renderer shows a workspace picker
  const workspaceId = process.env.PHANERIS_WORKSPACE_ID || ipcRenderer.sendSync('__get-workspace-id') || undefined

  const wsClient = new WsRpcClient(wsUrl, {
    token: wsToken,
    workspaceId,
    webContentsId,
    autoReconnect: true,
    mode: 'remote',
    clientCapabilities: [...LOCAL_CLIENT_CAPABILITIES],
  })
  wsClient.connect()
  client = wsClient

} else {
  // ── Normal mode ────────────────────────────────────────────────────────
  // RoutedClient routes LOCAL_ONLY to local server, REMOTE_ELIGIBLE to
  // whichever server owns the workspace (local or remote).

  const wsPort: number = ipcRenderer.sendSync('__get-ws-port')
  const wsToken: string = ipcRenderer.sendSync('__get-ws-token')
  const workspaceId: string = ipcRenderer.sendSync('__get-workspace-id')

  const localClient = new WsRpcClient(`ws://127.0.0.1:${wsPort}`, {
    token: wsToken,
    workspaceId,
    webContentsId,
    autoReconnect: true,
    mode: 'local',
    clientCapabilities: [...LOCAL_CLIENT_CAPABILITIES],
  })

  // Check if the current workspace is remote (synchronous IPC during preload eval)
  const remoteConfig: RemoteServerConfig | null = ipcRenderer.sendSync('__get-workspace-remote-config')

  let initialWorkspaceClient: WsRpcClient
  if (remoteConfig && typeof remoteConfig.url === 'string') {
    // Workspace is remote — create a direct connection to the remote server
    initialWorkspaceClient = new WsRpcClient(remoteConfig.url, {
      token: remoteConfig.token,
      workspaceId: remoteConfig.remoteWorkspaceId,
      webContentsId,
      autoReconnect: true,
      mode: 'remote',
      clientCapabilities: [...LOCAL_CLIENT_CAPABILITIES],
      // Only the stored explicit opt-in may disable certificate validation.
      tlsRejectUnauthorized: remoteConfig.allowInsecureTls !== true,
    })
    initialWorkspaceClient.connect()
  } else {
    // Workspace is local — workspace client IS the local client
    initialWorkspaceClient = localClient
  }

  const routedClient = new RoutedClient(localClient, initialWorkspaceClient)

  // Set workspace ID mapping if initial workspace is remote
  if (remoteConfig) {
    routedClient.setWorkspaceMapping(workspaceId, remoteConfig.remoteWorkspaceId)
  }

  // Factory for creating remote workspace clients on switch
  routedClient.setClientFactory((remoteServer: RemoteServerConfig) => {
    return new WsRpcClient(remoteServer.url, {
      token: remoteServer.token,
      workspaceId: remoteServer.remoteWorkspaceId,
      webContentsId,
      autoReconnect: true,
      mode: 'remote',
      clientCapabilities: [...LOCAL_CLIENT_CAPABILITIES],
      tlsRejectUnauthorized: remoteServer.allowInsecureTls !== true,
    })
  })

  localClient.connect()
  client = routedClient
}

// ---------------------------------------------------------------------------
// Register client-side capability handlers (server can invoke these)
// ---------------------------------------------------------------------------

// H-16: capability boundary validation. A compromised remote server (thin-client
// mode) must not be able to make the local machine open arbitrary URLs or paths.
// CLIENT_OPEN_EXTERNAL runs the same classifyExternalUrl check the main-process
// window handlers use (blocks file:/data:/javascript: — RCE-class on Windows).
// CLIENT_OPEN_PATH / CLIENT_SHOW_IN_FOLDER defer path validation to a main-side
// IPC channel that reuses validateFilePath + getWorkspaceAllowedDirs — the exact
// pair the shell:openFile / shell:showInFolder RPC handlers use — rather than
// duplicating filesystem logic in the preload.
client.handleCapability(CLIENT_OPEN_EXTERNAL, async (url: string) => {
  const classification = classifyExternalUrl(url)
  if (classification.kind === 'dangerous') {
    throw new Error(formatBlockedUrlError(classification))
  }
  await shell.openExternal(url)
})

client.handleCapability(CLIENT_OPEN_PATH, async (path: string) => {
  const safePath = await ipcRenderer.invoke('__client:validatePath', path)
  const error = await shell.openPath(safePath as string)
  return { error: error || undefined }
})

client.handleCapability(CLIENT_SHOW_IN_FOLDER, async (path: string) => {
  const safePath = await ipcRenderer.invoke('__client:validatePath', path)
  shell.showItemInFolder(safePath as string)
})

client.handleCapability(CLIENT_CONFIRM_DIALOG, async (spec: ConfirmDialogSpec) => {
  return await ipcRenderer.invoke('__dialog:showMessageBox', spec)
})

client.handleCapability(CLIENT_OPEN_FILE_DIALOG, async (spec: FileDialogSpec) => {
  return await ipcRenderer.invoke('__dialog:showOpenDialog', spec)
})

// Browser pane invocation. The remote server packages an IBrowserPaneManager
// method call as a BrowserCapabilityRequest; we dispatch it to the local
// `BrowserPaneManager` via the `__browser:invoke` IPC channel registered in
// `apps/electron/src/main/browser-pane-manager.ts:registerCapabilityIpc()`.
client.handleCapability(CLIENT_BROWSER_INVOKE, async (req: BrowserCapabilityRequest) => {
  return await ipcRenderer.invoke('__browser:invoke', req)
})

// ---------------------------------------------------------------------------
// Build ElectronAPI proxy
// ---------------------------------------------------------------------------

const api = buildClientApi(client, CHANNEL_MAP, (ch) => client.isChannelAvailable(ch))
api.openFileCopy = (name, bytes) => ipcRenderer.invoke('__fileReader:openCopy', name, bytes)
api.getAllowRemoteEvaluate = () => ipcRenderer.invoke('__preferences:getAllowRemoteEvaluate')
api.setAllowRemoteEvaluate = allowed => ipcRenderer.invoke('__preferences:setAllowRemoteEvaluate', allowed)
api.clearDismissedUpdateVersion = version => ipcRenderer.invoke('__preferences:clearDismissedUpdateVersion', version)
api.getProfileActivity = timeZone => ipcRenderer.invoke('__preferences:activity', timeZone)
api.getPersonalUsage = refresh => ipcRenderer.invoke('__preferences:usage', refresh)
api.completeStartup = () => ipcRenderer.invoke('__startup:ready')
api.startupManaged = ipcRenderer.sendSync('__startup:managed')

api.registerPageDocument = (input) => ipcRenderer.invoke('__pages:registerDocument', input)
api.releasePageDocument = (url) => ipcRenderer.invoke('__pages:releaseDocument', url)

// Server-requested confirmations (`client:confirmDialog`).
//
// This used to open a native Windows message box. The request now goes to the
// main process, which relays it to the renderer's `ConfirmDialogHost` and waits
// for the button index — so a remote server asking this client to confirm a
// deletion gets the app's own dialog. Main keeps the native box as a fallback
// for when there is no live window or the renderer never answers.
api.onConfirmDialogRequest = (callback) => {
  const handler = (_event: IpcRendererEvent, payload: ConfirmDialogRequestPayload) => callback(payload)
  ipcRenderer.on('__dialog:confirmRequest', handler)
  return () => {
    ipcRenderer.off('__dialog:confirmRequest', handler)
  }
}
api.respondConfirmDialog = (id, response) =>
  ipcRenderer.invoke('__dialog:respondConfirm', { id, response }) as Promise<{ ok: boolean }>

;(api as ElectronAPI).getRuntimeEnvironment = (): 'electron' | 'web' => 'electron'
;(api as ElectronAPI).shareImages = {
  copy: base64 => ipcRenderer.invoke('__shareImage:copy', base64),
  save: request => ipcRenderer.invoke('__shareImage:save', request),
  readFont: url => ipcRenderer.invoke('__shareImage:font', url),
}

// ---------------------------------------------------------------------------
// Transport connection state logging (for remote connections)
// ---------------------------------------------------------------------------

function formatTransportReason(state: TransportConnectionState): string {
  const err = state.lastError
  if (err) {
    const codePart = err.code ? ` [${err.code}]` : ''
    return `${err.kind}${codePart}: ${err.message}`
  }

  if (state.lastClose?.code != null) {
    const reason = state.lastClose.reason ? ` (${state.lastClose.reason})` : ''
    return `close ${state.lastClose.code}${reason}`
  }

  return 'no additional details'
}

// Log remote connection state changes to main process (visible in terminal + main.log).
// Activates whenever the workspace connection is remote (thin client or remote workspace).
client.onConnectionStateChanged((state) => {
  if (state.mode !== 'remote') return

  const emitToMain = (level: 'info' | 'warn' | 'error', message: string) => {
    ipcRenderer.send('__transport:status', {
      level,
      message,
      status: state.status,
      attempt: state.attempt,
      nextRetryInMs: state.nextRetryInMs,
      error: state.lastError,
      close: state.lastClose,
      url: state.url,
    })
  }

  if (state.status === 'connected') {
    const message = `[transport] connected to ${state.url}`
    console.info(message)
    emitToMain('info', message)
    return
  }

  if (state.status === 'reconnecting') {
    const retry = state.nextRetryInMs != null ? ` retry in ${state.nextRetryInMs}ms` : ''
    const message = `[transport] reconnecting (attempt ${state.attempt})${retry} — ${formatTransportReason(state)}`
    console.warn(message)
    emitToMain('warn', message)
    return
  }

  if (state.status === 'failed' || state.status === 'disconnected') {
    const message = `[transport] ${state.status} — ${formatTransportReason(state)}`
    console.error(message)
    emitToMain('error', message)
  }
})

// ---------------------------------------------------------------------------
// Transport state API (exposed to renderer)
// ---------------------------------------------------------------------------

;(api as ElectronAPI).getTransportConnectionState = async () => client.getConnectionState()
;(api as ElectronAPI).onTransportConnectionStateChanged = (callback: (state: TransportConnectionState) => void) => {
  return client.onConnectionStateChanged(callback)
}
;(api as ElectronAPI).reconnectTransport = async () => {
  client.reconnectNow()
}

// ── performOAuth ─────────────────────────────────────────────────────────
// Multi-step orchestration: callback server (local) → oauth:start (server) →
// open browser → wait for callback → oauth:complete (server).
// Runs client-side because the callback server must receive the redirect.
;(api as ElectronAPI).performOAuth = createSignInRunner(async (args, signal) => {
  let callbackServer: Awaited<ReturnType<typeof createCallbackServer>> | null = null
  let flowId: string | undefined
  let state: string | undefined

  try {
    // 1. Start local callback server to receive OAuth redirect
    callbackServer = await createCallbackServer({ appType: 'electron' })
    const callbackUrl = `${callbackServer.url}/callback`

    // 2. Ask server to prepare the flow (PKCE, auth URL, store in flow store), or join the live one
    const startResult: OAuthStartResult = await client.invoke('oauth:start', {
      sourceSlug: args.sourceSlug,
      callbackUrl,
      sessionId: args.sessionId,
      authRequestId: args.authRequestId,
      joinLive: true,
      restart: args.restart,
    })
    const timeoutMs = startResult.expiresInMs ?? DEFAULT_OAUTH_FLOW_TTL_MS
    if (startResult.joined) {
      callbackServer.close()
      callbackServer = null
      if (signal.aborted) return SIGN_IN_RESTARTED
      return await waitForJoinedOAuthFlow((channel, ...rest) => client.invoke(channel, ...rest), startResult.flowId, { timeoutMs, signal })
    }
    flowId = startResult.flowId
    state = startResult.state
    // Restarted: end this flow (a no-op if the restart already replaced it) so nothing waits on
    // a flow whose callback server is gone
    const abandon = () => {
      client.invoke('oauth:cancel', { flowId, state, error: SIGN_IN_RESTARTED.error }).catch(() => {})
      return SIGN_IN_RESTARTED
    }
    if (signal.aborted) return abandon()

    // 3. Open browser for user consent (local — must open on the user's machine, not remote server)
    await shell.openExternal(startResult.authUrl)

    // 4. Wait for OAuth provider to redirect to our callback server, but not past the flow's
    //    lifetime (the server forgets it then) or a restart
    const callback = await raceDeadline(callbackServer.promise, timeoutMs, signal)
    if (!callback) {
      if (signal.aborted) return abandon()
      await client.invoke('oauth:cancel', { flowId, state, error: SIGN_IN_TIMED_OUT.error })
      return SIGN_IN_TIMED_OUT
    }

    // 5. Check for errors from the provider (the reason reaches clients that joined the flow)
    if (callback.query.error) {
      const error = callback.query.error_description || callback.query.error
      await client.invoke('oauth:cancel', { flowId, state, error })
      return { success: false, error }
    }

    const code = callback.query.code
    if (!code) {
      const error = 'No authorization code received'
      await client.invoke('oauth:cancel', { flowId, state, error })
      return { success: false, error }
    }

    // 6. Send code to server for token exchange + credential storage
    const result = await client.invoke('oauth:complete', { flowId, code, state })
    return { success: result.success, error: result.error, email: result.email }
  } catch (err) {
    const error = err instanceof Error ? err.message : 'OAuth flow failed'
    // Clean up server-side flow on error
    if (flowId && state) {
      client.invoke('oauth:cancel', { flowId, state, error }).catch(() => {})
    }
    return { success: false, error }
  } finally {
    callbackServer?.close()
  }
})

// ── startClaudeOAuth ─────────────────────────────────────────────────────
// Override the channel-map stub: the server now returns authUrl without opening
// the browser. We open it locally so it works in remote mode.
// Claude OAuth is two-step: browser opens → user copies code → pastes in UI.
;(api as ElectronAPI).startClaudeOAuth = async (): Promise<{
  success: boolean
  authUrl?: string
  error?: string
}> => {
  try {
    const result = await client.invoke('onboarding:startClaudeOAuth')
    if (result.success && result.authUrl) {
      await shell.openExternal(result.authUrl)
    }
    return result
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Claude OAuth failed',
    }
  }
}

// ── performChatGptOAuth ──────────────────────────────────────────────────
// Same shape as performOAuth: callback server (port 1455) → chatgpt:startOAuth →
// browser → callback → chatgpt:completeOAuth.
// Overrides the startChatGptOAuth API method so the renderer call is unchanged.
;(api as ElectronAPI).startChatGptOAuth = async (
  connectionSlug: string,
): Promise<{ success: boolean; error?: string }> => {
  let callbackServer: Awaited<ReturnType<typeof createCallbackServer>> | null = null
  let flowId: string | undefined
  let state: string | undefined

  try {
    // 1. Start callback server on ChatGPT's fixed port with /auth/callback path
    callbackServer = await createCallbackServer({
      appType: 'electron',
      port: CHATGPT_OAUTH_CONFIG.CALLBACK_PORT,
      callbackPaths: ['/auth/callback'],
    })

    // 2. Ask server to prepare the flow (PKCE, auth URL, store pending flow)
    const startResult = await client.invoke('chatgpt:startOAuth', connectionSlug)
    flowId = startResult.flowId
    state = startResult.state

    // 3. Open browser for user consent
    await shell.openExternal(startResult.authUrl)

    // 4. Wait for OpenAI to redirect to our callback server
    const callback = await callbackServer.promise

    // 5. Check for errors from the provider
    if (callback.query.error) {
      const error = callback.query.error_description || callback.query.error
      await client.invoke('chatgpt:cancelOAuth', { state })
      return { success: false, error }
    }

    const code = callback.query.code
    if (!code) {
      await client.invoke('chatgpt:cancelOAuth', { state })
      return { success: false, error: 'No authorization code received' }
    }

    // 6. Send code to server for token exchange + credential storage
    const result = await client.invoke('chatgpt:completeOAuth', { flowId, code, state })
    return { success: result.success, error: result.error }
  } catch (err) {
    if (state) {
      client.invoke('chatgpt:cancelOAuth', { state }).catch(() => {})
    }
    return {
      success: false,
      error: err instanceof Error ? err.message : 'ChatGPT OAuth flow failed',
    }
  } finally {
    callbackServer?.close()
  }
}

// App lifecycle — direct IPC (not WS RPC) since it restarts the server itself
;(api as ElectronAPI).relaunchApp = () => ipcRenderer.invoke('app:relaunch')
;(api as ElectronAPI).removeWorkspace = (workspaceId: string) => ipcRenderer.invoke('workspace:remove', workspaceId)
;(api as ElectronAPI).invokeOnServer = (
  url: string,
  token: string,
  channel: string,
  args?: unknown[],
  options?: { allowInsecureTls?: boolean },
) => ipcRenderer.invoke('server:invokeOnServer', url, token, channel, args ?? [], options)
// H-15: remote token never crosses into the renderer — main resolves the
// workspace's remoteServer url/token/remoteWorkspaceId from local config.
;(api as ElectronAPI).sendResourcesToRemote = (workspaceId: string, channel: string, ...args: unknown[]) =>
  ipcRenderer.invoke('server:sendResourcesToRemote', workspaceId, channel, ...args)
;(api as ElectronAPI).transferSessionToWorkspace = (sessionId: string, targetWorkspaceId: string, sessionIndex?: number, sessionCount?: number) =>
  ipcRenderer.invoke('session:transferToWorkspace', sessionId, targetWorkspaceId, sessionIndex, sessionCount)
;(api as ElectronAPI).onTransferProgress = (cb: (progress: { sessionIndex: number; sessionCount: number; chunkSent: number; chunkTotal: number }) => void) => {
  const handler = (_e: IpcRendererEvent, progress: { sessionIndex: number; sessionCount: number; chunkSent: number; chunkTotal: number }) => cb(progress)
  ipcRenderer.on('transfer:progress', handler)
  return () => { ipcRenderer.removeListener('transfer:progress', handler) }
}

// System warnings — expose env-based flags set during main process startup
// (preload-only: reads env var directly, no IPC round-trip needed)
;(api as ElectronAPI).getSystemWarnings = async () => ({
  vcredistMissing: process.env.PHANERIS_VCREDIST_MISSING === '1',
  downloadUrl: process.env.PHANERIS_VCREDIST_URL,
})

// i18n: sync language changes to main process (for native menus/dialogs)
;(api as ElectronAPI).changeLanguage = (lang: string) => ipcRenderer.invoke('i18n:changeLanguage', lang)

// webUtils.getPathForFile: returns the absolute OS path of a File object obtained
// from <input type="file"> or OS drag-drop. Returns null for Files fabricated from
// Blobs (clipboard paste, web-drag) — those are content-only, no filesystem path.
;(api as ElectronAPI).getFilePath = (file: File) => {
  try {
    return webUtils.getPathForFile(file) || null
  } catch {
    return null
  }
}

contextBridge.exposeInMainWorld('electronAPI', api)

if (process.isMainFrame && !isClientOnly && process.platform === 'win32' && process.arch === 'x64') {
  const listeners = new Set<(state: WindowState) => void>()
  let selected: string | undefined
  ipcRenderer.on('__windowControl:changed', (_event, state: WindowState) => {
    if (state.phase === 'selected') selected = state.sessionId
    else if (selected === state.sessionId) selected = undefined
    for (const listener of listeners) listener(state)
  })
  contextBridge.exposeInMainWorld('computerUse', {
    state: id => ipcRenderer.invoke('__windowControl:state', id),
    frame: (id, token) => ipcRenderer.invoke('__windowControl:frame', id, token),
    control: (id, action) => ipcRenderer.invoke('__windowControl:control', id, action),
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    selected: id => id === selected,
    respond: (id, request, allowed, remember) => ipcRenderer.invoke('__windowControl:respond', id, request, allowed, remember),
    submit: (...args) => ipcRenderer.invoke('__windowControl:submit', ...args),
  } satisfies WindowBridge)
}
