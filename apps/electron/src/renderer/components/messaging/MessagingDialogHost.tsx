/**
 * MessagingDialogHost
 *
 * Global host that owns the messaging pairing/connect dialogs so they survive
 * the close of the triggering context menu or dropdown.
 *
 * Auto-dismiss: when the pairing dialog is showing a code and the user
 * completes `/pair <code>` in their bot, the gateway emits
 * `messaging:bindingChanged`. We watch that signal, fetch the latest
 * bindings, and close the dialog (with a success toast) if the dialog's
 * sessionId now has an active binding for the matching platform.
 */

import * as React from 'react'
import { useAtomValue, useSetAtom, useStore } from 'jotai'
import { useTranslation } from 'react-i18next'
import { toast } from '@phaneris/ui/ui/toast'
import { messagingDialogAtom, messagingPlatformNames, requestMessagingPairingAtom } from '@/atoms/messaging'
import { PairingCodeDialog } from './PairingCodeDialog'
import { WhatsAppConnectDialog } from './WhatsAppConnectDialog'
import { WeChatConnectDialog } from './WeChatConnectDialog'

export function MessagingDialogHost() {
  const state = useAtomValue(messagingDialogAtom)
  const store = useStore()
  const requestPairing = useSetAtom(requestMessagingPairingAtom)
  const { t } = useTranslation()

  const close = () => {
    if (store.get(messagingDialogAtom) === state) store.set(messagingDialogAtom, { kind: 'closed' })
  }

  const isWaitingForPair = state.kind === 'pairing' && state.code !== null
  React.useEffect(() => {
    if (!isWaitingForPair) return
    const off = window.electronAPI.onMessagingBindingChanged(async () => {
      const current = store.get(messagingDialogAtom)
      if (current.kind !== 'pairing' || current.code === null) return
      try {
        const bindings = await window.electronAPI.getMessagingBindings()
        const bound = bindings.some(
          (b) =>
            b.enabled &&
            b.sessionId === current.sessionId &&
            b.platform === current.platform,
        )
        if (bound && store.get(messagingDialogAtom) === current) {
          toast.success(t('toast.messagingPaired'))
          store.set(messagingDialogAtom, { kind: 'closed' })
        }
      } catch {
        // If we can't verify, leave the dialog open — user can still close it.
      }
    })
    return off
  }, [isWaitingForPair, store, t])

  const handleConnected = () => {
    if (store.get(messagingDialogAtom) !== state) return
    if ((state.kind === 'wa_connect' || state.kind === 'wechat_connect') && state.continueToPairingSessionId) {
      void requestPairing(state.continueToPairingSessionId, state.kind === 'wa_connect' ? 'whatsapp' : 'wechat')
    } else {
      close()
    }
  }
  const onClosePairing = (open: boolean) => { if (!open && state.kind === 'pairing') close() }
  const error = state.kind === 'pairing' ? state.error : undefined
  const errorText = error?.kind === 'unknown' ? error.message
    : error?.kind === 'rate_limited' ? t('toast.messagingRateLimited')
    : error?.kind === 'not_connected' && state.kind === 'pairing'
      ? t('toast.messagingNotConfigured', { platform: messagingPlatformNames[state.platform] })
      : undefined

  return (
    <>
      <PairingCodeDialog
        open={state.kind === 'pairing'}
        onOpenChange={onClosePairing}
        platform={state.kind === 'pairing' ? state.platform : 'telegram'}
        code={state.kind === 'pairing' ? state.code : null}
        expiresAt={state.kind === 'pairing' ? state.expiresAt : null}
        botUsername={state.kind === 'pairing' ? state.botUsername : undefined}
        error={errorText}
      />
      <WhatsAppConnectDialog
        open={state.kind === 'wa_connect'}
        onOpenChange={(open) => { if (!open && state.kind === 'wa_connect') close() }}
        onConnected={handleConnected}
      />
      <WeChatConnectDialog
        open={state.kind === 'wechat_connect'}
        onOpenChange={(o) => {
          if (!o && state.kind === 'wechat_connect' && store.get(messagingDialogAtom) === state) {
            window.electronAPI.cancelWeChatConnect().catch(() => {})
            close()
          }
        }}
        onConnected={handleConnected}
      />
    </>
  )
}
