import { app, utilityProcess } from 'electron'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { ComputerAction, ComputerGrant, ComputerInput } from '@phaneris/shared/agent/computer-use'
import type { Reply, Target } from './driver'

export type BoundWindow = { target: Target; app: string; title: string; birth: string; writable: boolean }
export type Preview = { label: string; replaces: boolean; calculator: boolean }

/** Keep Node options, API keys, app configuration and inherited logging out of the worker. */
function minimalEnvironment() {
  const env: Record<string, string> = {}
  for (const name of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'LOCALAPPDATA', 'USERPROFILE']) {
    if (process.env[name]) env[name] = process.env[name]!
  }
  env.PATH = join(env.SystemRoot!, 'System32')
  return env
}

export async function checkRuntime(root: string) {
  const pins = JSON.parse(await readFile(join(root, 'integrity.json'), 'utf8'))
  for (const file of ['cua_driver_sdk.dll', 'cua_driver_node_runtime.node']) {
    const native = join(root, 'node_modules', '@trycua', 'cua-driver-win32-x64-msvc', file)
    if (
      createHash('sha256')
        .update(await readFile(native))
        .digest('hex') !== pins[file]
    )
      throw new Error('Invalid desktop runtime')
  }
}

export async function eligibleWindows(handles: string[]) {
  const root = join(app.isPackaged ? process.resourcesPath : __dirname, 'computer-use')
  const own = new Set(app.getAppMetrics().map((m) => m.pid))
  const allowed = new Map<string, string>()
  // All identities remain in the main process. Bind checks the fingerprint again after selection.
  const { stdout } = await promisify(execFile)(join(root, 'WindowGuard.exe'), ['--filter', ...handles.slice(0, 500)], {
    windowsHide: true,
    timeout: 5000,
    env: minimalEnvironment(),
  })
  for (const line of stdout.trim().split(/\r?\n/)) {
    const [handle, pid, birth] = line.split('|')
    if (handle && pid && birth && !own.has(Number(pid))) allowed.set(handle, pid + '|' + birth)
  }
  return allowed
}

/** One worker, one target, no queue. A late response cannot settle another request. */
export class WindowProcess {
  private readonly child
  private pending?: (ok: boolean, data?: unknown) => void
  private closed = false
  constructor(onExit: () => void, root = join(app.isPackaged ? process.resourcesPath : __dirname, 'computer-use')) {
    this.child = utilityProcess.fork(join(root, 'worker.mjs'), [], {
      env: minimalEnvironment(),
      stdio: 'ignore',
      serviceName: 'Phaneris Window Control',
    })
    this.child.on('message', (result) => this.pending?.(result?.ok === true, result?.data))
    this.child.once('exit', () => {
      this.pending?.(false)
      this.closed = true
      onExit()
    })
  }
  static async open(onExit: () => void) {
    const root = join(app.isPackaged ? process.resourcesPath : __dirname, 'computer-use')
    await checkRuntime(root)
    return new WindowProcess(onExit, root)
  }
  private request<T>(message: object): Promise<T> {
    if (this.closed || this.pending) return Promise.reject(new Error('Window worker unavailable'))
    return new Promise<T>((resolve, reject) => {
      const limit = setTimeout(() => this.close(), 15_000)
      this.pending = (ok, data) => {
        clearTimeout(limit)
        this.pending = undefined
        if (ok) resolve(data as T)
        else reject(new Error('Window operation unavailable'))
      }
      try {
        this.child.postMessage(message)
      } catch {
        this.close()
      }
    })
  }
  bind(hwnd: string) {
    return this.request<BoundWindow>({ type: 'bind', hwnd })
  }
  start(grant: ComputerGrant) {
    return this.request<boolean>({ type: 'start', grant })
  }
  preview(input: ComputerAction) {
    return this.request<Preview | null>({ type: 'preview', input })
  }
  execute(input: ComputerInput) {
    return this.request<Reply>({ type: 'execute', input })
  }
  close() {
    if (this.closed) return
    this.closed = true
    if (this.pending) {
      this.pending(false)
      this.child.kill()
    } else {
      try {
        this.child.postMessage({ type: 'close' })
      } catch {
        this.child.kill()
      }
      const timer = setTimeout(() => this.child.kill(), 1500)
      this.child.once('exit', () => clearTimeout(timer))
    }
  }
}
