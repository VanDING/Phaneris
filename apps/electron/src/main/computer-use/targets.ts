import { app, BrowserWindow, desktopCapturer, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { readdir, realpath, stat } from 'node:fs/promises'
import { basename, join, sep } from 'node:path'
import type { ComputerAction, ComputerGrant, ComputerInput, ComputerFacts } from '@phaneris/shared/agent/computer-use'
import { WindowProcess, eligibleWindows, lockDesktop, type BoundWindow } from './process'
import type { Reply } from './driver'

export interface Candidate {
  hwnd: string
  title: string
  fingerprint: string
  owner: string
}
type Member = Candidate & {
  alias: string
  application: boolean
  worker?: WindowProcess
  bound?: BoundWindow
  started?: boolean
  dynamic: boolean
}
type Program = { name: string; path: string; stamp: string }

export async function candidates() {
  const excluded = new Set(BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId()))
  const sources = (
    await desktopCapturer.getSources({
      types: ['window'],
      thumbnailSize: { width: 0, height: 0 },
      fetchWindowIcons: false,
    })
  ).filter((s) => !excluded.has(s.id) && /^window:[1-9]\d*:0$/.test(s.id) && s.name.trim())
  const allowed = await eligibleWindows(sources.map((s) => s.id.split(':')[1]!))
  return sources.flatMap((s) => {
    const hwnd = s.id.split(':')[1]!,
      identity = allowed.get(hwnd)
    return identity ? [{ hwnd, title: s.name, ...identity }] : []
  })
}

// A launch ref resolves to a locally installed Start menu application. No model-supplied path,
// arguments, shell verb, association or shortcut arguments can be passed to the OS.
async function programs() {
  const root = process.env.ProgramData
  const paths = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter((p): p is string => !!p)
  const entries = new Map<string, Program>()
  const add = async (name: string, path: string, system = false) => {
    try {
      const actual = await realpath(path)
      if (
        !/\.exe$/i.test(actual) ||
        /(?:unins|updater|installer|setup|powershell|terminal|pwsh|electron|phaneris|password|authenticat|credential|bitwarden|keepass)/i.test(
          actual,
        )
      )
        return
      if (!system && !paths.some((base) => actual.toLowerCase().startsWith(base.toLowerCase() + sep))) return
      const s = await stat(actual)
      if (s.isFile()) entries.set(actual, { name, path: actual, stamp: [s.ino, s.size, s.mtimeMs].join('|') })
    } catch {
      /* Missing installation. */
    }
  }
  for (const tool of ['notepad', 'calc'])
    await add(tool, join(process.env.SystemRoot!, 'System32', tool + '.exe'), true)
  if (root) {
    const menu = join(root, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
    const items = await readdir(menu, { recursive: true }).catch(() => [] as string[])
    for (const item of items.filter((f) => /\.lnk$/i.test(f)).slice(0, 300)) {
      try {
        const link = shell.readShortcutLink(join(menu, item))
        if (!link.args && link.target) await add(basename(item, '.lnk'), link.target)
      } catch {
        /* Non-file shortcuts are not launch targets. */
      }
    }
  }
  return [...entries.values()]
}

/** One desktop lock. Each member has its own bounded worker and independent element tokens. */
export class WindowGroup {
  private members = new Map<string, Member>()
  private unlock?: () => void
  private closed = false
  private serial = 0
  private grant?: ComputerGrant
  private active?: Member
  private launch?: { id: string; apps: Program[] }
  desktop = false
  get labels() {
    return [...this.members.values()].filter((m) => !m.dynamic).map((m) => m.bound!.app)
  }
  get titles() {
    return [...this.members.values()]
      .filter((m) => !m.dynamic)
      .map(({ title, application }) => ({ title, application }))
  }
  constructor(private readonly abort: () => void) {}
  async open(desktop: boolean) {
    this.desktop = desktop
    this.unlock = await lockDesktop(() => {
      if (!this.closed) this.abort()
    })
  }
  private add(source: Candidate, application: boolean, dynamic: boolean) {
    const item: Member = { ...source, alias: 'w' + ++this.serial, application, dynamic }
    this.members.set(item.alias, item)
    return item
  }
  async select(source: Candidate, application: boolean) {
    if (this.closed || this.grant || this.desktop || [...this.members.values()].some((m) => m.hwnd === source.hwnd))
      throw Error()
    const item = this.add(source, application, false)
    try {
      await this.bind(item)
    } catch (err) {
      this.remove(item)
      throw err
    }
  }
  private async bind(item: Member) {
    if (this.closed) throw Error()
    if (!item.worker) {
      const worker = await WindowProcess.open(() => {
        if (item.worker !== worker || this.closed) return
        if (item.dynamic || this.desktop) this.remove(item)
        else this.abort()
      })
      if (this.closed) {
        worker.close()
        throw Error()
      }
      item.worker = worker
      const bound = await worker.bind(item.hwnd, item.application ? 'app' : 'window')
      if (
        bound.title !== item.title ||
        item.fingerprint !== bound.target.pid + '|' + bound.birth ||
        app.getAppMetrics().some((m) => m.pid === bound.target.pid)
      )
        throw Error()
      item.bound = bound
    }
    if (this.grant && !item.started) {
      await item.worker.start(this.grant)
      item.started = true
    }
    return item.worker
  }
  private remove(item: Member) {
    this.members.delete(item.alias)
    const worker = item.worker
    item.worker = undefined
    worker?.close()
    if (this.active === item) this.active = undefined
  }
  async start(grant: ComputerGrant) {
    this.grant = grant
    for (const item of this.members.values()) await this.bind(item)
  }
  async preview(input: ComputerAction): Promise<ComputerFacts | undefined> {
    if (input.action === 'launch') {
      const app = this.launch?.apps[Number(input.ref.slice(1)) - 1]
      if (this.desktop && this.launch?.id === input.observationId && app)
        return { target: input.ref, role: 'Application', effect: 'launch', foreground: true }
      return
    }
    const item = this.active
    if (!item?.worker) return
    const p = await item.worker.preview(input)
    if (p) return { ...p, target: item.alias }
  }
  private async refresh() {
    if (!this.desktop && ![...this.members.values()].some((m) => m.application)) return
    const all = await candidates()
    const roots = [...this.members.values()].filter((m) => m.application && !m.dynamic)
    const allowed = all.filter(
      (c) =>
        this.desktop ||
        roots.some((root) => {
          if (root.fingerprint !== c.fingerprint) return false
          let owner = c.owner
          for (let count = 0; owner && owner !== '0' && count < 16; count++) {
            if (owner === root.hwnd) return true
            owner = all.find((x) => x.hwnd === owner && x.fingerprint === root.fingerprint)?.owner ?? '0'
          }
          return false
        }),
    )
    const same = (a: Member, c: Candidate) => a.hwnd === c.hwnd && a.fingerprint === c.fingerprint
    for (const m of this.members.values()) if (m.dynamic && !allowed.some((c) => same(m, c))) this.remove(m)
    for (const c of allowed) {
      const old = [...this.members.values()].find((m) => same(m, c))
      if (!old) this.add(c, true, true)
      else if (old.dynamic) old.title = c.title
    }
  }
  private async list(query?: string): Promise<Reply> {
    this.active = undefined
    await this.refresh()
    const id = randomUUID()
    const matches = (s: string) => !query || s.toLowerCase().includes(query.toLowerCase())
    const windows = [...this.members.values()]
      .filter((m) => matches(m.title) || matches(m.bound?.app ?? ''))
      .map((m) => ({
        target: m.alias,
        app: m.bound?.app,
        title: m.title.slice(0, 150),
      }))
    const apps = this.desktop && this.grant?.write ? (await programs()).filter((p) => matches(p.name)) : []
    this.launch = { id, apps }
    return {
      status: 'observed',
      view: {
        text: JSON.stringify({
          untrustedWindowData: true,
          observationId: id,
          windows,
          apps: apps.map((p, i) => ({ ref: 'e' + (i + 1), name: p.name, actions: ['launch'] })),
        }),
      },
    }
  }
  async execute(input: ComputerInput, beforeDispatch: () => boolean): Promise<Reply> {
    if (!this.grant || this.closed) throw Error()
    const launch = this.launch
    this.launch = undefined
    if ('action' in input && input.action === 'launch') {
      const program = launch?.apps[Number(input.ref.slice(1)) - 1]
      if (!this.desktop || !this.grant.write || launch?.id !== input.observationId || !program)
        return { status: 'stale' }
      const current = await stat(program.path)
      if (this.closed || !beforeDispatch() || program.stamp !== [current.ino, current.size, current.mtimeMs].join('|'))
        return { status: 'stale' }
      return { status: (await shell.openPath(program.path)) ? 'refused' : 'delivered' }
    }
    if (!('action' in input) && (input.list || (!input.target && this.desktop))) return this.list(input.query)
    const item = 'action' in input ? this.active : this.members.get(input.target ?? 'w1')
    if (!item) return { status: 'stale' }
    this.active = undefined
    try {
      const worker = await this.bind(item)
      const result = await worker.execute(input, beforeDispatch)
      if (result.view) {
        this.active = item
        result.view.text = JSON.stringify({ target: item.alias, ...JSON.parse(result.view.text) })
      }
      return result
    } catch (error) {
      if (!('action' in input) && item.dynamic) {
        this.remove(item)
        return { status: 'stale' }
      }
      throw error
    }
  }
  close() {
    if (this.closed) return
    this.closed = true
    for (const m of this.members.values()) this.remove(m)
    this.launch = undefined
    this.unlock?.()
  }
}
