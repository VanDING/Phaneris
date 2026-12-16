import { app, type BrowserWindow, WebContentsView } from 'electron'
import { join } from 'node:path'
import { BACKGROUND_HEX } from '@phaneris/shared/config/theme'
import { windowLog } from './logger'

export type StartupStage = 'coverShown' | 'workspaceReady' | 'workspaceVisible'

// The normal trace and fade take 660 ms. A suspended compositor can drop
// animationend entirely. This limit applies only after the workspace is ready.
const REVEAL_LIMIT_MS = 4000

interface StartupTarget {
  window: BrowserWindow
  maximized: boolean
  ready: boolean
  detach: () => void
}

/** The sandbox only paints over the first workspace. It never owns a native window. */
export class StartupPresentation {
  private readonly view = new WebContentsView({
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  })
  private readonly targets = new Map<number, StartupTarget>()
  private shown = false
  private finished = false
  private readonly loaded: Promise<void>
  titleBarOverlay: { color: string; symbolColor: string; height: number }

  constructor(
    private readonly primary: BrowserWindow,
    maximized: boolean,
    mode: 'light' | 'dark',
    private readonly onSettled: () => void,
    private readonly mark?: (stage: StartupStage) => void,
  ) {
    // Cover the window with the selected paper color even before the first canvas frame.
    this.view.setBackgroundColor(BACKGROUND_HEX[mode])
    primary.contentView.addChildView(this.view)
    primary.contentView.on('bounds-changed', this.layout)
    this.layout()
    primary.once('closed', this.cancel)
    this.titleBarOverlay = { color: 'rgba(0, 0, 0, 0)', symbolColor: mode === 'dark' ? '#f5f5f7' : '#1a1625', height: 48 }
    if (process.platform === 'win32') primary.setTitleBarOverlay(this.titleBarOverlay)
    const contents = this.view.webContents
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', event => event.preventDefault())
    contents.once('render-process-gone', () => this.finish())
    // The sandbox needs only a resolved light/dark value, never workspace or theme files.
    const page = process.env.VITE_DEV_SERVER_URL
      ? contents.loadURL(new URL(`startup.html?theme=${mode}`, process.env.VITE_DEV_SERVER_URL).href)
      : contents.loadFile(join(__dirname, 'renderer/startup.html'), { query: { theme: mode } })
    this.loaded = page.then(() => {
      if (this.finished || primary.isDestroyed()) return
      if (maximized) primary.maximize()
      if (!primary.isVisible() && !primary.isMinimized()) primary.show()
      this.shown = true
      this.mark?.('coverShown')
      if (primary.isFocused()) contents.focus()
    }).catch(error => {
      if (this.finished) return
      windowLog.error('Startup presentation could not load', error)
      this.finish()
    })
  }

  private layout = (): void => {
    const { width, height } = this.primary.contentView.getBounds()
    this.view.setBounds({ x: 0, y: 0, width, height })
  }

  private cancel = (): void => {
    this.targets.clear()
    this.finish()
    app.quit()
  }

  covers(window: BrowserWindow): boolean {
    return !this.finished && window === this.primary
  }

  /** Called before a managed workspace's first paint. */
  attach(window: BrowserWindow, maximized: boolean): boolean {
    if (this.finished) return false
    const id = window.webContents.id
    const failed = () => this.fail(window)
    const closed = () => this.release(id)
    window.webContents.once('render-process-gone', failed)
    window.once('closed', closed)
    this.targets.set(id, {
      window, maximized, ready: false,
      detach: () => {
        window.webContents.off('render-process-gone', failed)
        window.off('closed', closed)
      },
    })
    return true
  }

  /** A deep link or second instance must not expose an unready workspace. */
  focusPending(window: BrowserWindow): boolean {
    if (!this.manages(window.webContents.id)) return false
    if (!this.primary.isDestroyed()) {
      if (this.primary.isMinimized()) this.primary.restore()
      this.primary.show()
      this.primary.focus()
    }
    return true
  }

  fail(window: BrowserWindow): void {
    if (window.isDestroyed() || !this.manages(window.webContents.id)) return
    if (window === this.primary) this.finish()
    else this.ready(window.webContents.id)
  }

  manages(senderId: number): boolean {
    return this.targets.has(senderId)
  }

  /** Only the primary renderer starts the reveal. Others wait for both gates. */
  ready(senderId: number): boolean {
    const target = this.targets.get(senderId)
    if (!target || target.window.isDestroyed()) return false
    if (target.ready) return true
    target.ready = true
    // A slower restored window joins directly when ready, without a second logo.
    if (this.finished) {
      this.release(senderId)
    } else if (target.window === this.primary) {
      this.mark?.('workspaceReady')
      void this.reveal().catch(error => {
        if (this.finished) return
        windowLog.error('Startup animation failed; revealing application', error)
        this.finish()
      })
    }
    return true
  }

  private async waitForRestore(): Promise<void> {
    if (!this.finished && this.primary.isMinimized()) {
      await new Promise<void>(resolve => this.primary.once('restore', () => resolve()))
    }
  }

  private async reveal(): Promise<void> {
    await this.loaded
    await this.waitForRestore()
    if (this.finished) return
    // The CSS surface is now fully painted. Its fade must expose the workspace underneath.
    this.view.setBackgroundColor('#00000000')
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        this.view.webContents.executeJavaScript('window.playStartupLogo()'),
        new Promise<void>(resolve => {
          timer = setTimeout(() => {
            windowLog.warn('Startup animation did not finish; showing the ready workspace')
            resolve()
          }, REVEAL_LIMIT_MS)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
    // Minimized during the animation: never raise a restored sibling over the desktop.
    await this.waitForRestore()
    if (this.finished || this.primary.isDestroyed()) return
    this.finish()
    this.mark?.('workspaceVisible')
  }

  private finish(): void {
    if (this.finished) return
    this.finished = true
    const { primary, view } = this
    if (!primary.isDestroyed()) {
      primary.off('closed', this.cancel)
      primary.contentView.off('bounds-changed', this.layout)
      primary.contentView.removeChildView(view)
      if (process.platform === 'win32') primary.setTitleBarOverlay(this.titleBarOverlay)
      if (primary.isFocused()) primary.webContents.focus()
      // A failed startup document may never have shown the frame.
      if (!this.shown && this.targets.has(primary.webContents.id) && !primary.isMinimized()) primary.showInactive()
    }
    if (!view.webContents.isDestroyed()) view.webContents.close()
    if (!this.targets.size) this.onSettled()
    for (const [id, target] of this.targets) {
      if (target.window === primary || target.ready) this.release(id)
    }
  }

  private release(id: number): void {
    const target = this.targets.get(id)
    if (!target) return
    this.targets.delete(id)
    const { window } = target
    if (!window.isDestroyed()) {
      target.detach()
      if (window !== this.primary) {
        if (target.maximized) window.maximize()
        window.showInactive()
      }
    }
    if (this.finished && !this.targets.size) this.onSettled()
  }
}
