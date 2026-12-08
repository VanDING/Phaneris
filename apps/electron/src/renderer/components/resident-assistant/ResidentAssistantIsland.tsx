import { fileReaderAtom } from '@/atoms/file-reader'
import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { useAtomValue, useStore } from 'jotai'
import { ChevronDown } from '@phaneris/ui/icons'
import { toast } from '@phaneris/ui/ui/toast'
import type { OutputSource } from './task-panel-outputs'
import { chatFocusRequestAtom } from '@/atoms/content-panel-ui'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { upsertSessionMetadataAtom } from '@/atoms/sessions'
import { useTheme } from '@/context/ThemeContext'
import { navigate, routes } from '@/lib/navigate'
import { ResidentPixelField } from './ResidentPixelField'
import { FocusBoard } from './FocusBoard'
import { residentNavigationAtom, residentOriginAtom, residentReturnFocusAtom, residentTaskPanelsAtom } from './resident-navigation'
import { useResidentSnapshot } from './useResidentSnapshot'
import './resident-assistant.css'

export function ResidentAssistantIsland() {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const store = useStore()
  const [expanded, setExpanded] = React.useState(false)
  const [hovered, setHovered] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const snapshot = useResidentSnapshot(expanded)
  const presentation = useAtomValue(residentNavigationAtom)
  const surfaceOpen = !!presentation?.open && presentation.workspaceId === snapshot.workspaceId
  const returnFocus = useAtomValue(residentReturnFocusAtom)
  const button = React.useRef<HTMLButtonElement>(null)
  const card = React.useRef<HTMLDivElement>(null)
  const intent = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const close = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const opening = React.useRef(false)
  const suppressFocusPeek = React.useRef(false)
  const returnFocusOnClose = React.useRef(false)
  const latestWorkspace = React.useRef(snapshot.workspaceId)
  latestWorkspace.current = snapshot.workspaceId
  const peekId = React.useId()

  const dismiss = React.useCallback(() => {
    clearTimeout(intent.current)
    clearTimeout(close.current)
    setExpanded(false)
  }, [])
  const reveal = (delay: number) => {
    if (surfaceOpen) return
    clearTimeout(close.current)
    clearTimeout(intent.current)
    intent.current = setTimeout(() => setExpanded(true), delay)
  }
  const leave = (next: EventTarget | null) => {
    clearTimeout(intent.current)
    if (next instanceof Node && (button.current?.contains(next) || card.current?.contains(next))) return
    clearTimeout(close.current)
    close.current = setTimeout(() => {
      if (store.get(fileReaderAtom)?.pages.length) return
      if (button.current === document.activeElement || card.current?.contains(document.activeElement)) return
      setExpanded(false)
    }, 180)
  }

  React.useEffect(() => {
    dismiss()
    setHovered(false)
    return () => { clearTimeout(intent.current); clearTimeout(close.current) }
  }, [snapshot.workspaceId, dismiss])

  React.useEffect(() => {
    if (!returnFocus) return
    const frame = requestAnimationFrame(() => {
      suppressFocusPeek.current = true
      button.current?.focus({ preventScroll: true })
      suppressFocusPeek.current = false
    })
    return () => cancelAnimationFrame(frame)
  }, [returnFocus])
  React.useLayoutEffect(() => {
    const trigger = button.current
    if (!trigger) return
    const measure = () => {
      const { left, top, width, height } = trigger.getBoundingClientRect()
      store.set(residentOriginAtom, { left, top, width, height })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(trigger)
    window.addEventListener('resize', measure)
    measure()
    return () => { observer.disconnect(); window.removeEventListener('resize', measure) }
  }, [store])

  async function open(taskPanel?: { taskId?: string }) {
    if (!snapshot.workspaceId || opening.current) return
    const presentation = store.get(residentNavigationAtom)
    if (presentation?.open && presentation.workspaceId === snapshot.workspaceId) {
      dismiss()
      store.set(residentNavigationAtom, { ...presentation, open: false, closing: true, returnFocus: true })
      return
    }
    if (!snapshot.connected) return
    opening.current = true
    setBusy(true)
    dismiss()
    const workspaceId = snapshot.workspaceId
    try {
      const session = await window.electronAPI.getResidentAssistantMetadata(workspaceId)
      if (latestWorkspace.current !== workspaceId) return
      store.set(upsertSessionMetadataAtom, session)
      if (taskPanel) store.set(residentTaskPanelsAtom, current => ({ ...current, [workspaceId]: { open: true, ...taskPanel } }))
      navigate(routes.view.allSessions(session.id))
    } catch (error) { toast.error(t('residentAssistant.openError'), { description: String(error) }) }
    finally { opening.current = false; setBusy(false) }
  }

  const availability = t(`residentAssistant.status.${snapshot.availability}`)
  const taskStatus = !snapshot.error && snapshot.taskStage ? t(`residentAssistant.tasks.stage.${snapshot.taskStage}`) : undefined
  const status = !snapshot.connected || !snapshot.workspaceId ? availability
    : snapshot.pendingCount ? t('residentAssistant.status.needsDecision')
    : taskStatus ?? (snapshot.error ? t('residentAssistant.status.unavailable') : availability)
  const pending = t('residentAssistant.pendingCount', { count: snapshot.pendingCount })
  const statusDetails = [...new Set([availability, status, ...(snapshot.pendingCount ? [pending] : [])])].join(' · ')
  const openConversation = async (sessionId: string) => {
    dismiss()
    if (sessionId !== snapshot.resident?.id) { navigate(routes.view.allSessions(sessionId)); return }
    const workspaceId = snapshot.workspaceId
    if (workspaceId && window.matchMedia('(max-width: 899px)').matches) {
      store.set(residentTaskPanelsAtom, current => ({ ...current, [workspaceId]: { ...current[workspaceId], open: false } }))
    }
    await open()
  }
  const openSource = async (source: OutputSource) => {
    if (source.kind === 'task') { await open({ taskId: source.taskId }); return }
    await openConversation(source.sessionId)
    if (latestWorkspace.current === snapshot.workspaceId) store.set(chatFocusRequestAtom, { sessionId: source.sessionId, nonce: Date.now(),
      ...(source.kind === 'assistant' ? { turnId: source.turnId } : { messageId: source.messageId }) })
  }
  return <><Popover open={expanded} onOpenChange={open => { if (!open && !store.get(fileReaderAtom)?.pages.length) dismiss() }}>
    <div className="resident-entry titlebar-no-drag" data-resident-mode={isDark ? 'dark' : 'light'} data-peeking={expanded || hovered}>
      <PopoverAnchor asChild>
        <button ref={button} type="button" className="craft-control resident-island" data-testid="resident-brand-entry"
          aria-label={`${t(surfaceOpen ? 'residentAssistant.backToWork' : 'residentAssistant.open')} · Phaneris ${statusDetails}`} aria-busy={busy}
          aria-disabled={!snapshot.workspaceId || (!snapshot.connected && !surfaceOpen) || busy} aria-haspopup="dialog" aria-expanded={expanded || surfaceOpen} aria-controls={surfaceOpen ? 'resident-assistant-surface' : expanded ? peekId : undefined}
          onClick={() => void open()}
          onPointerEnter={event => { if (event.pointerType !== 'touch') { setHovered(true); reveal(120) } }}
          onPointerLeave={event => { setHovered(false); leave(event.relatedTarget) }}
          onPointerDown={() => clearTimeout(intent.current)}
          onFocus={event => { if (!suppressFocusPeek.current && event.currentTarget.matches(':focus-visible')) reveal(0) }}
          onBlur={event => leave(event.relatedTarget)}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              dismiss()
              const ws = snapshot.workspaceId
              if (surfaceOpen && ws && store.get(residentTaskPanelsAtom)[ws]?.open) {
                store.set(residentTaskPanelsAtom, panels => ({ ...panels, [ws]: { ...panels[ws], open: false } }))
              } else if (surfaceOpen) {
                store.set(residentNavigationAtom, current => current ? { ...current, open: false, closing: true, returnFocus: true } : null)
              }
            }
            if (event.key === 'Tab' && !event.shiftKey && expanded) {
              const action = card.current?.querySelector<HTMLButtonElement>('button:not([disabled])')
              if (action) { event.preventDefault(); action.focus() }
            }
          }}>
          <ResidentPixelField isDark={isDark} lifted={expanded || hovered} />
          <span className="resident-island-copy">
            <span className="resident-island-name text-label font-semibold">Phaneris<span className="resident-online" aria-hidden="true" /></span>
            <span className="resident-island-status text-meta" title={statusDetails}>{busy ? t('residentAssistant.loading') : status}</span>
          </span>
          {snapshot.pendingCount > 0 && <span className="resident-island-pending text-micro tabular-nums" data-pending>
            <span className="resident-pending-label">{t('residentAssistant.pending')}</span><b>{snapshot.pendingCount}</b>
          </span>}
          <ChevronDown className="resident-chevron size-3" aria-hidden="true" />
        </button>
      </PopoverAnchor>
    </div>
    <PopoverContent ref={card} id={peekId} aria-label={t('residentAssistant.board.currentTasks')} data-testid="resident-snapshot" data-resident-mode={isDark ? 'dark' : 'light'}
      className="resident-peek" sideOffset={12} collisionPadding={12} onOpenAutoFocus={event => event.preventDefault()}
      onCloseAutoFocus={event => {
        event.preventDefault()
        if (returnFocusOnClose.current) {
          store.set(residentReturnFocusAtom, value => value + 1)
          returnFocusOnClose.current = false
        }
      }} onEscapeKeyDown={() => { returnFocusOnClose.current = !!card.current?.contains(document.activeElement); dismiss() }}
      onInteractOutside={event => { if (event.target instanceof Node && button.current?.contains(event.target)) event.preventDefault() }}
      onPointerEnter={() => { clearTimeout(intent.current); clearTimeout(close.current) }} onPointerLeave={event => leave(event.relatedTarget)}
      onKeyDown={event => {
        const first = card.current?.querySelector('button:not([disabled])')
        if (event.key === 'Tab' && event.shiftKey && event.target === first) {
          event.preventDefault()
          button.current?.focus()
        }
      }}
      onFocusCapture={() => clearTimeout(close.current)} onBlurCapture={event => leave(event.relatedTarget)}>
      <div className="resident-peek-board" data-testid="resident-peek-board">
        {snapshot.workspaceId
          ? <FocusBoard key={snapshot.workspaceId} workspaceId={snapshot.workspaceId} sessionId={snapshot.resident?.id} surface="peek"
            activity={(snapshot.pendingCount || snapshot.current) && snapshot.activitySession ? {
              title: snapshot.question ?? snapshot.current ?? t('residentAssistant.board.direct'),
              status: snapshot.pendingCount ? pending : t('residentAssistant.summary.running'),
              open: () => { if (snapshot.activitySession) void openConversation(snapshot.activitySession) },
            } : undefined}
            onOpenTask={taskId => void open({ taskId })} onOpenSource={source => void openSource(source)} />
          : <dl className="resident-peek-rows text-label">
            <div><dt>{t('residentAssistant.currentWork')}</dt><dd data-testid="resident-current-work">{snapshot.loading ? t('residentAssistant.loading') : snapshot.error ? t('residentAssistant.status.unavailable') : snapshot.current ?? t('residentAssistant.noCurrentWork')}</dd></div>
            <div><dt>{t('residentAssistant.recentDelivery')}</dt><dd data-testid="resident-recent-delivery">{snapshot.loading ? t('residentAssistant.loading') : snapshot.error ? t('residentAssistant.status.unavailable') : t('residentAssistant.noWork')}</dd></div>
          </dl>}
      </div>
    </PopoverContent>
  </Popover></>
}
