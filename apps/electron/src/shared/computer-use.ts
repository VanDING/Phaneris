import type { ElectronAPI } from './types'

/** Private to the local Electron main frame. Never add these to the transport channel map. */
export type WindowControl = 'pick' | 'files' | 'clearFiles' | 'review' | 'pause' | 'resume' | 'release' | 'stop'
export type WindowState = {
  sessionId: string
  phase: 'available' | 'selected' | 'starting' | 'active' | 'paused'
  app?: string
  recipient?: string
  mode?: string
  titles?: string
  desktop?: boolean
  pending?: boolean
  foreground?: boolean
  shortcut?: boolean
  write?: boolean
  vision?: boolean
  files?: number
}

export interface WindowBridge {
  state(sessionId: string): Promise<WindowState | undefined>
  control(sessionId: string, action: WindowControl): Promise<void>
  subscribe(listener: (state: WindowState) => void): () => void
  selected(sessionId: string): boolean
  respond(sessionId: string, requestId: string, allowed: boolean, remember: boolean): Promise<boolean>
  submit: (
    ...args: Parameters<ElectronAPI['sendMessage']>
  ) => Promise<Awaited<ReturnType<ElectronAPI['sendMessage']>> | null>
}

declare global {
  interface Window {
    computerUse?: WindowBridge
  }
}
