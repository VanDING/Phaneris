import { InlineSettingsFlow } from '@/components/settings/SettingsFlow'
import { GatewaySwitch } from './GatewaySwitch'
import { SettingsHeading } from './SettingsHeading'
/**
 * MessagingSettingsPage
 *
 * Configure messaging platforms and view active session bindings.
 *
 * Layout:
 *  - One row per platform in a shared settings list
 *  - Each PlatformRow renders [brand logo] [name] [API · status]
 *    with a Connect button (disconnected) or three-dot menu (connected)
 *  - Telegram-specific: direct (DM) bindings render directly under the bot
 *    row, then a separator, then a collapsible Supergroup section that
 *    expands to show topic-bound bindings.
 *  - Other platforms render bindings as a flat list under their bot row.
 */

import * as React from 'react'
import { InlineExpand } from '@phaneris/ui'
import { useAtomValue, useSetAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { toast } from '@phaneris/ui/ui/toast'
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Hash,
  LockOpen,
  MessageSquare,
  MessagesSquare,
  Link2Off,
  Plus,
  PowerOff,
  RefreshCcw,
  Settings2,
} from '@phaneris/ui/icons'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Button } from '@/components/ui/button'
import { StyledDropdownMenuItem, StyledDropdownMenuSeparator } from '@/components/ui/styled-dropdown'
import { SettingsActionMenu } from '@/components/settings/SettingsActionMenu'
import { SettingsCard } from '@/components/settings'
import { MessagingPlatformIcon } from '@/components/messaging/MessagingPlatformIcon'
import { TelegramConnectDialog } from '@/components/messaging/TelegramConnectDialog'
import { LarkConnectDialog } from '@/components/messaging/LarkConnectDialog'
import { TelegramSupergroupPairingDialog } from '@/components/messaging/TelegramSupergroupPairingDialog'
import { WhatsAppConnectDialog } from '@/components/messaging/WhatsAppConnectDialog'
import { WeChatConnectDialog } from '@/components/messaging/WeChatConnectDialog'
import { WeComConnectDialog } from '@/components/messaging/WeComConnectDialog'
import {
  BindingAllowListPopover,
  TelegramAccessSection,
  type BindingAccess,
  type BindingAccessMode,
  type PlatformAccessMode,
  type PlatformOwner,
} from '@/components/messaging/access'
import { useActiveWorkspace } from '@/context/AppShellContext'
import { useNavigation } from '@/context/NavigationContext'
import {
  messagingBindingsAtom,
  setMessagingBindingsAtom,
  type MessagingBinding,
} from '@/atoms/messaging'
import { sessionMetaMapAtom, type SessionMeta } from '@/atoms/sessions'
import { getSessionTitle } from '@/utils/session'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import type { MessagingPlatformRuntimeInfo } from '../../../shared/types'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'messaging',
}

export default function MessagingSettingsPage() {
  const activeWorkspace = useActiveWorkspace()
  const setBindings = useSetAtom(setMessagingBindingsAtom)
  const workspaceId = activeWorkspace?.id

  // Single fetch + subscription at the page level so both PlatformRows read
  // from the already-populated atom instead of subscribing twice.
  React.useEffect(() => {
    if (!workspaceId) return
    let cancelled = false
    const load = async () => {
      try {
        const rows = await window.electronAPI.getMessagingBindings()
        if (!cancelled) setBindings(rows as MessagingBinding[])
      } catch {
        // Silent — a toast here would be noisy on first load.
      }
    }
    load()
    const off = window.electronAPI.onMessagingBindingChanged((wsId) => {
      if (wsId === workspaceId) load()
    })
    return () => {
      cancelled = true
      off()
    }
  }, [workspaceId, setBindings])

  if (!activeWorkspace) return null

  return (
    <div className="flex h-full flex-col">
      <PanelHeader />
      <ScrollArea className="flex-1">
        <div className="settings-page-body">
          <SettingsHeading page="messaging" />
          <GatewaySwitch workspaceId={activeWorkspace.id} key={activeWorkspace.id}>
            <SettingsCard className="overflow-visible">
              <PlatformRow platform="telegram" workspaceId={activeWorkspace.id} />
              <PlatformRow platform="whatsapp" workspaceId={activeWorkspace.id} />
              <PlatformRow platform="lark" workspaceId={activeWorkspace.id} />
              <PlatformRow platform="wechat" workspaceId={activeWorkspace.id} />
              <PlatformRow platform="wecom" workspaceId={activeWorkspace.id} />
            </SettingsCard>
          </GatewaySwitch>
        </div>
      </ScrollArea>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Platform row
// ---------------------------------------------------------------------------

type Platform = 'telegram' | 'whatsapp' | 'lark' | 'wechat' | 'wecom'

const PLATFORM_LABEL_KEYS: Record<Platform, string> = {
  telegram: 'settings.messaging.telegram.title',
  whatsapp: 'settings.messaging.whatsapp.title',
  lark: 'settings.messaging.lark.title',
  wechat: 'settings.messaging.wechat.title',
  wecom: 'settings.messaging.wecom.title',
}

// Match the icon column in TelegramAccessSection for all nested rows.
const ROW_ICON_SIZE = 22
const SUB_ROW_ICON_SIZE = 16

/** 22px-wide invisible spacer that lets a row inherit the icon column's
 *  geometry without rendering an icon (used for topic rows that align to
 *  the supergroup name above). */
function IconSpacer() {
  return <div className="shrink-0" style={{ width: ROW_ICON_SIZE, height: ROW_ICON_SIZE }} />
}

/** Wraps a Lucide icon at `SUB_ROW_ICON_SIZE` inside the row's 22px slot
 *  so it stays centred in the same column as the other binding icons. */
function SubRowIcon({
  icon: Icon,
  size = SUB_ROW_ICON_SIZE,
}: {
  icon: typeof MessageSquare
  size?: number
}) {
  return (
    <div
      className="shrink-0 flex items-center justify-center"
      style={{ width: ROW_ICON_SIZE, height: ROW_ICON_SIZE }}
    >
      {/* Stroke comes from `.lucide { stroke-width: var(--icon-stroke-width) }`. */}
      <Icon
        className="text-text-secondary"
        style={{ width: size, height: size }}
      />
    </div>
  )
}

function CardSeparator() {
  return <div className="mx-4 h-px bg-border/50" />
}

function PlatformRow({ platform, workspaceId }: { platform: Platform; workspaceId: string }) {
  const { t } = useTranslation()
  const allBindings = useAtomValue(messagingBindingsAtom)
  const sessionMetaMap = useAtomValue(sessionMetaMapAtom)
  const { navigateToSession } = useNavigation()
  const [runtime, setRuntime] = React.useState<MessagingPlatformRuntimeInfo>(() =>
    defaultRuntime(platform),
  )
  const [connectOpen, setConnectOpen] = React.useState(false)
  const [reconfigure, setReconfigure] = React.useState(false)
  // Telegram supergroup state — only relevant when platform === 'telegram'.
  // Lifted into PlatformRow so the supergroup sub-row sits inside the same
  // SettingsCard as the bot connection.
  const [supergroup, setSupergroup] = React.useState<{ chatId: string; title: string } | null>(null)
  const [supergroupDialogOpen, setSupergroupDialogOpen] = React.useState(false)

  // Workspace access mode for platforms with user-level access controls.
  // Lifted up so the dropdown can decide whether to show "Unlock", and the access section
  // receives it as a controlled prop. Symmetric with `supergroup` state.
  const [platformAccessMode, setPlatformAccessMode] =
    React.useState<PlatformAccessMode>('open')

  const refreshSupergroup = React.useCallback(async () => {
    if (platform !== 'telegram') return
    try {
      const sg = await window.electronAPI.getMessagingSupergroup()
      setSupergroup(sg ? { chatId: sg.chatId, title: sg.title } : null)
    } catch {
      // silent — empty state means "not configured"
    }
  }, [platform])

  const refreshTelegramAccessMode = React.useCallback(async () => {
    if (platform !== 'telegram' && platform !== 'wecom') return
    try {
      const mode = await window.electronAPI.getMessagingPlatformAccessMode(platform)
      setPlatformAccessMode(mode as PlatformAccessMode)
    } catch {
      // silent — default 'open' covers fresh / disconnected state
    }
  }, [platform])

  React.useEffect(() => {
    refreshSupergroup()
  }, [refreshSupergroup, workspaceId])

  React.useEffect(() => {
    if (platform !== 'telegram' && platform !== 'wecom') return
    void refreshTelegramAccessMode()
    // Lock-down migrates open bindings → inherit, which fires
    // onMessagingBindingChanged. Unlock doesn't migrate, but PlatformRow
    // and TelegramAccessSection both call setTelegramAccessMode after the
    // API write, so the prop stays in sync without an extra event.
    const off = window.electronAPI.onMessagingBindingChanged((wsId) => {
      if (wsId === workspaceId) void refreshTelegramAccessMode()
    })
    return () => off()
  }, [platform, workspaceId, refreshTelegramAccessMode])

  const platformBindings = React.useMemo(
    () =>
      allBindings
        .filter((b) => b.platform === platform)
        .sort((a, b) => b.createdAt - a.createdAt),
    [allBindings, platform],
  )

  React.useEffect(() => {
    let cancelled = false
    window.electronAPI.getMessagingConfig().then((cfg) => {
      if (cancelled) return
      const next = cfg?.runtime?.[platform]
      setRuntime((next ?? defaultRuntime(platform)) as MessagingPlatformRuntimeInfo)
    })
    const off = window.electronAPI.onMessagingPlatformStatus((wsId, p, status) => {
      if (wsId !== workspaceId || p !== platform) return
      setRuntime(status)
    })
    return () => {
      cancelled = true
      off()
    }
  }, [platform, workspaceId])

  const [pendingAction, setPendingAction] = React.useState<'unlock' | 'disable' | 'disconnect' | null>(null)
  const [busy, setBusy] = React.useState(false)

  React.useEffect(() => {
    if (!runtime.connected) setPendingAction(null)
  }, [runtime.connected])

  const handleConnect = () => {
    setReconfigure(false)
    setConnectOpen(true)
  }

  const handleReconfigure = () => {
    setReconfigure(true)
    setConnectOpen(true)
  }

  const handleUnlock = async () => {
    try {
      await window.electronAPI.setMessagingPlatformAccessMode(platform, 'open')
      toast.success(platform === 'telegram'
        ? t('toast.messagingTelegramUnlocked')
        : t('settings.messaging.wecom.accessUnlocked'))
      setPlatformAccessMode('open')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    }
  }

  const handleDisconnect = async () => {
    try {
      await window.electronAPI.disconnectMessagingPlatform(platform)
      toast.success(
        t(`settings.messaging.${platform}.disconnected`, {
          defaultValue: 'Disconnected',
        }),
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    }
  }

  const handleForget = async () => {
    try {
      await window.electronAPI.forgetMessagingPlatform(platform)
      toast.success(
        t(`settings.messaging.${platform}.disconnected`, {
          defaultValue: 'Disconnected',
        }),
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    }
  }

  const handleUnbind = async (binding: MessagingBinding) => {
    try {
      await window.electronAPI.unbindMessagingBinding(binding.id)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    }
  }

  const confirmAction = async () => {
    if (!pendingAction || busy) return
    setBusy(true)
    try {
      if (pendingAction === 'unlock') await handleUnlock()
      else if (pendingAction === 'disable' || platform === 'telegram') await handleDisconnect()
      else await handleForget()
    } finally {
      setBusy(false)
      setPendingAction(null)
    }
  }

  const description = buildDescription(platform, runtime, t)
  const label = t(PLATFORM_LABEL_KEYS[platform])

  return (
    <>
      <div data-messaging-platform={platform}>
        <div className="flex flex-wrap items-center gap-3 py-3.5">
          <MessagingPlatformIcon platform={platform} size={24} />
          <div className="min-w-0 flex-1">
            <div className="text-body font-medium">{label}</div>
            <div className="mt-0.5 text-label text-text-secondary">
              {t(`settings.messaging.${platform}.apiType`)} ·{' '}
              <span className={runtime.connected ? 'text-success-text' : runtime.state === 'error' ? 'text-destructive-text' : undefined}>
                {description}
              </span>
            </div>
          </div>
          {runtime.connected ? (
            <SettingsActionMenu
              label={label}
              disabled={busy}
              confirmation={pendingAction && {
                action: pendingAction === 'unlock' ? t('settings.messaging.telegram.unlock')
                  : pendingAction === 'disable' ? t('common.disable') : t('common.disconnect'),
                description: pendingAction === 'unlock' ? t('settings.messaging.unlockHint', { name: label })
                  : pendingAction === 'disable' ? t('settings.messaging.disableHint', { name: label })
                  : t('settings.messaging.disconnectHint', { name: label }),
                onCancel: () => setPendingAction(null),
                onConfirm: confirmAction,
              }}
            >
              {platform === 'telegram' ? (
                <StyledDropdownMenuItem onClick={handleReconfigure}>
                  <Settings2 />{t('common.reconfigure')}
                </StyledDropdownMenuItem>
              ) : (
                <StyledDropdownMenuItem onClick={handleConnect}>
                  <RefreshCcw />{t('common.reconnect')}
                </StyledDropdownMenuItem>
              )}
              {(platform === 'telegram' || platform === 'wecom') && platformAccessMode === 'owner-only' && (
                <StyledDropdownMenuItem onClick={() => setPendingAction('unlock')}>
                  <LockOpen />{t('settings.messaging.telegram.unlock')}
                </StyledDropdownMenuItem>
              )}
              {platform !== 'telegram' && (
                <StyledDropdownMenuItem onClick={() => setPendingAction('disable')}>
                  <PowerOff />{t('common.disable')}
                </StyledDropdownMenuItem>
              )}
              <StyledDropdownMenuSeparator />
              <StyledDropdownMenuItem variant="destructive" onClick={() => setPendingAction('disconnect')}>
                <Link2Off />{t('common.disconnect')}
              </StyledDropdownMenuItem>
            </SettingsActionMenu>
          ) : (
            <Button variant="outline" size="sm" className="text-label" onClick={() => connectOpen ? setConnectOpen(false) : handleConnect()} aria-expanded={connectOpen}>
              <Plus />{t('common.connect')}
            </Button>
          )}
        </div>

        {platform === 'telegram' && runtime.connected ? (
          <>
            <TelegramAccessSection
              workspaceId={workspaceId}
              accessMode={platformAccessMode}
              onAccessModeChange={setPlatformAccessMode}
            />
            <TelegramBindingsBody
              bindings={platformBindings}
              sessionMetaMap={sessionMetaMap}
              supergroup={supergroup}
              onPairSupergroup={() => setSupergroupDialogOpen(true)}
              onUnpairSupergroup={async () => {
                try {
                  await window.electronAPI.unbindMessagingSupergroup()
                  toast.success(
                    t('settings.messaging.telegram.supergroup.disconnected', {
                      defaultValue: 'Supergroup disconnected',
                    }),
                  )
                  refreshSupergroup()
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : t('common.error'))
                }
              }}
              onOpenSession={(b) => navigateToSession(b.sessionId)}
              onUnbind={handleUnbind}
            />
          </>
        ) : platformBindings.length > 0 ? (
          <>
            <CardSeparator />
            <div className="divide-y divide-border/50">
              {platformBindings.map((binding) => (
                <FlatBindingRow
                  key={binding.id}
                  binding={binding}
                  sessionMetaMap={sessionMetaMap}
                  onOpen={() => navigateToSession(binding.sessionId)}
                  onUnbind={() => handleUnbind(binding)}
                />
              ))}
            </div>
          </>
        ) : null}
        {platform === 'wecom' && runtime.connected && (
          <TelegramAccessSection
            workspaceId={workspaceId}
            platform="wecom"
            accessMode={platformAccessMode}
            onAccessModeChange={setPlatformAccessMode}
          />
        )}
      </div>

      <InlineSettingsFlow.Provider value={true}>
      {platform === 'telegram' && (
        <>
          <TelegramConnectDialog
            open={connectOpen}
            onOpenChange={setConnectOpen}
            reconfigure={reconfigure}
          />
          <TelegramSupergroupPairingDialog
            open={supergroupDialogOpen}
            onOpenChange={setSupergroupDialogOpen}
            botUsername={runtime.identity}
            onPaired={refreshSupergroup}
          />
        </>
      )}
      {platform === 'whatsapp' && (
        <WhatsAppConnectDialog open={connectOpen} onOpenChange={setConnectOpen} />
      )}
      {platform === 'lark' && (
        <LarkConnectDialog open={connectOpen} onOpenChange={setConnectOpen} reconfigure={reconfigure} />
      )}
      {platform === 'wechat' && (
        <WeChatConnectDialog open={connectOpen} onOpenChange={setConnectOpen} />
      )}
      {platform === 'wecom' && (
        <WeComConnectDialog open={connectOpen} onOpenChange={setConnectOpen} reconfigure={reconfigure} />
      )}
      </InlineSettingsFlow.Provider>
    </>
  )
}

// ---------------------------------------------------------------------------
// Telegram bindings body — direct sessions + collapsible supergroup
// ---------------------------------------------------------------------------

interface TelegramBindingsBodyProps {
  bindings: MessagingBinding[]
  sessionMetaMap: Map<string, SessionMeta>
  supergroup: { chatId: string; title: string } | null
  onPairSupergroup: () => void
  onUnpairSupergroup: () => void
  onOpenSession: (binding: MessagingBinding) => void
  onUnbind: (binding: MessagingBinding) => void
}

function bindingToAccess(binding: MessagingBinding): BindingAccess {
  return {
    mode: binding.accessMode ?? 'open',
    allowedSenderIds: binding.allowedSenderIds ?? [],
  }
}

function TelegramBindingsBody({
  bindings,
  sessionMetaMap,
  supergroup,
  onPairSupergroup,
  onUnpairSupergroup,
  onOpenSession,
  onUnbind,
}: TelegramBindingsBodyProps) {
  const [workspaceOwners, setWorkspaceOwners] = React.useState<PlatformOwner[]>([])

  React.useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const owners = await window.electronAPI.getMessagingPlatformOwners('telegram')
        if (!cancelled) setWorkspaceOwners(owners)
      } catch {
        // Silent — falls back to empty list which BindingAllowListPopover
        // handles gracefully (shows "no known users" hint).
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [bindings])

  const handleAccessChange = React.useCallback(
    async (bindingId: string, next: BindingAccess) => {
      try {
        await window.electronAPI.setMessagingBindingAccess(bindingId, {
          mode: next.mode as BindingAccessMode,
          ...(next.mode === 'allow-list' ? { allowedSenderIds: next.allowedSenderIds } : {}),
        })
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to update access')
      }
    },
    [],
  )
  // Telegram bindings split cleanly on `threadId`:
  //   - undefined: DM ("direct session") — at most one per workspace
  //   - number:    topic in the paired supergroup
  const directBindings = React.useMemo(() => bindings.filter((b) => b.threadId === undefined), [bindings])
  const topicBindings = React.useMemo(() => bindings.filter((b) => b.threadId !== undefined), [bindings])

  return (
    <>
      {directBindings.length > 0 && (
        <>
          <CardSeparator />
          <div className="divide-y divide-border/50">
            {directBindings.map((binding) => (
              <DirectSessionRow
                key={binding.id}
                binding={binding}
                sessionMetaMap={sessionMetaMap}
                workspaceOwners={workspaceOwners}
                onOpen={() => onOpenSession(binding)}
                onUnbind={() => onUnbind(binding)}
                onAccessChange={(next) => handleAccessChange(binding.id, next)}
              />
            ))}
          </div>
        </>
      )}

      <CardSeparator />
      {supergroup ? (
        <PairedSupergroupSection
          supergroup={supergroup}
          topicBindings={topicBindings}
          sessionMetaMap={sessionMetaMap}
          workspaceOwners={workspaceOwners}
          onUnpair={onUnpairSupergroup}
          onOpenSession={onOpenSession}
          onUnbindTopic={onUnbind}
          onAccessChange={handleAccessChange}
        />
      ) : (
        <UnpairedSupergroupRow onPair={onPairSupergroup} />
      )}
    </>
  )
}

function DirectSessionRow({
  binding,
  sessionMetaMap,
  workspaceOwners,
  onOpen,
  onUnbind,
  onAccessChange,
}: {
  binding: MessagingBinding
  sessionMetaMap: TelegramBindingsBodyProps['sessionMetaMap']
  workspaceOwners: PlatformOwner[]
  onOpen: () => void
  onUnbind: () => void
  onAccessChange: (next: BindingAccess) => void
}) {
  const { t } = useTranslation()
  const meta = sessionMetaMap.get(binding.sessionId)
  const sessionLabel = meta ? getSessionTitle(meta) : binding.channelName || binding.channelId
  // Layout convention here matches the Supergroup row: the binding *type*
  // ("Direct message session") is the primary label, the session name drops
  // to the subtitle. Keeps Direct and Supergroup rows visually parallel.
  return (
    <div className="flex flex-wrap items-center gap-3 py-2.5 pl-4">
      <SubRowIcon icon={MessageSquare} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-body">
          {t('settings.messaging.telegram.directSessionSubtitle', {
            defaultValue: 'Direct message session',
          })}
        </div>
        <div className="mt-0.5 truncate text-meta text-text-secondary">{sessionLabel}</div>
      </div>
      <BindingAllowListPopover
        access={bindingToAccess(binding)}
        workspaceOwners={workspaceOwners}
        onChange={onAccessChange}
      />
      <RowActions label={sessionLabel} onOpen={onOpen} onUnbind={onUnbind} />
    </div>
  )
}

function UnpairedSupergroupRow({ onPair }: { onPair: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-wrap items-center gap-3 py-2.5 pl-4">
      <SubRowIcon icon={MessagesSquare} />
      <div className="min-w-0 flex-1">
        <div className="text-body">
          {t('settings.messaging.telegram.supergroup.label', { defaultValue: 'Supergroup' })}
        </div>
        <div className="mt-0.5 truncate text-meta text-text-secondary">
          {t('settings.messaging.telegram.supergroup.notConfigured', {
            defaultValue: 'Not configured',
          })}
        </div>
      </div>
      <Button variant="outline" size="sm" onClick={onPair}>
        <Plus className="h-3.5 w-3.5" />
        {t('settings.messaging.telegram.supergroup.pair', { defaultValue: 'Pair Supergroup' })}
      </Button>
    </div>
  )
}

function PairedSupergroupSection({
  supergroup,
  topicBindings,
  sessionMetaMap,
  workspaceOwners,
  onUnpair,
  onOpenSession,
  onUnbindTopic,
  onAccessChange,
}: {
  supergroup: { chatId: string; title: string }
  topicBindings: MessagingBinding[]
  sessionMetaMap: TelegramBindingsBodyProps['sessionMetaMap']
  workspaceOwners: PlatformOwner[]
  onUnpair: () => void
  onOpenSession: (binding: MessagingBinding) => void
  onUnbindTopic: (binding: MessagingBinding) => void
  onAccessChange: (bindingId: string, next: BindingAccess) => void
}) {
  const { t } = useTranslation()
  // Default open when there are topics — gives users immediate visibility
  // into where automations are routing. Empty paired supergroups stay
  // collapsed since there's nothing interesting to show yet.
  const [isExpanded, setIsExpanded] = React.useState(topicBindings.length > 0)

  const subtitle =
    topicBindings.length === 0
      ? t('settings.messaging.telegram.supergroup.autoTopicNote')
      : t('settings.messaging.telegram.supergroup.topicsBound', {
          count: topicBindings.length,
          defaultValue: '{{count}} topics bound',
        })

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 py-2.5 pl-4">
        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded((v) => !v)}
          className="craft-control flex min-w-0 flex-1 items-center gap-3 text-left transition-colors hover:bg-foreground/[0.02]"
        >
          <SubRowIcon icon={MessagesSquare} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <div className="truncate text-body font-medium">{supergroup.title}</div>
              <div className="truncate text-meta text-text-secondary">({supergroup.chatId})</div>
            </div>
            <div className="mt-0.5 truncate text-meta text-text-secondary">{subtitle}</div>
          </div>
          {isExpanded ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-text-secondary" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-text-secondary" />
          )}
        </button>
        <RowActions label={supergroup.title} onUnbind={onUnpair} />
      </div>
      <InlineExpand isOpen={isExpanded}>
        <div className="border-t border-border/50">
          {topicBindings.length === 0 ? (
            <div className="flex items-start gap-3 px-4 py-3 text-meta text-text-secondary">
              <IconSpacer />
              <span>
                {t('settings.messaging.telegram.supergroup.noTopicsHint', {
                  defaultValue:
                    'No topics bound yet — automations with `telegramTopic` will create them.',
                })}
              </span>
            </div>
          ) : (
            <div className="divide-y divide-border/50">
              {topicBindings.map((binding) => (
                <TopicBindingRow
                  key={binding.id}
                  binding={binding}
                  sessionMetaMap={sessionMetaMap}
                  workspaceOwners={workspaceOwners}
                  onOpen={() => onOpenSession(binding)}
                  onUnbind={() => onUnbindTopic(binding)}
                  onAccessChange={(next) => onAccessChange(binding.id, next)}
                />
              ))}
            </div>
          )}
        </div>
      </InlineExpand>
    </div>
  )
}

function TopicBindingRow({
  binding,
  sessionMetaMap,
  workspaceOwners,
  onOpen,
  onUnbind,
  onAccessChange,
}: {
  binding: MessagingBinding
  sessionMetaMap: TelegramBindingsBodyProps['sessionMetaMap']
  workspaceOwners: PlatformOwner[]
  onOpen: () => void
  onUnbind: () => void
  onAccessChange: (next: BindingAccess) => void
}) {
  const meta = sessionMetaMap.get(binding.sessionId)
  const sessionLabel = meta ? getSessionTitle(meta) : binding.channelName || binding.channelId
  const topicName = binding.channelName || binding.channelId
  return (
    <div className="flex flex-wrap items-center gap-3 py-2.5 pl-4">
      <IconSpacer />
      <div className="min-w-0 flex-1">
        <div className="truncate text-body">{sessionLabel}</div>
        <div className="mt-0.5 flex items-center gap-1.5 text-meta text-text-secondary">
          <Hash className="h-3 w-3" />
          <span className="truncate">
            {topicName} <span className="text-text-secondary">·</span> Topic #{binding.threadId}
          </span>
        </div>
      </div>
      <BindingAllowListPopover
        access={bindingToAccess(binding)}
        workspaceOwners={workspaceOwners}
        onChange={onAccessChange}
      />
      <RowActions label={sessionLabel} onOpen={onOpen} onUnbind={onUnbind} />
    </div>
  )
}

function FlatBindingRow({
  binding,
  sessionMetaMap,
  onOpen,
  onUnbind,
}: {
  binding: MessagingBinding
  sessionMetaMap: TelegramBindingsBodyProps['sessionMetaMap']
  onOpen: () => void
  onUnbind: () => void
}) {
  const meta = sessionMetaMap.get(binding.sessionId)
  const sessionLabel = meta ? getSessionTitle(meta) : binding.channelName || binding.channelId
  return (
    <div className="flex flex-wrap items-center gap-3 py-2 pl-4">
      <SubRowIcon icon={MessageSquare} />
      <button type="button" onClick={onOpen} className="craft-control flex min-w-0 flex-1 items-center gap-1.5 text-left text-body hover:text-accent-text">
        <span className="truncate">{sessionLabel}</span>
        <ArrowUpRight className="size-3.5 shrink-0 text-text-secondary" />
      </button>
      <RowActions label={sessionLabel} onOpen={onOpen} onUnbind={onUnbind} />
    </div>
  )
}

function RowActions({ label, onOpen, onUnbind }: { label: string; onOpen?: () => void; onUnbind: () => void }) {
  const { t } = useTranslation()
  const [confirm, setConfirm] = React.useState(false)
  const unlink = onOpen ? t('settings.messaging.bindings.unbind') : t('settings.messaging.telegram.supergroup.disconnect')
  return (
    <SettingsActionMenu
      label={label}
      confirmation={confirm ? {
        action: unlink,
        onCancel: () => setConfirm(false),
        onConfirm: () => { setConfirm(false); onUnbind() },
      } : null}
    >
      {onOpen && (
        <StyledDropdownMenuItem onClick={onOpen}>
          <ArrowUpRight />{t('settings.messaging.bindings.openSession')}
        </StyledDropdownMenuItem>
      )}
      <StyledDropdownMenuItem variant="destructive" onClick={() => setConfirm(true)}>
        <Link2Off />{unlink}
      </StyledDropdownMenuItem>
    </SettingsActionMenu>
  )
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildDescription(
  platform: Platform,
  runtime: MessagingPlatformRuntimeInfo,
  t: TFunction,
): string {
  if (runtime.connected) {
    if (platform === 'whatsapp' && runtime.identity) {
      return t('dialog.whatsapp.connectedAs', { name: runtime.identity })
    }
    if (platform === 'telegram' && runtime.identity) {
      return t('settings.messaging.telegram.validBot', { username: runtime.identity })
    }
    return t(`settings.messaging.${platform}.connected`, { defaultValue: 'Connected' })
  }
  if (runtime.state === 'connecting') {
    return t(`dialog.${platform}.starting`, { defaultValue: t('common.connecting') })
  }
  if (runtime.state === 'error' && runtime.lastError) {
    return runtime.lastError
  }
  return t(`settings.messaging.${platform}.notConnected`, { defaultValue: t('settings.messaging.offline') })
}

function defaultRuntime(platform: Platform): MessagingPlatformRuntimeInfo {
  return {
    platform,
    configured: false,
    connected: false,
    state: 'disconnected',
    updatedAt: Date.now(),
  }
}
