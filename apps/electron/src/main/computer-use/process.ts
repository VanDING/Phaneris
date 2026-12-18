import { app, utilityProcess } from 'electron'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import type { ComputerAction, ComputerGrant, ComputerInput, ComputerFacts } from '@phaneris/shared/agent/computer-use'
import type { Endpoint } from './geometry'
import type { Reply, Target } from './driver'

export type BoundWindow = { target: Target; app: string; title: string; birth: string }
export type Preview = Omit<ComputerFacts, 'target'>

/** One outstanding frame per local viewer. Frames never pass through Pi or the
 * desktop action queue. HWND, PID and process birth are supplied by the binder. */
export class WindowPreview {
  private stream?: { bound: BoundWindow; close(): void; next(): Promise<string | undefined> }
  private reading = false
  private idle?: NodeJS.Timeout
  private open(bound: BoundWindow) {
    const root = join(app.isPackaged ? process.resourcesPath : __dirname, 'computer-use')
    const child = spawn(join(root, 'WindowGuard.exe'), [bound.target.hwnd, '--preview'], {
      windowsHide: true,
      env: { ...minimalEnvironment(), PHANERIS_WINDOW_PARENT: String(process.pid) },
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    const lines = createInterface({ input: child.stdout })
    const reader = lines[Symbol.asyncIterator]()
    child.once('error', () => lines.close())
    child.stdin.on('error', () => lines.close())
    let verified = false
    return {
      bound,
      close() {
        lines.close()
        child.kill()
      },
      async next() {
        if (!verified) {
          if ((await reader.next()).value !== bound.target.pid + '|' + bound.birth) throw Error()
          verified = true
        }
        child.stdin.write('frame\n')
        const data: string | undefined = (await reader.next()).value
        if (!data) throw Error()
        return data.startsWith('/9j/') && data.length <= 2_000_000 ? data : undefined
      },
    }
  }
  async frame(bound: BoundWindow) {
    if (bound.target.elevated || this.reading) return
    if (this.stream?.bound !== bound) this.close()
    const stream = (this.stream ??= this.open(bound))
    this.reading = true
    clearTimeout(this.idle)
    const timeout = setTimeout(() => this.close(), 2000)
    try {
      const result = await stream.next()
      if (this.stream === stream) return result
    } catch {
      this.close()
    } finally {
      this.reading = false
      clearTimeout(timeout)
      if (this.stream === stream) this.idle = setTimeout(() => this.close(), 750)
    }
  }
  close() {
    clearTimeout(this.idle)
    this.stream?.close()
    this.stream = undefined
  }
}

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
  if (
    createHash('sha256')
      .update(await readFile(join(root, 'WindowGuard.exe')))
      .digest('hex') !== pins['WindowGuard.exe']
  )
    throw new Error('Invalid window guard')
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
  const allowed = new Map<string, { fingerprint: string; owner: string; elevated: boolean; explorer: boolean }>()
  // All identities remain in the main process. Bind checks the fingerprint again after selection.
  const { stdout } = await promisify(execFile)(join(root, 'WindowGuard.exe'), ['--filter', ...handles.slice(0, 500)], {
    windowsHide: true,
    timeout: 5000,
    env: minimalEnvironment(),
  })
  for (const line of stdout.trim().split(/\r?\n/)) {
    const [handle, pid, birth, owner, kind, level] = line.split('|')
    if (handle && pid && birth && !own.has(Number(pid)))
      allowed.set(handle, {
        fingerprint: pid + '|' + birth,
        owner: owner ?? '0',
        elevated: level === 'admin',
        explorer: kind === 'explorer',
      })
  }
  return allowed
}

/** No files, handles or coordinates in the command line. EOF cancels an in-flight gesture. */
export async function runTransfer(
  payload: object,
  live: () => boolean,
): Promise<'delivered' | 'stale' | 'refused' | 'unknown'> {
  const root = join(app.isPackaged ? process.resourcesPath : __dirname, 'computer-use')
  const child = spawn(join(root, 'WindowGuard.exe'), ['--transfer'], {
    windowsHide: true,
    env: minimalEnvironment(),
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  const lines = createInterface({ input: child.stdout })
  let started = false
  child.stdin.on('error', () => {})
  child.on('error', () => lines.close())
  const alive = () => {
    try {
      return live() && child.stdin.writable
    } catch {
      return false
    }
  }
  const watch = setInterval(() => {
    if (!alive()) child.stdin.end()
  }, 40)
  const limit = setTimeout(() => child.kill(), 12000)
  child.once('close', () => clearTimeout(limit))
  try {
    child.stdin.write(Buffer.from(JSON.stringify(payload)).toString('base64') + '\n')
    for await (const msg of lines) {
      if (msg === 'ready' || msg === 'commit') {
        if (!alive()) {
          child.stdin.end()
          continue
        }
        started = true
        child.stdin.write('ok\n')
      } else if (msg === 'delivered' || msg === 'stale' || msg === 'refused' || msg === 'unknown') return msg
    }
  } finally {
    clearInterval(watch)
    child.stdin.end()
  }
  return started ? 'unknown' : 'stale'
}

/** Hold the per-desktop mutex across every target in one turn, even before a desktop window is opened. */
export async function lockDesktop(onExit: () => void) {
  const root = join(app.isPackaged ? process.resourcesPath : __dirname, 'computer-use')
  const child = spawn(join(root, 'WindowGuard.exe'), ['--lock'], {
    windowsHide: true,
    env: minimalEnvironment(),
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  child.stdin.on('error', () => {})
  const lines = createInterface({ input: child.stdout })
  const reader = lines[Symbol.asyncIterator]()
  child.once('error', () => lines.close())
  child.once('exit', onExit)
  const read = async (timeout: number) => {
    const timer = setTimeout(() => child.kill(), timeout)
    try {
      return (await reader.next()).value
    } finally {
      clearTimeout(timer)
    }
  }
  if ((await read(5000)) !== 'ok') {
    child.stdin.end()
    throw Error('Desktop unavailable')
  }
  return {
    close: () => child.stdin.end(),
    async ready() {
      if (!child.stdin.writable) throw Error('Desktop unavailable')
      child.stdin.write('gap\n')
      const result = await read(1000)
      if (result !== 'ready' && result !== 'busy') throw Error('Desktop unavailable')
      return result === 'ready'
    },
  }
}

/** One worker, one target, no queue. A late response cannot settle another request. */
export class WindowProcess {
  private readonly child
  private readonly exited: Promise<void>
  private watchdog?: NodeJS.Timeout
  private beforeDispatch?: () => boolean
  private pending?: (ok: boolean, data?: unknown) => void
  private closed = false
  constructor(onExit: () => void, root = join(app.isPackaged ? process.resourcesPath : __dirname, 'computer-use')) {
    this.child = utilityProcess.fork(join(root, 'worker.mjs'), [], {
      env: minimalEnvironment(),
      stdio: 'ignore',
      serviceName: 'Phaneris Window Control',
    })
    this.child.on('message', (result) => {
      if (result?.type === 'revalidate') {
        let live = false
        try {
          live = !this.closed && !!this.pending && this.beforeDispatch?.() === true
        } catch {
          /* revoked */
        }
        if (live) this.watchdog?.refresh()
        if (!this.closed) {
          try {
            this.child.postMessage({ type: 'live', live })
          } catch {
            this.close()
          }
        }
        return
      }
      this.pending?.(result?.ok === true, result?.data)
    })
    this.exited = new Promise<void>((resolve) => this.child.once('exit', () => {
      this.pending?.(false)
      this.closed = true
      onExit()
      resolve()
    }))
  }
  static async open(onExit: () => void) {
    const root = join(app.isPackaged ? process.resourcesPath : __dirname, 'computer-use')
    await checkRuntime(root)
    return new WindowProcess(onExit, root)
  }
  private request<T>(message: object, timeout = 15000): Promise<T> {
    if (this.closed || this.pending) return Promise.reject(new Error('Window worker unavailable'))
    return new Promise<T>((resolve, reject) => {
      this.watchdog = setTimeout(() => this.close(), timeout)
      this.pending = (ok, data) => {
        clearTimeout(this.watchdog)
        this.watchdog = undefined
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
  bind(hwnd: string, member?: 'app' | 'window') {
    return this.request<BoundWindow>({ type: 'bind', hwnd, member })
  }
  start(grant: ComputerGrant) {
    return this.request<boolean>({ type: 'start', grant })
  }
  endpoint(id: string) {
    return this.request<Endpoint | undefined>({ type: 'endpoint', id })
  }
  selection() {
    return this.request<string[]>({ type: 'selection' })
  }
  preview(input: ComputerAction) {
    return this.request<Preview | null>({ type: 'preview', input })
  }
  async execute(input: ComputerInput, beforeDispatch: () => boolean) {
    if (this.pending) throw Error('Window busy')
    this.beforeDispatch = beforeDispatch
    try {
      return await this.request<Reply>(
        { type: 'execute', input, fenced: true },
        'action' in input && input.action === 'elevate' ? 100000 : 15000,
      )
    } finally {
      this.beforeDispatch = undefined
    }
  }
  close() {
    if (this.closed) return this.exited
    this.closed = true
    // Stop admitting actions immediately. Let a native input pair already in flight
    // finish its release before using the watchdog as the last resort.
    this.pending?.(false)
    try {
      this.child.postMessage({ type: 'close' })
    } catch {
      this.child.kill()
    }
    const timer = setTimeout(() => this.child.kill(), 1500)
    this.child.once('exit', () => clearTimeout(timer))
    return this.exited
  }
}
