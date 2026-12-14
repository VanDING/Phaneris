import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  powerMonitor,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron'
import type { SessionManager } from '@phaneris/server-core/sessions'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { i18n } from '@phaneris/shared/i18n'
import { RPC_CHANNELS, validateRpcArguments } from '@phaneris/shared/protocol'
import type { ComputerGrant, ComputerTurn } from '@phaneris/shared/agent/computer-use'
import type { WindowBridge, WindowControl, WindowState } from '../../shared/computer-use'
import { eligibleWindows, WindowProcess, type BoundWindow } from './process'

const emergency = 'CommandOrControl+Alt+Escape'
const display = (text: string) => text.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, 160)
type Context = NonNullable<ReturnType<SessionManager['computerSession']>>
interface Owner {
  session: string
  sender: WebContents
  window: BrowserWindow
  context: Context
}
interface Lease extends Owner {
  target: BoundWindow
  worker: WindowProcess
  phase: Exclude<WindowState['phase'], 'available'>
  grant?: ComputerGrant
  shortcut: boolean
  taken: boolean
  submitted: boolean
  fresh: boolean
  deadline: number
  idle: number
  timer: NodeJS.Timeout
  onDestroy: () => void
  onNavigate: (event: Electron.Event, url: string, inPlace: boolean, mainFrame: boolean) => void
  wake?: () => void
}

function publish(owner: Owner, state?: Lease) {
  if (owner.sender.isDestroyed()) return
  owner.sender.send('__windowControl:changed', snapshot(owner.session, state))
}

function snapshot(sessionId: string, lease?: Lease): WindowState {
  return lease
    ? { sessionId, phase: lease.phase, app: display(lease.target.app), shortcut: lease.shortcut, ...lease.grant }
    : { sessionId, phase: 'available' }
}

export function registerComputerUse(
  manager: SessionManager,
  trusted: (event: IpcMainInvokeEvent) => boolean,
  workspace: (id: number) => string | null | undefined,
  client: (id: number) => string | undefined,
  consumeFollowUps: (
    id: string,
    items: NonNullable<NonNullable<Parameters<WindowBridge['submit']>[4]>['readerFollowUps']>,
  ) => void,
) {
  if (process.platform !== 'win32' || process.arch !== 'x64') return
  const enabled = new Set<string>()
  // Desktop mutex serializes this marker across windows. No app identity,
  // window text or action args are written here. T1/T2 remain authoritative.
  const pending = join(app.getPath('userData'), 'window-write.pending')
  function resolveWrite(id: string) {
    try {
      if (readFileSync(pending, 'utf8') === id) unlinkSync(pending)
    } catch {
      /* An unresolved marker requires explicit review on next write grant. */
    }
  }
  let current: Lease | undefined
  let picking = false

  function identify(event: IpcMainInvokeEvent, session: string): Owner | undefined {
    const sender = event.sender
    if (!trusted(event) || !event.senderFrame || event.senderFrame !== sender.mainFrame || typeof session !== 'string')
      return
    const window = BrowserWindow.fromWebContents(sender)
    const context = manager.computerSession(session)
    if (!window || !context || context.workspaceId !== workspace(sender.id)) return
    return { session, sender, window, context }
  }

  const owns = (event: IpcMainInvokeEvent, session: string, lease?: Lease): lease is Lease =>
    !!lease &&
    trusted(event) &&
    event.senderFrame === event.sender.mainFrame &&
    event.sender === lease.sender &&
    session === lease.session

  function valid(lease: Lease) {
    if (
      current !== lease ||
      lease.window.isDestroyed() ||
      lease.sender.isDestroyed() ||
      Date.now() >= Math.min(lease.deadline, lease.idle) ||
      workspace(lease.sender.id) !== lease.context.workspaceId
    )
      return false
    const live = manager.computerSession(lease.session)
    return live?.binding === lease.context.binding && live.workspaceId === lease.context.workspaceId
  }

  function release(lease: Lease, cancel = false) {
    if (current !== lease) return
    current = undefined
    clearInterval(lease.timer)
    if (lease.shortcut) globalShortcut.unregister(emergency)
    lease.sender.off('destroyed', lease.onDestroy)
    lease.sender.off('did-start-navigation', lease.onNavigate)
    lease.worker.close()
    lease.wake?.()
    publish(lease)
    if (cancel && lease.submitted) void manager.cancelProcessing(lease.session).catch(() => {})
  }
  const stop = () => {
    if (current) release(current, true)
  }
  powerMonitor.on('lock-screen', stop)
  powerMonitor.on('suspend', stop)
  app.on('before-quit', stop)

  async function pick(owner: Owner) {
    const { window, context } = owner
    const key = context.workspaceId
    if (picking || current || context.busy) throw new Error(i18n.t('computer.busy'))
    picking = true
    let worker: WindowProcess | undefined
    try {
      if (!enabled.has(key)) {
        const result = await dialog.showMessageBox(window, {
          message: i18n.t('computer.enable'),
          detail: i18n.t('computer.scope'),
          buttons: [i18n.t('computer.cancel'), i18n.t('computer.choose')],
          defaultId: 0,
          cancelId: 0,
        })
        if (result.response !== 1) return
        enabled.add(key)
      }
      const excluded = new Set(BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId()))
      const sources = await desktopCapturer.getSources({
        types: ['window'],
        thumbnailSize: { width: 0, height: 0 },
        fetchWindowIcons: false,
      })
      const candidates = sources.filter((s) => !excluded.has(s.id) && /^window:[1-9]\d*:0$/.test(s.id) && s.name.trim())
      const allowed = await eligibleWindows(candidates.map((s) => s.id.split(':')[1]!))
      const choices = candidates.filter((s) => allowed.has(s.id.split(':')[1]!))
      if (window.isDestroyed() || !window.isFocused()) return
      const choice = await new Promise<(typeof choices)[number] | undefined>((resolve) => {
        const menu = Menu.buildFromTemplate([
          { label: i18n.t('computer.choose'), enabled: false },
          { type: 'separator' },
          ...choices.map((s) => ({ label: display(s.name).replaceAll('&', '&&'), click: () => resolve(s) })),
          { type: 'separator' },
          {
            label: i18n.t('computer.disable'),
            click: () => {
              enabled.delete(key)
              resolve(undefined)
            },
          },
        ])
        menu.popup({ window, callback: () => setImmediate(() => resolve(undefined)) })
      })
      if (!choice || window.isDestroyed() || !window.isFocused() || current) return
      worker = await WindowProcess.open(() => {
        if (current?.worker === worker && current) release(current, true)
      })
      const target = await worker.bind(choice.id.split(':')[1]!)
      if (
        target.title !== choice.name ||
        allowed.get(target.target.hwnd) !== target.target.pid + '|' + target.birth ||
        app.getAppMetrics().some((m) => m.pid === target.target.pid) ||
        current ||
        workspace(owner.sender.id) !== key ||
        !window.isFocused()
      )
        throw new Error()
      const lease: Lease = {
        ...owner,
        target,
        worker,
        phase: 'selected',
        shortcut: false,
        taken: false,
        submitted: false,
        fresh: false,
        deadline: Date.now() + 600_000,
        idle: Date.now() + 120_000,
        timer: setInterval(() => {
          if (!valid(lease)) release(lease, true)
        }, 1000),
        onDestroy: () => release(lease, true),
        onNavigate: (_event, _url, inPlace, mainFrame) => {
          if (mainFrame && !inPlace) release(lease, true)
        },
      }
      current = lease
      owner.sender.once('destroyed', lease.onDestroy)
      owner.sender.on('did-start-navigation', lease.onNavigate)
      lease.shortcut = globalShortcut.register(emergency, stop)
      publish(owner, lease)
    } catch {
      if (current && current.worker === worker) release(current)
      else worker?.close()
      throw new Error(i18n.t('computer.unavailable'))
    } finally {
      picking = false
    }
  }

  function forTurn(lease: Lease, grant: ComputerGrant): ComputerTurn {
    let uncommitted: string | undefined
    const available = () => valid(lease)
    const ready = async () => {
      if (lease.phase === 'paused')
        await new Promise<void>((resolve) => {
          lease.wake = resolve
        })
      return available() && lease.phase === 'active'
    }
    return {
      grant,
      available,
      close: () => release(lease),
      settled(id) {
        if (id === uncommitted) resolveWrite(id)
        uncommitted = undefined
      },
      async approve(input, ask) {
        if (!(await ready())) return false
        if (!('action' in input)) return true
        if (!grant.write || !lease.fresh) return false
        const preview = await lease.worker.preview(input)
        if (!preview || !available() || !lease.fresh) return false
        if (ask || !preview.calculator || preview.replaces) {
          const operation =
            input.action === 'fill'
              ? i18n.t('computer.fill')
              : input.action === 'click'
                ? i18n.t('computer.click')
                : i18n.t('computer.scroll')
          const result = await dialog.showMessageBox(lease.window, {
            message: operation + ' · ' + display(preview.label),
            detail: [
              display(lease.target.app),
              preview.replaces && input.action === 'fill' ? i18n.t('computer.replace') : '',
              input.value ? display(input.value) + (input.value.length > 160 ? '…' : '') : '',
            ]
              .filter(Boolean)
              .join('\n'),
            buttons: [i18n.t('computer.cancel'), i18n.t('computer.allowOnce')],
            defaultId: 0,
            cancelId: 0,
          })
          if (result.response !== 1) {
            release(lease)
            return false
          }
        }
        return available() && lease.fresh
      },
      async run(input, id, signal) {
        const write = 'action' in input
        if (!(await ready()) || signal.aborted || (write && !lease.fresh)) {
          return { content: 'Window request expired before dispatch. Observe again.', isError: true }
        }
        lease.fresh = false
        lease.idle = Date.now() + 120_000
        if (write) {
          try {
            writeFileSync(pending, id.operationId, { flag: 'wx', mode: 0o600, flush: true })
            uncommitted = id.operationId
          } catch {
            return {
              content: 'Window write not dispatched. Check the previous operation.',
              isError: true,
              continuation: 'await_user',
            }
          }
        }
        const interrupt = () => release(lease)
        signal.addEventListener('abort', interrupt, { once: true })
        try {
          const result = await lease.worker.execute(input)
          if (result.status === 'unknown') throw new Error()
          if (result.status === 'stale')
            return { content: 'Window changed. Nothing dispatched. Observe again.', isError: true }
          const receipt =
            result.status === 'verified'
              ? 'Window field verified by readback.'
              : result.status === 'observed'
                ? 'Window observed. Private view expires after this turn.'
                : result.status === 'refused'
                  ? 'Background operation refused.'
                  : 'Delivered. Business outcome unverified.'
          if (!result.view || (write && input.action === 'fill' && result.status !== 'verified') || !available()) {
            return {
              content: receipt + ' Hand control back to the user.',
              continuation: 'await_user',
              isError: result.status === 'refused',
            }
          }
          if (lease.phase !== 'active')
            return { content: receipt + ' Paused. Observe again when resumed.', isError: false }
          lease.fresh = true
          return { content: receipt, isError: false, computerView: result.view }
        } catch {
          release(lease)
          return {
            content: 'Window interrupted. Check manually before continuing.',
            isError: true,
            continuation: 'await_user',
            ...(write ? { computerUnknown: true as const } : {}),
          }
        } finally {
          signal.removeEventListener('abort', interrupt)
        }
      },
    }
  }

  ipcMain.handle('__windowControl:state', (event, id: string) => {
    if (!identify(event, id)) return
    return snapshot(id, owns(event, id, current) ? current : undefined)
  })
  ipcMain.handle('__windowControl:control', async (event, id: string, action: WindowControl) => {
    if (action === 'pick') {
      const owner = identify(event, id)
      if (!owner?.window.isFocused()) throw new Error(i18n.t('computer.unavailable'))
      return pick(owner)
    }
    const lease = current
    if (!owns(event, id, lease)) return
    if (action === 'stop' || action === 'release') return release(lease, true)
    if (action === 'pause' && lease.phase === 'active') {
      lease.phase = 'paused'
      lease.fresh = false
    } else if (action === 'resume' && lease.phase === 'paused' && valid(lease) && lease.window.isFocused()) {
      lease.phase = 'active'
      lease.wake?.()
      lease.wake = undefined
    }
    publish(lease, lease)
  })

  ipcMain.handle('__windowControl:submit', async (event, ...args: Parameters<WindowBridge['submit']>) => {
    validateRpcArguments(RPC_CHANNELS.sessions.SEND_MESSAGE, args)
    const [id, text, attachments, storedAttachments, options] = args
    const lease = current
    const owner = identify(event, id)
    if (
      !owner ||
      !owns(event, id, lease) ||
      !valid(lease) ||
      !lease.window.isFocused() ||
      lease.phase !== 'selected' ||
      owner.context.busy ||
      options?.hidden
    )
      throw new Error(i18n.t('computer.busy'))
    lease.phase = 'starting'
    publish(lease, lease)
    try {
      const { context, target } = lease
      const write = context.mode !== 'safe' && target.writable
      const choice = await dialog.showMessageBox(lease.window, {
        message: display(target.app) + ' · ' + display(target.title),
        detail: [
          display(context.connection) + ' / ' + display(context.model),
          i18n.t('computer.disclosure'),
          lease.shortcut ? i18n.t('computer.shortcut') : i18n.t('computer.noShortcut'),
          display(text) + (text.length > 160 ? '…' : ''),
        ].join('\n\n'),
        buttons: [i18n.t('computer.cancel'), i18n.t('computer.read'), ...(write ? [i18n.t('computer.operate')] : [])],
        defaultId: 0,
        cancelId: 0,
        ...(context.vision ? { checkboxLabel: i18n.t('computer.screenshot'), checkboxChecked: false } : {}),
      })
      if (!choice.response) {
        release(lease)
        return null
      }
      if (!valid(lease)) throw new Error()
      const grant = { write: write && choice.response === 2, vision: context.vision && choice.checkboxChecked === true }
      if (grant.write && existsSync(pending)) {
        const previous = readFileSync(pending, 'utf8')
        const review = await dialog.showMessageBox(lease.window, {
          message: i18n.t('computer.review'),
          buttons: [i18n.t('computer.cancel'), i18n.t('computer.reviewed')],
          defaultId: 0,
          cancelId: 0,
        })
        if (review.response !== 1 || !valid(lease)) {
          release(lease)
          return null
        }
        resolveWrite(previous)
      }
      await lease.worker.start(grant)
      if (!valid(lease)) throw new Error()
      lease.grant = grant
      lease.phase = 'active'
      lease.idle = Date.now() + 120_000
      publish(lease, lease)
      const { readerFollowUps, ...rest } = options ?? {}
      const turn = manager.submitComputerInput(
        id,
        { text, attachments, storedAttachments, options: rest },
        () => {
          if (lease.taken || !valid(lease)) return
          lease.taken = true
          return forTurn(lease, grant)
        },
        client(event.sender.id),
      )
      lease.submitted = true
      const finish = () => release(lease)
      void turn.finished.then(finish, finish)
      const receipt = await turn.accepted
      if (receipt.accepted && readerFollowUps?.length) consumeFollowUps(id, readerFollowUps)
      return receipt
    } catch {
      release(lease, true)
      throw new Error(i18n.t('computer.unavailable'))
    }
  })
}
