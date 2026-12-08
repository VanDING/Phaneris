/**
 * Messaging Gateway Atoms
 *
 * Workspace-level state for messaging bindings.
 * Populated by subscribing to messaging:bindingChanged push events.
 */

import { atom } from 'jotai'

export interface MessagingBinding {
  id: string
  workspaceId: string
  sessionId: string
  platform: string
  channelId: string
  /** Telegram supergroup forum topic id; undefined for DMs / non-Telegram. */
  threadId?: number
  channelName?: string
  enabled: boolean
  createdAt: number
  /**
   * Per-binding access policy. Optional in the wire shape so legacy bindings
   * (created before access control existed) don't break atom updates. The
   * UI treats missing values as `'open'`.
   */
  accessMode?: 'inherit' | 'allow-list' | 'open'
  allowedSenderIds?: string[]
}

export const messagingBindingsAtom = atom<MessagingBinding[]>([])

export const messagingBindingsBySessionAtom = atom((get) => {
  const map = new Map<string, MessagingBinding[]>()
  for (const binding of get(messagingBindingsAtom)) {
    if (!binding.enabled) continue
    const list = map.get(binding.sessionId)
    if (list) {
      list.push(binding)
    } else {
      map.set(binding.sessionId, [binding])
    }
  }
  return map
})

export const setMessagingBindingsAtom = atom(
  null,
  (_get, set, bindings: MessagingBinding[]) => {
    set(messagingBindingsAtom, bindings.filter((binding) => binding.enabled))
  },
)

/**
 * Global messaging dialog state.
 *
 * Hoisted out of SessionMenu so dialogs survive context-menu / dropdown close.
 * Rendered by <MessagingDialogHost /> mounted at AppShell level.
 */
export const messagingPlatformNames = {
  telegram: 'Telegram',
  whatsapp: 'WhatsApp',
  lark: 'Lark / Feishu',
  wechat: 'WeChat',
  wecom: 'WeCom',
} as const

export type MessagingPlatform = keyof typeof messagingPlatformNames

type PairingProblem =
  | { kind: 'not_connected' }
  | { kind: 'rate_limited' }
  | { kind: 'unknown'; message: string }

export type MessagingDialogState =
  | { kind: 'closed' }
  | {
      kind: 'pairing'
      platform: MessagingPlatform
      sessionId: string
      code: string | null
      expiresAt: number | null
      botUsername?: string
      error?: PairingProblem
    }
  | {
      kind: 'wa_connect'
      continueToPairingSessionId?: string
    }
  | {
      kind: 'wechat_connect'
      continueToPairingSessionId?: string
    }
export const messagingDialogAtom = atom<MessagingDialogState>({ kind: 'closed' })

type GeneratePairingCode = (sessionId: string, platform: MessagingPlatform) => Promise<{
  code: string
  expiresAt: number
  botUsername?: string
}>

function classifyPairingProblem(error: unknown): PairingProblem {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
  const message = error instanceof Error ? error.message : String(error)
  // Older remote hosts may still send generic transport errors with these messages.
  if (code === 'MESSAGING_NOT_CONNECTED' || /not connected|no adapter|not configured/i.test(message)) {
    return { kind: 'not_connected' }
  }
  if (code === 'RATE_LIMIT' || /rate.?limit/i.test(message)) return { kind: 'rate_limited' }
  return { kind: 'unknown', message }
}

export const requestMessagingPairingAtom = atom(
  null,
  async (get, set, sessionId: string, platform: MessagingPlatform, generate: GeneratePairingCode =
    (id, name) => window.electronAPI.generateMessagingPairingCode(id, name)) => {
    const pending = { kind: 'pairing', platform, sessionId, code: null, expiresAt: null } as const
    set(messagingDialogAtom, pending)
    let result: MessagingDialogState
    try {
      const pairing = await generate(sessionId, platform)
      result = { ...pending, ...pairing }
    } catch (error) {
      result = { ...pending, error: classifyPairingProblem(error) }
    }
    if (get(messagingDialogAtom) === pending) set(messagingDialogAtom, result)
  },
)
