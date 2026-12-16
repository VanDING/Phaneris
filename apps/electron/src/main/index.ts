// Load user's shell environment first (before other imports that may use env)
// This ensures tools like Homebrew, nvm, etc. are available to the agent
import { loadShellEnv } from './shell-env'
loadShellEnv()

import { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, shell } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { createHash, randomUUID } from 'crypto'
import { spawnSync } from 'child_process'
import { hostname, homedir } from 'os'
import { join, resolve } from 'path'
import { registerShareImageIpc } from './share-image'
import { disposeFileCopies, openFileCopy } from './file-reader-copy'

// Product identity — single source of truth is phaneris.identity.json at the
// repository root; these constants are generated from it. Never inline the app
// name or userData directory name here.
import { PRODUCT_NAME, RESOLVED_DEEPLINK_SCHEME, USER_DATA_DIR_NAME } from '@phaneris/shared'
import { CONFIG_DIR, CONFIG_DIR_ENV_VAR, workspaceDir } from '@phaneris/shared/config/paths'

function isTelemetryEnabled(): boolean {
  const value = process.env.PHANERIS_TELEMETRY_ENABLED?.trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'yes' || value === 'on'
}
import * as Sentry from '@sentry/electron/main'
import { redactSensitiveHeadersInPlace, redactSensitiveKeysInPlace } from '@phaneris/shared/utils'

// Initialize Sentry error tracking as early as possible after app import.
// Only enabled in production (packaged) builds to avoid noise during development.
// DSN is baked in at build time via esbuild --define (same pattern as OAuth secrets).
//
// Builds do not upload source maps. Stack traces refer to the shipped bundles.
Sentry.init({
  dsn: process.env.SENTRY_ELECTRON_INGEST_URL,
  environment: app.isPackaged ? 'production' : 'development',
  release: app.getVersion(),
  // Local-first default: crash reporting is opt-in. A DSN alone is not consent.
  // Set PHANERIS_TELEMETRY_ENABLED=1 (or true) explicitly to enable Sentry.
  enabled: isTelemetryEnabled() && !!process.env.SENTRY_ELECTRON_INGEST_URL,

  // Scrub sensitive data before sending to Sentry.
  // Shared logic in @phaneris/shared/utils redaction.ts (also used by the
  // renderer hook and the Pages action audit log) — keep semantics there.
  beforeSend(event) {
    // Scrub request headers (authorization, cookies)
    if (event.request?.headers) {
      redactSensitiveHeadersInPlace(event.request.headers)
    }

    // Scrub breadcrumb data that may contain sensitive values
    if (event.breadcrumbs) {
      for (const breadcrumb of event.breadcrumbs) {
        if (breadcrumb.data) {
          redactSensitiveKeysInPlace(breadcrumb.data)
        }
      }
    }

    return event
  },
})

// Initialize i18n for main process (menus, dialogs, etc.)
//
// The main-process i18n instance has no detection plugin (no localStorage in Node)
// — it always starts at `fallbackLng: 'en'`. We hydrate it here from the persisted
// `uiLanguage` preference, which is maintained by the `i18n:changeLanguage` IPC
// handler whenever the user changes Appearance → Language. Without this, the
// renderer would restore its language from localStorage on every restart while
// the main process silently stayed at English — breaking session title language,
// the system prompt's "Preferred language" line, and the native menu.
import { setupI18n, i18n, changeAppLanguage, SUPPORTED_LANGUAGE_CODES, type LanguageCode } from '@phaneris/shared/i18n'
import { getPersistedUiLanguage, setPersistedUiLanguage } from '@phaneris/shared/config';
setupI18n()
const persistedUiLanguage = getPersistedUiLanguage()
if (persistedUiLanguage) {
  void changeAppLanguage(persistedUiLanguage)
}
// Note: deferred startup log lives below where mainLog is available (after log.initialize()).

// Set anonymous machine ID for Sentry user tracking (no PII — just a hash).
// Uses hostname + homedir to produce a stable per-machine identifier.
const machineId = createHash('sha256').update(hostname() + homedir()).digest('hex').slice(0, 16)
Sentry.setUser({ id: machineId })

import { delimiter } from 'path'
import { existsSync, readFileSync } from 'fs'
import { RPC_CHANNELS, REMOTE_ELIGIBLE_CHANNELS } from '@phaneris/shared/protocol'
import { SessionManager, setSessionPlatform, setSessionRuntimeHooks } from '@phaneris/server-core/sessions'
import { accessReaderFollowUps } from '@phaneris/shared/sessions'
import { registerComputerUse } from './computer-use/broker'
import { installProcessLifecycle } from '@phaneris/server-core/runtime'
import { PageThumbnailer } from './page-thumbnailer'
import { registerAllRpcHandlers } from './handlers/index'
import { registerCoreRpcHandlers, cleanupSessionFileWatchForClient } from '@phaneris/server-core/handlers/rpc'
import type { PlatformServices } from '../runtime/platform'
import { createElectronPlatform, getElectronNodeRuntimePath } from './platform'
import type { HandlerDeps } from './handlers/handler-deps'
import { WorkspaceResourceReader } from './workspace-resources'
import { bootstrapServer, releaseServerLock } from '@phaneris/server-core/bootstrap'

const processStartedAt = Date.now()
import { createMessagingBootstrap, type MessagingBootstrapHandle } from '@phaneris/messaging-gateway'
import { getCredentialManager } from '@phaneris/shared/credentials'
import { initModelRefreshService, getModelRefreshService, setFetcherPlatform } from '@phaneris/server-core/model-fetchers'
import { setSearchPlatform, setImageProcessor } from '@phaneris/server-core/services'
import { createApplicationMenu, rebuildMenu } from './menu'
import { WindowManager } from './window-manager'
import { loadWindowState, saveWindowState, type WindowState } from './window-state'
import { getWorkspaces, getWorkspaceByNameOrId, addWorkspace, getRemoteServerTokenSync, hydrateRemoteServerTokenCache } from '@phaneris/shared/config/workspace-selection';
import { loadStoredConfig, saveConfig } from '@phaneris/shared/config/repository';
import { getDefaultWorkspacesDir } from '@phaneris/shared/workspaces'
import { initializeDocs } from '@phaneris/shared/docs'
import { initializeReleaseNotes } from '@phaneris/shared/release-notes'
import { ensureDefaultPermissions } from '@phaneris/shared/agent/permissions-config'
import { ensureToolIcons } from '@phaneris/shared/config/bundled-assets';
import { initializeThemeStorage, resolveStartupThemeMode } from '@phaneris/shared/config/appearance';
import { setBundledAssetsRoot } from '@phaneris/shared/utils'
import { initializeBackendHostRuntime } from '@phaneris/shared/agent/backend'
import { setPowerShellValidatorRoot } from '@phaneris/shared/agent'
import { handleDeepLink } from './deep-link'
import { BrowserPaneManager } from './browser-pane-manager'
import { TerminalManager } from './terminal-manager'
import { OAuthFlowStore } from '@phaneris/shared/auth'
import { registerThumbnailScheme, registerThumbnailHandler } from './thumbnail-protocol'
import { registerPageDocumentHandler, observePageDocumentOwner, pageDocuments } from './page-document-protocol'
import type { PageDocumentInput } from '../shared/page-document'
import log, { isDebugMode, mainLog, getLogFilePath, getMessagingGatewayLogFilePath, messagingGatewayLog, autoUpdateLog, lifecycleLog } from './logger'
import { installElectronCredentialKeyProvider } from './credential-key-provider'
import { setPerfEnabled, enableDebug } from '@phaneris/shared/utils'
import { registerPiModelResolver } from '@phaneris/shared/config';
import { getPiModelsForAuthProvider, getAllPiModels } from '@phaneris/shared/config';
import { initNotificationService, initBadgeIcon, initInstanceBadge, updateBadgeCount } from './notifications'
import { checkForUpdatesOnLaunch, setAutoUpdateEventSink, isUpdating, setBeforeUpdateQuitHook, setBeforeUpdateInstallHook, setInstallQuitFailedHook, setUpdateMenuRefreshHook } from './auto-update'
import type { EventSink } from '@phaneris/server-core/transport'
import type { ConfirmDialogSpec } from '@phaneris/server-core/transport'
import { validateGitBashPath, checkVCRedistInstalled } from '@phaneris/server-core/services'

// Initialize electron-log for renderer process support
log.initialize()

// Diagnostic: report main-process i18n hydration result. We log here (not inline
// at the hydration site above) because mainLog is only available after this point.
mainLog.info('[i18n] startup hydration', {
  persistedUiLanguage: persistedUiLanguage ?? null,
  resolvedLanguageAfterHydration: i18n.resolvedLanguage ?? null,
})

// Enable debug/perf in dev mode (running from source)
if (isDebugMode) {
  process.env.PHANERIS_DEBUG = '1'
  enableDebug()
  setPerfEnabled(true)
}

// Bundle CLI tools: resolve platform-specific uv binary and wrapper scripts.
// These are available to all agent Bash sessions via PHANERIS_UV, PHANERIS_SCRIPTS env vars
// and PATH prepend. uv auto-downloads Python 3.12 on first use (~5s, then cached).
{
  // In packaged app: resources are at process.resourcesPath/app/resources/
  // In dev: resources are at __dirname/../resources/ (sibling of dist/)
  const resourcesBase = app.isPackaged
    ? join(process.resourcesPath, 'app')
    : join(__dirname, '..')
  const platformKey = `${process.platform}-${process.arch}`
  const uvPlatformDir = join(resourcesBase, 'resources', 'bin', platformKey)
  const uvBinary = join(uvPlatformDir, process.platform === 'win32' ? 'uv.exe' : 'uv')
  const binDir = join(resourcesBase, 'resources', 'bin')
  const scriptsDir = join(resourcesBase, 'resources', 'scripts')

  const bundledUvExists = existsSync(uvBinary)
  const uvLocator = process.platform === 'win32' ? 'where.exe' : 'which'
  const locatedUv = bundledUvExists
    ? null
    : spawnSync(uvLocator, ['uv'], { encoding: 'utf8', shell: false })
        .stdout?.split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? null

  // Runtime resolver hints for shared session tools
  process.env.PHANERIS_IS_PACKAGED = app.isPackaged ? '1' : '0'
  process.env.PHANERIS_ELECTRON_EXECUTABLE = process.execPath
  process.env.PHANERIS_RESOURCES_BASE = resourcesBase
  process.env.PHANERIS_APP_ROOT = app.isPackaged ? app.getAppPath() : process.cwd()

  if (bundledUvExists || locatedUv) {
    process.env.PHANERIS_UV = bundledUvExists ? uvBinary : locatedUv!
  } else {
    delete process.env.PHANERIS_UV
  }

  // Bun runtime (packaged builds should prefer bundled runtime over PATH)
  const bunBinary = join(resourcesBase, 'vendor', 'bun', process.platform === 'win32' ? 'bun.exe' : 'bun')
  if (existsSync(bunBinary)) {
    process.env.PHANERIS_BUN = bunBinary
  }

  process.env.PHANERIS_SCRIPTS = scriptsDir
  // NOTE: the old agent-commands and CLI package entries were removed in the
  // Pi migration — their ENTRY/DOC_PATH env vars were write-only dead code
  // pointing at nonexistent paths (audit C-1/Dockerfile).
  process.env.PHANERIS_AGENT_VERSION = app.getVersion()
  // Prepend both generic wrappers dir and platform uv dir:
  // - binDir exposes wrapper commands (pdf-tool, docx-tool, ...)
  // - uvPlatformDir exposes raw `uv` for direct shell usage / debugging
  process.env.PATH = `${binDir}${delimiter}${uvPlatformDir}${delimiter}${process.env.PATH}`

  if (!bundledUvExists) {
    mainLog.warn('Bundled uv binary missing, CLI document tools may fail unless uv is available on PATH.', {
      expectedUvPath: uvBinary,
      usingBundledUv: process.env.PHANERIS_UV ?? null,
    })
  }

  if (isDebugMode) {
    mainLog.info('CLI tools configured:', { uvBinary: process.env.PHANERIS_UV, binDir, scriptsDir, bundledUvExists })
  }
}

// Register Pi model resolver so llm-connections.ts can resolve Pi models
// without importing @earendil-works/pi-ai (which breaks the Vite renderer build)
registerPiModelResolver((piAuthProvider) =>
  piAuthProvider ? getPiModelsForAuthProvider(piAuthProvider) : getAllPiModels()
)

// Custom URL scheme for deeplinks (e.g., phaneris://auth-complete).
// The registrar, the parser and the forwarders must
// all agree, so the scheme (including the multi-instance dev override) is
// resolved in exactly one place.
const DEEPLINK_SCHEME = RESOLVED_DEEPLINK_SCHEME

let windowManager: WindowManager | null = null
let sessionManager: SessionManager | null = null
const workspaceResources = new WorkspaceResourceReader()
let stopLocalRpc: (() => void) | undefined
let browserPaneManager: BrowserPaneManager | null = null
let terminalManager: TerminalManager | null = null
let oauthFlowStore: OAuthFlowStore | null = null
let moduleSink: EventSink | null = null
let moduleClientResolver: ((webContentsId: number) => string | undefined) | null = null

// Messaging gateway: the bootstrap handle is created once sessionManager is
// available (inside createHandlerDeps) and populated with the WS publisher
// after bootstrapServer resolves. Both hosts (Electron + standalone) wire
// through createMessagingBootstrap — do not construct MessagingGatewayRegistry
// directly.
let messagingHandle: MessagingBootstrapHandle | null = null

// Store pending deep link if app not ready yet (cold start)
let pendingDeepLink: string | null = null
let isQuitting = false
let relaunchQueued = false
let startupWindowsReady = false

// Set app name early (before app.whenReady) to ensure correct macOS menu bar title
// Supports multi-instance dev: PHANERIS_APP_NAME env var (e.g., "Phaneris [1]")
app.setName(process.env.PHANERIS_APP_NAME || PRODUCT_NAME)

// Pin the Electron userData directory to a stable name that does NOT follow the
// display name. Two reasons this must be explicit:
//   1. The PHANERIS_APP_NAME dev override above would otherwise relocate every
//      cache, lock and session file, so two windows "instances" would stop
//      sharing state (and a rename of the label would orphan real data).
//   2. The upstream app is expected to be installed side by side. Sharing a
//      userData directory means fighting over the Chromium profile lock, the
//      updater cache and the single-instance lock.
//
// One case overrides both: a configured PHANERIS_CONFIG_DIR is the documented
// multi-instance switch (see config/paths.ts), so the Chromium profile, the
// updater cache and the single-instance lock have to move with it. Pinning
// userData while the data root moved left instances sharing a profile lock,
// which is the opposite of what the switch promises. Without the env var the
// directory is byte-identical to before.
// Must run before anything reads app.getPath('userData').
const configuredConfigDir = process.env[CONFIG_DIR_ENV_VAR]?.trim()
app.setPath(
  'userData',
  configuredConfigDir
    ? resolve(join(CONFIG_DIR, 'user-data'))
    : join(app.getPath('appData'), USER_DATA_DIR_NAME)
)

// Register as default protocol client for the Phaneris deep-link scheme.
// The upstream scheme is never claimed, so both apps can be installed at once
// and each scheme keeps waking its own app.
// This must be done before app.whenReady() on some platforms
// A profile opened for isolated work must leave the default installation's
// deep-link registration alone.
if (!configuredConfigDir && process.defaultApp) {
  // Development mode: need to pass the app path
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(DEEPLINK_SCHEME, process.execPath, [process.argv[1]])
  }
} else if (!configuredConfigDir) {
  // Production mode
  app.setAsDefaultProtocolClient(DEEPLINK_SCHEME)
}

// Apply network proxy settings early (Node-level only — Electron sessions require app.whenReady)
import { applyConfiguredProxySettings } from './network-proxy'
void applyConfiguredProxySettings()

// Accept self-signed / untrusted certificates when connecting to a user-configured remote server.
// Only bypasses cert validation for the exact PHANERIS_SERVER_URL origin — all other connections
// use standard certificate verification. Without this, wss:// to self-signed servers fails with
// ERR_CERT_AUTHORITY_INVALID because Chromium's WebSocket rejects untrusted certs.
//
// Electron's certificate-error always reports URLs with https:// scheme, so we normalize
// wss:// → https:// (and ws:// → http://) to ensure origins compare correctly.
function normalizeOriginForCert(urlStr: string): string {
  const u = new URL(urlStr)
  if (u.protocol === 'wss:') u.protocol = 'https:'
  else if (u.protocol === 'ws:') u.protocol = 'http:'
  return u.origin
}

/**
 * Schemes a remote server URL may use when the main process opens a direct
 * WebSocket connection to it (H-2). The transport accepts ws:// / wss://
 * (WebSocket) and http:// / https:// (upgrade-compatible aliases the `ws`
 * library normalizes); everything else — file:, data:, javascript:, smb:,
 * custom schemes — is rejected so a compromised renderer cannot point the
 * bridge at local files or non-HTTP endpoints.
 */
const ALLOWED_REMOTE_SERVER_SCHEMES: ReadonlySet<string> = new Set(['ws:', 'wss:', 'http:', 'https:'])

function assertSafeRemoteServerUrl(urlStr: string): void {
  let parsed: URL
  try {
    parsed = new URL(String(urlStr).trim())
  } catch {
    throw new Error(`Invalid remote server URL: "${String(urlStr)}"`)
  }
  if (!ALLOWED_REMOTE_SERVER_SCHEMES.has(parsed.protocol)) {
    throw new Error(`Unsupported remote server URL scheme "${parsed.protocol}" — only ws:, wss:, http: and https: are allowed`)
  }
}

/**
 * True when an IPC invoke event was sent by the main frame of a
 * window-manager-managed window (i.e. the app UI itself). Blocks stray
 * webContents and compromised sub-frames (XSS'd iframes are same-origin but
 * are not the main frame) from reaching privileged main-process handlers.
 */
function isTrustedWindowSender(event: IpcMainInvokeEvent): boolean {
  if (!windowManager?.getWindowByWebContentsId(event.sender.id)) return false
  if (event.senderFrame && event.senderFrame !== event.sender.mainFrame) return false
  return true
}

/**
 * How long a server-requested confirmation waits for the renderer's in-app
 * dialog before the native fallback takes over. Generous on purpose: a dialog
 * can legitimately sit on screen while the user reads it, and the renderer is
 * only expected to be *unresponsive* here, not slow.
 */
const CONFIRM_RELAY_TIMEOUT_MS = 120_000

if (process.env.PHANERIS_SERVER_URL) {
  let serverOrigin: string | undefined
  try {
    serverOrigin = normalizeOriginForCert(process.env.PHANERIS_SERVER_URL)
  } catch {
    // Invalid URL — will fail later during connection, no need to handle here
  }
  if (serverOrigin) {
    app.on('certificate-error', (event, _webContents, url, _error, _certificate, callback) => {
      try {
        if (normalizeOriginForCert(url) === serverOrigin) {
          event.preventDefault()
          callback(true)
          return
        }
      } catch {
        // URL parse failure — fall through to default rejection
      }
      callback(false)
    })
  }
}

// Register thumbnail:// custom protocol for file preview thumbnails in the sidebar.
// Must happen before app.whenReady() — Electron requires early scheme registration.
registerThumbnailScheme()

// Handle deeplink on macOS (when app is already running)
app.on('open-url', (event, url) => {
  event.preventDefault()
  mainLog.info('Received deeplink:', url)

  if (windowManager) {
    handleDeepLink(url, windowManager, moduleSink ?? undefined, moduleClientResolver ?? undefined).catch(err => {
      mainLog.error('Failed to handle deep link:', err)
    })
  } else {
    // App not ready - store for later
    pendingDeepLink = url
  }
})

// Handle deeplink on Windows/Linux (single instance check)
const gotTheLock = app.requestSingleInstanceLock()
if (!gotTheLock) {
  // Another instance owns the lock. It has just been asked to bring its window
  // to the front (see the `second-instance` handler below), so this process has
  // nothing left to do — but it must not vanish without a trace. This is the
  // one exit that happens before any window, any UI and any user-visible
  // effect, and from outside "clicked the exe and nothing happened" is exactly
  // what a silent bail looks like: the installer's finish page runs
  // `Exec '"$INSTDIR\Phaneris.exe"'`, and when the app is already running that
  // Exec is this line.
  //
  // Logged through `lifecycleLog` rather than `mainLog` on purpose: `mainLog`
  // IS initialised by this point (logger.ts is imported above and
  // `log.initialize()` has run), but in packaged builds logger.ts disables the
  // Electron file and console transports, so a `mainLog` line would be dropped
  // in precisely the build where this needs to be readable. `lifecycleLog`
  // writes synchronously to LOGS_DIR/lifecycle.log in every build.
  lifecycleLog.info('Second instance handed off to the running instance; exiting', {
    pid: process.pid,
    argv: process.argv.slice(1),
  })
  // exit(), not quit(): quit() is a *request* serviced by the app lifecycle,
  // and this process never reached `ready`, so there is nothing to unwind — no
  // windows to close, no before-quit work to run, no lock held. Exiting here is
  // the deliberate end of a successful hand-off, not a crash and not a silent
  // bail.
  app.exit(0)
} else {
  app.on('second-instance', (_event, commandLine, _workingDirectory) => {
    // Someone tried to run a second instance, i.e. the user asked for this app.
    // Whatever else happens, the window they already have must come to the
    // front: restored if minimised, shown, focused. On Windows/Linux a deeplink
    // arrives in commandLine.
    const url = commandLine.find(arg => arg.startsWith(`${DEEPLINK_SCHEME}://`))
    // Closing the final Windows window starts asynchronous cleanup while the
    // process still owns the single-instance lock. A launch handed to that
    // owner must survive its exit instead of being focused into a dying window.
    if (isQuitting) {
      if (!isUpdating() && !relaunchQueued) {
        app.relaunch(url ? { args: [...process.argv.slice(1).filter(arg => !arg.startsWith(`${DEEPLINK_SCHEME}://`)), url] } : undefined)
        relaunchQueued = true
        lifecycleLog.info('Reopen requested during shutdown; relaunch queued after exit')
      }
      return
    }
    if (url && windowManager) {
      mainLog.info('Received deeplink from second instance:', url)
      handleDeepLink(url, windowManager, moduleSink ?? undefined, moduleClientResolver ?? undefined).catch(err => {
        mainLog.error('Failed to handle deep link:', err)
      })
    }
    // Raised in both cases, the deeplink one included: a hand-off that only
    // navigates leaves the user looking at whatever window they were already
    // looking at, and the app they just asked for stays behind it.
    if (windowManager) {
      const existing = windowManager.getLastActiveWindow()
      const target = existing ?? (startupWindowsReady ? restoreApplicationWindow() : null)
      if (target) {
        windowManager.focusWindow(target)
        lifecycleLog.info('Second instance detected; existing window brought to the front', {
          pid: process.pid,
          windowId: target.webContents.id,
          deeplink: url ?? null,
        })
      } else {
        lifecycleLog.info('Second instance received while initial windows are loading', {
          pid: process.pid,
          deeplink: url ?? null,
        })
      }
    }
  })
}

/** Recover a live windowless owner without starting another backend. */
function restoreApplicationWindow(): BrowserWindow | null {
  if (!windowManager || process.env.PHANERIS_HEADLESS) return null
  const workspaces = getWorkspaces()
  const preferredId = loadWindowState()?.lastFocusedWorkspaceId ?? loadStoredConfig()?.activeWorkspaceId
  const workspace = workspaces.find(item => item.id === preferredId) ?? workspaces[0]
  if (!workspace) return null
  const window = windowManager.focusOrCreateWindow(workspace.id)
  lifecycleLog.info('Restored application window for a running instance', { windowId: window.webContents.id })
  return window
}

// Helper to create initial windows on startup
async function createInitialWindows(savedState: WindowState | null): Promise<void> {
  if (!windowManager) return

  let workspaces = getWorkspaces()

  // If no workspaces exist, create default "My Workspace" on first run
  if (workspaces.length === 0) {
    // Ensure config file exists (addWorkspace requires it)
    if (!loadStoredConfig()) {
      saveConfig({ workspaces: [], activeWorkspaceId: null, activeSessionId: null })
    }
    const defaultPath = join(getDefaultWorkspacesDir(), 'my-workspace')
    addWorkspace({ rootPath: defaultPath, name: 'My Workspace' })
    workspaces = getWorkspaces() // Refresh after creation
    mainLog.info('Created default workspace on first run')
  }

  const validWorkspaceIds = workspaces.map(ws => ws.id)

  if (savedState?.windows.length) {
    // Restore windows from saved state
    let restoredCount = 0

    for (const saved of savedState.windows) {
      // Skip invalid workspaces
      if (!validWorkspaceIds.includes(saved.workspaceId)) continue

      // Restore main window with focused mode if it was saved
      mainLog.info(`Restoring window: workspaceId=${saved.workspaceId}, focused=${saved.focused ?? false}, url=${saved.url ?? 'none'}`)
      windowManager.createWindow({
        workspaceId: saved.workspaceId,
        focused: saved.focused,
        restoreUrl: saved.url,
        bounds: saved.bounds,
        maximized: saved.maximized,
      })

      restoredCount++
    }

    if (restoredCount > 0) {
      mainLog.info(`Restored ${restoredCount} window(s) from saved state`)
      return
    }
  }

  // Default: open window for first workspace
  windowManager.createWindow({ workspaceId: workspaces[0].id })
  mainLog.info(`Created window for first workspace: ${workspaces[0].name}`)
}

app.whenReady().then(async () => {
  // One record per launch. Monotonic offsets include pre-ready process work
  // and allow concurrent phases to be distinguished without logging any IDs.
  const startupMs: Record<string, number> = {}
  const markStartup = (stage: string) => {
    startupMs[stage] = Math.round(process.uptime() * 1000)
    if (stage === 'workspaceVisible') lifecycleLog.info('Startup milestones (ms since process start)', startupMs)
  }
  markStartup('electronReady')
  // Export packaged state as env var so logger.ts (and headless Bun) don't need 'electron'
  process.env.PHANERIS_IS_PACKAGED = app.isPackaged ? 'true' : 'false'

  // Wrap the credential encryption key with the OS keychain before any
  // credential read or server bootstrap happens.
  //
  // Best-effort by contract: the provider is optional and the store falls back
  // to machine-id derivation without it. Letting it throw here would abandon the
  // rest of startup — including every window — and leave a running process with
  // no UI at all, which is the worst possible way to report "your OS keychain
  // cannot unwrap the stored key".
  try {
    installElectronCredentialKeyProvider()
  } catch (error) {
    mainLog.warn('[credentials] OS credential key unavailable; continuing with machine-id derivation', {
      message: error instanceof Error ? error.message : String(error),
    })
  }

  // Register bundled assets root so all seeding functions can find their files
  // (docs, permissions, themes, tool-icons resolve via getBundledAssetsDir)
  setBundledAssetsRoot(__dirname)

  // Initialize backend runtime bootstrapping for the embedded Pi agent.
  initializeBackendHostRuntime({
    hostRuntime: {
      appRootPath: app.isPackaged ? app.getAppPath() : process.cwd(),
      resourcesPath: process.resourcesPath,
      isPackaged: app.isPackaged,
      nodeRuntimePath: getElectronNodeRuntimePath(app.isPackaged),
    },
  })

  // Register PowerShell validator root so it can find the bundled parser script
  // (Windows only: validates PowerShell commands in Explore mode using AST analysis)
  setPowerShellValidatorRoot(join(__dirname, 'resources'))

  // Initialize bundled docs
  initializeDocs()

  // Initialize bundled release notes
  initializeReleaseNotes()

  // Ensure default permissions file exists (copies bundled default.json on first run)
  ensureDefaultPermissions()

  // Seed tool icons to ~/.phaneris/tool-icons/ (copies bundled SVGs on first run)
  ensureToolIcons()

  // Initialize the user-owned theme directory and migrate the deprecated
  // theme.json override without copying or overwriting any user themes.
  initializeThemeStorage()

  // Register thumbnail:// protocol handler (scheme was registered earlier, before app.whenReady)
  registerThumbnailHandler()
  registerPageDocumentHandler()

  // Re-apply proxy settings now that Electron sessions are available
  // (first call before app.whenReady only configured Node-level proxy)
  await applyConfiguredProxySettings()

  // Note: electron-updater handles pending updates internally via autoInstallOnAppQuit

  // Application menu is created after windowManager initialization (see below)

  // Dock icon on macOS. A packaged bundle declares its icon in Info.plist, but
  // that icon is on the macOS grid (see scripts/generate-icons.ts), so setting
  // it at runtime — as this used to do with the full-bleed icon.png — drew the
  // tile edge to edge and made us ~23% larger than every neighbouring app.
  if (process.platform === 'darwin' && app.dock) {
    // In packaged app, resources are at dist/resources/ (same level as __dirname)
    // In dev, resources are at ../resources/ (sibling of dist/)
    const dockIconPath = [
      join(__dirname, 'resources/icon-macos.png'),
      join(__dirname, '../resources/icon-macos.png'),
    ].find(p => existsSync(p))

    if (dockIconPath) {
      if (!app.isPackaged) app.dock.setIcon(dockIconPath)
      // Initialize badge icon for canvas-based badge overlay. Both the badge
      // overlay and the badge-cleared restore draw this PNG, so it has to be
      // the same artwork (and grid) the bundle ships.
      initBadgeIcon(dockIconPath)
    }

    // Multi-instance dev: show instance number badge on dock icon
    // PHANERIS_INSTANCE_NUMBER is set by detect-instance.sh for numbered folders
    const instanceNum = process.env.PHANERIS_INSTANCE_NUMBER
    if (instanceNum) {
      const num = parseInt(instanceNum, 10)
      if (!isNaN(num) && num > 0) {
        initInstanceBadge(num)
      }
    }
  }

  try {
    // Initialize window manager
    windowManager = new WindowManager()
    registerShareImageIpc({
      trusted: isTrustedWindowSender,
      workspace: webContentsId => {
        const id = windowManager?.getWorkspaceForWindow(webContentsId)
        return id ? getWorkspaceByNameOrId(id) : null
      },
    })

    // Create the application menu (needs windowManager for New Window action)
    createApplicationMenu(windowManager)
    setUpdateMenuRefreshHook(rebuildMenu)

    // When PHANERIS_SERVER_URL is set, this Electron instance is a thin client —
    // it only creates windows whose preload connects to the remote server.
    // Skip server-side initialization (SessionManager, model refresh, platform injection).
    const isClientOnly = !!process.env.PHANERIS_SERVER_URL
    const isHeadless = !!process.env.PHANERIS_HEADLESS

    const savedState = isHeadless ? null : loadWindowState()
    if (!isHeadless) {
      // Use the same saved bounds as the first restorable workspace. Never move
      // the visible frame later, even if the user resizes it during bootstrap.
      const config = loadStoredConfig()
      const primary = savedState?.windows.find(saved => config?.workspaces.some(ws => ws.id === saved.workspaceId))
      windowManager.prepareStartup(PRODUCT_NAME, resolveStartupThemeMode(config, nativeTheme.shouldUseDarkColors), primary, markStartup)
    }

    if (isClientOnly) {
      mainLog.info(`Client-only mode: PHANERIS_SERVER_URL=${process.env.PHANERIS_SERVER_URL} (server initialization skipped)`)
    }

    // Initialize notification service (always — triggered by server push events)
    initNotificationService(windowManager)

    // Initialize browser pane manager (always — even in headless, for deps wiring)
    browserPaneManager = new BrowserPaneManager()
    browserPaneManager.setWindowManager(windowManager)
    browserPaneManager.registerToolbarIpc()
    browserPaneManager.registerCapabilityIpc()
    terminalManager = new TerminalManager()

    // Build real PlatformServices from Electron APIs
    const platform: PlatformServices = createElectronPlatform({
      app,
      nativeImage,
      shell,
      nativeTheme,
      logger: log,
      isDebugMode,
      getLogFilePath,
      captureError: (err) => Sentry.captureException(err),
    })

    // Bootstrap IPC handlers — preload uses sendSync for window-local details
    ipcMain.on('__get-web-contents-id', (e) => {
      e.returnValue = e.sender.id
    })
    ipcMain.handle('__startup:ready', event => windowManager?.completeStartup(event.sender.id) ?? false)
    ipcMain.on('__startup:managed', event => { event.returnValue = windowManager?.isStartupManaged(event.sender.id) ?? false })
    ipcMain.on('__get-workspace-id', (e) => {
      e.returnValue = windowManager?.getWorkspaceForWindow(e.sender.id) ?? ''
    })

    // Transport diagnostics bridge — preload reports remote WS connection state changes
    // so failures are visible in terminal/main.log (not only renderer console).
    ipcMain.on('__transport:status', (_event, payload: unknown) => {
      if (!payload || typeof payload !== 'object') return
      const p = payload as {
        level?: 'info' | 'warn' | 'error'
        message?: string
        status?: string
        attempt?: number
        nextRetryInMs?: number
        error?: unknown
        close?: unknown
        url?: string
      }

      const level = p.level ?? 'info'
      const message = p.message ?? '[transport] status update'
      const context = {
        status: p.status,
        attempt: p.attempt,
        nextRetryInMs: p.nextRetryInMs,
        error: p.error,
        close: p.close,
        url: p.url,
      }

      if (level === 'error') {
        mainLog.error(message, context)
      } else if (level === 'warn') {
        mainLog.warn(message, context)
      } else {
        mainLog.info(message, context)
      }
    })

    // H-16: client capability path validation bridge. The preload's
    // CLIENT_OPEN_PATH / CLIENT_SHOW_IN_FOLDER handlers must not open arbitrary
    // paths on behalf of a (possibly compromised) remote server, so validation
    // lives here in main — reusing the same validateFilePath +
    // getWorkspaceAllowedDirs pair the shell:openFile / shell:showInFolder RPC
    // handlers use — instead of duplicating filesystem checks in the preload.
    ipcMain.handle('__client:validatePath', async (event, path: string) => {
      if (!isTrustedWindowSender(event)) {
        throw new Error('Blocked: __client:validatePath must be called from the main frame of a Phaneris window')
      }
      // The workspace is resolved from the sending window (current binding),
      // never trusted from the renderer payload.
      const workspaceId = windowManager?.getWorkspaceForWindow(event.sender.id) ?? null
      const { validateFilePath, getWorkspaceAllowedDirs } = await import('@phaneris/server-core/handlers')
      return validateFilePath(path, getWorkspaceAllowedDirs(workspaceId))
    })

    ipcMain.handle('__pages:registerDocument', (event, input: PageDocumentInput) => {
      if (!isTrustedWindowSender(event)) throw new Error('Page documents require a trusted main frame')
      observePageDocumentOwner(event.sender)
      return pageDocuments.register(event.sender.id, input)
    })
    ipcMain.handle('__pages:releaseDocument', (event, url: string) => {
      if (!isTrustedWindowSender(event)) throw new Error('Page documents require a trusted main frame')
      pageDocuments.release(event.sender.id, url)
    })

    // Dialog bridge — preload capability handlers use ipcRenderer.invoke to
    // call main-process-only dialog APIs (dialog, BrowserWindow).
    //
    // `__dialog:showMessageBox` is the `client:confirmDialog` capability, i.e. a
    // server asking *this client* to confirm something (deleting a conversation,
    // logging out). It used to open a native Windows message box, which reads as
    // an OS error prompt rather than part of the product. The request is now
    // relayed to the renderer's `ConfirmDialogHost` so the confirmation is drawn
    // with the app's own dialog.
    //
    // The native box survives ONLY as a fallback, for the three cases where
    // in-app rendering is impossible: there is no live window to draw in; the
    // spec asks for more buttons than the host renders (>3); or the renderer
    // never answers (crashed, hung, unmounted). A destructive confirmation must
    // never silently disappear.
    interface PendingConfirm {
      resolve: (index: number) => void
      cleanup: () => void
    }
    const pendingConfirms = new Map<string, PendingConfirm>()

    const settleConfirm = (id: string, index: number): boolean => {
      const pending = pendingConfirms.get(id)
      if (!pending) return false
      pendingConfirms.delete(id)
      pending.cleanup()
      pending.resolve(index)
      return true
    }

    ipcMain.handle('__dialog:respondConfirm', (event, payload: { id?: unknown; response?: unknown }) => {
      if (!isTrustedWindowSender(event)) {
        throw new Error('Blocked: __dialog:respondConfirm must be called from the main frame of a Phaneris window')
      }
      const id = typeof payload?.id === 'string' ? payload.id : null
      const response = typeof payload?.response === 'number' ? payload.response : null
      if (id === null || response === null) return { ok: false }
      return { ok: settleConfirm(id, response) }
    })

    ipcMain.handle('__dialog:showMessageBox', async (event, spec: ConfirmDialogSpec) => {
      if (!isTrustedWindowSender(event)) {
        throw new Error('Blocked: __dialog:showMessageBox must be called from the main frame of a Phaneris window')
      }
      // Trusted senders only: these two registrations used to be the only ones
      // in the surrounding block without the guard, so any renderer frame could
      // raise prompts on the user's behalf.
      const win = BrowserWindow.fromWebContents(event.sender)
      const nativeFallback = async () => {
        const target = win && !win.isDestroyed()
          ? win
          : BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]
        const result = await dialog.showMessageBox(target, spec)
        return { response: result.response }
      }

      const buttons = Array.isArray(spec?.buttons) ? spec.buttons : []
      const renderableInApp = win !== null
        && !win.isDestroyed()
        && !event.sender.isDestroyed()
        && buttons.length >= 1
        && buttons.length <= 3
      if (!renderableInApp) return nativeFallback()

      const id = randomUUID()
      const answered = new Promise<number>((resolve) => {
        const onDestroyed = () => {
          void settleConfirm(id, spec.cancelId ?? 0)
        }
        const timer = setTimeout(() => {
          void settleConfirm(id, -1)
        }, CONFIRM_RELAY_TIMEOUT_MS)
        pendingConfirms.set(id, {
          resolve,
          cleanup: () => {
            clearTimeout(timer)
            event.sender.removeListener('destroyed', onDestroyed)
          },
        })
        event.sender.once('destroyed', onDestroyed)
      })

      event.sender.send('__dialog:confirmRequest', { id, spec })
      const response = await answered
      if (response >= 0) return { response }
      // Renderer never answered — keep the prompt rather than dropping it.
      return nativeFallback()
    })
    app.once('will-quit', disposeFileCopies)
    ipcMain.handle('__fileReader:openCopy', async (event, name: string, bytes: Uint8Array) => {
      if (!isTrustedWindowSender(event)) throw new Error('File copy requires a trusted Phaneris window')
      return openFileCopy(name, bytes)
    })
    ipcMain.handle('__dialog:showOpenDialog', async (event, spec) => {
      if (!isTrustedWindowSender(event)) {
        throw new Error('Blocked: __dialog:showOpenDialog must be called from the main frame of a Phaneris window')
      }
      const win = BrowserWindow.fromWebContents(event.sender)
        || BrowserWindow.getFocusedWindow()
        || BrowserWindow.getAllWindows()[0]
      const result = await dialog.showOpenDialog(win, spec)
      return { canceled: result.canceled, filePaths: result.filePaths }
    })

    if (!isClientOnly) {
      // Restore persisted Git Bash path on Windows (must happen before any SDK subprocess spawn)
      if (process.platform === 'win32') {
        const { getGitBashPath, clearGitBashPath } = await import('@phaneris/shared/config')
        const gitBashPath = getGitBashPath()
        if (gitBashPath) {
          const validation = await validateGitBashPath(gitBashPath)
          if (validation.valid) {
            process.env.CLAUDE_CODE_GIT_BASH_PATH = validation.path
          } else {
            clearGitBashPath()
            delete process.env.CLAUDE_CODE_GIT_BASH_PATH
            mainLog.warn(`Cleared invalid persisted Git Bash path: ${gitBashPath}`)
          }
        }
      }

      // Check for VC++ Redistributable on Windows (required by onnxruntime / markitdown).
      // Without it, document conversion tools (PDF, PPTX, DOCX, XLSX) crash with DLL errors.
      // Sets env var so renderer can show an actionable toast with install button.
      if (process.platform === 'win32') {
        const vcCheck = checkVCRedistInstalled()
        if (!vcCheck.installed) {
          mainLog.warn('[vcredist]', vcCheck.message)
          process.env.PHANERIS_VCREDIST_MISSING = '1'
          if (vcCheck.downloadUrl) {
            process.env.PHANERIS_VCREDIST_URL = vcCheck.downloadUrl
          }
        } else if (isDebugMode) {
          mainLog.info('[vcredist]', vcCheck.message)
        }
      }

      // Pre-import power manager (async import needed for applyPlatformToSubsystems)
      const { onSessionStarted, onSessionStopped } = await import('./power-manager')

      // Client ID tracking for Electron IPC bridge (webContentsId → clientId)
      const clientMap = new Map<number, string>()
      const resolveClientId = (wcId: number) => clientMap.get(wcId)

      // Read embedded server config (Server settings page)
      const { getServerConfig } = await import('@phaneris/shared/config')
      const embeddedServerConfig = getServerConfig()
      const serverModeEnabled = embeddedServerConfig.enabled && !isClientOnly

      // Derive host/port/token from server config (or env overrides)
      const serverToken = serverModeEnabled && embeddedServerConfig.token
        ? embeddedServerConfig.token
        : randomUUID()
      const rpcHost = process.env.PHANERIS_RPC_HOST
        ?? (serverModeEnabled ? '0.0.0.0' : '127.0.0.1')
      const rpcPort = process.env.PHANERIS_RPC_PORT
        ? parseInt(process.env.PHANERIS_RPC_PORT, 10)
        : (serverModeEnabled ? embeddedServerConfig.port : 0)

      // Load TLS certificates if configured
      let tls: import('@phaneris/server-core/transport').WsRpcTlsOptions | undefined
      if (serverModeEnabled && embeddedServerConfig.tlsCertPath && embeddedServerConfig.tlsKeyPath) {
        try {
          tls = {
            cert: readFileSync(embeddedServerConfig.tlsCertPath),
            key: readFileSync(embeddedServerConfig.tlsKeyPath),
          }
          mainLog.info('[server-mode] TLS enabled')
        } catch (err) {
          mainLog.error('[server-mode] Failed to load TLS certificates:', err)
        }
      }

      if (serverModeEnabled) {
        mainLog.info(`[server-mode] Enabled — binding ${rpcHost}:${rpcPort}${tls ? ' (TLS)' : ''}`)
      }

      // Bootstrap the WS RPC server via shared bootstrap function.
      const bootstrapStartedAt = Date.now()
      mainLog.info('[startup] bootstrapServer begin', { sinceProcessStartMs: bootstrapStartedAt - processStartedAt })
      const instance = await bootstrapServer<SessionManager, HandlerDeps>({
        serverToken,
        rpcHost,
        rpcPort,
        tls,
        bundledAssetsRoot: __dirname,
        serverId: 'local',
        serverVersion: app.getVersion(),
        platformFactory: () => platform,
        applyPlatformToSubsystems: (p) => {
          setFetcherPlatform(p)
          setSessionPlatform(p)
          setSessionRuntimeHooks({
            updateBadgeCount,
            onSessionStarted,
            onSessionStopped,
            captureException: (error, context) => {
              Sentry.captureException(error instanceof Error ? error : new Error(String(error)), {
                tags: {
                  ...(context?.errorSource ? { errorSource: context.errorSource } : {}),
                  ...(context?.sessionId ? { sessionId: context.sessionId } : {}),
                },
              })
            },
          })
          setSearchPlatform(p)
          setImageProcessor(p.imageProcessor)
        },
        createSessionManager: (runtime) => {
          const sm = new SessionManager(runtime)
          sm.setBrowserPaneManager(browserPaneManager!)
          sm.setTerminalReader((workspaceId, maxChars) => terminalManager?.readForWorkspace(workspaceId, maxChars) ?? null)
          // Page preview posters: offscreen capture is Electron-main-only. On
          // capture, nudge the watcher so the pages:changed push carries the
          // fresh thumbnail pointer to open grids.
          const pageThumbnailer = new PageThumbnailer({
            log: (m) => mainLog.info(m),
            onCaptured: ({ workspaceRootPath, slug }) => {
              sm.notifyConfigFileChange(workspaceRootPath, `pages/${slug}/page.json`)
            },
          })
          sm.setPageThumbnailer((req) => pageThumbnailer.enqueue(req))
          return sm
        },
        bindRpcServer: (sm, server) => sm.setRpcServer(server),
        createHandlerDeps: ({ sessionManager: sm, platform: p, oauthFlowStore: ofs }) => {
          // The messaging handle is built here because it needs sessionManager.
          // The WS publisher is attached after bootstrapServer resolves (via
          // handle.setPublisher) because wsServer isn't available yet.
          // Run the real adapter against a loopback Bot API in isolated profiles.
          const labTelegram = configuredConfigDir ? process.env.PHANERIS_TEST_TELEGRAM_API_ROOT : undefined
          if (labTelegram && !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(labTelegram)) {
            throw new Error('The isolated Telegram Bot API must use a loopback HTTP endpoint.')
          }
          messagingHandle = createMessagingBootstrap({
            sessionManager: sm,
            credentialManager: getCredentialManager(),
            telegramApiRoot: labTelegram,
            getMessagingDir: (wsId: string) => join(workspaceDir(wsId), 'messaging'),
            getLegacyMessagingDir: (wsId: string) => {
              const ws = getWorkspaces().find((w) => w.id === wsId)
              return ws ? join(ws.rootPath, 'messaging') : undefined
            },
            // Route messaging diagnostics through the dedicated messaging log
            // in the app log directory (see main/logger.ts).
            logger: messagingGatewayLog,
            // WhatsApp worker runs under Electron's embedded Node via
            // ELECTRON_RUN_AS_NODE (WhatsAppAdapter defaults nodeBin to
            // process.execPath). In dev we resolve worker.cjs from the
            // monorepo; in packaged builds it's shipped via extraResources
            // (see apps/electron/electron-builder.yml).
            whatsapp: {
              workerEntry: app.isPackaged
                ? join(process.resourcesPath, 'messaging-whatsapp-worker', 'worker.cjs')
                : join(process.cwd(), 'packages', 'messaging-whatsapp-worker', 'dist', 'worker.cjs'),
              pairingMode: 'qr',
            },
          })
          return {
            sessionManager: sm,
            platform: p,
            windowManager: windowManager ?? undefined,
            browserPaneManager: browserPaneManager ?? undefined,
            terminalManager: terminalManager!,
            workspaceResources,
            oauthFlowStore: ofs,
            messagingRegistry: messagingHandle.registry,
          }
        },
        // Headless: register only core handlers (no GUI handlers for browser, settings, etc.)
        // GUI: register all handlers (core + GUI)
        registerAllRpcHandlers: isHeadless
          ? (server, deps, serverCtx) => registerCoreRpcHandlers(server, deps, serverCtx)
          : registerAllRpcHandlers,
        setSessionEventSink: (sm, sink) => sm.setEventSink(sink),
        initializeSessionManager: async (sm) => {
          const startedAt = Date.now()
          mainLog.info('[startup] SessionManager.initialize begin')
          markStartup('sessionsStart')
          await sm.initialize(markStartup)
          markStartup('sessionsReady')
          mainLog.info('[startup] SessionManager.initialize complete', { ms: Date.now() - startedAt })
        },
        cleanupSessionManager: async (sm) => { await sm.cleanup() },
        initModelRefreshService: () => initModelRefreshService(async (slug: string) => {
          const { getCredentialManager } = await import('@phaneris/shared/credentials')
          const manager = getCredentialManager()
          const [apiKey, oauth] = await Promise.all([
            manager.getLlmApiKey(slug).catch(() => null),
            manager.getLlmOAuth(slug).catch(() => null),
          ])
          return {
            apiKey: apiKey ?? undefined,
            oauthAccessToken: oauth?.accessToken,
            oauthRefreshToken: oauth?.refreshToken,
            oauthIdToken: oauth?.idToken,
          }
        }),
        onClientConnected: ({ clientId, webContentsId }) => {
          if (webContentsId != null) clientMap.set(webContentsId, clientId)
        },
        cleanupClientResources: (clientId) => {
          for (const [wcId, cId] of clientMap) {
            if (cId === clientId) { clientMap.delete(wcId); break }
          }
          cleanupSessionFileWatchForClient(clientId)
        },
      })

      mainLog.info('[startup] bootstrapServer complete', { ms: Date.now() - bootstrapStartedAt })

      // Populate the sync token cache before renderer preload asks for its
      // remote workspace config.
      const hydratedRemoteTokens = await hydrateRemoteServerTokenCache()
      if (hydratedRemoteTokens > 0) mainLog.info(`[credentials] hydrated ${hydratedRemoteTokens} remote-server token(s)`)

      // Capture module-level references for before-quit cleanup and deep-link handlers
      sessionManager = instance.sessionManager
      registerComputerUse(instance.sessionManager, isTrustedWindowSender, id => windowManager?.getWorkspaceForWindow(id),
        resolveClientId, (sessionId, items) => {
          const id = instance.sessionManager.getSessionWorkspaceId(sessionId)
          const workspace = id && getWorkspaceByNameOrId(id)
          if (!workspace) return
          try {
            const state = accessReaderFollowUps(workspace.rootPath, sessionId, {type:'remove',items})
            instance.wsServer.push(RPC_CHANNELS.drafts.READER_FOLLOW_UPS_CHANGED, {to:'workspace',workspaceId:workspace.id}, sessionId,state.version)
          } catch { mainLog.warn('Could not clear submitted reader follow-ups') }
        })
      stopLocalRpc = instance.quiesce
      oauthFlowStore = instance.oauthFlowStore
      moduleSink = instance.wsServer.push.bind(instance.wsServer)
      moduleClientResolver = resolveClientId

      // -----------------------------------------------------------------------
      // Messaging Gateway — attach the WS publisher, init local workspaces,
      // install the fan-out event sink. The handle was created inside
      // createHandlerDeps so the registry could be wired into HandlerDeps.
      // -----------------------------------------------------------------------
      try {
        if (!messagingHandle) {
          throw new Error('Messaging handle was not constructed in createHandlerDeps')
        }

        messagingHandle.setPublisher(instance.wsServer.push.bind(instance.wsServer))

        // Compose fan-out event sink: RPC push + messaging gateway dispatch.
        // Always install — this lets workspaces enable messaging at runtime
        // without a process restart.
        const baseSink = instance.wsServer.push.bind(instance.wsServer)
        instance.sessionManager.setEventSink(messagingHandle.wrapSink(baseSink))
        if (messagingHandle.registry.size > 0) {
          mainLog.info(`[messaging] Fan-out sink active for ${messagingHandle.registry.size} workspace(s)`)
        }
      } catch (err) {
        mainLog.error('[messaging] Gateway initialization failed:', err)
      }

      // IPC handlers — preload uses sendSync to get WS connection details

      // Remove workspace from config (cleanup stale entries)
      ipcMain.handle('workspace:remove', async (event, workspaceId: string) => {
        // Audit L-8: only the app UI's main frame may remove workspaces.
        if (!isTrustedWindowSender(event)) {
          throw new Error('workspace:remove rejected: untrusted sender')
        }
        const { removeWorkspace: remove } = await import('@phaneris/shared/config')
        return remove(workspaceId)
      })

      // Cross-server RPC — invoke a channel on an arbitrary remote server.
      // H-2: the renderer supplies url/token/channel/args, so every input is
      // validated here — URL scheme allowlist, channel allowlist (only
      // REMOTE_ELIGIBLE channels designed to run on a remote server), and the
      // sender must be the main frame of a window-manager-managed window.
      ipcMain.handle('server:invokeOnServer', async (event, url: string, token: string, channel: string, args: unknown[] = [], options?: { allowInsecureTls?: boolean }) => {
        if (!isTrustedWindowSender(event)) {
          throw new Error('Blocked: server:invokeOnServer must be called from the main frame of a Phaneris window')
        }
        if (typeof channel !== 'string' || !REMOTE_ELIGIBLE_CHANNELS.has(channel)) {
          throw new Error(`Blocked: channel "${String(channel)}" is not allowed for cross-server invocation`)
        }
        assertSafeRemoteServerUrl(url)

        const { connectToRemote } = await import('./handlers/workspace')
        const { client, error } = await connectToRemote(url, token)
        if (!client) throw new Error(error ?? 'Connection failed')
        try {
          return await client.invoke(channel, ...args)
        } finally {
          client.destroy()
        }
      })

      // H-15: cross-server resource transfer for an already-connected remote
      // workspace. The url/token/remoteWorkspaceId are resolved MAIN-side from
      // the workspace's stored remoteServer config — the remote token never
      // crosses into renderer memory (it previously lived in
      // SendResourceToWorkspaceDialog via `workspace.remoteServer.token`).
      ipcMain.handle('server:sendResourcesToRemote', async (event, workspaceId: string, channel: string, ...args: unknown[]) => {
        if (!isTrustedWindowSender(event)) {
          throw new Error('Blocked: server:sendResourcesToRemote must be called from the main frame of a Phaneris window')
        }
        if (typeof channel !== 'string' || !REMOTE_ELIGIBLE_CHANNELS.has(channel)) {
          throw new Error(`Blocked: channel "${String(channel)}" is not allowed for cross-server invocation`)
        }
        if (typeof workspaceId !== 'string' || !workspaceId) {
          throw new Error('Blocked: workspaceId is required')
        }

        const workspace = getWorkspaceByNameOrId(workspaceId)
        const remoteServer = workspace?.remoteServer
        if (!workspace || !remoteServer?.url) {
          throw new Error(`Workspace ${workspaceId} is not connected to a remote server`)
        }
        assertSafeRemoteServerUrl(remoteServer.url)
        const remoteToken = getRemoteServerTokenSync(workspaceId)
        if (!remoteToken) throw new Error(`Workspace ${workspaceId} has no stored remote credential`)

        const { connectToRemote } = await import('./handlers/workspace')
        const { client, error } = await connectToRemote(remoteServer.url, remoteToken, remoteServer.remoteWorkspaceId, { allowInsecureTls: remoteServer.allowInsecureTls })
        if (!client) throw new Error(error ?? 'Connection failed')
        try {
          // Remote import is scoped to the remote workspace id, which is also
          // resolved here rather than trusting a renderer-supplied value.
          return await client.invoke(channel, remoteServer.remoteWorkspaceId, ...args)
        } finally {
          client.destroy()
        }
      })

      // Transfer session to another workspace — orchestrated in main process so
      // bundles can be moved directly between owning servers. Every connection is
      // outbound from this process: remote sources/targets are reached over WS,
      // a local target imports in-process on the embedded server — the local
      // machine never needs to accept an inbound connection.
      ipcMain.handle('session:transferToWorkspace', async (_event, sessionId: string, targetWorkspaceId: string, sessionIndex?: number, sessionCount?: number) => {
        const idx = sessionIndex ?? 0
        const count = sessionCount ?? 1
        const { getWorkspaceByNameOrId } = await import('@phaneris/shared/config')
        const { connectToRemote } = await import('./handlers/workspace')
        const { importSessionRemotely } = await import('./chunked-rpc')

        // The pull side (sessions:export) returns the whole bundle as a single
        // unchunked response frame — up to MAX_BUNDLE_SIZE_BYTES over WAN — so
        // the 30s default request timeout is not enough for transfer clients.
        const TRANSFER_REQUEST_TIMEOUT_MS = 120_000

        const targetWorkspace = getWorkspaceByNameOrId(targetWorkspaceId)
        if (!targetWorkspace) throw new Error(`Workspace ${targetWorkspaceId} not found`)
        if (!sessionManager) throw new Error('Session manager not initialized')

        const sourceWorkspaceLocalId = windowManager?.getWorkspaceForWindow(_event.sender.id)
        if (!sourceWorkspaceLocalId) throw new Error('Unable to resolve source workspace for transfer')

        const sourceWorkspace = getWorkspaceByNameOrId(sourceWorkspaceLocalId)
        if (!sourceWorkspace) throw new Error(`Source workspace ${sourceWorkspaceLocalId} not found`)

        let bundle: any = null

        if (sourceWorkspace.remoteServer) {
          const { url: sourceUrl, remoteWorkspaceId: sourceRemoteWorkspaceId } = sourceWorkspace.remoteServer
          const sourceToken = getRemoteServerTokenSync(sourceWorkspaceLocalId)
          if (!sourceToken) throw new Error(`Source workspace ${sourceWorkspaceLocalId} has no stored remote credential`)
          console.log(`[Transfer] Exporting remote-owned session ${sessionId} from workspace ${sourceRemoteWorkspaceId}...`)
          const { client: sourceClient, error: sourceError } = await connectToRemote(sourceUrl, sourceToken, sourceRemoteWorkspaceId, { requestTimeout: TRANSFER_REQUEST_TIMEOUT_MS, allowInsecureTls: sourceWorkspace.remoteServer.allowInsecureTls })
          if (!sourceClient) throw new Error(sourceError ?? 'Connection failed to source remote server')

          try {
            bundle = await sourceClient.invoke('sessions:export', sessionId)
            if (!bundle) throw new Error(`Failed to export session ${sessionId}`)

            try {
              console.log('[Transfer] Generating conversation summary on source server...')
              const transferPayload = await sourceClient.invoke('sessions:exportRemoteTransfer', sessionId)
              if (transferPayload?.summary && bundle.session?.header) {
                ;(bundle.session.header as any).transferredSessionSummary = transferPayload.summary
                ;(bundle.session.header as any).transferredSessionSummaryApplied = false
                console.log(`[Transfer] Summary generated: ${transferPayload.summary.length} chars`)
              }
            } catch (err) {
              console.warn('[Transfer] Source-server summary generation failed:', err)
            }
          } finally {
            sourceClient.destroy()
          }
        } else {
          console.log(`[Transfer] Exporting local-owned session ${sessionId} from workspace ${sourceWorkspace.id}...`)
          bundle = await sessionManager.exportSession(sessionId, sourceWorkspace.id)
          if (!bundle) throw new Error(`Failed to export session ${sessionId}`)

          try {
            console.log('[Transfer] Generating conversation summary...')
            const transferPayload = await sessionManager.exportRemoteSessionTransfer(sessionId, sourceWorkspace.id)
            if (transferPayload?.summary && bundle.session?.header) {
              ;(bundle.session.header as any).transferredSessionSummary = transferPayload.summary
              ;(bundle.session.header as any).transferredSessionSummaryApplied = false
              console.log(`[Transfer] Summary generated: ${transferPayload.summary.length} chars`)
            }
          } catch (err) {
            console.warn('[Transfer] Summary generation failed:', err)
          }
        }

        console.log(`[Transfer] Export complete: ${bundle.session?.messages?.length ?? 0} messages, ${bundle.files?.length ?? 0} files`)

        const emitProgress = (chunkSent: number, chunkTotal: number) => {
          try { _event.sender.send('transfer:progress', { sessionIndex: idx, sessionCount: count, chunkSent, chunkTotal }) } catch { /* renderer may be gone */ }
        }

        if (!targetWorkspace.remoteServer) {
          // Local target — import in-process on the embedded server. Same method
          // the sessions:import RPC handler runs on a remote target, so the
          // result shape matches the remote path.
          console.log(`[Transfer] Target workspace ${targetWorkspace.id} is local → importing in-process`)
          emitProgress(0, 1)
          const result = await sessionManager.importSession(targetWorkspace.id, bundle, 'fork')
          emitProgress(1, 1)
          return result
        }

        const { url, remoteWorkspaceId } = targetWorkspace.remoteServer
        const token = getRemoteServerTokenSync(targetWorkspace.id)
        if (!token) throw new Error(`Target workspace ${targetWorkspace.id} has no stored remote credential`)
        console.log(`[Transfer] Connecting to target remote server: ${url}`)
        const { client, error } = await connectToRemote(url, token, remoteWorkspaceId, { requestTimeout: TRANSFER_REQUEST_TIMEOUT_MS, allowInsecureTls: targetWorkspace.remoteServer.allowInsecureTls })
        if (!client) throw new Error(error ?? 'Connection failed to target remote server')
        console.log('[Transfer] Connected to target remote server')

        try {
          return await importSessionRemotely(client, {
            workspaceId: remoteWorkspaceId, bundle, mode: 'fork', onProgress: emitProgress,
          })
        } finally {
          client.destroy()
        }
      })

      // App relaunch (for server config changes — NOT an update install)
      ipcMain.handle('app:relaunch', (event) => {
        // Audit L-8: only the app UI's main frame may relaunch the app.
        if (!isTrustedWindowSender(event)) {
          throw new Error('app:relaunch rejected: untrusted sender')
        }
        app.relaunch()
        app.exit(0)
      })

      // Language change: sync from renderer to main process, persist, and rebuild native menu.
      // Persistence here is what lets the next app launch hydrate main's i18n correctly —
      // see the `getPersistedUiLanguage()` block at the top of this file.
      ipcMain.handle('i18n:changeLanguage', async (_event, lang: unknown) => {
        const previousResolved = i18n.resolvedLanguage ?? null
        if (typeof lang !== 'string' || !SUPPORTED_LANGUAGE_CODES.includes(lang as LanguageCode)) {
          // Defense-in-depth: renderer guarantees a supported code, but if a renegade
          // caller hands us garbage we drop it silently rather than poison i18n state.
          mainLog.warn('[i18n] changeLanguage IPC rejected — unsupported code', {
            incoming: lang,
            previousResolved,
          })
          return
        }
        const code = lang as LanguageCode
        await changeAppLanguage(code)
        setPersistedUiLanguage(code)
        mainLog.info('[i18n] changeLanguage IPC applied', {
          incoming: code,
          previousResolved,
          newResolved: i18n.resolvedLanguage ?? null,
        })
        const { rebuildMenu } = await import('./menu')
        await rebuildMenu()
      })

      ipcMain.on('__get-ws-port', (e) => {
        // Audit L-8: these return the embedded-server credentials.
        if (!isTrustedWindowSender(e)) { e.returnValue = null; return }
        e.returnValue = instance.port
      })
      ipcMain.on('__get-ws-token', (e) => {
        if (!isTrustedWindowSender(e)) { e.returnValue = null; return }
        e.returnValue = instance.token
      })
      ipcMain.on('__get-workspace-remote-config', (e) => {
        const wsId = windowManager?.getWorkspaceForWindow(e.sender.id)
        if (!wsId) { e.returnValue = null; return }
        const ws = getWorkspaceByNameOrId(wsId)
        const remoteServer = ws?.remoteServer
        e.returnValue = remoteServer
          ? { ...remoteServer, token: getRemoteServerTokenSync(wsId) }
          : null
      })

      // Server config RPC handlers (LOCAL_ONLY — Electron-specific)
      const runningServerState = {
        host: rpcHost,
        port: instance.port,
        tls: !!tls,
        token: serverToken,
        enabled: serverModeEnabled,
      }

      instance.wsServer.handle(RPC_CHANNELS.settings.GET_SERVER_CONFIG, async () => {
        const { getServerConfig: getConfig } = await import('@phaneris/shared/config')
        return getConfig()
      })

      instance.wsServer.handle(RPC_CHANNELS.settings.SET_SERVER_CONFIG, async (_ctx: unknown, config: unknown) => {
        const { setServerConfig: setConfig } = await import('@phaneris/shared/config')
        const cfg = config as import('@phaneris/shared/config/server-config').ServerConfig
        // Validate port range
        if (cfg.port < 1024 || cfg.port > 65535) {
          throw new Error(`Port must be between 1024 and 65535, got ${cfg.port}`)
        }
        // Validate cert/key files exist if provided
        if (cfg.tlsCertPath && !existsSync(cfg.tlsCertPath)) {
          throw new Error(`Certificate file not found: ${cfg.tlsCertPath}`)
        }
        if (cfg.tlsKeyPath && !existsSync(cfg.tlsKeyPath)) {
          throw new Error(`Private key file not found: ${cfg.tlsKeyPath}`)
        }
        setConfig(cfg)
      })

      instance.wsServer.handle(RPC_CHANNELS.settings.GET_SERVER_STATUS, async () => {
        const { getServerConfig: getConfig } = await import('@phaneris/shared/config')
        const saved = getConfig()
        const protocol = runningServerState.tls ? 'wss' : 'ws'

        // Determine display host (LAN IP if bound to 0.0.0.0)
        let displayHost = runningServerState.host
        if (displayHost === '0.0.0.0' || displayHost === '::') {
          const os = await import('os')
          const nets = os.networkInterfaces()
          for (const name of Object.keys(nets)) {
            for (const net of nets[name] ?? []) {
              if (net.family === 'IPv4' && !net.internal) {
                displayHost = net.address
                break
              }
            }
            if (displayHost !== '0.0.0.0' && displayHost !== '::') break
          }
        }

        // Only compare port/tls/token when at least one side has server mode enabled.
        // When both are disabled, the running port is random — comparing it to the
        // saved default (9100) would always produce a false "restart required" banner.
        const needsRestart = saved.enabled !== runningServerState.enabled
          || ((saved.enabled || runningServerState.enabled) && (
            saved.port !== runningServerState.port
            || (!!saved.tlsCertPath) !== runningServerState.tls
            || (saved.token ?? '') !== runningServerState.token
          ))

        return {
          running: true,
          host: runningServerState.host,
          port: runningServerState.port,
          tls: runningServerState.tls,
          url: `${protocol}://${displayHost}:${runningServerState.port}`,
          token: runningServerState.token,
          needsRestart,
          insecureWarning: isInsecureBind,
        }
      })

      // TLS enforcement — warn when server mode binds to a network address without TLS
      // Mirrors the hard guard in packages/server/src/index.ts but warns instead of blocking,
      // since the user explicitly enabled server mode via UI (may be on a trusted LAN).
      const isInsecureBind = serverModeEnabled && !tls
        && !['127.0.0.1', 'localhost', '::1'].includes(rpcHost)
      if (isInsecureBind) {
        mainLog.warn(
          '[server-mode] WARNING: Listening on a network address without TLS. ' +
          'Auth tokens will be sent in cleartext. ' +
          'Configure TLS certificates in Settings > Server.'
        )
      }

      // Wire EventSink to Electron-specific services
      // Must happen BEFORE createInitialWindows() so event handlers use WS from the start
      windowManager.setRpcEventSink(moduleSink!, resolveClientId)
      const { setMenuEventSink } = await import('./menu')
      setMenuEventSink(moduleSink!, resolveClientId)
      const { setNotificationEventSink } = await import('./notifications')
      setNotificationEventSink(moduleSink!, resolveClientId)

      // Headless: print connection details
      if (isHeadless) {
        console.log(`PHANERIS_SERVER_URL=${instance.protocol}://${instance.host}:${instance.port}`)
        // Opt-in only — see the note in packages/server/src/index.ts.
        if (process.env.PHANERIS_PRINT_SERVER_TOKEN === '1') {
          console.log(`PHANERIS_SERVER_TOKEN=${instance.token}`)
        }
      }
    }

    // Create initial windows (restores from saved state or opens first workspace)
    // In headless mode the server runs without any UI — skip window creation.
    if (!isHeadless && !isQuitting) {
      // Permission for remote agents to run local page scripts belongs to this host.
      // Keep it outside the server RPC surface, including in client-only mode.
      ipcMain.handle('__preferences:getAllowRemoteEvaluate', async event => {
        if (!isTrustedWindowSender(event)) throw new Error('Untrusted preferences request')
        return (await import('@phaneris/shared/config/appearance')).getAllowRemoteEvaluate()
      })
      ipcMain.handle('__preferences:setAllowRemoteEvaluate', async (event, allowed: unknown) => {
        if (!isTrustedWindowSender(event) || typeof allowed !== 'boolean') throw new Error('Invalid permission change')
        const { getAllowRemoteEvaluate, setAllowRemoteEvaluate } = await import('@phaneris/shared/config/appearance')
        setAllowRemoteEvaluate(allowed)
        if (getAllowRemoteEvaluate() !== allowed) throw new Error('Failed to persist browser permission')
        return allowed
      })
      ipcMain.handle('__preferences:clearDismissedUpdateVersion', async (event, version: unknown) => {
        if (!isTrustedWindowSender(event) || typeof version !== 'string') throw new Error('Invalid update preference')
        const { getDismissedUpdateVersion, clearDismissedUpdateVersion } = await import('@phaneris/shared/config/appearance')
        if (getDismissedUpdateVersion() === version) clearDismissedUpdateVersion()
      })
      ipcMain.handle('__preferences:activity', (event, timeZone: unknown) => {
        if (!isTrustedWindowSender(event)) throw new Error('Profile activity request rejected: untrusted sender')
        return sessionManager?.getProfileActivity(typeof timeZone === 'string' ? timeZone : undefined) ?? null
      })
      ipcMain.handle('__preferences:usage', (event, refresh: unknown) => {
        if (!isTrustedWindowSender(event)) throw new Error('Personal usage request rejected: untrusted sender')
        return sessionManager?.getPersonalUsage(refresh === true) ?? null
      })
      markStartup('windowsStart')
      await createInitialWindows(savedState)
      startupWindowsReady = true
    }

    // The publisher is already wired. Connecting configured messaging accounts
    // must not delay creation of the business windows.
    if (messagingHandle) {
      const localWorkspaceIds = getWorkspaces().filter(workspace => !workspace.remoteServer).map(workspace => workspace.id)
      void messagingHandle.initializeWorkspaces(localWorkspaceIds)
        .catch(error => mainLog.error('[messaging] Gateway initialization failed:', error))
    }

    // Run credential health check at startup to detect issues early
    // (corruption, machine migration, missing credentials for default connection)
    // Skip in thin-client mode — credentials are managed by the remote server.
    if (!isClientOnly) {
      try {
        const { getCredentialManager } = await import('@phaneris/shared/credentials')
        const credentialManager = getCredentialManager()
        const health = await credentialManager.checkHealth()
        if (!health.healthy) {
          mainLog.warn('Credential health check failed:', health.issues)
          // Issues will be displayed in Settings → AI when user navigates there
        }
      } catch (err) {
        mainLog.error('Credential health check error:', err)
      }
    }

    // Initialize power manager (loads setting, must happen after config is available)
    // Non-critical — powerSaveBlocker may not work on headless/xvfb setups
    try {
      const { initPowerManager } = await import('./power-manager')
      await initPowerManager()
    } catch (err) {
      mainLog.warn('[power] Power manager init failed (non-critical):', err instanceof Error ? err.message : err)
    }

    // Set Sentry context tags for error grouping (no PII — just config classification).
    // Runs after init so config and auth state are available.
    // Derives values from the default LLM connection instead of legacy config fields.
    try {
      const { getLlmConnection, getDefaultLlmConnection } = await import('@phaneris/shared/config')
      const workspaces = getWorkspaces()
      const defaultConnSlug = getDefaultLlmConnection()
      const defaultConn = defaultConnSlug ? getLlmConnection(defaultConnSlug) : null
      Sentry.setTag('authType', defaultConn?.authType ?? 'unknown')
      Sentry.setTag('providerType', defaultConn?.providerType ?? 'unknown')
      Sentry.setTag('hasCustomEndpoint', String(!!defaultConn?.baseUrl))
      Sentry.setTag('model', defaultConn?.defaultModel ?? 'default')
      Sentry.setTag('workspaceCount', String(workspaces.length))
    } catch (err) {
      mainLog.warn('Failed to set Sentry context tags:', err)
    }

    // Initialize auto-update (check immediately on launch)
    // Skip in dev mode to avoid replacing /Applications app and launching it instead
    if (moduleSink) setAutoUpdateEventSink(moduleSink)
    // Snapshot multi-window state BEFORE quitAndInstall. electron-updater
    // (Squirrel.Mac) destroys BrowserWindows between quitAndInstall and
    // before-quit firing; saving from before-quit alone would overwrite
    // window-state.json with an empty array.
    setBeforeUpdateQuitHook(() => captureAndSaveWindowState('pre-update'))
    // Before the installer hands off, run the full quit cleanup and mark the app
    // as quitting so before-quit's guard returns early instead of cancelling
    // Squirrel.Mac's quit with preventDefault (#891).
    setBeforeUpdateInstallHook(async () => {
      isQuitting = true
      windowManager?.setAppQuitting(true)
      await performQuitCleanup()
    })
    // If quitAndInstall throws after the cleanup above already ran, the process
    // is a zombie: sessions flushed but no watchers/messaging/lock, and isQuitting
    // makes the next quit skip the flush. The only honest recovery is a controlled
    // relaunch into a fresh process (#891).
    setInstallQuitFailedHook(() => {
      mainLog.error('[auto-update] quitAndInstall failed after cleanup — relaunching')
      dialog.showMessageBoxSync({
        type: 'error',
        title: 'Update failed',
        message: 'The update could not be installed.',
        detail: `${PRODUCT_NAME} will restart now. The update will be retried on the next launch.`,
      })
      app.relaunch()
      app.exit(0)
    })
    if (app.isPackaged) {
      checkForUpdatesOnLaunch().catch(err => {
        mainLog.error('[auto-update] Launch check failed:', err)
      })
    } else {
      mainLog.info('[auto-update] Skipping auto-update in dev mode')
    }

    // Process pending deep link from cold start
    if (pendingDeepLink) {
      mainLog.info('Processing pending deep link:', pendingDeepLink)
      await handleDeepLink(pendingDeepLink, windowManager, moduleSink ?? undefined, moduleClientResolver ?? undefined)
      pendingDeepLink = null
    }

    mainLog.info('App initialized successfully')
    if (isDebugMode) {
      mainLog.info('Debug mode enabled - logs at:', getLogFilePath())
    }
    mainLog.info('Messaging gateway log path:', getMessagingGatewayLogFilePath())
  } catch (error) {
    mainLog.error('Failed to initialize app:', error instanceof Error ? error.message : error, (error as any)?.stack)
    // With no window there is no UI to show the failure. Do not keep the
    // single-instance lock forever behind an invisible failed startup.
    if (!windowManager?.hasWindows()) throw error
  }

  // macOS: Re-create window when dock icon is clicked
  app.on('activate', () => {
    if (!isQuitting && startupWindowsReady && !windowManager?.hasWindows()) restoreApplicationWindow()
  })
}).catch((error) => {
  // Startup is one long async chain. Without this, a throw anywhere inside it
  // abandons every later step — window creation included — and leaves a running
  // process with no UI and no explanation. Surface it instead of hanging.
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error)
  mainLog.error('Startup failed:', detail)
  lifecycleLog.error('Startup failed before a window was available', { detail })
  dialog.showErrorBox(
    `${PRODUCT_NAME} could not start`,
    `Startup failed before any window could open.\n\n${detail}`,
  )
  electronLifecycle.fail('startup_failed', error)
})

app.on('window-all-closed', () => {
  if (process.env.PHANERIS_HEADLESS) return  // headless server stays alive
  // On macOS, apps typically stay active until explicitly quit
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

/**
 * Capture the current multi-window state and persist it to disk.
 * Called from two sites:
 *   - before-quit (normal quit path, reason='before-quit')
 *   - installUpdate hook (auto-update path, reason='pre-update'), because
 *     electron-updater destroys BrowserWindows between quitAndInstall and
 *     before-quit firing — by the time before-quit runs, getWindowStates()
 *     returns an empty array and would clobber the on-disk state.
 * Returns the number of windows saved, or -1 if windowManager isn't ready.
 */
function captureAndSaveWindowState(reason: 'before-quit' | 'pre-update'): number {
  if (!windowManager) return -1
  if (!startupWindowsReady && !windowManager.hasWindows()) return 0
  const windows = windowManager.getWindowStates()
  const focusedWindow = BrowserWindow.getFocusedWindow()
  const lastFocusedWorkspaceId = focusedWindow
    ? windowManager.getWorkspaceForWindow(focusedWindow.webContents.id) ?? undefined
    : undefined
  saveWindowState({ windows, lastFocusedWorkspaceId })
  mainLog.info('[window-state] saved', { windowCount: windows.length, reason })
  return windows.length
}

// Flush sessions and release all quit-time resources. Shared by the normal quit
// path (before-quit) and the update-install handoff (beforeUpdateInstallHook), so
// the two cleanup sequences can't drift (#891).
let quitCleanup: Promise<void> | undefined
function performQuitCleanup(): Promise<void> {
  // Idempotent: a failed update install may retry, and the update path plus a
  // subsequent quit must not dispose already-disposed services.
  if (quitCleanup) {
    mainLog.info('Reusing quit cleanup owner')
    return quitCleanup
  }
  return quitCleanup = (async () => {
  const failures: unknown[] = []
  const clean = async (step: string, action: () => void | Promise<void>) => {
    const startedAt = Date.now()
    lifecycleLog.info('Shutdown step started', { step })
    try {
      await action()
      lifecycleLog.info('Shutdown step finished', { step, elapsedMs: Date.now() - startedAt })
    } catch (error) {
      failures.push(error)
      lifecycleLog.error('Shutdown step failed', { step, elapsedMs: Date.now() - startedAt, error })
    }
  }

  const manager = sessionManager
  workspaceResources.close()
  if (manager) {
    await clean('flush sessions', async () => {
      await manager.flushAllSessions()
    })
    // Clean up SessionManager resources (file watchers, timers, etc.)
    await clean('session manager', () => manager.cleanup())
  }

  // Clean up browser pane instances
  await clean('browser panes', () => browserPaneManager?.destroyAll())
  await clean('terminals', () => terminalManager?.destroyAll())

  // Clean up OAuth flow store (stop periodic cleanup timer)
  await clean('OAuth flows', () => oauthFlowStore?.dispose())

  // Stop all model refresh timers
  await clean('model refresh', () => getModelRefreshService().stopAll())

  // Stop messaging gateways so the WhatsApp worker subprocess exits cleanly.
  const messaging = messagingHandle
  if (messaging) {
    await clean('messaging', () => messaging.dispose())
  }

  // Clean up power manager (release power blocker)
  await clean('power manager', async () => {
    const { cleanup: cleanupPowerManager } = await import('./power-manager')
    cleanupPowerManager()
  })

  // Release the server lock file so the next launch doesn't see a stale PID.
  releaseServerLock()
  if (failures.length) throw new AggregateError(failures, 'Application cleanup failed', { cause: failures[0] })
  })()
}

// Save window state and clean up resources before quitting
app.on('before-quit', (event) => {
  // Further quit requests must not bypass an in-flight flush. The updater has
  // already awaited cleanup and must be allowed to perform its native handoff.
  if (isQuitting) {
    if (!isUpdating()) event.preventDefault()
    return
  }
  event.preventDefault()
  isQuitting = true
  lifecycleLog.info('Application shutdown requested', { windowCount: windowManager?.getWindowStates().length ?? 0 })

  // Ensure Cmd+Q/app quit bypasses layered window close interception (Cmd+W behavior).
  windowManager?.setAppQuitting(true)

  if (windowManager) {
    const windows = windowManager.getWindowStates()
    // Empty-snapshot guard: during update-quit, electron-updater has already
    // destroyed all BrowserWindows by the time before-quit fires. The pre-update
    // hook already saved the real state — don't let this late save overwrite it.
    if (windows.length === 0 && isUpdating()) {
      mainLog.warn('[window-state] skip save: empty snapshot during update-quit (pre-update snapshot wins)')
    } else {
      captureAndSaveWindowState('before-quit')
    }
    // Diagnostic correlation with installUpdate's [update-flow] log. During an
    // update-quit, record it to the dedicated always-on auto-update log (#891)
    // so the install/quit handoff is diagnosable in production; normal quits
    // stay on the debug-only main log.
    const isUpdateQuit = isUpdating()
    const beforeQuitSave = {
      windowCount: windows.length,
      electronWindowCount: BrowserWindow.getAllWindows().length,
      isUpdating: isUpdateQuit,
      reason: isUpdateQuit ? 'update-quit' : 'user-quit',
    }
    if (isUpdateQuit) {
      autoUpdateLog.info('before-quit save', beforeQuitSave)
    } else {
      mainLog.info('[update-flow] before-quit save', beforeQuitSave)
    }
  }

  // Normal quit: flush + clean up, then exit. The update-install path does NOT
  // reach here — installUpdate's beforeUpdateInstallHook already ran
  // performQuitCleanup and set isQuitting, so the guard at the top returns early
  // and Squirrel.Mac's quit proceeds uninterrupted so the update installs (#891).
  electronLifecycle.shutdown()
})

// Unknown global failures close admission and reuse the existing quit resource owners.
const electronLifecycle = installProcessLifecycle({
  owner: 'electron',
  stopAccepting: () => { isQuitting = true; windowManager?.setAppQuitting(true); stopLocalRpc?.() },
  cleanup: performQuitCleanup,
  report: (kind, detail, reason) => {
    lifecycleLog.error('Application lifecycle failure', { kind, detail })
    mainLog.error(`${kind}:`, detail)
    Sentry.captureException(reason instanceof Error ? reason : new Error(detail))
  },
  exit: code => {
    releaseServerLock()
    lifecycleLog.info('Application exiting', { code, relaunchQueued })
    app.exit(code)
  },
})
