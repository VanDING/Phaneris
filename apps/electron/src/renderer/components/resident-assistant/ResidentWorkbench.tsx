import { useEffect, useRef } from 'react'
import { useSetAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { ChevronRight, ListTodo, FolderTree, Maximize2, Minimize2 } from '@phaneris/ui/icons'
import { SurfaceFrame } from '@/components/app-shell/SurfaceFrame'
import { WorkbenchTabStrip } from '@/components/app-shell/WorkbenchTabStrip'
import { SessionHeaderIconButton } from '@/components/app-shell/SessionHeaderIconButton'
import { FileReader } from '@/components/content-panels/FileReader'
import { FilesPanel } from '@/components/content-panels/FilesPanel'
import { useAppShellContext } from '@/context/AppShellContext'
import { chatFocusRequestAtom } from '@/atoms/content-panel-ui'
import type { ReaderStack } from '@/atoms/file-reader'
import { navigate, routes } from '@/lib/navigate'
import { FocusBoard } from './FocusBoard'
import type { OutputSource } from './task-panel-outputs'
import { residentFilesViewAtom, updateResidentDockAtom, type ResidentDock } from './resident-navigation'

export function ResidentWorkbench({ workspaceId, sessionId, dock, compact, reader, onToggleWidth, focused, onSelect }: {
  workspaceId: string; sessionId: string; dock: ResidentDock; compact: boolean; reader?: ReaderStack; onToggleWidth(): void
  focused: boolean; onSelect(): void
}) {
  const { t } = useTranslation()
  const { onOpenFile, onOpenUrl } = useAppShellContext()
  const update = useSetAtom(updateResidentDockAtom)
  const focusMessage = useSetAtom(chatFocusRequestAtom)
  const content = useRef<HTMLDivElement>(null)
  const files = dock.activeItem === 'files'
  const reading = files && !!reader
  const tasksLabel = t('residentAssistant.summary.title')
  const filesLabel = t('contentPanel.button.files')
  const collapse = () => update(workspaceId, { open: false, expanded: false })
  const selectTask = (taskId?: string, tab: 'tasks' | 'files' = 'tasks') => update(workspaceId, { open: true, activeItem: 'tasks', taskId, tab })
  const openSource = (source: OutputSource) => {
    if (source.kind === 'task') { selectTask(source.taskId); return }
    if (source.kind === 'worker') navigate(routes.view.allSessions(source.sessionId))
    else if (compact) collapse()
    focusMessage({ sessionId: source.sessionId, nonce: Date.now(), ...(source.kind === 'worker' ? { messageId: source.messageId } : { turnId: source.turnId }) })
  }
  useEffect(() => {
    const pane = content.current
    if (compact && !reading && pane && !pane.contains(document.activeElement)) pane.focus({ preventScroll: true })
  }, [compact, reading])
  const tabs = <WorkbenchTabStrip activeId={files ? 'resident-files' : 'resident-tasks'}
    items={[{ id: 'resident-tasks', icon: ListTodo, label: tasksLabel }, { id: 'resident-files', icon: FolderTree, label: filesLabel }]}
    onActivate={id => update(workspaceId, { activeItem: id === 'resident-files' ? 'files' : 'tasks' })}>
    {!reading && <>
      {!compact && <SessionHeaderIconButton tooltip={t(dock.expanded ? 'contentPanel.restore' : 'contentPanel.expand')} onClick={onToggleWidth}>
        {dock.expanded ? <Minimize2 /> : <Maximize2 />}
      </SessionHeaderIconButton>}
      <SessionHeaderIconButton tooltip={t('contentPanel.collapse')} onClick={collapse}><ChevronRight /></SessionHeaderIconButton>
    </>}
  </WorkbenchTabStrip>
  const keepFiles = files && !reader || reader?.returnResident?.open && reader.returnResident.activeItem === 'files'
  return <SurfaceFrame id="resident-context" label={files ? filesLabel : tasksLabel} isFocusedPanel={focused} onPointerDown={onSelect}
    isOnly={compact || dock.expanded} isAtLeftEdge={compact || dock.expanded} isAtRightEdge isCompact={compact} header={tabs}>
    <div ref={content} id="resident-workbench" tabIndex={-1} className="h-full min-h-0 focus:outline-none">
      <div id="resident-work-panel" data-testid="resident-work-panel" hidden={files} className="flex h-full min-h-0">
        <FocusBoard workspaceId={workspaceId} sessionId={sessionId} surface="dock"
          selection={{ ...dock, onChange: selectTask }} onOpenSource={openSource} />
      </div>
      {keepFiles && <div hidden={!files || !!reader} className="h-full"><FilesPanel sessionId={sessionId} viewAtom={residentFilesViewAtom} /></div>}
      {reader && <div hidden={!files} className="h-full">
        <FileReader stack={reader} expanded={!!dock.expanded} onToggleExpand={compact ? undefined : onToggleWidth}
          onOpenFile={onOpenFile} onOpenUrl={onOpenUrl} />
      </div>}
    </div>
  </SurfaceFrame>
}
