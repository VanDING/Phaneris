import { useEffect, useId, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useAtom, useSetAtom } from 'jotai'
import { ChevronDown, ChevronRight, ChevronsUp, GitCompareArrows } from '@phaneris/ui/icons'
import { computeChangeStats, createFileSections, type FileChange } from '@phaneris/ui'
import type { SessionFileNetChanges } from '@phaneris/shared/durable-runtime/file-change-evidence'
import { expandedChangesBySessionAtom, filesPanelFocusRequestAtom, updateWorkbenchFocusAtom } from '@/atoms/content-panel-ui'
import { useDiffViewerSettings, type ResolvedDiffViewerSettings } from '@/lib/use-diff-viewer-settings'
import { useScrollBehavior } from '@phaneris/ui/scroll-intent'
import { SessionHeaderIconButton } from '@/components/app-shell/SessionHeaderIconButton'
import { DiffStyleSwitch, FileChangeDiff } from './FileChangeDiff'
import { getPathBasename } from '@/lib/platform'
import { PanelEmptyState } from './PanelEmptyState'

function ChangeRow({ path, changes, expanded, onToggle, settings }: {
  path: string; changes: FileChange[]; expanded: boolean; onToggle(): void; settings: ResolvedDiffViewerSettings
}) {
  const id = useId()
  const totals = useMemo(() => changes.reduce((sum, change) => {
    if (change.error) return sum
    const stats = computeChangeStats(change)
    return { additions: sum.additions + stats.additions, deletions: sum.deletions + stats.deletions }
  }, { additions: 0, deletions: 0 }), [changes])
  const Chevron = expanded ? ChevronDown : ChevronRight
  return <li>
    <button type="button" aria-expanded={expanded} aria-controls={expanded ? id : undefined} onClick={onToggle}
      className="craft-control craft-focus flex w-full items-center gap-3 rounded-shape-md px-3 py-2 text-start hover:bg-muted">
      <span className="min-w-0 flex-1 truncate text-body" title={path}>{getPathBasename(path)}</span>
      {totals.additions > 0 && <span className="text-meta tabular-nums text-success-text">+{totals.additions}</span>}
      {totals.deletions > 0 && <span className="text-meta tabular-nums text-destructive-text">−{totals.deletions}</span>}
      <Chevron className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
    {expanded && <div id={id} className="min-w-0 divide-y divide-border/60">
      {changes.map(change => <div key={change.id} data-inline-change={change.id} className="overflow-x-auto">
        <FileChangeDiff change={change} settings={settings} />
      </div>)}
    </div>}
  </li>
}

export function ChangedFilesView({ sessionId, changes, netChanges }: {
  sessionId: string; changes: FileChange[]; netChanges?: SessionFileNetChanges | 'unavailable'
}) {
  const { t } = useTranslation()
  const [expandedBySession, setExpanded] = useAtom(expandedChangesBySessionAtom)
  const expanded = expandedBySession[sessionId] ?? []
  const [settings, setSettings] = useDiffViewerSettings()
  const list = useRef<HTMLElement>(null)
  const scrollBehavior = useScrollBehavior()
  const recordFocus = useSetAtom(updateWorkbenchFocusAtom)
  const [focus, setFocus] = useAtom(filesPanelFocusRequestAtom)
  const sections = useMemo(() => createFileSections(changes, true), [changes])
  const netFiles = useMemo(() => (typeof netChanges === 'object' ? netChanges.files : []).map(file => ({
    file, changes: file.status === 'changed' ? [{ id: 'net:' + file.path, filePath: file.path, toolType: 'Edit' as const,
      original: file.before ?? '', modified: file.after }] : undefined,
  })), [netChanges])

  useEffect(() => {
    if (focus?.view !== 'changed' || focus.sessionId !== sessionId || !focus.changeId) return
    const matches = (change: FileChange) => change.id === focus.changeId ||
      change.id.startsWith(focus.changeId + ':') || change.id.startsWith(focus.changeId + '-')
    const section = sections.find(section => section.changes.some(matches))
    const match = section?.changes.find(matches)
    if (!section || !match) return
    const key = 'edit:' + section.key
    if (!expandedBySession[sessionId]?.includes(key)) {
      setExpanded(current => ({ ...current, [sessionId]: [...(current[sessionId] ?? []), key] }))
      return
    }
    const row = list.current?.querySelector<HTMLElement>(`[data-inline-change="${CSS.escape(match.id)}"]`)
    row?.scrollIntoView({ behavior: scrollBehavior('reveal'), block: 'nearest' })
    setFocus(null)
    recordFocus({ sessionId, source: 'files', changeId: match.id, filePath: match.filePath })
  }, [sections, expandedBySession, focus, recordFocus, scrollBehavior, sessionId, setExpanded, setFocus])

  const toggle = (key: string, first: FileChange) => {
    if (!expanded.includes(key)) recordFocus({ sessionId, source: 'files', changeId: first.id, filePath: first.filePath })
    setExpanded(current => {
      const keys = current[sessionId] ?? []
      return { ...current, [sessionId]: keys.includes(key) ? keys.filter(item => item !== key) : [...keys, key] }
    })
  }
  if (!sections.length && !netFiles.length && netChanges !== 'unavailable') {
    return <PanelEmptyState title={t('contentPanel.diff.noChanges')}
      hint={t('contentPanel.diff.noChangesHint')} icon={<GitCompareArrows className="size-6" />} />
  }
  const showNet = netFiles.length > 0 || netChanges === 'unavailable'
  const styleControls = expanded.length > 0 && <div className="ml-auto flex items-center gap-1">
    <DiffStyleSwitch value={settings.diffStyle} onChange={diffStyle => setSettings({ ...settings, diffStyle })} />
    <SessionHeaderIconButton tooltip={t('contentPanel.diff.collapseAll')} onClick={() => setExpanded(current => ({ ...current, [sessionId]: [] }))}><ChevronsUp /></SessionHeaderIconButton>
  </div>
  return <nav ref={list} className="h-full min-h-0 space-y-4 overflow-auto p-3" aria-label={t('contentPanel.files.view.changed')}>
    {showNet && <section aria-label={t('contentPanel.diff.net.title')}>
      <div className="flex min-h-control-md items-center px-3"><h3 className="text-meta font-medium text-muted-foreground">{t('contentPanel.diff.net.title')}</h3>{styleControls}</div>
      {(netChanges === 'unavailable' || netChanges?.limited) && <p className="px-3 text-meta text-muted-foreground" role="status">
        {t(netChanges === 'unavailable' ? 'contentPanel.diff.net.unavailable' : 'contentPanel.diff.net.limited')}
      </p>}
      <ul className="divide-y divide-border">
        {netFiles.map(({ file, changes }) => changes ? <ChangeRow key={file.path} path={file.path} changes={changes}
          expanded={expanded.includes('net:' + file.path)} settings={settings} onToggle={() => toggle('net:' + file.path, changes[0]!)} />
          : <li key={file.path} className="flex items-center justify-between gap-3 px-3 py-2 text-body">
            <span className="min-w-0 truncate" title={file.path}>{getPathBasename(file.path)}</span>
            <span className="text-meta text-muted-foreground">
              {t(file.status === 'unchanged' ? 'contentPanel.diff.net.unchanged' : 'contentPanel.diff.net.unverified')}
            </span>
          </li>)}
      </ul>
    </section>}
    {sections.length > 0 && <section aria-label={t('contentPanel.diff.editActivity')}>
      <div className="flex min-h-control-md items-center px-3"><h3 className="text-meta font-medium text-muted-foreground">{t('contentPanel.diff.editActivity')}</h3>{!showNet && styleControls}</div>
      <ul className="divide-y divide-border">
        {sections.map(section => <ChangeRow key={section.key} path={section.filePath} changes={section.changes}
          expanded={expanded.includes('edit:' + section.key)} settings={settings} onToggle={() => toggle('edit:' + section.key, section.changes[0]!)} />)}
      </ul>
    </section>}
  </nav>
}
