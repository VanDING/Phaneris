import * as React from 'react'
import { createPortal } from 'react-dom'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { ArrowRight, PanelRight } from '@phaneris/ui/icons'
import { SessionHeaderIconButton } from '@/components/app-shell/SessionHeaderIconButton'
import { chatFocusRequestAtom } from '@/atoms/content-panel-ui'
import { navigate, routes } from '@/lib/navigate'
import type { OutputSource, PanelPreview } from './task-panel-outputs'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { FocusBoard } from './FocusBoard'
import { residentNavigationAtom, residentTaskPanelsAtom } from './resident-navigation'
import './resident-assistant.css'

const FilePreview = React.lazy(() => import('@/components/content-panels/FilePreviewContent').then(module => ({ default: module.FilePreviewContent })))

export function ResidentAssistantControls({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation()
  const [panels, setPanels] = useAtom(residentTaskPanelsAtom)
  const presentation = useAtomValue(residentNavigationAtom)
  const setPresentation = useSetAtom(residentNavigationAtom)
  const focusMessage = useSetAtom(chatFocusRequestAtom)
  const panel = panels[workspaceId]
  const visible = presentation?.workspaceId === workspaceId && presentation.open
  const open = !!panel?.open && visible
  const [preview, setPreview] = React.useState<PanelPreview>()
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
    if (!value) setPreview(undefined)
    setPanels(current => ({ ...current, [workspaceId]: { ...current[workspaceId], open: value } }))
  }
  const selectTask = (taskId?: string, tab: 'tasks' | 'files' = 'tasks') => setPanels(current => ({ ...current, [workspaceId]: { open: true, taskId, tab } }))
  const openSource = (source: OutputSource) => {
    setPreview(undefined)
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
          selection={{ ...panel, onChange: selectTask }} onClose={() => setOpen(false)} onPreview={setPreview} onOpenSession={openSource} />
      </aside>
    </>, host)}
    <ResidentArtifactPreview preview={open && preview?.artifact.artifact.workspaceId === workspaceId ? preview : undefined} onOpenSource={openSource} onClose={() => setPreview(undefined)} />
  </>
}

export function ResidentArtifactPreview({ preview, onClose, onOpenSource }: { preview?: PanelPreview; onClose(): void; onOpenSource(source: OutputSource): void }) {
  const { t } = useTranslation()
  const resolved = preview?.artifact
  const entry = preview?.entry
  const source = entry?.source
  const revision = resolved?.artifact.revisions.find(item => item.id === resolved.viewedRevision)
  return <Dialog open={!!preview} onOpenChange={next => { if (!next) onClose() }}>
      <DialogContent className="resident-deliverable-preview sm:max-w-5xl" data-testid="resident-deliverable-preview">
        <DialogHeader><DialogTitle>{resolved?.artifact.title}</DialogTitle><DialogDescription>
          {entry && <>{t('residentAssistant.board.revision', { revision: entry.output.revision.slice(0, 8) })} · {t(entry.status === 'accepted' ? 'residentAssistant.tasks.stage.accepted' : entry.status === 'pending' ? 'residentAssistant.board.review' : 'residentAssistant.board.delivered')}</>}
        </DialogDescription>
        {source && <div className="focus-preview-source"><span>{t(source.kind === 'task' ? 'residentAssistant.board.owner' : 'residentAssistant.board.sourceChat')}</span>
          <button type="button" className="craft-control focus-source-link" onClick={() => onOpenSource(source)}>{source.kind === 'assistant' ? t('residentAssistant.board.direct') : source.title}<ArrowRight className="size-3" /></button></div>}
        </DialogHeader>
        {resolved?.activePath && <React.Suspense fallback={<p role="status">{t('residentAssistant.loading')}</p>}>
          <FilePreview filePath={resolved.activePath} mimeType={resolved.artifact.mimeType} fileSize={revision?.size} />
        </React.Suspense>}
      </DialogContent>
  </Dialog>
}
