import { app, BrowserWindow, desktopCapturer, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { readdir, realpath, stat } from 'node:fs/promises'
import { basename, join, sep } from 'node:path'
import type { ComputerAction, ComputerGrant, ComputerInput, ComputerFacts } from '@phaneris/shared/agent/computer-use'
import { WindowProcess, eligibleWindows, lockDesktop, type BoundWindow } from './process'
import { transfer, TransferFiles, type Transfer } from './transfers'
import type { Reply } from './driver'
import { waitForInputGap } from './input-gap'
import { previewPoint } from './geometry'

export interface Candidate {
  hwnd: string
  title: string
  fingerprint: string
  owner: string
  elevated: boolean
  explorer: boolean
}
type AdminLease = { valid(): boolean; connected(): boolean; close(): void }
type Member = Candidate & {
  alias: string
  application: boolean
  worker?: WindowProcess
  bound?: BoundWindow
  started?: boolean
  visual?: string
  admin?: AdminLease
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
  await add('explorer', join(process.env.SystemRoot!, 'explorer.exe'), true)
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
  private readonly files = new TransferFiles()
  get attached() {
    return this.files.list().map((f) => f.name)
  }
  async attach(paths: string[]) {
    if (this.closed || this.grant) throw Error()
    await this.files.set(paths)
  }
  private members = new Map<string, Member>()
  private readonly readOnly = new Set<string>()
  private lock?: Awaited<ReturnType<typeof lockDesktop>>
  private readonly draining = new Set<Promise<void>>()
  private transferTask?: Promise<Reply>
  private closed = false
  private serial = 0
  private grant?: ComputerGrant
  private active?: Member
  private lastViewed?: Member
  get previewWindow() {
    const item = this.lastViewed ?? (!this.grant && !this.desktop ? this.members.get('w1') : undefined)
    if (this.closed || !item?.bound || item.elevated || !item.worker) return
    return { alias: item.alias, bound: item.bound, readOnly: this.readOnly.has(item.fingerprint) }
  }
  currentTarget(input: ComputerInput) {
    if ('action' in input && input.action === 'drag_to') return input.destination
    if ('action' in input) return input.action === 'launch' ? undefined : this.active?.alias
    return input.targets?.join(', ') ?? (input.list ? undefined : input.target ?? (this.desktop ? undefined : 'w1'))
  }
  private launch?: { id: string; apps: Program[] }
  desktop = false
  get hasAdmin() {
    return [...this.members.values()].some((m) => m.elevated)
  }
  get hasOrdinary() {
    return this.desktop || [...this.members.values()].some((m) => !m.elevated)
  }
  get labels() {
    return [...this.members.values()]
      .filter((m) => !m.dynamic)
      .map((m) => ({ app: m.bound!.app, alias: m.alias, elevated: m.elevated, readOnly: this.readOnly.has(m.fingerprint) }))
  }
  /** Can only narrow a pending selection. Related dialogs inherit the same process ceiling. */
  restrict(alias: string, readOnly: boolean) {
    const item = this.members.get(alias)
    if (this.closed || this.grant || !item?.bound || item.dynamic || item.elevated || this.desktop) return
    if (readOnly) this.readOnly.add(item.fingerprint)
    else this.readOnly.delete(item.fingerprint)
  }
  get writable() {
    return this.desktop || [...this.members.values()].some(m => !this.readOnly.has(m.fingerprint))
  }
  get titles() {
    return [...this.members.values()]
      .filter((m) => !m.dynamic)
      .map(({ title, application }) => ({ title, application }))
  }
  constructor(private readonly abort: () => void, private readonly waiting: (active: boolean) => void = () => {}) {}
  async open(desktop: boolean) {
    this.desktop = desktop
    this.lock = await lockDesktop(() => {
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
    const item = this.add(source, application && !source.elevated, false)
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
        !!bound.target.elevated !== item.elevated ||
        !!bound.target.explorer !== item.explorer ||
        item.fingerprint !== bound.target.pid + '|' + bound.birth ||
        app.getAppMetrics().some((m) => m.pid === bound.target.pid)
      )
        throw Error()
      item.bound = bound
    }
    if (this.grant && !item.started) {
      await item.worker.start({ ...this.grant, write: this.grant.write && !this.readOnly.has(item.fingerprint) })
      item.started = true
    }
    return item.worker
  }
  private remove(item: Member) {
    item.admin?.close()
    this.members.delete(item.alias)
    const worker = item.worker
    item.worker = undefined
    if (worker) {
      const exit = worker.close()
      this.draining.add(exit)
      void exit.then(() => this.draining.delete(exit))
    }
    if (this.active === item) this.active = undefined
  }
  async start(grant: ComputerGrant) {
    if (!this.desktop && this.members.size === 1) this.lastViewed = this.members.get('w1')
    this.grant = grant
    for (const item of this.members.values()) await this.bind(item)
  }
  private endpoints(src: Member, input: Transfer) {
    if (
      !this.grant?.vision ||
      !this.grant.write ||
      this.readOnly.has(src.fingerprint) ||
      input.ref !== 'e0' ||
      src.visual !== input.observationId ||
      !src.worker ||
      src.elevated
    )
      return
    if (input.action === 'drop_files') {
      if (!this.files.has(input.files)) return
      return { to: src, effect: input.intent }
    }
    const to = this.members.get(input.destination)
    if (!to?.worker || to.elevated || this.readOnly.has(to.fingerprint) || src === to || to.visual !== input.destinationObservationId) return
    return { to, effect: 'drag' as const }
  }
  private async send(src: Member, input: Transfer, live: () => boolean): Promise<Reply> {
    const pair = this.endpoints(src, input)
    if (!pair || !live()) return { status: 'stale' }
    const { to } = pair
    src.visual = to.visual = undefined
    const [destination, origin] = await Promise.all([
      to.worker!.endpoint(input.action === 'drag_to' ? input.destinationObservationId : input.observationId),
      input.action === 'drag_to' ? src.worker!.endpoint(input.observationId) : undefined,
    ])
    if (!destination || (input.action === 'drag_to' && !origin)) return { status: 'stale' }
    const gesture = previewPoint(destination, input.to)
    const result = await transfer(
      input,
      { bound: to.bound!, endpoint: destination },
      origin ? { bound: src.bound!, endpoint: origin } : undefined,
      this.files,
      () => !this.closed && !!src.worker && !!to.worker && live(),
    )
    if (result.status === 'delivered' && live()) {
      this.lastViewed = to
      result.gesture = gesture
    }
    return result
  }
  async preview(input: ComputerAction): Promise<ComputerFacts | undefined> {
    if (input.action === 'launch') {
      const app = this.launch?.apps[Number(input.ref.slice(1)) - 1]
      if (this.desktop && this.launch?.id === input.observationId && app)
        return { target: input.ref, role: 'Application', effect: 'launch', foreground: true }
      return
    }
    const item = this.active
    if (!item?.worker || this.readOnly.has(item.fingerprint)) return
    if (input.action === 'drag_to' || input.action === 'drop_files') {
      const pair = this.endpoints(item, input)
      if (pair)
        return {
          target: input.action === 'drag_to' ? item.alias + ' → ' + pair.to.alias : item.alias,
          role: input.action === 'drag_to' ? 'Window' : 'Files × ' + input.files.length,
          effect: pair.effect,
          foreground: true,
        }
      return
    }
    const p = await item.worker.preview(input)
    if (p) return { ...p, target: item.alias }
  }
  private async refresh() {
    if (!this.desktop && ![...this.members.values()].some((m) => m.application)) return
    const all = (await candidates()).filter((c) => !c.elevated)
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
    this.lastViewed = undefined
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
        elevated: m.elevated || undefined,
        readOnly: this.readOnly.has(m.fingerprint) || undefined,
        explorer: m.explorer || undefined,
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
          files: this.grant?.write && this.grant.vision ? this.files.list() : undefined,
          apps: apps.map((p, i) => ({ ref: 'e' + (i + 1), name: p.name, actions: ['launch'] })),
        }),
      },
    }
  }
  async execute(
    input: ComputerInput,
    beforeDispatch: () => boolean,
    requestAdmin?: (identity: string) => AdminLease | undefined,
  ): Promise<Reply> {
    if (!this.grant || this.closed) throw Error()
    if (!('action' in input) && input.targets) {
      this.invalidate()
      this.lastViewed = undefined
      const targets = input.targets
      if (targets.length < 2 || targets.length > 4 || new Set(targets).size !== targets.length ||
          targets.some(id => this.members.get(id)?.elevated !== false)) return { status: 'refused' }
      const windows = []
      try {
        for (const target of targets) {
          if (this.closed || !beforeDispatch()) return { status: 'stale' }
          const response = await this.execute({ target, query: input.query }, beforeDispatch)
          if (!response.view || this.closed || !beforeDispatch()) return { status: 'stale' }
          const { rows, truncated, degraded } = JSON.parse(response.view.text)
          windows.push({
            target, truncated: truncated || rows.length > 40, degraded,
            rows: rows.slice(0, 40).map(({ ref, actions, ...rest }: Record<string, unknown>) => rest),
          })
        }
        return { status: 'observed', view: { text: JSON.stringify({ untrustedWindowData: true, windows }) } }
      } finally {
        this.lastViewed = undefined
        this.invalidate()
      }
    }
    if ('action' in input && (['activate', 'press', 'hotkey', 'type', 'launch', 'drag', 'drag_to', 'drop_files'].includes(input.action)
        || (input.action === 'click' && input.point))) {
      if (!this.lock || !(await waitForInputGap(this.lock.ready, () => !this.closed && beforeDispatch(), this.waiting))) {
        this.invalidate()
        return { status: 'refused', reason: 'input' }
      }
    }
    const launch = this.launch
    this.launch = undefined
    if ('action' in input && input.action === 'launch') {
      const program = launch?.apps[Number(input.ref.slice(1)) - 1]
      if (!this.desktop || !this.grant.write || launch?.id !== input.observationId || !program)
        return { status: 'stale' }
      this.invalidate()
      const current = await stat(program.path)
      if (this.closed || !beforeDispatch() || program.stamp !== [current.ino, current.size, current.mtimeMs].join('|'))
        return { status: 'stale' }
      return { status: (await shell.openPath(program.path)) ? 'refused' : 'delivered' }
    }
    if (!('action' in input) && (input.list || (!input.target && this.desktop))) return this.list(input.query)
    const item = 'action' in input ? this.active : this.members.get(input.target ?? 'w1')
    if (!item || (('action' in input || input.selectedFiles) && this.readOnly.has(item.fingerprint))) return { status: 'stale' }
    // A different window, list, pause or comparison breaks the visible baseline.
    if (!('action' in input) && input.changesOnly && this.active !== item) input = { ...input, changesOnly: false }
    this.active = undefined
    try {
      const worker = await this.bind(item)
      if (this.closed || !beforeDispatch()) return { status: 'stale' }
      this.lastViewed = item
      if ('action' in input && (input.action === 'drag_to' || input.action === 'drop_files')) {
        this.transferTask = this.send(item, input, beforeDispatch)
        try {
          return await this.transferTask
        } finally {
          this.transferTask = undefined
        }
      }
      if ('action' in input) this.invalidate()
      item.visual = undefined
      const elevate = 'action' in input && input.action === 'elevate'
      if (elevate) {
        if (!item.elevated || item.dynamic || item.admin || this.desktop || !this.grant.write || !beforeDispatch())
          return { status: 'stale' }
        item.admin = requestAdmin?.(item.hwnd + '|' + item.fingerprint)
        if (!item.admin) return { status: 'stale' }
      }
      if (item.admin && !item.admin.valid()) throw Error()
      const result = await worker.execute(input, () => beforeDispatch() && (!item.admin || item.admin.valid()))
      if (elevate && (result.status !== 'delivered' || !item.admin?.connected())) {
        item.admin?.close()
        return { status: 'refused', denied: true }
      }
      if (result.view) {
        this.active = item
        const data = JSON.parse(result.view.text)
        if (result.view.image && data.window?.actions.includes('drag_to')) item.visual = data.observationId
        if (!('action' in input) && input.selectedFiles && item.explorer && this.grant.vision && this.grant.write) {
          data.files = await this.files.set(await worker.selection(), true).catch(() => [])
        }
        result.view.text = JSON.stringify({ target: item.alias, ...data })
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
  invalidate() {
    this.active = undefined
    this.launch = undefined
    for (const item of this.members.values()) item.visual = undefined
  }
  close() {
    if (this.closed) return
    this.closed = true
    for (const m of this.members.values()) this.remove(m)
    this.launch = undefined
    this.files.clear()
    // Keep desktop ownership until cancelled workers and OLE/drag cleanup have settled.
    void Promise.allSettled([...this.draining, this.transferTask]).then(() => this.lock?.close())
  }
}
