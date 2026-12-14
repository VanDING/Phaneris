import type { ElectronAPI } from './types'

/** Private to the local Electron main frame. Never add these to the transport channel map. */
export type WindowControl = 'pick' | 'pause' | 'resume' | 'release' | 'stop'
export type WindowState = {
  sessionId: string
  phase: 'available' | 'selected' | 'starting' | 'active' | 'paused'
  app?: string
  shortcut?: boolean
  write?: boolean
  vision?: boolean
}

export interface WindowBridge {
  state(sessionId: string): Promise<WindowState | undefined>
  control(sessionId: string, action: WindowControl): Promise<void>
  subscribe(listener: (state: WindowState) => void): () => void
  selected(sessionId: string): boolean
  submit: (
    ...args: Parameters<ElectronAPI['sendMessage']>
  ) => Promise<Awaited<ReturnType<ElectronAPI['sendMessage']>> | null>
}

declare global {
  interface Window {
    computerUse?: WindowBridge
  }
}
