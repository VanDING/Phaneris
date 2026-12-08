/**
 * MessagingSessionMenuItem
 *
 * The "Connect Messaging → Telegram / WhatsApp" submenu block shared by
 * SessionMenu (real context/dropdown menus) and the playground preview.
 *
 * Behavior:
 *  - If the target platform isn't connected yet, route the user to the right
 *    setup entry point (WhatsApp opens the connect dialog; Telegram defaults
 *    to navigating to messaging settings + toasting — callers can override
 *    that via `onSetupRequired`).
 *  - If the platform is connected, dispatch `messagingDialogAtom` with a
 *    pairing-code dialog and kick off `generateMessagingPairingCode`.
 *
 * Renders the `<Sub>` block only — the caller decides placement and
 * separators. Reads menu primitives from `useMenuComponents()` so it works
 * identically inside a DropdownMenu or ContextMenu.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { useSetAtom, useStore } from 'jotai'
import { MessageSquare } from '@phaneris/ui/icons'
import { toast } from '@phaneris/ui/ui/toast'
import { navigate, routes } from '@/lib/navigate'
import { useMenuComponents } from '@/components/ui/menu-context'
import { messagingDialogAtom, messagingPlatformNames, requestMessagingPairingAtom, type MessagingPlatform } from '@/atoms/messaging'
import { MenuIcon } from '@/components/ui/MenuIcon'

export interface UseMessagingConnectOptions {
  /** Session to bind the pairing code to. */
  sessionId: string
  /** Manually handle setup for channels that require the Settings page. */
  onSetupRequired?: (platform: MessagingPlatform) => void
}

/**
 * Shared connect-and-pair handler used by both the dropdown/context-menu
 * `MessagingSessionMenuItem` and the drawer-based `CompactSessionMenu`.
 */
export function useMessagingConnect({
  sessionId,
  onSetupRequired,
}: UseMessagingConnectOptions) {
  const { t } = useTranslation()
  const setMessagingDialog = useSetAtom(messagingDialogAtom)
  const requestPairing = useSetAtom(requestMessagingPairingAtom)
  const store = useStore()

  return React.useCallback(async (platform: MessagingPlatform) => {
    const currentDialog = store.get(messagingDialogAtom)
    // First-run check — avoid hitting the server if the platform is not
    // connected. Failure to read config is treated as "unknown" and falls
    // through to attempting pairing so the server surfaces a real error.
    try {
      const cfg = await window.electronAPI.getMessagingConfig()
      if (store.get(messagingDialogAtom) !== currentDialog) return
      const runtime = cfg?.runtime?.[platform]
      const isConnected = Boolean(runtime?.connected)
      if (!isConnected) {
        if (platform === 'whatsapp') {
          setMessagingDialog({ kind: 'wa_connect', continueToPairingSessionId: sessionId })
        } else if (platform === 'wechat') {
          setMessagingDialog({ kind: 'wechat_connect', continueToPairingSessionId: sessionId })
        } else if (onSetupRequired) {
          onSetupRequired(platform)
        } else {
          // Telegram + Lark share the "open Settings" path — both use
          // a Settings dialog rather than an inline connect flow.
          navigate(routes.view.settings('messaging'))
          toast.info(t('toast.messagingNotConfigured', { platform: messagingPlatformNames[platform] }))
        }
        return
      }
    } catch {
      // Fall through to attempting pairing code generation.
    }

    if (store.get(messagingDialogAtom) === currentDialog) await requestPairing(sessionId, platform)
  }, [sessionId, onSetupRequired, setMessagingDialog, requestPairing, store, t])
}

export interface MessagingSessionMenuItemProps extends UseMessagingConnectOptions {}

export function MessagingSessionMenuItem(props: MessagingSessionMenuItemProps) {
  const { t } = useTranslation()
  const { MenuItem, Sub, SubTrigger, SubContent } = useMenuComponents()
  const handleConnectMessaging = useMessagingConnect(props)

  return (
    <Sub>
      <SubTrigger className="pr-2">
        <MenuIcon><MessageSquare /></MenuIcon>
        <span className="flex-1">{t('sessionMenu.connectMessaging')}</span>
      </SubTrigger>
      <SubContent>
        <MenuItem onClick={() => handleConnectMessaging('telegram')}>
          <span>Telegram</span>
        </MenuItem>
        <MenuItem onClick={() => handleConnectMessaging('whatsapp')}>
          <span>WhatsApp</span>
        </MenuItem>
        <MenuItem onClick={() => handleConnectMessaging('lark')}>
          <span>Lark / Feishu</span>
        </MenuItem>
        <MenuItem onClick={() => handleConnectMessaging('wecom')}>
          <span>WeCom</span>
        </MenuItem>
        <MenuItem onClick={() => handleConnectMessaging('wechat')}>
          <span>WeChat</span>
        </MenuItem>
      </SubContent>
    </Sub>
  )
}
