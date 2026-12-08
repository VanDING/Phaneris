import * as React from 'react'
import { createPortal } from 'react-dom'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { PanelRight } from '@phaneris/ui/icons'
import { SessionHeaderIconButton } from '@/components/app-shell/SessionHeaderIconButton'
import { chatFocusRequestAtom } from '@/atoms/content-panel-ui'
import { navigate, routes } from '@/lib/navigate'
import type { OutputSource } from './task-panel-outputs'
import { FocusBoard } from './FocusBoard'
import { residentNavigationAtom, residentTaskPanelsAtom } from './resident-navigation'
import './resident-assistant.css'

export function ResidentAssistantControls({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation()
  const [panels, setPanels] = useAtom(residentTaskPanelsAtom)
  const presentation = useAtomValue(residentNavigationAtom)
  const setPresentation = useSetAtom(residentNavigationAtom)
  const focusMessage = useSetAtom(chatFocusRequestAtom)
  const panel = panels[workspaceId]
  const visible = presentation?.workspaceId === workspaceId && presentation.open
  const open = !!panel?.open && visible
  const trigger = React.useRef<HTMLButtonElement>(null)
  const panelElement = React.useRef<HTMLElement>(null)
  const wasOpen = React.useRef(false)
  const [host, setHost] = React.useState<HTMLElement | null>(null)

  React.useLayoutEffect(() => {
    if (open) setHost(trigger.current?.closest<HTMLElement>('.resident-surface') ?? null)
  }, [open])
  React.useEffect(() => {
    const element = panelElement.current
    if (open && element && window.matchMedia('(max-width: 899px)').matches && !element.contains(document.activeElement)) {
      element.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true })
    }
  }, [open, host])
  React.useEffect(() => {
    const returnFocus = wasOpen.current && !open && visible
    wasOpen.current = open
    if (!returnFocus) return
    const frame = requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [open, visible])

  const setOpen = (value: boolean) => {
    setPanels(current => ({ ...current, [workspaceId]: { ...current[workspaceId], open: value } }))
  }
  const selectTask = (taskId?: string, tab: 'tasks' | 'files' = 'tasks') => setPanels(current => ({ ...current, [workspaceId]: { open: true, taskId, tab } }))
  const openSource = (source: OutputSource) => {
    if (source.kind === 'task') { selectTask(source.taskId); return }
    if (source.kind === 'worker') {
      setPresentation(current => current ? { ...current, open: false, closing: true, returnFocus: false } : null)
      navigate(routes.view.allSessions(source.sessionId))
    } else if (window.matchMedia('(max-width: 899px)').matches) setOpen(false)
    focusMessage({ sessionId: source.sessionId, nonce: Date.now(), ...(source.kind === 'worker' ? { messageId: source.messageId } : { turnId: source.turnId }) })
  }

  return <>
    <SessionHeaderIconButton ref={trigger} data-testid="resident-details-trigger"
      tooltip={t('residentAssistant.summary.title')} active={open}
      aria-expanded={open} aria-controls={open ? 'resident-work-panel' : undefined}
      onClick={() => setOpen(!open)}><PanelRight /></SessionHeaderIconButton>
    {open && host && createPortal(<>
      <div className="resident-sheet-scrim" aria-hidden="true" onClick={() => setOpen(false)} />
      <aside ref={panelElement} id="resident-work-panel" data-testid="resident-work-panel" aria-label={t('residentAssistant.summary.title')} className="resident-task-panel">
        <FocusBoard key={workspaceId} workspaceId={workspaceId} sessionId={presentation.sessionId} surface="dock"
          selection={{ ...panel, onChange: selectTask }} onClose={() => setOpen(false)} onOpenSource={openSource} />
      </aside>
    </>, host)}
  </>
}
