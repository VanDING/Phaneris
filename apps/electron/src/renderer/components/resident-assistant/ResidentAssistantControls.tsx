import * as React from 'react'
import { createPortal } from 'react-dom'
import { useAtom, useAtomValue } from 'jotai'
import { useTranslation } from 'react-i18next'
import { PanelRight } from 'lucide-react'
import { PreviewHeaderIconButton } from '@phaneris/ui'
import type { ResolvedArtifact } from '@phaneris/shared/artifacts'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { FocusBoard } from './FocusBoard'
import { residentNavigationAtom, residentTaskPanelsAtom } from './resident-navigation'
import './resident-assistant.css'

const FilePreview = React.lazy(() => import('@/components/content-panels/FilePreviewContent').then(module => ({ default: module.FilePreviewContent })))

export function ResidentAssistantControls({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation()
  const [panels, setPanels] = useAtom(residentTaskPanelsAtom)
  const presentation = useAtomValue(residentNavigationAtom)
  const panel = panels[workspaceId]
  const visible = presentation?.workspaceId === workspaceId && presentation.open
  const open = !!panel?.open && visible
  const [preview, setPreview] = React.useState<ResolvedArtifact>()
  const trigger = React.useRef<HTMLButtonElement>(null)
  const wasOpen = React.useRef(false)
  const [host, setHost] = React.useState<HTMLElement | null>(null)

  React.useLayoutEffect(() => {
    if (open) setHost(trigger.current?.closest<HTMLElement>('.resident-surface') ?? null)
  }, [open])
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
  const selectTask = (taskId?: string) => setPanels(current => ({ ...current, [workspaceId]: { open: true, taskId } }))

  return <>
    <PreviewHeaderIconButton ref={trigger} data-testid="resident-details-trigger"
      tooltip={t('residentAssistant.summary.title')} aria-label={t('residentAssistant.summary.title')}
      aria-expanded={open} aria-controls={open ? 'resident-work-panel' : undefined}
      onClick={() => setOpen(!open)}><PanelRight className="size-4" /></PreviewHeaderIconButton>
    {open && host && createPortal(<>
      <div className="resident-sheet-scrim" aria-hidden="true" onClick={() => setOpen(false)} />
      <aside id="resident-work-panel" data-testid="resident-work-panel" aria-labelledby="resident-work-panel-title" className="resident-task-panel">
        <FocusBoard key={workspaceId} workspaceId={workspaceId} surface="dock"
          selection={{ taskId: panel.taskId, onChange: selectTask }} onClose={() => setOpen(false)} onPreview={setPreview} />
      </aside>
    </>, host)}
    <ResidentArtifactPreview preview={open ? preview : undefined} onClose={() => setPreview(undefined)} />
  </>
}

export function ResidentArtifactPreview({ preview, onClose }: { preview?: ResolvedArtifact; onClose(): void }) {
  const { t } = useTranslation()
  return <Dialog open={!!preview} onOpenChange={next => { if (!next) onClose() }}>
      <DialogContent className="resident-deliverable-preview sm:max-w-5xl" data-testid="resident-deliverable-preview">
        <DialogHeader><DialogTitle>{preview?.artifact.title}</DialogTitle><DialogDescription>{t('residentAssistant.panel.previewHint')}</DialogDescription></DialogHeader>
        {preview && <React.Suspense fallback={<p role="status">{t('residentAssistant.loading')}</p>}>
          <FilePreview filePath={preview.activePath ?? preview.artifact.sourcePath} mimeType={preview.artifact.mimeType}
            fileSize={preview.artifact.revisions.find(revision => revision.id === preview.viewedRevision)?.size} />
        </React.Suspense>}
      </DialogContent>
  </Dialog>
}
