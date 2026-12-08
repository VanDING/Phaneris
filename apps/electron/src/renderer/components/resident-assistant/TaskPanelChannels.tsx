import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, MessagesSquare, Plus } from '@phaneris/ui/icons'
import type { MessagingPlatformRuntimeInfo } from '../../../shared/types'
import type { MessagingBinding } from '@/atoms/messaging'
import { MessagingPlatformIcon } from '@/components/messaging/MessagingPlatformIcon'
import { useMessagingConnect } from '@/components/messaging/MessagingSessionMenuItem'
import type { MessagingPlatform } from '@/atoms/messaging'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { StyledDropdownMenuContent, StyledDropdownMenuItem } from '@/components/ui/styled-dropdown'
import { Button } from '@/components/ui/button'

const platforms = ['wechat', 'lark', 'wecom', 'telegram', 'whatsapp'] as const
const known = (name: string): name is MessagingPlatform => platforms.some(platform => platform === name)
type Runtime = Record<string, MessagingPlatformRuntimeInfo | undefined>

function health(status?: MessagingPlatformRuntimeInfo) {
  if (!status) return 'unknown'
  if (status.state === 'connecting') return 'connecting'
  return status.state === 'connected' && status.connected ? 'connected' : 'disconnected'
}
const healthLabels = {
  connected: 'settings.messaging.wechat.connected', disconnected: 'residentAssistant.board.disconnected',
  connecting: 'common.connecting', unknown: 'common.unknown',
} as const

export function TaskPanelChannels({ workspaceId, sessionId, connected }: { workspaceId: string; sessionId: string; connected: boolean }) {
  const { t } = useTranslation()
  const [bindings, setBindings] = React.useState<MessagingBinding[]>()
  const [runtime, setRuntime] = React.useState<Runtime>({})
  const [error, setError] = React.useState(false)
  const [expanded, setExpanded] = React.useState(false)
  const [retry, reload] = React.useReducer(value => value + 1, 0)
  const connect = useMessagingConnect({ sessionId })
  const id = React.useId()
  React.useEffect(() => {
    if (!connected) return
    let disposed = false, request = 0
    const pushed = new Map<string, MessagingPlatformRuntimeInfo>()
    const readBindings = async () => {
      const seq = ++request
      try {
        const rows = await window.electronAPI.getMessagingBindings()
        if (!disposed && seq === request) {
          setBindings(rows.filter(row => row.enabled && row.workspaceId === workspaceId && row.sessionId === sessionId))
          setError(false)
        }
      } catch { if (!disposed && seq === request) setError(true) }
    }
    const offBindings = window.electronAPI.onMessagingBindingChanged(ws => { if (ws === workspaceId) void readBindings() })
    const offStatus = window.electronAPI.onMessagingPlatformStatus((ws, name, next) => {
      if (ws !== workspaceId) return
      pushed.set(name, next)
      setRuntime(current => ({ ...current, [name]: next }))
    })
    void readBindings()
    setRuntime({})
    void window.electronAPI.getMessagingConfig().then(config => {
      if (!disposed) setRuntime({ ...config?.runtime, ...Object.fromEntries(pushed) })
    }, () => { if (!disposed) setRuntime(Object.fromEntries(pushed)) })
    return () => { disposed = true; offBindings(); offStatus() }
  }, [workspaceId, sessionId, connected, retry])

  const names = [...new Set(bindings?.map(binding => binding.platform))]
  const available = platforms.filter(platform => !names.includes(platform))
  const label = (name: string) => known(name) ? t(`settings.messaging.${name}.title`) : name
  const state = (name: string) => health(connected && !error ? runtime[name] : undefined)
  const issues = names.filter(name => state(name) === 'disconnected').length
  const summary = issues ? 'disconnected' : names.some(name => state(name) === 'unknown') ? 'unknown'
    : names.some(name => state(name) === 'connecting') ? 'connecting' : 'connected'
  const picker = (trigger: React.ReactElement) => <DropdownMenu><DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
    <StyledDropdownMenuContent side="top" align="start" minWidth="min-w-40">
      {available.map(platform => <StyledDropdownMenuItem key={platform} onClick={() => void connect(platform)}>
        <MessagingPlatformIcon platform={platform} />{label(platform)}</StyledDropdownMenuItem>)}
    </StyledDropdownMenuContent></DropdownMenu>
  const marks = (name: string) => known(name) ? <MessagingPlatformIcon key={name} platform={name} size={18} /> : <MessagesSquare key={name} className="size-4" aria-hidden="true" />
  return <footer className="focus-channels" data-testid="focus-channels">
    {!connected || error || !bindings ? <div className="focus-channel-summary">
      <MessagesSquare className="size-4" /><span>{t('settings.messaging.title')}</span>
      <span className="focus-meta">{t(!connected ? 'residentAssistant.status.offline' : error ? 'common.unknown' : 'common.loading')}</span>
      {error && connected && <Button size="sm" variant="ghost" onClick={reload}>{t('common.retry')}</Button>}
    </div> : names.length ? <>
      <button type="button" className="craft-control focus-channel-summary" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
        <span className="focus-channel-marks">{names.slice(0, 2).map(marks)}</span>
        <span className="focus-channel-names"><small>{t('settings.messaging.title')}</small><b>{names.map(label).join(' / ')}</b></span>
        <span className="focus-channel-health" data-health={summary}>{issues ? t('residentAssistant.board.reconnectCount', { count: issues }) : t(healthLabels[summary])}</span>
        <ChevronDown className="size-3 focus-chevron" aria-hidden="true" /></button>
      {expanded && <div id={id} className="focus-bindings">
        {bindings.map(binding => <div key={binding.id} className="focus-binding">{marks(binding.platform)}
          <span className="focus-channel-names"><b>{label(binding.platform)}</b><small>{binding.channelName || binding.channelId}{binding.threadId != null && ` #${binding.threadId}`}</small></span>
          <span className="focus-channel-health" data-health={state(binding.platform)}>{t(healthLabels[state(binding.platform)])}</span></div>)}
        {available.length > 0 && picker(<Button size="sm" variant="ghost"><Plus className="size-3.5" />{t('residentAssistant.board.addChannel')}</Button>)}
      </div>}
    </> : picker(<button type="button" className="craft-control focus-channel-summary"><MessagesSquare className="size-4" />
      <span className="focus-channel-names"><small>{t('settings.messaging.title')}</small><b>{t('residentAssistant.board.connectChannel')}</b></span>
      <span className="focus-meta">{t('residentAssistant.board.unbound')}</span><Plus className="size-3.5" /></button>)}
  </footer>
}
