/**
 * Client capabilities — named actions a client can perform on behalf of the server.
 *
 * See docs/adr-transport-locality.md for the locality boundary definition.
 */

import type { BrowserCapabilityRequest } from './browser-capability'
import { SESSION_GZIP_CAPABILITY } from '@phaneris/shared/protocol'
import type { RpcServer } from './types'

/** Capability: open a URL in the client's default browser. */
export const CLIENT_OPEN_EXTERNAL = 'client:openExternal'

/** Capability: open a file with the OS default application. */
export const CLIENT_OPEN_PATH = 'client:openPath'

/** Capability: reveal a file in Finder / Explorer. */
export const CLIENT_SHOW_IN_FOLDER = 'client:showItemInFolder'

/** Capability: show a confirmation dialog (message box) on the client. */
export const CLIENT_CONFIRM_DIALOG = 'client:confirmDialog'

/** Capability: show a native file/folder picker on the client. */
export const CLIENT_OPEN_FILE_DIALOG = 'client:openFileDialog'

/** Capability: drive a local `BrowserPaneManager` instance for a remote agent. */
export const CLIENT_BROWSER_INVOKE = 'client:browser:invoke'

/** All capabilities a local Electron client advertises on handshake. */
export const LOCAL_CLIENT_CAPABILITIES: readonly string[] = [
  CLIENT_OPEN_EXTERNAL,
  CLIENT_OPEN_PATH,
  CLIENT_SHOW_IN_FOLDER,
  CLIENT_CONFIRM_DIALOG,
  CLIENT_OPEN_FILE_DIALOG,
  CLIENT_BROWSER_INVOKE,
  ...(typeof DecompressionStream === 'function' ? [SESSION_GZIP_CAPABILITY] : []),
]

// ---------------------------------------------------------------------------
// Helper wrappers — thin error-handling around server.invokeClient()
// ---------------------------------------------------------------------------

/**
 * Ask a specific client to open a URL in its default browser.
 *
 * Returns `{ opened: true }` on success.
 * Returns `{ opened: false, error, authUrl }` on failure — caller can
 * show authUrl to user for manual "copy link / open" action.
 */
export async function requestClientOpenExternal(
  server: RpcServer,
  clientId: string,
  url: string,
): Promise<{ opened: boolean; error?: string; authUrl?: string }> {
  try {
    await server.invokeClient(clientId, CLIENT_OPEN_EXTERNAL, url)
    return { opened: true }
  } catch (err) {
    const code = err !== null && typeof err === 'object' && 'code' in err ? err.code : undefined
    const message = err instanceof Error ? err.message : String(err)
    return { opened: false, error: `${code ?? 'UNKNOWN'}: ${message}`, authUrl: url }
  }
}

/**
 * Ask the client to open a file with the OS default application.
 * Equivalent to Electron's `shell.openPath()`.
 */
export async function requestClientOpenPath(
  server: RpcServer,
  clientId: string,
  path: string,
): Promise<{ error?: string }> {
  try {
    const result = await server.invokeClient(clientId, CLIENT_OPEN_PATH, path)
    return result ?? {}
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { error: message }
  }
}

/**
 * Ask the client to reveal a file in Finder / Explorer.
 * Equivalent to Electron's `shell.showItemInFolder()`.
 */
export async function requestClientShowInFolder(
  server: RpcServer,
  clientId: string,
  path: string,
): Promise<void> {
  await server.invokeClient(clientId, CLIENT_SHOW_IN_FOLDER, path)
}

/** Spec for a confirmation dialog (maps to Electron's MessageBoxOptions). */
export interface ConfirmDialogSpec {
  type?: 'none' | 'info' | 'warning' | 'error' | 'question'
  title: string
  message: string
  detail?: string
  buttons: string[]
  defaultId?: number
  cancelId?: number
  /**
   * Optional localization descriptor.
   *
   * The strings above are plain English fallbacks that every client can render
   * — that is the contract this spec has always had, and clients that ignore
   * this field keep working. A client that *can* localize should prefer these
   * keys, so a server never has to ship translated copy over the wire.
   *
   * Key names are resolved by the client against its own bundle (for the
   * Electron client: `@phaneris/shared/i18n`). `values` are interpolated into
   * every key.
   */
  i18n?: {
    titleKey: string
    messageKey: string
    detailKey?: string
    confirmKey: string
    cancelKey?: string
    values?: Record<string, string | number>
  }
}

/**
 * Ask the client to show a confirmation dialog.
 * Returns the index of the clicked button.
 */
export async function requestClientConfirmDialog(
  server: RpcServer,
  clientId: string,
  spec: ConfirmDialogSpec,
): Promise<{ response: number }> {
  const result = await server.invokeClient(clientId, CLIENT_CONFIRM_DIALOG, spec)
  if (!result || typeof result !== 'object' || !('response' in result) || !Number.isInteger(result.response)) throw new Error('Invalid confirmation capability response')
  return { response: result.response as number }
}

/** Spec for a file/folder picker dialog (maps to Electron's OpenDialogOptions). */
export interface FileDialogSpec {
  title?: string
  defaultPath?: string
  properties?: string[]
  filters?: Array<{ name: string; extensions: string[] }>
}

/**
 * Ask the client to show a native file/folder picker.
 * Returns the selection result (canceled + filePaths).
 */
export async function requestClientOpenFileDialog(
  server: RpcServer,
  clientId: string,
  spec: FileDialogSpec,
): Promise<{ canceled: boolean; filePaths: string[] }> {
  const result = await server.invokeClient(clientId, CLIENT_OPEN_FILE_DIALOG, spec)
  if (!result || typeof result !== 'object' || !('canceled' in result) || typeof result.canceled !== 'boolean'
    || !('filePaths' in result) || !Array.isArray(result.filePaths) || !result.filePaths.every(path => typeof path === 'string')) throw new Error('Invalid file dialog capability response')
  return { canceled: result.canceled, filePaths: result.filePaths as string[] }
}

/**
 * Ask the client to invoke a `BrowserPaneManager` method.
 *
 * Errors propagate with `.code` preserved (see transport error-code preservation
 * in `client.ts` / `server.ts`). Callers can narrow the error's `code` field.
 */
export async function requestClientBrowserInvoke<T>(
  server: RpcServer,
  clientId: string,
  req: BrowserCapabilityRequest,
): Promise<T> {
  return server.invokeClient(clientId, CLIENT_BROWSER_INVOKE, req) as Promise<T>
}
