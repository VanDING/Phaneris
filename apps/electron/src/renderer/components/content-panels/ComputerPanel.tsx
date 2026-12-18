import { useEffect, useRef, useState } from 'react'
import { useAtomValue } from 'jotai'
import { useTranslation } from 'react-i18next'
import { Activity, Check, Eye, Keyboard, Monitor, LocateFixed, PauseCircle, Play } from '@phaneris/ui/icons'
import { activeSessionIdAtom } from '@/atoms/active-session'
import { computerViewerAtom, useComputerWindow } from '@/hooks/useComputerWindow'
import { cn } from '@/lib/utils'
import type { WindowActivity, WindowGesture } from '../../../shared/computer-use'
import { PanelEmptyState } from './PanelEmptyState'

/** Feedback is a replay of the last delivered action, never a second input path. */
function Pointer({ gesture, click }: { gesture: WindowGesture; click: boolean }) {
  const tip = useRef<SVGGElement>(null)
  const ring = useRef<SVGCircleElement>(null)
  const { path, size: [width, height] } = gesture
  const [u, v] = path[path.length - 1]!
  const scale = Math.max(1, Math.max(width, height) / 760)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const duration = path.length > 1 ? 280 : 0
    const motion = duration ? tip.current?.animate(path.map(([x, y]) => ({
      transform: `translate(${(x - u) * width}px, ${(y - v) * height}px)`,
    })), { duration }) : undefined
    const pulse = ring.current?.animate([{ opacity: 0.9, transform: 'scale(0.3)' },
      { opacity: 0, transform: 'scale(1.5)' }], { duration: 430, delay: duration, easing: 'ease-out' })
    return () => { motion?.cancel(); pulse?.cancel() }
  }, [u, v, width, height, path])
  return (
    <svg aria-hidden viewBox={`0 0 ${width} ${height}`} className="pointer-events-none absolute inset-0 h-full w-full text-accent">
      <g transform={`translate(${u * width} ${v * height})`}>
        <g ref={tip}>
          <g transform={`scale(${scale})`} strokeWidth="var(--icon-stroke-width)">
            {click && <circle ref={ring} r="18" opacity="0" fill="none" stroke="currentColor" />}
            <path d="M0 0 4 21 9 14 18 12Z" fill="currentColor" stroke="var(--background)" strokeLinejoin="round" />
          </g>
        </g>
      </g>
    </svg>
  )
}

function LocalFrame({ sessionId, token, activity, gesture }: {
  sessionId: string; token: string; activity?: WindowActivity; gesture?: WindowGesture
}) {
  const { t } = useTranslation()
  const [frame, setFrame] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [size, setSize] = useState<{maxWidth: number; maxHeight: number}>()
  useEffect(() => {
    let disposed = false
    let pending = false
    let timer: number
    let revision = 0
    async function pull() {
      if (disposed || pending || document.hidden) return
      pending = true
      const version = revision
      const data = await window.computerUse?.frame(sessionId, token).catch(() => undefined)
      pending = false
      if (disposed || document.hidden) return
      if (version === revision) {
        setFrame(data)
        setFailed(!data)
      }
      timer = window.setTimeout(pull, data ? 125 : 1200)
    }
    function visibility() {
      revision++
      window.clearTimeout(timer)
      setFrame(undefined)
      if (!document.hidden) void pull()
    }
    void pull()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      disposed = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [sessionId, token])
  const ratio = gesture && Math.min(1, 1280 / Math.max(...gesture.size))
  const matches = gesture && ratio && size && Math.round(gesture.size[0] * ratio) === size.maxWidth &&
    Math.round(gesture.size[1] * ratio) === size.maxHeight
  return frame ? (
    <div className="relative h-full w-full" style={size}>
      <img alt={t('computer.preview')} draggable={false} src={`data:image/jpeg;base64,${frame}`}
        onLoad={({currentTarget: img}) => {
          if (size?.maxWidth !== img.naturalWidth || size.maxHeight !== img.naturalHeight)
            setSize({maxWidth: img.naturalWidth, maxHeight: img.naturalHeight})
        }}
        className="h-full w-full select-none object-contain" />
      {matches && activity && <Pointer key={activity.id} gesture={gesture} click={activity.action === 'click'} />}
    </div>
  ) : <span className="px-4 text-center text-label text-text-secondary">{failed ? t('computer.noFrame') : t('computer.connecting')}</span>
}

function Step({ step }: { step: WindowActivity }) {
  const { t, i18n } = useTranslation()
  const { action, status } = step
  const Icon = action === 'observe' || action === 'list' ? Eye
    : ['fill', 'append', 'type', 'press', 'clear', 'hotkey'].includes(action) ? Keyboard : LocateFixed
  const label = {
    observe: t('computer.observe'), list: t('computer.list'), click: t('computer.click'), drag: t('computer.drag'),
    drag_to: t('computer.effect.drag'), drop_files: t('computer.drop'), launch: t('computer.effect.launch'),
    activate: t('computer.activate'), type: t('computer.effect.fill'), fill: t('computer.effect.fill'),
    append: t('computer.effect.append'), clear: t('computer.clear'), press: t('computer.press'),
    hotkey: t('computer.hotkey'), scroll: t('computer.scroll'), elevate: t('computer.effect.elevate'),
  }[action]
  const result = {
    verified: t('computer.verified'), observed: t('computer.observed'), delivered: t('computer.delivered'),
    stale: t('computer.stale'), focus: t('computer.focus'), refused: t('computer.refused'),
    running: t('computer.running'), unknown: t('computer.effect.unknown'),
  }[status]
  return (
    <li className="flex min-w-0 items-center gap-2 py-1.5 text-label">
      <time className="shrink-0 text-meta tabular-nums text-text-secondary">
        {new Date(step.time).toLocaleTimeString(i18n.language, { hour12: false })}
      </time>
      <Icon aria-hidden className="h-3.5 w-3.5 shrink-0 text-text-secondary" />
      <span className="min-w-0 flex-1 truncate">{label} {step.target}</span>
      <span className={status === 'verified' ? 'flex items-center gap-1 text-success-text'
        : ['refused', 'focus', 'unknown', 'stale'].includes(status) ? 'text-info-text' : 'text-text-secondary'}>
        {status === 'verified' && <Check aria-hidden className="h-3.5 w-3.5" />}{result}
      </span>
    </li>
  )
}

export function ComputerPanel({ sessionId }: { sessionId?: string }) {
  const { t } = useTranslation()
  const viewer = useAtomValue(computerViewerAtom)
  const active = useAtomValue(activeSessionIdAtom)
  const state = useComputerWindow(sessionId)
  const [hidden, setHidden] = useState(false)
  if (!sessionId || active !== sessionId || !viewer || viewer.sessionId !== sessionId || state?.turn !== viewer.turn) {
    return <PanelEmptyState title={t('computer.noTarget')} />
  }
  const paused = state.phase === 'paused'
  const current = state.activity?.at(-1)
  const preview = state.preview
  const button = 'craft-control craft-focus inline-flex h-control-md items-center gap-1 rounded-shape-md px-2 text-label hover:bg-foreground/5'
  const control = (name: 'pause' | 'resume' | 'release' | 'stop') => void window.computerUse?.control(sessionId, name)
  return (
    <div className="flex h-full min-h-0 flex-col" data-computer-panel>
      <header className="flex items-center gap-2 px-4 py-2 text-label">
        <Monitor className="h-4 w-4 shrink-0 text-accent" aria-hidden />
        <span className="min-w-0 flex-1 truncate font-medium">{preview ? `${preview.app} · ${preview.alias}` : state.app}</span>
        <span role="status" className="text-text-secondary">
          {paused ? t('computer.paused') : state.waiting ? t('computer.waiting')
            : state.foreground ? t('computer.foreground') : state.write && !preview?.readOnly ? t('computer.operate') : t('computer.read')}
        </span>
      </header>
      <div className="flex min-h-0 flex-1 items-center justify-center bg-muted p-3">
        {preview && !hidden
          ? <LocalFrame key={preview.token} token={preview.token} sessionId={sessionId} activity={current}
              gesture={current?.target === preview.alias ? state.gesture : undefined} />
          : <span className="px-4 text-center text-label text-text-secondary">
              {paused ? t('computer.paused') : hidden ? t('computer.hidden') : t('computer.noTarget')}
            </span>}
      </div>
      <div className="flex items-center gap-2 border-b border-border/60 px-4 py-1.5 text-meta text-text-secondary">
        <span className="min-w-0 flex-1">{t('computer.localPreview')}</span>
        <button type="button" className={button} onClick={() => setHidden(v => !v)}>
          {hidden ? t('computer.show') : t('computer.hide')}
        </button>
      </div>
      <section className="flex max-h-[34%] min-h-0 flex-col px-4 py-2">
        <h3 className="flex items-center gap-2 py-1 text-label font-medium">
          <Activity aria-hidden className="h-3.5 w-3.5" />{t('computer.steps')}
        </h3>
        {current ? <ol className="min-h-0 overflow-y-auto">
          {state.activity?.slice().reverse().map(step => <Step key={step.id} step={step} />)}
        </ol> : <p className="py-2 text-label text-text-secondary">{t('computer.ready')}</p>}
      </section>
      {(paused || state.phase === 'active') && (
        <footer className="flex flex-wrap items-center gap-2 border-t border-border/60 px-3 py-2">
          <button type="button" className={button} onClick={() => control(paused ? 'resume' : 'pause')}>
            {paused ? <Play aria-hidden className="h-3.5 w-3.5" /> : <PauseCircle aria-hidden className="h-3.5 w-3.5" />}
            {paused ? t('computer.resume') : t('computer.pause')}
          </button>
          <button type="button" className={button} onClick={() => control('release')}>{t('computer.takeOver')}</button>
          <button type="button" className={cn(button, 'ml-auto text-destructive-text')} onClick={() => control('stop')}>
            {t('computer.stop')}
          </button>
        </footer>
      )}
    </div>
  )
}
