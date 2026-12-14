import { describe, it, expect } from 'bun:test'
import type { ElectronAPI } from '../../shared/types'
import { CHANNEL_MAP } from '../channel-map'

type AnyFn = (...args: any[]) => any

type FunctionKeys<T> = {
  [K in keyof T]-?: Extract<T[K], AnyFn> extends never ? never : K
}[keyof T] & string

type BrowserPaneKeys = `browserPane.${FunctionKeys<ElectronAPI['browserPane']>}`

// Methods excluded from CHANNEL_MAP because they are implemented directly in the preload
// or in trusted, device-only main-frame IPC. They must never be routed to a remote server.
type ApiToChannelMapKeys = Exclude<
  FunctionKeys<ElectronAPI>,
  | 'performOAuth'
  | 'getTransportConnectionState'
  | 'getRuntimeEnvironment'
  | 'openFileCopy' // trusted IPC writes a named, device-local temporary copy
  | 'registerPageDocument' // local document protocol, including remote workspaces
  | 'getAllowRemoteEvaluate'
  | 'setAllowRemoteEvaluate'
  | 'clearDismissedUpdateVersion'
  | 'getProfileActivity'
  | 'getPersonalUsage' // trusted Electron main-frame IPC for local workspace aggregates
  | 'releasePageDocument'
  | 'onTransportConnectionStateChanged'
  | 'reconnectTransport'
  | 'isChannelAvailable'
  | 'cancelSessionHistoryPage' // cancel the preload's pull loop and release its read lease
  | 'getSystemWarnings' // reads env var set at startup — no IPC needed
  | 'relaunchApp' // direct IPC to main process — not through WS RPC
  | 'completeStartup' // native startup handoff — direct IPC, never routed to a server
  | 'removeWorkspace' // direct IPC to main process — modifies local config
  | 'invokeOnServer' // direct IPC to main process — cross-server RPC
  | 'sendResourcesToRemote' // direct IPC to main process — main resolves remote url/token from workspace config (H-15)
  | 'transferSessionToWorkspace' // direct IPC to main process — orchestrated remote transfer
  | 'onTransferProgress' // direct IPC listener — chunk upload progress
  | 'changeLanguage' // direct IPC to main process — syncs i18n language
  | 'getFilePath' // renderer-local — webUtils.getPathForFile, no IPC round-trip
  | 'onConfirmDialogRequest' // direct IPC from main — relayed server confirm, no RPC channel
  | 'respondConfirmDialog' // direct IPC to main — answers the relayed confirm
> | BrowserPaneKeys
type ChannelMapKeys = keyof typeof CHANNEL_MAP & string

type AssertNever<T extends never> = true

// Compile-time guardrails: if these fail, CHANNEL_MAP and ElectronAPI drifted.
const _missingFromMap: AssertNever<Exclude<ApiToChannelMapKeys, ChannelMapKeys>> = true
const _extraInMap: AssertNever<Exclude<ChannelMapKeys, ApiToChannelMapKeys>> = true

void _missingFromMap
void _extraInMap

describe('CHANNEL_MAP runtime contract', () => {
  it('keeps local settings and personal statistics off the server transport', () => {
    for (const method of ['getAllowRemoteEvaluate', 'setAllowRemoteEvaluate', 'clearDismissedUpdateVersion', 'getProfileActivity', 'getPersonalUsage']) {
      expect(method in CHANNEL_MAP).toBe(false)
    }
  })

  it('has valid entry kinds and channels', () => {
    for (const [method, entry] of Object.entries(CHANNEL_MAP)) {
      expect(typeof method).toBe('string')
      expect(entry.type === 'invoke' || entry.type === 'listener').toBe(true)
      expect(typeof entry.channel).toBe('string')
      expect(entry.channel.length).toBeGreaterThan(0)

      if (entry.type === 'listener') {
        expect((entry as any).transform).toBeUndefined()
      }
    }
  })

  it('contains at least one listener and one invoke entry', () => {
    const values = Object.values(CHANNEL_MAP)
    expect(values.some((entry) => entry.type === 'listener')).toBe(true)
    expect(values.some((entry) => entry.type === 'invoke')).toBe(true)
  })
})
