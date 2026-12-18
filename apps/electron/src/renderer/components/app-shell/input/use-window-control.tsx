import { useSetAtom } from 'jotai'
import { activateForegroundSessionAtom, openWorkbenchItemAtom, setWorkbenchItemBindingAtom } from '@/atoms/workbench'
import { computerViewerAtom, useComputerWindow } from '@/hooks/useComputerWindow'
import { ActionTooltip, Tooltip, TooltipContent, TooltipTrigger } from '@phaneris/ui'
import { Minus, Monitor, PanelRightOpen, X } from '@phaneris/ui/icons'
import { toast } from '@phaneris/ui/ui/toast'
import { useTranslation } from 'react-i18next'
import type { WindowControl } from '../../../../shared/computer-use'

export function useWindowControl(sessionId: string | undefined, model?: string) {
  const { t } = useTranslation()
  const live = useComputerWindow(sessionId, model)
  const setViewer = useSetAtom(computerViewerAtom)
  const open = useSetAtom(openWorkbenchItemAtom)
  const bind = useSetAtom(setWorkbenchItemBindingAtom)
  const activate = useSetAtom(activateForegroundSessionAtom)
  const bridge = window.computerUse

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
  if (live.phase === 'available') return { pick: () => control('pick') }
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
            {live.waiting
              ? t('computer.waiting')
              : paused
                ? t('computer.paused')
                : live.foreground
                  ? t('computer.foreground')
                : !active
                  ? t('computer.oneTurn')
                  : live.write
                    ? t('computer.operate')
                    : t('computer.read')}
          </span>
        </span>
        {live.turn && (
          <ActionTooltip label={t('computer.localPreview')}>
            <button
              type="button"
              className="craft-control craft-focus flex items-center gap-1 rounded-shape-md px-2 py-1 hover:bg-foreground/5"
              onClick={() => {
                if (!live.turn) return
                activate(sessionId)
                setViewer({ sessionId, turn: live.turn })
                const id = open('computer')
                if (id) bind({ id, binding: { type: 'session', sessionId } })
              }}
            >
              <PanelRightOpen aria-hidden className="h-3.5 w-3.5" />
              {t('computer.preview')}
            </button>
          </ActionTooltip>
        )}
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
        {selected && live.canRestrict && live.targets?.some(target => !target.elevated) && (
          <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1">
            {live.targets.filter(target => !target.elevated).map(target => (
              <label key={target.alias} className="flex max-w-full cursor-pointer items-center gap-1 text-text-secondary"
                title={t('computer.readOnlyHint')}>
                <input type="checkbox" className="craft-control craft-focus accent-accent" checked={target.readOnly}
                  onChange={event => control(`${event.currentTarget.checked ? 'restrict' : 'unrestrict'}:${target.alias}`)} />
                {live.targets!.length > 1 && <span className="truncate">{target.alias} {target.app}</span>}
                <span className="shrink-0">{t('computer.restrict')}</span>
              </label>
            ))}
          </div>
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
