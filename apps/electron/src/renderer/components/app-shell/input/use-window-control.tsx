import * as React from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@phaneris/ui'
import { Minus, Monitor, X } from '@phaneris/ui/icons'
import { toast } from '@phaneris/ui/ui/toast'
import { useTranslation } from 'react-i18next'
import type { WindowControl, WindowState } from '../../../../shared/computer-use'
import { FreeFormInputContextBadge } from './FreeFormInputContextBadge'

export function useWindowControl(sessionId: string | undefined, disabled: boolean, model?: string) {
  const { t } = useTranslation()
  const [live, setLive] = React.useState<WindowState>()
  const bridge = window.computerUse
  React.useEffect(() => {
    if (!bridge || !sessionId) return
    let pending = true
    const off = bridge.subscribe((next) => {
      if (next.sessionId === sessionId) {
        pending = false
        setLive(next)
      }
    })
    void bridge.state(sessionId).then(
      (next) => {
        if (pending) setLive(next)
      },
      () => {
        if (pending) setLive(undefined)
      },
    )
    return () => {
      pending = false
      off()
    }
  }, [bridge, sessionId, model])

  if (!bridge || !sessionId || live?.sessionId !== sessionId) return {}
  const control = (action: WindowControl) => {
    void bridge.control(sessionId, action).catch((e: unknown) => {
      toast.error(
        action === 'files'
          ? t('computer.filesUnavailable')
          : e instanceof Error && e.message.includes(t('computer.busy'))
            ? t('computer.busy')
            : t('computer.unavailable'),
      )
    })
  }
  const icon = <Monitor aria-hidden className="h-4 w-4 shrink-0" />
  if (live.phase === 'available')
    return {
      picker: (
        <FreeFormInputContextBadge
          icon={icon}
          label={t('computer.window')}
          tooltip={t('computer.choose')}
          showChevron={false}
          onClick={() => control('pick')}
          disabled={disabled}
        />
      ),
    }
  const selected = live.phase === 'selected'
  const paused = live.phase === 'paused'
  const active = live.phase === 'active' || paused
  return {
    bar: (
      <div className="mx-2 mt-2 flex flex-wrap items-center gap-1 rounded-lg bg-foreground/5 px-2 py-1 text-meta">
        <span className="flex min-w-0 flex-1 items-center gap-2" role="status">
          {icon}
          <span className="truncate font-medium" title={live.titles || live.app}>
            {live.app}
          </span>
          <span className="shrink-0 text-text-secondary">
            {live.foreground
              ? t('computer.foreground')
              : paused
                ? t('computer.paused')
                : !active
                  ? t('computer.oneTurn')
                  : live.write
                    ? t('computer.operate')
                    : t('computer.read')}
          </span>
        </span>
        {selected && !live.desktop && (
          <button
            type="button"
            className="craft-control rounded-shape-md px-2 py-1 hover:bg-foreground/5"
            onClick={() => control('pick')}
          >
            {t('computer.add')}
          </button>
        )}
        {selected && live.write && live.vision && (
          <button
            type="button"
            className="craft-control rounded-shape-md px-2 py-1 hover:bg-foreground/5"
            onClick={() => control('files')}
          >
            {t('computer.files')}
            {live.files ? ' (' + live.files + ')' : ''}
          </button>
        )}
        {selected && !!live.files && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={t('computer.clearFiles')}
                className="craft-control rounded-shape-md px-1 py-1 hover:bg-foreground/5"
                onClick={() => control('clearFiles')}
              >
                <Minus aria-hidden className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>{t('computer.clearFiles')}</TooltipContent>
          </Tooltip>
        )}
        {active && (
          <>
            <button
              type="button"
              className="craft-control rounded-shape-md px-2 py-1 hover:bg-foreground/5"
              onClick={() => control(paused ? 'resume' : 'pause')}
            >
              {paused ? t('computer.resume') : t('computer.pause')}
            </button>
            <button
              type="button"
              className="craft-control rounded-shape-md px-2 py-1 hover:bg-foreground/5"
              onClick={() => control('release')}
            >
              {t('computer.takeOver')}
            </button>
          </>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="craft-control rounded-shape-md px-2 py-1 hover:bg-foreground/5"
              aria-label={selected ? t('computer.cancel') : t('computer.stop')}
              aria-keyshortcuts={live.shortcut ? 'Control+Alt+Escape' : undefined}
              onClick={() => control('stop')}
            >
              {selected ? <X aria-hidden className="h-4 w-4" /> : t('computer.stop')}
            </button>
          </TooltipTrigger>
          <TooltipContent>{live.shortcut ? t('computer.shortcut') : t('computer.noShortcut')}</TooltipContent>
        </Tooltip>
        {selected && live.titles && (
          <span className="w-full truncate text-text-secondary" title={live.titles}>
            {live.titles}
          </span>
        )}
        <span
          className="flex w-full min-w-0 items-center gap-1 text-text-secondary"
          title={t('computer.recipientHint')}
        >
          <span className="truncate">{live.recipient}</span>
          <span className="shrink-0">· {live.vision ? t('computer.visual') : t('computer.text')}</span>
          {selected && <span className="shrink-0">· {live.mode}</span>}
        </span>
        {selected && live.pending && (
          <div role="alert" className="w-full">
            {t('computer.review')}
            <button type="button" className="craft-control px-2 py-1 underline" onClick={() => control('review')}>
              {t('computer.reviewed')}
            </button>
          </div>
        )}
        {live.shortcut === false && <span className="w-full text-text-secondary">{t('computer.noShortcut')}</span>}
      </div>
    ),
  }
}
