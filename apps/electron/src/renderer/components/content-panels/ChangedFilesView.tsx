/**
 * ChangedFilesView - the Files panel's changed-files subview.
 *
 * Renders the session's file changes (Edit/Write activities) as a list grouped
 * by file, colored by diff kind (add / del / mix), with ±N line stats. Clicking
 * a file expands an embedded ShikiDiffViewer / UnifiedDiffViewer in the panel
 * (no overlay). Message loading is owned by the parent Files panel, so this
 * view only handles loaded changes and their empty state.
 *
 * Selected-file and scroll-focus state live in global atoms (content-panel-ui)
 * so the panel keeps identical state when expanded to fullscreen (Task 11).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LayoutGroup, motion, useReducedMotionConfig } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { useAtomValue, useSetAtom } from 'jotai'
import { FilePlus, PencilLine } from 'lucide-react'
import { ChevronRight, ChevronDown, Files, GitCompareArrows, ChevronsUp } from '@phaneris/ui/icons'
import { cn } from '@/lib/utils'
import { InlineExpand, usePlatform, UnifiedDiffViewer, type FileChange } from '@phaneris/ui'
import { ShikiDiffViewer } from '@/components/shiki/ShikiDiffViewer'
import { useTheme } from '@/hooks/useTheme'
import { PanelEmptyState } from './PanelEmptyState'
import { computeChangeStats, createFileSections } from '@phaneris/ui'
import { diffKindForSection, type DiffKind } from '@/lib/diff-kinds'
import { useDiffViewerSettings } from '@/lib/use-diff-viewer-settings'
import { changedFilesSelectedKeyBySessionAtom, filesPanelFocusRequestAtom, updateWorkbenchFocusAtom } from '@/atoms/content-panel-ui'
import { motionSpring } from '@phaneris/ui/motion'
import { useScrollBehavior } from '@phaneris/ui/scroll-intent'
import type { SessionFileNetChanges } from '@phaneris/shared/durable-runtime/file-change-evidence'

const KIND_DOTS: Record<DiffKind, string> = {
  add: 'bg-success',
  del: 'bg-destructive',
  mix: 'bg-info',
}

/** Localized label for a diff kind — used as the dot's tooltip (the visual
 *  encoding is the dot color; a text label was a third redundant channel). */
function diffKindLabel(kind: DiffKind, t: (key: string) => string): string {
  const key = kind === 'add' ? 'contentPanel.diff.add' : kind === 'del' ? 'contentPanel.diff.del' : 'contentPanel.diff.mix'
  return t(key)
}

function SectionStats({ changes }: { changes: import('@phaneris/ui').FileChange[] }) {
  let additions = 0
  let deletions = 0
  for (const change of changes) {
    if (change.error || (change.toolType === 'Write' && !change.unifiedDiff)) continue
    const stats = computeChangeStats(change)
    additions += stats.additions
    deletions += stats.deletions
  }
  if (additions === 0 && deletions === 0) return null
  return (
    <span className="shrink-0 text-meta font-medium tabular-nums">
      <span className="text-success-text">+{additions}</span>
      <span className="mx-0.5 text-text-secondary">/</span>
      <span className="text-destructive-text">-{deletions}</span>
    </span>
  )
}

const fileBaseName = (path: string): string => {
  const normalized = path.replace(/\\/g, '/')
  return normalized.slice(normalized.lastIndexOf('/') + 1) || path
}

export function ChangedFilesView({ sessionId, changes, netChanges }: {
  sessionId: string; changes: FileChange[]; netChanges?: SessionFileNetChanges | 'unavailable'
}) {
  const { t } = useTranslation()
  const { onOpenFileExternal } = usePlatform()
  const { isDark } = useTheme()
  const [viewerSettings, setViewerSettings] = useDiffViewerSettings()
  const [openNetFile, setOpenNetFile] = useState<string>()
  const reduceMotion = useReducedMotionConfig()
  // Focus requests arrive from ChatDisplay and other panels: an explicit jump
  // to a named change, softened by the shared reveal policy.
  const scrollBehavior = useScrollBehavior()

  const selectedKeyBySession = useAtomValue(changedFilesSelectedKeyBySessionAtom)
  const setSelectedKeyBySession = useSetAtom(changedFilesSelectedKeyBySessionAtom)
  const selectedKey = selectedKeyBySession[sessionId] ?? null
  const setSelectedKey = useCallback((key: string | null) => {
    setSelectedKeyBySession(current => ({ ...current, [sessionId]: key }))
  }, [sessionId, setSelectedKeyBySession])
  const updateWorkbenchFocus = useSetAtom(updateWorkbenchFocusAtom)
  const focusRequest = useAtomValue(filesPanelFocusRequestAtom)
  const setFocusRequest = useSetAtom(filesPanelFocusRequestAtom)
  const changeRefs = useRef(new Map<string, HTMLDivElement>())
  const sections = useMemo(() => createFileSections(changes, true), [changes])
  const totalStats = useMemo(() => {
    let additions = 0
    let deletions = 0
    for (const change of changes) {
      if (change.error || (change.toolType === 'Write' && !change.unifiedDiff)) continue
      const stats = computeChangeStats(change)
      additions += stats.additions
      deletions += stats.deletions
    }
    return { additions, deletions }
  }, [changes])

  const setChangeRef = useCallback((changeId: string, el: HTMLDivElement | null) => {
    if (el) changeRefs.current.set(changeId, el)
    else changeRefs.current.delete(changeId)
  }, [])

  // Consume a scroll-to-change request from ChatDisplay: open the containing
  // section, then scroll the change into view once rendered.
  useEffect(() => {
    if (!focusRequest || focusRequest.sessionId !== sessionId || focusRequest.view !== 'changed' || !focusRequest.changeId) return
    const { changeId } = focusRequest
    const matchingChange = sections
      .flatMap((section) => section.changes)
      .find((change) => (
        change.id === changeId
        || change.id.startsWith(`${changeId}:`)
        || change.id.startsWith(`${changeId}-`)
      ))
    const resolvedChangeId = matchingChange?.id ?? changeId
    const containing = sections.find((section) => section.changes.some((c) => c.id === resolvedChangeId))
    if (containing && selectedKey !== containing.key) {
      setSelectedKey(containing.key)
    }
    updateWorkbenchFocus({ sessionId, source: 'files', changeId: resolvedChangeId, filePath: containing?.filePath })
    const timer = setTimeout(() => {
      changeRefs.current.get(resolvedChangeId)?.scrollIntoView({ behavior: scrollBehavior('reveal'), block: 'start' })
    }, 120)
    setFocusRequest(null)
    return () => clearTimeout(timer)
  }, [sessionId, focusRequest, sections, selectedKey, setSelectedKey, setFocusRequest, updateWorkbenchFocus, scrollBehavior])

  // Review-specific controls live below the shared panel header so its centered
  // title and bound-session subtitle keep the same geometry as every other panel.
  //
  // The style toggle only ever changes what an expanded section renders, so it
  // is disabled while everything is collapsed and explains why. A section whose
  // diff has no deletions (a brand-new file) still renders in both styles, but
  // the split view shows the same single column, so it gets a hint instead of a
  // silently inert switch.
  const expandedSections = useMemo(
    () => sections.filter((section) => section.key === selectedKey),
    [sections, selectedKey],
  )
  const netFiles = typeof netChanges === 'object' ? netChanges.files : []
  const expandedNetFile = netFiles.find(file => file.path === openNetFile && file.status === 'changed')
  const styleSwitchable = expandedSections.length > 0 || !!expandedNetFile
  const styleEffective = !!expandedNetFile || expandedSections.some((section) => section.changes.some((change) => {
    if (change.error) return false
    if (change.unifiedDiff) return true
    return change.original.trim().length > 0
  }))
  const styleHint = !styleSwitchable
    ? t('contentPanel.diff.expandToStyle')
    : styleEffective
      ? undefined
      : t('contentPanel.diff.styleUnavailable')

  const toolbarActions = useMemo(() => {
    const styleButtons = (['unified', 'split'] as const).map((style) => (
      <button
        key={style}
        type="button"
        aria-pressed={viewerSettings.diffStyle === style}
        disabled={!styleSwitchable}
        title={styleHint}
        onClick={() => setViewerSettings({ diffStyle: style, disableBackground: viewerSettings.disableBackground })}
        className={cn(
          'relative isolate h-7 rounded-md px-2 text-label font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
          viewerSettings.diffStyle === style
            ? 'text-foreground'
            : 'text-muted-foreground hover:text-foreground',
          !styleSwitchable && 'cursor-not-allowed opacity-40 hover:text-muted-foreground',
        )}
      >
        {viewerSettings.diffStyle === style && (
          <motion.span
            layoutId="changed-files-diff-style"
            className="pointer-events-none absolute inset-0 z-component-content rounded-md border border-border/50 bg-background shadow-minimal"
            transition={motionSpring(reduceMotion, 'responsive')}
          />
        )}
        <span className="relative z-component-overlay">{style === 'unified' ? t('contentPanel.diff.styleUnified') : t('contentPanel.diff.styleSplit')}</span>
      </button>
    ))
    return (
      <div className="flex items-center gap-1.5">
        <LayoutGroup id="changed-files-diff-style">
          <div
            className="flex items-center rounded-lg border border-border/70 bg-foreground/[0.02] p-0.5"
            aria-disabled={!styleSwitchable}
          >
            {styleButtons}
          </div>
        </LayoutGroup>
        {styleHint && (
          <span className="hidden max-w-40 truncate text-micro text-text-secondary @min-[520px]/files:block" title={styleHint}>
            {styleHint}
          </span>
        )}
        <div className="border-l border-border/50 pl-1.5">
          <button
            type="button"
            aria-label={t('contentPanel.diff.collapseAll')}
            title={t('contentPanel.diff.collapseAll')}
            onClick={() => { setSelectedKey(null); setOpenNetFile(undefined) }}
            disabled={!selectedKey && !expandedNetFile}
            className="craft-control craft-focus flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
          >
            <ChevronsUp className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    )
  }, [viewerSettings, setViewerSettings, selectedKey, setSelectedKey, t, reduceMotion, styleSwitchable, styleHint, expandedNetFile])

  return (
    <div className="flex h-full min-h-0 flex-col">
      {(changes.length > 0 || netFiles.length > 0) && (
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border/50 bg-background px-2.5">
          <div
            className="flex min-w-0 items-center gap-2 text-meta font-medium tabular-nums text-muted-foreground @max-[420px]/panel:hidden"
            aria-label={`${t('contentPanel.diff.editActivity')}: ${sections.length}`}
            title={t('contentPanel.diff.editActivityHint')}
          >
            <span className="inline-flex items-center gap-1">
              <Files className="h-3.5 w-3.5" />
              {sections.length}
              <span className="hidden @min-[520px]/files:inline">{t('contentPanel.diff.editActivity')}</span>
            </span>
            {(totalStats.additions > 0 || totalStats.deletions > 0) && (
              <span className="inline-flex items-center gap-1.5">
                <span className="text-success-text">+{totalStats.additions}</span>
                <span className="text-destructive-text">-{totalStats.deletions}</span>
              </span>
            )}
          </div>
          <div className="ml-auto shrink-0">{toolbarActions}</div>
        </div>
      )}

      {changes.length === 0 && !netFiles.length && netChanges !== 'unavailable' ? (
        <PanelEmptyState
          title={t('contentPanel.diff.noChanges')}
          hint={t('contentPanel.diff.noChangesHint')}
          icon={<GitCompareArrows className="h-6 w-6" />}
        />
      ) : (
        <nav className="min-h-0 flex-1 overflow-y-auto bg-foreground/[0.02] p-2.5" aria-label={t('contentPanel.files.view.changed')}>
          {(netFiles.length > 0 || netChanges === 'unavailable') && <section className="mb-3 space-y-2" aria-label={t('contentPanel.diff.net.title')}>
            <h3 className="px-1 text-meta font-medium text-muted-foreground">{t('contentPanel.diff.net.title')}</h3>
            {(netChanges === 'unavailable' || netChanges?.limited) && <p className="px-1 text-meta text-muted-foreground" role="status">
              {t(netChanges === 'unavailable' ? 'contentPanel.diff.net.unavailable' : 'contentPanel.diff.net.limited')}
            </p>}
            <ul className="space-y-1">
              {netFiles.map(file => (
                <li key={file.path} className="overflow-hidden rounded-lg border border-border/70 bg-background/60">
                  {file.status === 'changed' ? <>
                    <button type="button" onClick={() => setOpenNetFile(current => current === file.path ? undefined : file.path)}
                      aria-expanded={openNetFile === file.path} className="craft-control craft-focus flex w-full items-center gap-2 px-3 py-2 text-left text-body hover:bg-foreground/[0.04]">
                      {openNetFile === file.path ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronRight className="size-3.5 shrink-0" />}
                      <span className="truncate" title={file.path}>{fileBaseName(file.path)}</span>
                    </button>
                    {openNetFile === file.path && <ShikiDiffViewer original={file.before ?? ''} modified={file.after} filePath={file.path}
                      diffStyle={viewerSettings.diffStyle} disableBackground={viewerSettings.disableBackground} disableFileHeader
                    />}
                  </> : <div className="flex items-center gap-2 px-3 py-2 text-body">
                    <span className="min-w-0 flex-1 truncate" title={file.path}>{fileBaseName(file.path)}</span>
                    <span className="shrink-0 text-meta text-muted-foreground">{t(file.status === 'unchanged' ? 'contentPanel.diff.net.unchanged' : 'contentPanel.diff.net.unverified')}</span>
                  </div>}
                </li>
              ))}
            </ul>
          </section>}
          <ul className="flex flex-col gap-2">
            {sections.map((section) => {
              const key = section.key
              const isOpen = selectedKey === key
              const kind = diffKindForSection(section)
              return (
                <li key={key} className={cn('break-inside-avoid overflow-hidden rounded-xl border border-border/70 bg-background/60 shadow-minimal', isOpen && 'border-border/70 bg-background/80')}>
                  <button
                    type="button"
                    onClick={() => setSelectedKey(isOpen ? null : key)}
                    className={cn(
                      'flex w-full items-center gap-2 px-3 py-2.5 text-left text-body outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                      isOpen && 'bg-foreground/[0.02]',
                    )}
                  >
                    {isOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    )}
                    {section.changes.some((c) => c.toolType === 'Write') ? (
                      <FilePlus className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <PencilLine className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', KIND_DOTS[kind])} title={diffKindLabel(kind, t)} />
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-medium" title={section.filePath}>{fileBaseName(section.filePath)}</span>
                    </span>
                    <SectionStats changes={section.changes} />
                  </button>

                  <InlineExpand isOpen={isOpen} className="border-t border-border/50">
                    <div className="flex flex-col gap-3 p-2">
                      {section.changes.map((change) => (
                        <div
                          key={change.id}
                          ref={(el) => setChangeRef(change.id, el)}
                          className="overflow-hidden rounded-lg border border-border/70 bg-background"
                          style={{
                            // Skip layout/highlight work for off-screen diffs;
                            // 600px intrinsic estimate keeps scrollbar stable.
                            contentVisibility: 'auto',
                            containIntrinsicSize: 'auto 600px',
                            minHeight: change.error ? undefined : 200,
                          }}
                        >
                          {change.error ? (
                            <div className="px-4 py-4">
                              <p className="text-body whitespace-pre-wrap break-words text-destructive">
                                {change.toolType} failed: {change.error}
                              </p>
                            </div>
                          ) : change.unifiedDiff ? (
                            <UnifiedDiffViewer
                              unifiedDiff={change.unifiedDiff}
                              filePath={change.filePath}
                              diffStyle={viewerSettings.diffStyle}
                              disableBackground={viewerSettings.disableBackground}
                              disableFileHeader={false}
                              onFileHeaderClick={onOpenFileExternal}
                              theme={isDark ? 'dark' : 'light'}
                            />
                          ) : (
                            <ShikiDiffViewer
                              original={change.original}
                              modified={change.modified}
                              filePath={change.filePath}
                              diffStyle={viewerSettings.diffStyle}
                              disableBackground={viewerSettings.disableBackground}
                              disableFileHeader={false}
                              onFileHeaderClick={onOpenFileExternal}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </InlineExpand>
                </li>
              )
            })}
          </ul>
        </nav>
      )}
    </div>
  )
}
