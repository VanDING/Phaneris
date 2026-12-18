import type { ElectronAPI } from './types'
import type { ComputerAction } from '@phaneris/shared/agent/computer-use'

export type WindowGesture = {
  path: [number, number][]
  size: [number, number]
}
export type WindowActivity = {
  id: number
  time: number
  target?: string
  action: ComputerAction['action'] | 'observe' | 'list'
  status: 'running' | 'observed' | 'verified' | 'delivered' | 'refused' | 'stale' | 'focus' | 'unknown'
}

/** Private to the local Electron main frame. Never add these to the transport channel map. */
export type WindowControl = 'pick' | 'files' | 'clearFiles' | 'review' | 'pause' | 'resume' | 'release' | 'stop'
  | `restrict:${string}` | `unrestrict:${string}`
export type WindowState = {
  sessionId: string
  turn?: string
  phase: 'available' | 'selected' | 'starting' | 'active' | 'paused'
  app?: string
  recipient?: string
  mode?: string
  titles?: string
  desktop?: boolean
  pending?: boolean
  foreground?: boolean
  waiting?: boolean
  targets?: { alias: string; app: string; elevated: boolean; readOnly: boolean }[]
  canRestrict?: boolean
  preview?: { token: string; alias: string; app: string; readOnly: boolean }
  activity?: WindowActivity[]
  gesture?: WindowGesture
  shortcut?: boolean
  write?: boolean
  vision?: boolean
  files?: number
}

export interface WindowBridge {
  state(sessionId: string): Promise<WindowState | undefined>
  frame(sessionId: string, token: string): Promise<string | undefined>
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
