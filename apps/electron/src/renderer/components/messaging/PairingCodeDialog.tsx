/**
 * PairingCodeDialog — shows a 6-digit pairing code for binding a session
 * to a messaging channel. The user runs `/pair <code>` in their bot chat
 * to complete the binding.
 */

import * as React from 'react'
import { Copy, ExternalLink } from '@phaneris/ui/icons'
import { useTranslation } from 'react-i18next'
import { toast } from '@phaneris/ui/ui/toast'
import type { MessagingPlatform } from '@/atoms/messaging'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/settings/SettingsFlow'

interface PairingCodeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  platform: MessagingPlatform
  code: string | null
  expiresAt: number | null
  /** Bot username (without @) — enables the "Open bot" deep link. */
  botUsername?: string
  /** Error text to show in place of the code (e.g., rate limit, adapter down). */
  error?: string
}

export function PairingCodeDialog({
  open,
  onOpenChange,
  platform,
  code,
  expiresAt,
  botUsername,
  error,
}: PairingCodeDialogProps) {
  const { t } = useTranslation()
  const [secondsLeft, setSecondsLeft] = React.useState(0)

  React.useEffect(() => {
    if (!expiresAt) return
    const update = () => {
      const remaining = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000))
      setSecondsLeft(remaining)
    }
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [expiresAt])

  const minutes = Math.floor(secondsLeft / 60)
  const seconds = secondsLeft % 60

  const pairCommand = code ? `/pair ${code}` : ''
  const botLink = botUsername && platform === 'telegram'
    ? `https://t.me/${botUsername}`
    : null
  const instructionsKey = `dialog.pairingCode.instructions.${platform}` as const
  const sendCommandKey = `dialog.pairingCode.sendCommand.${platform}` as const

  const handleCopy = async () => {
    if (!pairCommand) return
    try {
      await navigator.clipboard.writeText(pairCommand)
      toast.success(t('toast.copied'))
    } catch {
      toast.error(t('toast.copyFailed'))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>{t('dialog.pairingCode.title')}</DialogTitle>
          <DialogDescription>{t(instructionsKey)}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4 py-4">
          {error ? (
            <p className="text-body text-destructive text-center">{error}</p>
          ) : code ? (
            <>
              <div className="rounded-lg bg-muted px-6 py-4 font-mono text-display font-bold tracking-[0.3em]">
                {code}
              </div>

              <div className="flex max-w-full flex-wrap items-center justify-center gap-2 text-body">
                <code className="min-w-0 rounded bg-muted px-2 py-1 font-mono break-all">{pairCommand}</code>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="craft-control inline-flex items-center gap-1 rounded px-2 py-1 text-label hover:bg-foreground/5"
                >
                  <Copy aria-hidden className="h-3.5 w-3.5" />{t('common.copy')}
                </button>
              </div>

              <p className="text-center text-body text-muted-foreground">
                {t(sendCommandKey)}
              </p>

              {platform === 'whatsapp' && (
                <p className="text-center text-meta text-muted-foreground">
                  {t('dialog.pairingCode.whatsappSelfHint')}
                </p>
              )}

              {botLink && (
                <a
                  href={botLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-body text-primary hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  t.me/{botUsername}
                </a>
              )}

              {secondsLeft > 0 && (
                <p className="text-meta text-muted-foreground">
                  {t('dialog.pairingCode.expires')} ({minutes}:{seconds.toString().padStart(2, '0')})
                </p>
              )}
              {secondsLeft === 0 && expiresAt && (
                <p className="text-meta text-destructive">{t('dialog.pairingCode.expired')}</p>
              )}
            </>
          ) : (
            <p className="text-body text-muted-foreground">
              {t('dialog.pairingCode.generating')}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
