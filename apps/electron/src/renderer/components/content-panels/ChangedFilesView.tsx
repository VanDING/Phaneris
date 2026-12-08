import { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useAtom, useSetAtom } from 'jotai'
import { ChevronRight, GitCompareArrows } from '@phaneris/ui/icons'
import { computeChangeStats, createFileSections, type FileChange } from '@phaneris/ui'
import type { SessionFileNetChanges } from '@phaneris/shared/durable-runtime/file-change-evidence'
import { filesPanelFocusRequestAtom, updateWorkbenchFocusAtom } from '@/atoms/content-panel-ui'
import { openReaderAtom } from '@/atoms/file-reader'
import { useAppShellContext } from '@/context/AppShellContext'
import { getPathBasename } from '@/lib/platform'
import { PanelEmptyState } from './PanelEmptyState'

function ChangeRow({ path, changes, open }: { path: string; changes: FileChange[]; open(): void }) {
  const totals = changes.reduce((sum, change) => {
    if (change.error) return sum
    const stats = computeChangeStats(change)
    return { additions: sum.additions + stats.additions, deletions: sum.deletions + stats.deletions }
  }, { additions: 0, deletions: 0 })
  return <button type="button" onClick={open}
    className="craft-control craft-focus flex w-full items-center gap-3 rounded-shape-md px-3 py-2 text-start hover:bg-muted">
    <span className="min-w-0 flex-1 truncate text-body" title={path}>{getPathBasename(path)}</span>
    {totals.additions > 0 && <span className="text-meta tabular-nums text-success-text">+{totals.additions}</span>}
    {totals.deletions > 0 && <span className="text-meta tabular-nums text-destructive-text">−{totals.deletions}</span>}
    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
  </button>
}

export function ChangedFilesView({ sessionId, changes, netChanges }: {
  sessionId: string; changes: FileChange[]; netChanges?: SessionFileNetChanges | 'unavailable'
}) {
  const { t } = useTranslation()
  const { activeWorkspaceId } = useAppShellContext()
  const openReader = useSetAtom(openReaderAtom)
  const recordFocus = useSetAtom(updateWorkbenchFocusAtom)
  const [focus, setFocus] = useAtom(filesPanelFocusRequestAtom)
  const sections = useMemo(() => createFileSections(changes, true), [changes])
  const netFiles = typeof netChanges === 'object' ? netChanges.files : []

  useEffect(() => {
    if (!activeWorkspaceId || focus?.view !== 'changed' || focus.sessionId !== sessionId || !focus.changeId) return
    const match = changes.find(change => change.id === focus.changeId ||
      change.id.startsWith(focus.changeId + ':') || change.id.startsWith(focus.changeId + '-'))
    if (!match) return
    setFocus(null)
    recordFocus({ sessionId, source: 'files', changeId: match.id, filePath: match.filePath })
    openReader(activeWorkspaceId, { type: 'diff', changes, focusedChangeId: match.id, sessionId })
  }, [activeWorkspaceId, changes, focus, openReader, recordFocus, sessionId, setFocus])

  const open = (fileChanges: FileChange[]) => {
    if (!activeWorkspaceId) return
    const first = fileChanges[0]
    recordFocus({ sessionId, source: 'files', changeId: first?.id, filePath: first?.filePath })
    openReader(activeWorkspaceId, { type: 'diff', changes: fileChanges, sessionId })
  }
  if (!sections.length && !netFiles.length && netChanges !== 'unavailable') {
    return <PanelEmptyState title={t('contentPanel.diff.noChanges')}
      hint={t('contentPanel.diff.noChangesHint')} icon={<GitCompareArrows className="size-6" />} />
  }
  return <nav className="min-h-0 flex-1 space-y-4 overflow-auto p-3" aria-label={t('contentPanel.files.view.changed')}>
    {(netFiles.length > 0 || netChanges === 'unavailable') && <section aria-label={t('contentPanel.diff.net.title')}>
      <h3 className="px-3 pb-1 text-meta font-medium text-muted-foreground">{t('contentPanel.diff.net.title')}</h3>
      {(netChanges === 'unavailable' || netChanges?.limited) && <p className="px-3 text-meta text-muted-foreground" role="status">
        {t(netChanges === 'unavailable' ? 'contentPanel.diff.net.unavailable' : 'contentPanel.diff.net.limited')}
      </p>}
      <ul className="divide-y divide-border">
        {netFiles.map(file => <li key={file.path}>
          {file.status === 'changed' ? (() => {
            const net: FileChange[] = [{ id: 'net:' + file.path, filePath: file.path, toolType: 'Edit',
              original: file.before ?? '', modified: file.after }]
            return <ChangeRow path={file.path} changes={net} open={() => open(net)} />
          })() : <div className="flex items-center justify-between gap-3 px-3 py-2 text-body">
            <span className="min-w-0 truncate" title={file.path}>{getPathBasename(file.path)}</span>
            <span className="text-meta text-muted-foreground">
              {t(file.status === 'unchanged' ? 'contentPanel.diff.net.unchanged' : 'contentPanel.diff.net.unverified')}
            </span>
          </div>}
        </li>)}
      </ul>
    </section>}
    {sections.length > 0 && <section aria-label={t('contentPanel.diff.editActivity')}>
      <h3 className="px-3 pb-1 text-meta font-medium text-muted-foreground">{t('contentPanel.diff.editActivity')}</h3>
      <ul className="divide-y divide-border">
        {sections.map(section => <li key={section.key}><ChangeRow path={section.filePath}
          changes={section.changes} open={() => open(section.changes)} /></li>)}
      </ul>
    </section>}
  </nav>
}
