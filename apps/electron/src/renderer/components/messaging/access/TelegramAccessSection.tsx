/**
 * TelegramAccessSection
 *
 * Live (non-playground) wrapper that loads owners / accessMode / pending
 * senders from the messaging registry and renders the workspace-level
 * access controls inside the Telegram tile in `MessagingSettingsPage`.
 *
 * Three visible parts:
 *  1. AccessModeBanner — only when `accessMode === 'open'`
 *  2. Collapsible "Allowed users" row (icon + chevron, mirrors PairedSupergroupSection)
 *     — expands to show OwnersListEditor with topic-row-style indent
 *  3. PendingSendersList + heading (rendered only when there are pending senders)
 */

import * as React from 'react'
import { useAtomValue } from 'jotai'
import { useTranslation } from 'react-i18next'
import { SettingsDisclosure } from '@/components/settings/SettingsDisclosure'
import { toast } from '@phaneris/ui/ui/toast'
import { messagingBindingsAtom } from '@/atoms/messaging'
import { AccessModeBanner } from './AccessModeBanner'
import { OwnersListEditor } from './OwnersListEditor'
import { PendingSendersList } from './PendingSendersList'
import type { PendingSender, PlatformAccessMode, PlatformOwner } from './types'


/**
 * Two pending entries reference the same row when they share platform,
 * userId, reason, AND bindingId (one binding row vs. another binding row
 * for the same sender stay separate).
 */
function sameRow(a: PendingSender, b: PendingSender): boolean {
  return (
    a.platform === b.platform &&
    a.userId === b.userId &&
    (a.reason ?? 'not-owner') === (b.reason ?? 'not-owner') &&
    (a.bindingId ?? null) === (b.bindingId ?? null)
  )
}

interface Props {
  workspaceId: string
  platform?: 'telegram' | 'wecom'
  /** Workspace-level Telegram access mode. Controlled by the parent so the
   *  same source of truth drives the banner, the collapsible subtitle, and
   *  the platform-row dropdown's Lock-down / Unlock affordances. */
  accessMode: PlatformAccessMode
  onAccessModeChange: (mode: PlatformAccessMode) => void
}

export function TelegramAccessSection({ workspaceId, platform = 'telegram', accessMode, onAccessModeChange }: Props) {
  const { t } = useTranslation()
  const allBindings = useAtomValue(messagingBindingsAtom)
  const [owners, setOwners] = React.useState<PlatformOwner[]>([])
  const [pending, setPending] = React.useState<PendingSender[]>([])

  // The banner stays visible whenever the bot is publicly addressable —
  // either at the workspace level (`accessMode === 'open'`) OR via any
  // legacy binding still in `'open'` mode. Without the second check, the
  // operator would see the banner disappear after clicking "Lock down"
  // even though concrete bindings are still letting strangers in.
  const hasOpenBinding = React.useMemo(
    () => allBindings.some((b) => b.platform === platform && b.accessMode === 'open'),
    [allBindings, platform],
  )
  const showBanner = accessMode === 'open' || hasOpenBinding

  const loadAll = React.useCallback(async () => {
    const [o, p] = await Promise.all([
      window.electronAPI.getMessagingPlatformOwners(platform).catch(() => []),
      window.electronAPI.getMessagingPendingSenders(platform).catch(() => []),
    ])
    setOwners(o)
    setPending(p)
  }, [platform])

  React.useEffect(() => {
    void loadAll()
    const offBinding = window.electronAPI.onMessagingBindingChanged((wsId) => {
      if (wsId === workspaceId) void loadAll()
    })
    const offPending = window.electronAPI.onMessagingPendingChanged?.((wsId) => {
      if (wsId === workspaceId) void loadAll()
    })
    return () => {
      offBinding()
      offPending?.()
    }
  }, [workspaceId, loadAll])

  const handleLockDown = async () => {
    try {
      await window.electronAPI.setMessagingPlatformAccessMode(platform, 'owner-only')
      toast.success(platform === 'telegram'
        ? t('toast.messagingTelegramLockedDown')
        : t('settings.messaging.wecom.accessLockedDown'))
      onAccessModeChange('owner-only')
      await loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    }
  }

  const handleRemoveOwner = async (userId: string) => {
    const next = owners.filter((o) => o.userId !== userId)
    try {
      await window.electronAPI.setMessagingPlatformOwners(platform, next)
      setOwners(next)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove owner')
    }
  }

  const handleAllow = async (sender: PendingSender) => {
    try {
      const entryKey = {
        ...(sender.reason ? { reason: sender.reason } : {}),
        ...(sender.bindingId ? { bindingId: sender.bindingId } : {}),
      }
      const result = await window.electronAPI.allowMessagingPendingSender(
        platform,
        sender.userId,
        entryKey,
      )
      setOwners(result.owners)
      // Drop only the row we just acted on. Other pending rows for the
      // same sender (different reason / binding) stay visible until the
      // operator decides on each.
      setPending((prev) =>
        prev.filter((p) => !sameRow(p, sender)),
      )
      toast.success(`Allowed ${sender.displayName || sender.username || sender.userId}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to allow sender')
    }
  }

  const handleIgnore = async (sender: PendingSender) => {
    try {
      await window.electronAPI.dismissMessagingPendingSender(
        platform,
        sender.userId,
        {
          ...(sender.reason ? { reason: sender.reason } : {}),
          ...(sender.bindingId ? { bindingId: sender.bindingId } : {}),
        },
      )
      setPending((prev) => prev.filter((p) => !sameRow(p, sender)))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to dismiss sender')
    }
  }

  return (
    <>
      {showBanner && (
        <AccessModeBanner
          onLockDown={handleLockDown}
          // When the workspace is already locked but a binding is still
          // in 'open' mode, swap the copy so the operator knows what to
          // act on (the binding row, not the workspace toggle).
          {...(accessMode === 'owner-only' && hasOpenBinding
            ? {
                description: t(
                  'settings.messaging.telegram.access.banner.descriptionLegacyBinding',
                ),
              }
            : {})}
        />
      )}

      <SectionDivider />
      <AllowedUsersCollapsible
        owners={owners}
        accessMode={accessMode}
        onRemove={handleRemoveOwner}
      />

      {pending.length > 0 && (
        <>
          <SectionDivider />
          <SectionHeader
            title={t('settings.messaging.telegram.access.pendingRequestsTitle')}
            subtitle={t('settings.messaging.telegram.access.pendingRequestsSubtitle', {
              count: pending.length,
            })}
          />
          <PendingSendersList
            pending={pending}
            onAllow={handleAllow}
            onIgnore={handleIgnore}
          />
        </>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Collapsible Allowed users — mirrors the PairedSupergroupSection structure
// so the two rows feel like siblings inside the Telegram card.
// ---------------------------------------------------------------------------

function AllowedUsersCollapsible({
  owners,
  accessMode,
  onRemove,
}: {
  owners: PlatformOwner[]
  accessMode: PlatformAccessMode
  onRemove: (userId: string) => void
}) {
  const { t } = useTranslation()
  // Default open when there are owners to draw the operator's eye to who's
  // on the list; closed when empty (the banner / pending list handles the
  // "do something" prompt instead).
  const [isExpanded, setIsExpanded] = React.useState(owners.length > 0)

  const subtitle =
    accessMode === 'open'
      ? t('settings.messaging.telegram.access.allowedUsersSubtitleOpen')
      : owners.length === 0
        ? t('settings.messaging.telegram.access.allowedUsersSubtitleEmpty')
        : t('settings.messaging.telegram.access.allowedUsersSubtitle', { count: owners.length })

  return (
    <SettingsDisclosure
      title={t('settings.messaging.telegram.access.allowedUsersTitle')} summary={subtitle} count={owners.length}
      open={isExpanded} onOpenChange={setIsExpanded}
    >
      <OwnersListEditor owners={owners} enforced={accessMode === 'owner-only'} onRemove={onRemove} />
    </SettingsDisclosure>
  )
}

function SectionDivider() {
  return <div className="mx-4 h-px bg-border/50" />
}

function SectionHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="px-4 pt-3 pb-1">
      <div className="text-meta font-medium uppercase tracking-wide text-text-secondary">
        {title}
      </div>
      <div className="mt-0.5 text-meta text-text-secondary">{subtitle}</div>
    </div>
  )
}
