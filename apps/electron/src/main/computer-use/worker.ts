import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { basename, join } from 'node:path'
import type { ComputerAction, ComputerGrant, ComputerInput } from '@phaneris/shared/agent/computer-use'
import type { WindowDriver } from './driver'

type Request =
  | { type: 'bind'; hwnd: string }
  | { type: 'start'; grant: ComputerGrant }
  | { type: 'preview'; input: ComputerAction }
  | { type: 'execute'; input: ComputerInput }
  | { type: 'close' }
const port = process.parentPort
let guard: ReturnType<typeof startGuard> | undefined
let driver: WindowDriver | undefined
let closing = false

function startGuard(hwnd: string) {
  if (!/^[1-9]\d{0,19}$/.test(hwnd)) throw new Error()
  const child = spawn(join(import.meta.dirname, 'WindowGuard.exe'), [hwnd], {
    windowsHide: true,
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
      const [p, birth, path, title, kind] = line.split('|')
      const exe = Buffer.from(path, 'base64').toString('utf8')
      const app = basename(exe)
      const pid = Number(p)
      if (!pid || !app || !birth || !['calculator', 'wpf', 'read'].includes(kind)) throw new Error()
      const calculator = kind === 'calculator'
      return {
        target: { pid, hwnd, calculator },
        birth,
        writable: calculator || kind === 'wpf',
        app,
        title: Buffer.from(title, 'base64').toString('utf8'),
      }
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
    guard = startGuard(req.hwnd)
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
    if (req.grant.write && !identity.writable) throw new Error()
    const { WindowDriver } = await import('./driver')
    driver = new WindowDriver(identity.target, req.grant, guard.check)
    await driver.start()
    return true
  }
  if (req.type === 'preview') return driver?.preview(req.input) ?? null
  if (req.type === 'execute' && driver) return driver.execute(req.input)
  throw new Error()
}
let busy = false
port.on('message', async ({ data }: { data: Request }) => {
  if (busy) process.exit(5)
  busy = true
  try {
    port.postMessage({ ok: true, data: await handle(data) })
  } catch {
    port.postMessage({ ok: false })
  } finally {
    busy = false
  }
  if (closing) process.exit(0)
})
