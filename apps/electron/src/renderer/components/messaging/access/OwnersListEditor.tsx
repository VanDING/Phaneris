/**
 * Editor for the workspace-level "allowed users" list per platform.
 *
 * The list is the source of truth for who can run pre-binding commands
 * (`/new`, `/bind`) and acts as the default `allowedSenderIds` for any
 * binding whose `mode === 'inherit'`.
 *
 * The "add user" affordance is the pending-requests panel: typing numeric
 * Telegram user_ids by hand is a UX dead-end. Owners promote senders with
 * one click after the gateway records a rejected attempt.
 */

import * as React from 'react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Trans, useTranslation } from 'react-i18next'
import { X } from '@phaneris/ui/icons'
import { Button } from '@/components/ui/button'
import type { PlatformOwner } from './types'

interface Props {
  owners: PlatformOwner[]
  /** Whether the gateway is gating on this list. When false, the list is shown
   *  as informational and the "Lock down" CTA is the primary action elsewhere. */
  enforced: boolean
  onRemove: (userId: string) => void
  /** Identifies the current user so we can render a "(You)" tag. */
  currentUserId?: string
}

export function OwnersListEditor({ owners, enforced, onRemove, currentUserId }: Props) {
  if (owners.length === 0) {
    return (
      <div data-settings-child className="py-3 text-meta text-text-secondary">
        <span>
          <Trans
            i18nKey="settings.messaging.telegram.access.owners.empty"
            components={{
              code: <code className="rounded bg-foreground/[0.06] px-1 py-0.5" />,
            }}
          />
        </span>
      </div>
    )
  }

  return (
    <div className="divide-y divide-border/50">
      {owners.map((owner) => (
        <OwnerRow
          key={owner.userId}
          owner={owner}
          enforced={enforced}
          isCurrentUser={owner.userId === currentUserId}
          onRemove={() => onRemove(owner.userId)}
        />
      ))}
    </div>
  )
}

function OwnerRow({
  owner,
  enforced,
  isCurrentUser,
  onRemove,
}: {
  owner: PlatformOwner
  enforced: boolean
  isCurrentUser: boolean
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const [confirming, setConfirming] = React.useState(false)
  const primary = owner.displayName || owner.username || owner.userId
  const secondary = [
    owner.username ? `@${owner.username}` : null,
    `id ${owner.userId}`,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div data-settings-child className="flex items-center gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-body">{primary}</span>
          {isCurrentUser && (
            <span className="shrink-0 rounded bg-success/15 px-1.5 py-0.5 text-micro font-medium text-success-text">
              {t('settings.messaging.telegram.access.owners.youBadge')}
            </span>
          )}
          {!enforced && (
            <span className="shrink-0 text-micro uppercase tracking-wide text-text-secondary">
              {t('settings.messaging.telegram.access.owners.notEnforced')}
            </span>
          )}
        </div>
        <div className="mt-0.5 truncate text-meta text-text-secondary">{secondary}</div>
      </div>
      <Button
        variant="ghost"
        size="sm"
        aria-haspopup="dialog" onClick={() => setConfirming(true)}
        className="text-text-secondary hover:text-destructive"
        aria-label={t('settings.messaging.telegram.access.owners.removeAria', { name: primary })}
      >
        <X className="h-3.5 w-3.5" />
        {t('settings.messaging.telegram.access.owners.remove')}
      </Button>
      <ConfirmDialog open={confirming} onOpenChange={setConfirming}
        title={t('settings.messaging.telegram.access.owners.removeAria', { name: primary })}
        description={secondary} variant="destructive" confirmLabel={t('settings.messaging.telegram.access.owners.remove')}
        onConfirm={() => { setConfirming(false); onRemove() }} />
    </div>
  )
}
