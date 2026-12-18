import { AdminWindow } from './admin'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { basename, join } from 'node:path'
import type { ComputerAction, ComputerGrant, ComputerInput } from '@phaneris/shared/agent/computer-use'
import type { WindowDriver } from './driver'

type Request =
  | { type: 'bind'; hwnd: string; member?: 'app' | 'window' }
  | { type: 'start'; grant: ComputerGrant }
  | { type: 'preview'; input: ComputerAction }
  | { type: 'execute'; input: ComputerInput; fenced?: boolean }
  | { type: 'endpoint'; id: string }
  | { type: 'selection' }
  | { type: 'live'; live: boolean }
  | { type: 'close' }
const port = process.parentPort
let guard: ReturnType<typeof startGuard> | undefined
let driver: WindowDriver | undefined
let admin: AdminWindow | undefined
let closing = false
let fenced = false
let resume: ((live: boolean) => void) | undefined
async function revalidate() {
  if (closing) throw Error('Window closed')
  if (!fenced) return
  const live = await new Promise<boolean>((resolve) => {
    resume = resolve
    port.postMessage({ type: 'revalidate' })
  })
  if (!live) throw new Error('No longer current')
}

function startGuard(hwnd: string, member?: 'app' | 'window') {
  if (!/^[1-9]\d{0,19}$/.test(hwnd)) throw new Error()
  const child = spawn(join(import.meta.dirname, 'WindowGuard.exe'), member ? [hwnd, '--' + member] : [hwnd], {
    windowsHide: true,
    env: { ...process.env, PHANERIS_WINDOW_PARENT: String(process.pid) },
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  const reader = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const invalid = () => {
    if (!closing) process.exit(4)
  }
  child.once('exit', invalid)
  child.on('error', invalid)
  child.stdin.on('error', invalid)
  return {
    async identify() {
      const line = (await reader.next()).value
      if (!line) throw new Error()
      const [p, birth, path, title, kind, level] = line.split('|')
      const exe = Buffer.from(path, 'base64').toString('utf8')
      const app = basename(exe)
      const pid = Number(p)
      if (!pid || !app || !birth || !['calculator', 'native', 'explorer'].includes(kind)) throw new Error()
      const calculator = kind === 'calculator'
      return {
        target: { pid, hwnd, calculator, explorer: kind === 'explorer', elevated: level === 'admin' },
        birth,
        app,
        title: Buffer.from(title, 'base64').toString('utf8'),
      }
    },
    async command(command: string) {
      if (closing || !child.stdin.writable) throw new Error()
      child.stdin.write(command + '\n')
      const reply = (await reader.next()).value
      if (reply !== 'confirm') return reply || 'no'
      try {
        await revalidate()
        child.stdin.write('live\n')
      } catch {
        child.stdin.write('cancel\n')
      }
      return (await reader.next()).value || 'unknown'
    },
    async check() {
      if (closing || !child.stdin.writable) throw new Error()
      child.stdin.write('check\n')
      if ((await reader.next()).value !== 'ok' || closing) throw new Error()
    },
    close() {
      child.stdin.end()
    },
  }
}
let identity: Awaited<ReturnType<ReturnType<typeof startGuard>['identify']>> | undefined
async function handle(req: Request) {
  if (req.type === 'bind' && !guard) {
    guard = startGuard(req.hwnd, req.member)
    identity = await guard.identify()
    return identity
  }
  if (req.type === 'close') {
    closing = true
    try {
      await driver?.close()
    } finally {
      guard?.close()
    }
    return true
  }
  if (!guard || !identity || closing) throw new Error()
  await guard.check()
  if (req.type === 'start' && !driver) {
    if (identity.target.elevated) {
      if (admin || !req.grant.write || req.grant.desktop) throw Error()
      admin = new AdminWindow(guard.command, revalidate)
      return true
    }
    const { WindowDriver } = await import('./driver')
    driver = new WindowDriver(identity.target, req.grant, guard.check, guard.command, revalidate)
    await driver.start()
    return true
  }
  if (admin) {
    if (req.type === 'preview') return admin.preview(req.input) ?? null
    if (req.type === 'execute') {
      fenced = true
      return admin.execute(req.input)
    }
    throw Error()
  }
  if (req.type === 'endpoint') return driver?.takeEndpoint(req.id)
  if (req.type === 'selection' && identity.target.explorer) {
    try {
      const items = JSON.parse(Buffer.from(await guard.command('selection'), 'base64').toString('utf8'))
      return Array.isArray(items) && items.every((p) => typeof p === 'string') ? items : []
    } catch {
      return []
    }
  }
  if (req.type === 'preview') return driver?.preview(req.input) ?? null
  if (req.type === 'execute' && driver) {
    fenced = req.fenced === true
    return driver.execute(req.input)
  }
  throw new Error()
}
let busy = false
port.on('message', async ({ data }: { data: Request }) => {
  if (data.type === 'close' && busy) {
    closing = true
    resume?.(false)
    resume = undefined
    return
  }
  if (closing) return
  if (data.type === 'live' && resume) {
    const next = resume
    resume = undefined
    next(data.live)
    return
  }
  if (busy) process.exit(5)
  busy = true
  try {
    port.postMessage({ ok: true, data: await handle(data) })
  } catch {
    port.postMessage({ ok: false })
  } finally {
    busy = false
  }
  if (closing) {
    if (data.type !== 'close') await handle({ type: 'close' }).catch(() => {})
    process.exit(0)
  }
})
