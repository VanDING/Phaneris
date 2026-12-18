import {
  app,
  BrowserWindow,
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
import { randomUUID } from 'node:crypto'
import { i18n } from '@phaneris/shared/i18n'
import { RPC_CHANNELS, validateRpcArguments } from '@phaneris/shared/protocol'
import type { ComputerGrant, ComputerTurn } from '@phaneris/shared/agent/computer-use'
import type { WindowActivity, WindowBridge, WindowControl, WindowState } from '../../shared/computer-use'
import { WindowPreview } from './process'
import { candidates, WindowGroup, type Candidate } from './targets'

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
  turn: string
  worker: WindowGroup
  viewer: WindowPreview
  preview?: WindowState['preview']
  activity: WindowActivity[]
  gesture?: WindowState['gesture']
  pending?: string
  foreground?: boolean
  waiting?: boolean
  phase: Exclude<WindowState['phase'], 'available'>
  shortcut: boolean
  taken: boolean
  submitted: boolean
  generation: number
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
  if (lease) {
    const target = lease.phase === 'active' || lease.phase === 'selected' ? lease.worker.previewWindow : undefined
    if (target?.alias !== lease.preview?.alias) {
      lease.viewer.close()
      lease.preview = target && { alias: target.alias, token: randomUUID(), app: display(target.bound.app), readOnly: target.readOnly }
    }
    if (target && lease.preview) lease.preview.readOnly = target.readOnly
  }
  return lease
    ? {
        sessionId,
        turn: lease.turn,
        phase: lease.phase,
        app: lease.worker.desktop
          ? i18n.t('computer.desktop')
          : lease.worker.labels
              .map(
                ({ app: name, elevated }, i, all) =>
                  (all.length > 1 ? 'w' + (i + 1) + ' ' : '') +
                  (elevated ? '[' + i18n.t('computer.admin') + '] ' : '') +
                  display(name),
              )
              .join(' · '),
        desktop: lease.worker.desktop,
        titles: lease.worker.titles
          .map(({ title, application }) =>
            application ? display(title) + ' · ' + i18n.t('computer.application') : display(title),
          )
          .concat(lease.worker.attached.map(display))
          .join(' · '),
        mode: i18n.t(`mode.${lease.context.mode}`),
        recipient: display(lease.context.connection) + ' / ' + display(lease.context.model),
        shortcut: lease.shortcut,
        pending: !!lease.pending,
        foreground: lease.foreground,
        waiting: lease.waiting,
        canRestrict: lease.context.mode !== 'safe',
        preview: lease.preview,
        activity: lease.activity,
        gesture: lease.gesture,
        targets: lease.worker.labels.map(({ app, ...target }) => ({ ...target, app: display(app) })),
        write: lease.context.mode !== 'safe' && lease.worker.writable,
        vision: lease.context.vision && lease.worker.hasOrdinary,
        files: lease.worker.attached.length,
      }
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
    lease.viewer.close()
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
    const existing = current
    if (
      picking ||
      context.busy ||
      (existing &&
        (existing.session !== owner.session ||
          existing.sender !== owner.sender ||
          existing.phase !== 'selected' ||
          existing.worker.desktop))
    )
      throw new Error(i18n.t('computer.busy'))
    picking = true
    let worker: WindowGroup | undefined
    try {
      const choices = await candidates()
      if (window.isDestroyed() || !window.isFocused()) return
      type Choice = { source: Candidate; application: boolean } | 'desktop'
      const choice = await new Promise<Choice | undefined>((resolve) => {
        const entries = (application: boolean) =>
          choices
            .filter((s) => !s.elevated || (!application && context.mode !== 'safe'))
            .map((source) => ({
              label:
                (source.elevated ? '[' + i18n.t('computer.admin') + '] ' : '') +
                display(source.title).replaceAll('&', '&&'),
              click: () => resolve({ source, application }),
            }))
        const menu = Menu.buildFromTemplate([
          { label: i18n.t('computer.choose'), enabled: false },
          { type: 'separator' },
          ...entries(false),
          { type: 'separator' },
          { label: i18n.t('computer.application'), submenu: entries(true), enabled: !!choices.length },
          { label: i18n.t('computer.desktop'), enabled: !existing, click: () => resolve('desktop') },
        ])
        menu.popup({ window, callback: () => setImmediate(() => resolve(undefined)) })
      })
      if (!choice || window.isDestroyed() || !window.isFocused() || current !== existing) return
      if (existing) {
        if (choice === 'desktop' || existing.phase !== 'selected' || !valid(existing)) return
        await existing.worker.select(choice.source, choice.application)
        if (!valid(existing)) throw Error()
        existing.idle = Date.now() + 120_000
        publish(existing, existing)
        return
      }
      worker = new WindowGroup(() => {
        if (current && current.worker === worker) release(current, true)
      }, waiting => {
        if (current && current.worker === worker && current.phase === 'active') {
          current.waiting = waiting
          publish(current, current)
        }
      })
      await worker.open(choice === 'desktop')
      if (choice !== 'desktop') await worker.select(choice.source, choice.application)
      if (current || workspace(owner.sender.id) !== context.workspaceId || !window.isFocused()) throw Error()
      const lease: Lease = {
        ...owner,
        turn: randomUUID(),
        worker,
        viewer: new WindowPreview(),
        activity: [],
        pending: existsSync(pending) ? readFileSync(pending, 'utf8') : undefined,
        phase: 'selected',
        shortcut: false,
        taken: false,
        submitted: false,
        generation: 0,
        fresh: false,
        deadline: Date.now() + 600_000,
        idle: Date.now() + 120_000,
        timer: setInterval(() => {
          if (lease.phase === 'selected') {
            const live = manager.computerSession(lease.session)
            if (live && live.workspaceId === lease.context.workspaceId && live.binding !== lease.context.binding) {
              lease.context = live
              publish(lease, lease)
            }
          }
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
      if (worker && current && current.worker === worker) release(current)
      else worker?.close()
      throw new Error(i18n.t('computer.unavailable'))
    } finally {
      picking = false
    }
  }

  function forTurn(lease: Lease, grant: ComputerGrant): ComputerTurn {
    let uncommitted: string | undefined
    let foreground = false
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
      async describe(input) {
        if (!(await ready())) return
        if (!('action' in input)) return { target: lease.worker.currentTarget(input) ?? 'list', role: 'Window', effect: 'navigate' }
        if (!lease.fresh || existsSync(pending)) return
        const preview = await lease.worker.preview(input)
        if (!preview || !available() || !lease.fresh) return
        foreground = !!preview.foreground
        return { ...preview, summary: i18n.t(`computer.effect.${preview.effect}`) }
      },
      async run(input, id, signal) {
        const write = 'action' in input
        if (!(await ready()) || signal.aborted || (write && !lease.fresh)) {
          return { content: 'Window request expired before dispatch. Observe again.', isError: true }
        }
        const generation = lease.generation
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
        const step: WindowActivity = {
          id: (lease.activity.at(-1)?.id ?? 0) + 1, time: Date.now(),
          target: lease.worker.currentTarget(input),
          action: write ? input.action : input.list ? 'list' : 'observe',
          status: 'running',
        }
        lease.activity = [...lease.activity.slice(-39), step]
        lease.gesture = undefined
        try {
          lease.foreground = write && foreground
          publish(lease, lease)
          const result = await lease.worker.execute(
            input,
            () => {
              if (signal.aborted || lease.phase !== 'active' || lease.generation !== generation || !available())
                return false
              lease.idle = Date.now() + 120_000
              return true
            },
            (identity) =>
              manager.computerAdminLease(
                lease.session,
                lease.context.binding,
                id.runOperationId,
                id.operationId,
                identity,
                lease.deadline,
              ),
          )
          step.status = result.status
          if (lease.phase === 'active' && lease.generation === generation) lease.gesture = result.gesture
          if (result.denied) release(lease)
          if (result.status === 'focus')
            return {
              content: 'Focus this field using activate, then observe its selection before typing.',
              isError: true,
            }
          if (result.status === 'unknown') throw new Error()
          if (result.status === 'stale')
            return { content: 'Window changed. Nothing dispatched. Observe again.', isError: true }
          const receipt =
            result.transfer && result.status === 'delivered'
              ? 'Delivered ' +
                result.transfer +
                ' gesture. Verify the result in the target. Delivery does not confirm import, upload, copy or move.'
              : result.denied
                ? 'Administrator access was not granted. Do not retry.'
                : result.status === 'verified'
                  ? 'Window field verified by readback.'
                  : result.status === 'observed'
                    ? 'Window observed. Private view expires after this turn.'
                    : result.status === 'refused'
                      ? result.reason === 'foreground'
                        ? 'Windows did not activate the target.'
                        : result.reason && result.reason !== 'field'
                          ? 'User input or focus change interrupted the action.'
                          : 'Input was not dispatched. Check focus, field capability and target scope.'
                      : 'Delivered. Business outcome unverified.'
          if (
            !result.view &&
            result.status === 'delivered' &&
            write &&
            !['fill', 'clear', 'type', 'append'].includes(input.action) &&
            available()
          ) {
            return { content: receipt + ' Observe the target or list its windows to check the result.', isError: false }
          }
          if (
            !result.view ||
            (write && ['fill', 'clear', 'type', 'append'].includes(input.action) && result.status !== 'verified') ||
            !available()
          ) {
            return {
              content: receipt + ' Hand control back to the user.',
              continuation: 'await_user',
              isError: result.status === 'refused',
            }
          }
          if (lease.phase !== 'active' || generation !== lease.generation) {
            lease.worker.invalidate()
            return { content: receipt + ' Paused. Observe again when resumed.', isError: false }
          }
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
          if (current === lease) {
            lease.foreground = false
            publish(lease, lease)
          }
          foreground = false
          signal.removeEventListener('abort', interrupt)
        }
      },
    }
  }

  ipcMain.handle(
    '__windowControl:respond',
    (event, id: string, request: string, allowed: boolean, remember: boolean) => {
      const lease = current
      if (
        !owns(event, id, lease) ||
        !valid(lease) ||
        !lease.window.isFocused() ||
        lease.phase !== 'active' ||
        typeof request !== 'string' ||
        !request.startsWith('pi-window-') ||
        typeof allowed !== 'boolean' ||
        typeof remember !== 'boolean'
      )
        return false
      return manager.respondToPermission(id, request, allowed, remember, undefined, true)
    },
  )
  ipcMain.handle('__windowControl:state', (event, id: string) => {
    if (!identify(event, id)) return
    return snapshot(id, owns(event, id, current) ? current : undefined)
  })
  ipcMain.handle('__windowControl:frame', async (event, id: string, token: string) => {
    const lease = current
    if (!owns(event, id, lease) || !valid(lease) || !lease.preview || token !== lease.preview.token) return
    const target = lease.worker.previewWindow
    if (!target || target.alias !== lease.preview.alias || !lease.window.isVisible() || lease.window.isMinimized()) return
    const frame = await lease.viewer.frame(target.bound).catch(() => undefined)
    if (valid(lease) && owns(event, id, lease) && lease.preview?.token === token &&
        lease.worker.previewWindow?.bound === target.bound) return frame
  })
  ipcMain.handle('__windowControl:control', async (event, id: string, action: WindowControl) => {
    if (action === 'pick') {
      const owner = identify(event, id)
      if (!owner?.window.isFocused()) throw new Error(i18n.t('computer.unavailable'))
      return pick(owner)
    }
    const lease = current
    if (!owns(event, id, lease)) return
    if (typeof action === 'string' && /^(restrict|unrestrict):w[1-9]\d{0,3}$/.test(action)) {
      if (!picking && lease.phase === 'selected' && valid(lease) && lease.window.isFocused() && lease.context.mode !== 'safe') {
        lease.worker.restrict(action.split(':')[1]!, action.startsWith('restrict:'))
        publish(lease, lease)
      }
      return
    }
    if (
      action === 'files' &&
      !picking &&
      lease.phase === 'selected' &&
      lease.window.isFocused() &&
      valid(lease) &&
      lease.context.vision &&
      lease.worker.hasOrdinary &&
      lease.worker.writable &&
      lease.context.mode !== 'safe'
    ) {
      picking = true
      try {
        const choice = await dialog.showOpenDialog(lease.window, {
          title: i18n.t('computer.files'),
          properties: ['openFile', 'multiSelections', 'dontAddToRecent', 'noResolveAliases'],
        })
        if (!choice.canceled && valid(lease) && lease.phase === 'selected') {
          await lease.worker.attach(choice.filePaths)
          if (valid(lease)) publish(lease, lease)
        }
      } catch {
        throw new Error(i18n.t('computer.filesUnavailable'))
      } finally {
        picking = false
      }
      return
    }
    if (action === 'clearFiles' && !picking && valid(lease) && lease.phase === 'selected' && lease.window.isFocused()) {
      await lease.worker.attach([])
      if (valid(lease)) publish(lease, lease)
      return
    }
    if (action === 'review' && lease.phase === 'selected' && lease.pending && lease.window.isFocused()) {
      resolveWrite(lease.pending)
      if (!existsSync(pending)) lease.pending = undefined
      publish(lease, lease)
      return
    }
    if (action === 'stop' || action === 'release') return release(lease, true)
    if (action === 'pause' && lease.phase === 'active') {
      lease.gesture = undefined
      lease.waiting = false
      lease.generation++
      lease.worker.invalidate()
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
      picking ||
      options?.hidden
    )
      throw new Error(i18n.t('computer.busy'))
    lease.phase = 'starting'
    publish(lease, lease)
    try {
      const { context } = lease
      const grant: ComputerGrant = {
        write: context.mode !== 'safe' && lease.worker.writable,
        vision: context.vision && lease.worker.hasOrdinary,
        elevated: lease.worker.hasAdmin,
        desktop: lease.worker.desktop,
      }
      await lease.worker.start(grant)
      if (!valid(lease)) throw new Error()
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
