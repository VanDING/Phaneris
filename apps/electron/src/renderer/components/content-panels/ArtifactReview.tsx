import * as React from 'react'
import { ArrowLeftRight, ChevronDown, ExternalLink } from '@phaneris/ui/icons'
import { ReadingFrame, useInitialFocus } from '@phaneris/ui'
import { toast } from '@phaneris/ui/ui/toast'
import { useTranslation } from 'react-i18next'
import { artifactRevision, resolveFileFormat } from '@phaneris/shared/artifacts/browser'
import type { ArtifactDraftRecovery } from '@phaneris/shared/artifacts'
import type { ReaderLocation } from '@phaneris/shared/protocol'
import { useArtifacts } from '@/hooks/useArtifacts'
import { getPathBasename } from '@/lib/platform'
import { ReaderFileActions } from './ReaderFileActions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ShikiDiffViewer } from '@/components/shiki/ShikiDiffViewer'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { confirmDialog } from '@/components/ConfirmDialogHost'
import { PanelEmptyState } from './PanelEmptyState'
import { FilePreviewContent, FilePreviewModes, type FilePreviewMode } from './FilePreviewContent'
import { ReaderHeader } from './ReaderHeader'
import { MarkdownArtifactEditor } from './MarkdownArtifactEditor'

export function ArtifactReview({ workspaceId: activeWorkspaceId, artifactId, revision, sessionId, onOpenFile, onOpenUrl, onOpenRevision, onOpenSource, sourceKind, location }: {
  location?: ReaderLocation
  workspaceId: string
  onOpenFile(path: string, sessionId?: string, relativeTo?: string): void
  onOpenUrl(url: string): void
  onOpenRevision(artifactId: string, revision?: string, sessionId?: string): void
  onOpenSource?(sessionId: string, turnId?: string): void
  sourceKind?: 'task' | 'chat'
  artifactId: string
  revision?: string
  sessionId?: string
}) {
  const { t } = useTranslation()
  const [showPdf, setShowPdf] = React.useState(false)
  const [mode, setMode] = React.useState<FilePreviewMode>(location?.line ? 'source' : 'preview')
  const [reviewedRevision, setReviewedRevision] = React.useState(revision)
  const artifactStore = useArtifacts(activeWorkspaceId ?? null, sessionId, artifactId, reviewedRevision)
  const resolved = artifactStore.artifacts[0]
  const artifact = resolved?.artifact
  const latestRevision = artifact ? artifactRevision(artifact) : null
  const activeRevision = resolved?.viewedRevision ?? latestRevision
  const historical = Boolean(activeRevision && activeRevision !== latestRevision)
  const activeSize = artifact?.revisions.find(item => item.id === activeRevision)?.size
  const [editing, setEditing] = React.useState(false)
  const [draftText, setDraftText] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [notice, setNotice] = React.useState<string>()
  const [showTarget, setShowTarget] = React.useState(false)
  const [copyName, setCopyName] = React.useState<string>()
  const [copyPath, setCopyPath] = React.useState<string>()
  const [target, setTarget] = React.useState<Awaited<ReturnType<typeof window.electronAPI.resolveFileTarget>>>()
  const [diff, setDiff] = React.useState<{ original: string; modified: string }>()
  const [expandedPath, setExpandedPath] = React.useState(false)
  const [previewReady, setPreviewReady] = React.useState<string>()
  const lease = React.useRef<{ id: string; revision: string; sessionId: string } | null>(null)
  const pendingRecovery = React.useRef<ArtifactDraftRecovery | null>(null)
  const recoveryTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const recoveryWrite = React.useRef(Promise.resolve())
  const [recoveryUnavailable, setRecoveryUnavailable] = React.useState(false)
  const mounted = React.useRef(false)
  const focusCopy = useInitialFocus<HTMLInputElement>()
  const copyNameId = React.useId()

  const flushRecovery = React.useCallback(() => {
    clearTimeout(recoveryTimer.current)
    const pending = pendingRecovery.current, current = lease.current
    pendingRecovery.current = null
    if (!current || !activeWorkspaceId || !pending) return recoveryWrite.current
    recoveryWrite.current = recoveryWrite.current.then(async () => {
      await window.electronAPI.accessArtifactDraftRecovery(activeWorkspaceId, current.sessionId, artifactId, current.id, pending)
      if (mounted.current) setRecoveryUnavailable(false)
    }).catch(() => { if (mounted.current) setRecoveryUnavailable(true) })
    return recoveryWrite.current
  }, [activeWorkspaceId, artifactId])

  const releaseLease = React.useCallback(async () => {
    const current = lease.current
    lease.current = null
    if (!current || !activeWorkspaceId) return
    await window.electronAPI.releaseArtifactLease(activeWorkspaceId, artifactId, current.id).catch(() => {
      // The lease expires if the transport disconnected while editing.
    })
  }, [activeWorkspaceId, artifactId])

  React.useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; void flushRecovery().then(releaseLease) }
  }, [flushRecovery, releaseLease])

  const run = async (operation: () => Promise<void>) => {
    setBusy(true)
    setNotice(undefined)
    try { await operation() } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : t('artifact.actionFailed'))
      void artifactStore.refresh()
    } finally { setBusy(false) }
  }

  const startEditing = () => run(async () => {
    if (!activeWorkspaceId) return
    const leased = await artifactStore.acquireLease(artifactId)
    const id = leased.artifact.lease?.id
    const base = leased.artifact.draftRevision
    if (!id || !base || !leased.editablePath) throw new Error(t('artifact.editLeaseFailed'))
    if (!mounted.current && activeWorkspaceId) {
      await window.electronAPI.releaseArtifactLease(activeWorkspaceId, artifactId, id)
      return
    }
    lease.current = { id, revision: base, sessionId: leased.artifact.sessionId }
    try {
      const [text, buffered] = await Promise.all([
        window.electronAPI.readFile(leased.editablePath),
        window.electronAPI.accessArtifactDraftRecovery(activeWorkspaceId, leased.artifact.sessionId, artifactId, id)
          .catch(() => { setRecoveryUnavailable(true); return null }),
      ])
      if (!mounted.current) return
      if (buffered && buffered.text !== text && buffered.revision !== base) {
        const restore = await confirmDialog({
          title: t('artifact.restoreTitle'),
          description: t('artifact.restoreDescription'),
          confirmLabel: t('artifact.restoreText'), variant: 'default',
        })
        if (!restore || !mounted.current) {
          await releaseLease()
          return
        }
      }
      setDraftText(buffered?.text ?? text)
      setEditing(true)
    } catch (cause) {
      await releaseLease()
      throw cause
    }
  })

  const updateDraftText = (text: string) => {
    setDraftText(text)
    if (!lease.current) return
    pendingRecovery.current = { revision: lease.current.revision, text }
    clearTimeout(recoveryTimer.current)
    recoveryTimer.current = setTimeout(() => { void flushRecovery() }, 250)
  }

  const saveDraft = async () => {
    const current = lease.current
    if (!current || !activeWorkspaceId) throw new Error(t('artifact.editLeaseFailed'))
    await flushRecovery()
    const saved = await artifactStore.apply(artifactId, {
      expectedRevision: current.revision, leaseId: current.id,
      operation: { type: 'set_text', text: draftText },
    })
    if (saved.artifact.draftRevision) current.revision = saved.artifact.draftRevision
    await window.electronAPI.accessArtifactDraftRecovery(activeWorkspaceId, current.sessionId, artifactId, current.id, null)
      .then(() => setRecoveryUnavailable(false), () => setRecoveryUnavailable(true))
    return saved
  }

  const cancelEditing = () => run(async () => {
    const current = lease.current
    if (!current || !activeWorkspaceId) throw new Error(t('artifact.editLeaseFailed'))
    pendingRecovery.current = null
    await flushRecovery()
    await window.electronAPI.accessArtifactDraftRecovery(activeWorkspaceId, current.sessionId, artifactId, current.id, null)
    setRecoveryUnavailable(false)
    setEditing(false)
    setReviewedRevision(undefined)
    await releaseLease()
    await artifactStore.refresh()
  })

  const submit = () => run(async () => {
    const saved = editing ? await saveDraft() : resolved
    const expected = saved?.artifact.draftRevision
    if (!expected) throw new Error(t('artifact.submitFailed'))
    const submitted = await artifactStore.submit(artifactId, expected, lease.current?.id)
    lease.current = null
    setEditing(false)
    setReviewedRevision(submitted.artifact.draftRevision ?? undefined)
    toast.success(t('artifact.readyForReview'))
  })

  const accept = () => run(async () => {
    if (!activeRevision) return
    setReviewedRevision(activeRevision)
    const result = await artifactStore.accept(artifactId, activeRevision)
    if (result.accepted) toast.success(t('artifact.accepted'))
    else if (result.reason === 'revision-changed') setNotice(t('artifact.reviewChanged'))
  })

  const discard = async () => {
    if (!await confirmDialog({ title: t('artifact.discardConfirm'), confirmLabel: t('artifact.discard') })) return
    await run(async () => {
      await artifactStore.discard(artifactId)
      lease.current = null
      setEditing(false)
    })
  }

  if (!resolved || !artifact) {
    return <section className="flex h-full min-h-0 flex-col" data-testid="artifact-review">
      <ReaderHeader title={t('artifact.review')} />
      <PanelEmptyState title={artifactStore.isLoading ? t('artifact.loading')
        : reviewedRevision ? t('artifact.versionUnavailable') : t('artifact.notFound')} />
      {!artifactStore.isLoading && <Button className="mx-auto my-3" variant="outline" size="sm"
        onClick={() => { if (reviewedRevision) setReviewedRevision(undefined); else void artifactStore.refresh() }}>
        {reviewedRevision ? t('artifact.viewLatest') : t('filePreview.retry')}
      </Button>}
    </section>
  }

  const status = artifact.status
  const reviewing = !historical && status === 'ready' && activeRevision !== null
  const conflict = !historical && status === 'conflict'
  const draft = !historical && status === 'draft'
  const accepted = !historical && status === 'accepted'
  const leaseActive = Boolean(artifact.lease && artifact.lease.expiresAt > Date.now() && artifact.lease.id !== lease.current?.id)
  const name = getPathBasename(artifact.sourcePath)
  const folder = getPathBasename(artifact.sourcePath.slice(0, -name.length).replace(/[\\/]+$/, ''))
  const sourceFormat = resolveFileFormat(artifact.sourcePath, artifact.mimeType)
  const nativePreview = sourceFormat.preview !== 'external' || ['audio', 'video'].includes(sourceFormat.artifactKind)
  const extracted = !nativePreview && artifact.previews.find(item => item.revision === activeRevision && item.path && item.kind === 'markdown')
  const pdf = sourceFormat.id === 'pdf' ? undefined
    : artifact.previews.find(item => item.revision === activeRevision && item.kind === 'pdf' && item.path)
  const pdfPath = !showTarget && showPdf ? pdf?.path : undefined
  const previewPath = pdfPath ?? (extracted ? extracted.path : resolved.activePath)
  const transferPath = showTarget ? target?.path : pdfPath ?? resolved.activePath
  const transferName = pdfPath ? name.replace(/\.[^.]+$/, '') + '.pdf' : name
  const validation = artifact.validation?.revision === activeRevision ? artifact.validation : undefined
  const hasDiagnostics = Boolean(validation?.errors.length || validation?.warnings.length)
  const canDiscard = !editing && !leaseActive && (draft || reviewing || conflict)
  const fullPath = showTarget ? target?.path : previewPath
  const previewMime = showTarget ? target?.mimeType : pdfPath ? 'application/pdf' : extracted ? undefined : artifact.mimeType

  const compare = () => run(async () => {
    if (showTarget) { setShowTarget(false); return }
    const file = await window.electronAPI.resolveFileTarget(artifact.sourcePath, artifact.sessionId)
    if (file.type !== 'file') throw new Error(t('artifact.targetUnavailable'))
    const textLimit = 256 * 1024
    if (sourceFormat.safeText && resolved.activePath && file.size <= textLimit && (activeSize ?? Infinity) <= textLimit) {
      const [original, modified] = await Promise.all([
        window.electronAPI.readFile(file.path), window.electronAPI.readFile(resolved.activePath),
      ])
      setDiff({ original, modified })
    } else {
      setDiff(undefined)
    }
    setTarget(file)
    setShowTarget(true)
  })
  const saveCopy = () => run(async () => {
    if (!activeWorkspaceId || !activeRevision || !copyName?.trim()) return
    const path = await window.electronAPI.saveArtifactCopy(activeWorkspaceId, artifactId, activeRevision, copyName.trim())
    setCopyName(undefined)
    setCopyPath(path)
  })
  const rebase = async () => {
    if (!activeWorkspaceId || !await confirmDialog({
      title: t('artifact.newDraftFromDisk'), description: t('artifact.newDraftFromDiskHelp'),
      confirmLabel: t('artifact.newDraftFromDisk'), variant: 'default',
    })) return
    await run(async () => {
      const { artifact: fresh } = await window.electronAPI.createArtifact(activeWorkspaceId, {
        sessionId: artifact.sessionId, kind: artifact.kind, mimeType: artifact.mimeType,
        title: artifact.title, sourcePath: artifact.sourcePath,
      })
      onOpenRevision(fresh.id, fresh.draftRevision ?? undefined, fresh.sessionId)
    })
  }

  return (
    <section className="flex h-full min-h-0 flex-col" aria-busy={busy} data-testid="artifact-review">
      <ReaderHeader title={artifact.title} subtitle={t(`artifact.status.${status}`) + (activeRevision ? ' · ' + activeRevision.slice(0, 8) : '')}>
        {!editing && !(showTarget && diff) && fullPath && <FilePreviewModes path={fullPath} mimeType={previewMime} mode={mode} onChange={setMode} />}
        <ReaderFileActions sourcePath={artifact.sourcePath} onCopyFailure={() => setExpandedPath(true)}
          revealPath={showTarget || accepted || status === 'current' ? artifact.sourcePath : undefined}
          file={!editing && transferPath ? { path: transferPath, name: transferName, mimeType: pdfPath ? 'application/pdf' : artifact.mimeType,
            size: showTarget ? target?.size : pdfPath ? undefined : activeSize, copy: !showTarget } : undefined}>
          {onOpenSource && <DropdownMenuItem onSelect={() => onOpenSource(artifact.sessionId, artifact.turnId)}>
            <ExternalLink />{t(sourceKind === 'task' ? 'residentAssistant.board.details' : 'trajectory.inspector.openChat')}
          </DropdownMenuItem>}
          {pdf && !editing && !showTarget && <DropdownMenuItem onSelect={() => setShowPdf(value => !value)}>
            {t(showPdf ? 'fileReader.showOriginal' : 'fileReader.matchingPdf')}
          </DropdownMenuItem>}
          {(reviewing || conflict || canDiscard) && <DropdownMenuSeparator />}
          {reviewing && <DropdownMenuItem disabled={busy} onSelect={() => void run(async () => { await artifactStore.revise(artifactId) })}>
            {t('artifact.revise')}
          </DropdownMenuItem>}
          {conflict && <DropdownMenuItem disabled={busy} onSelect={() => void rebase()}>{t('artifact.newDraftFromDisk')}</DropdownMenuItem>}
          {canDiscard && <DropdownMenuItem disabled={busy} onSelect={() => void discard()} variant="destructive">{t('artifact.discard')}</DropdownMenuItem>}
        </ReaderFileActions>
      </ReaderHeader>

      {(conflict || leaseActive || hasDiagnostics || extracted) && <div className="shrink-0 border-b border-border/60 px-3 py-2 text-meta text-text-secondary">
        {conflict && <p className="text-info-text">{t('artifact.conflictHelp')}</p>}
        {leaseActive && <p>{t(artifact.lease?.owner === 'agent' ? 'artifact.agentEditing' : 'artifact.userEditing')}</p>}
        {hasDiagnostics && validation && <details>
          <summary className="craft-control craft-focus cursor-pointer text-info-text">{t('artifact.validationWarnings')}</summary>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {validation.errors.map(message => <li key={message} className="text-destructive-text">{message}</li>)}
            {validation.warnings.map(message => <li key={message}>{message}</li>)}
          </ul>
        </details>}
        {extracted && <p>{t('artifact.extractedPreview')}</p>}
      </div>}
      <div className="@container/review min-h-0 flex-1 overflow-hidden">
        {editing && sourceFormat.preview === 'markdown' ? (
          <MarkdownArtifactEditor value={draftText} onChange={updateDraftText} readOnly={busy} />
        ) : editing ? (
          <textarea value={draftText} onChange={event => updateDraftText(event.target.value)} aria-label={t('artifact.edit')}
            readOnly={busy} spellCheck={false} className="craft-field-input craft-focus h-full w-full resize-none bg-background p-4 font-mono text-body" />
        ) : showTarget && diff ? (
          <ReadingFrame layout="viewer">
            <p className="shrink-0 border-b border-border/60 px-3 py-2 text-meta text-text-secondary">
              {t('artifact.diskFile')} → {t('artifact.status.draft')}
            </p>
            <div className="min-h-0 flex-1" data-testid="artifact-comparison">
              <ShikiDiffViewer original={diff.original} modified={diff.modified} filePath={artifact.sourcePath} diffStyle="unified" />
            </div>
          </ReadingFrame>
        ) : showTarget && target && previewPath ? (
          <div className="grid h-full min-h-0 grid-cols-1 divide-x divide-border/60 @min-[640px]/review:grid-cols-2" data-testid="artifact-comparison">
            <section className="hidden min-h-0 min-w-0 flex-col @min-[640px]/review:flex">
              <h3 className="border-b border-border/60 px-3 py-2 text-meta text-text-secondary">{t('artifact.status.draft')}</h3>
              <div className="min-h-0 flex-1">
                <FilePreviewContent filePath={previewPath} mode={mode} mimeType={artifact.mimeType} fileSize={activeSize}
                  readerSource={{ title: artifact.title, path: previewPath, artifactId, revision: activeRevision ?? undefined, sourceSessionId: artifact.sessionId }}
                  onRequestSource={() => setMode('source')} />
              </div>
            </section>
            <section className="flex min-h-0 min-w-0 flex-col">
              <h3 className="border-b border-border/60 px-3 py-2 text-meta text-text-secondary">{t('artifact.diskFile')}</h3>
              <div className="min-h-0 flex-1">
                <FilePreviewContent filePath={target.path} mode={mode} mimeType={target.mimeType} fileSize={target.size}
                  readerSource={{ title: getPathBasename(target.path), path: target.path, sourceSessionId: artifact.sessionId }}
                  onRequestSource={() => setMode('source')} />
              </div>
            </section>
          </div>
        ) : fullPath ? (
          <FilePreviewContent filePath={fullPath} mode={mode} sourcePath={artifact.sourcePath} sessionId={artifact.sessionId}
            location={location} onRequestSource={() => setMode('source')} readerSource={{ title: artifact.title, path: fullPath,
              artifactId: showTarget ? undefined : artifactId, revision: showTarget ? undefined : activeRevision ?? undefined, sourceSessionId: artifact.sessionId }}
            onFileClick={path => onOpenFile(path, artifact.sessionId, artifact.sourcePath)} onOpenUrl={onOpenUrl}
            mimeType={previewMime}
            fileSize={showTarget ? target?.size : pdfPath || extracted ? undefined : activeSize}
            onPreviewSettled={() => setPreviewReady(fullPath)} />
        ) : <PanelEmptyState title={t('artifact.previewUnavailable')} />}
      </div>

      <footer className="shrink-0 border-t border-border/60 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2 text-meta text-text-secondary">
          <span className="shrink-0">{t(historical || showTarget ? (showTarget ? 'artifact.diskFile' : 'artifact.historicalVersion')
            : accepted ? 'artifact.savedTo' : reviewing ? (artifact.baseRevision === null ? 'artifact.willCreate' : 'artifact.willUpdate')
            : 'artifact.destination')}</span>
          <button type="button" aria-expanded={expandedPath} onClick={() => setExpandedPath(value => !value)}
            className="craft-control craft-focus flex min-w-0 items-center gap-1 rounded-shape-sm text-left hover:text-foreground">
            <span className="truncate text-foreground" title={artifact.sourcePath}>{folder ? `${folder} / ${name}` : name}</span>
            <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
          </button>
        </div>
        {expandedPath && <p className="mt-1 break-all text-meta text-text-secondary">{artifact.sourcePath}</p>}
        {(notice || editing && recoveryUnavailable) && <p role="alert" className="mt-1 text-label text-destructive-text">
          {notice ?? t('artifact.draftRecoveryUnavailable')}
        </p>}
        {copyPath && <div className="mt-1 flex items-center gap-2">
          <p role="status" className="min-w-0 flex-1 truncate text-label text-success-text" title={copyPath} data-testid="artifact-copy-result">
            {t('artifact.copySaved', { path: getPathBasename(copyPath) })}
          </p>
          <Button size="compact" variant="ghost" onClick={() => onOpenFile(copyPath, artifact.sessionId)}>{t('artifact.view')}</Button>
        </div>}
        {copyName !== undefined && <form className="mt-2 space-y-1" onSubmit={event => { event.preventDefault(); void saveCopy() }}>
          <label className="block text-label" htmlFor={copyNameId}>{t('artifact.copyName')}</label>
          <Input ref={focusCopy} id={copyNameId} value={copyName} data-testid="artifact-copy-name"
            onChange={event => setCopyName(event.target.value)} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" type="button" disabled={busy} onClick={() => setCopyName(undefined)}>{t('common.cancel')}</Button>
            <Button size="sm" type="submit" disabled={busy || !copyName.trim()} data-testid="artifact-confirm-copy">{t('artifact.confirmCopy')}</Button>
          </div>
        </form>}
        {copyName === undefined && (editing || historical || reviewing || conflict || (draft && !leaseActive)) &&
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            {editing ? <>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void cancelEditing()}>{t('common.cancel')}</Button>
              <Button size="sm" variant="outline" disabled={busy} data-testid="artifact-save"
                onClick={() => void run(async () => { await saveDraft() })}>{t('artifact.saveDraft')}</Button>
              <Button size="sm" disabled={busy} data-testid="artifact-submit" onClick={() => void submit()}>{t('artifact.submit')}</Button>
            </> : historical ?
              <Button size="sm" variant="outline" disabled={busy} data-testid="artifact-view-latest"
                onClick={() => onOpenRevision(artifactId, latestRevision ?? undefined, artifact.sessionId)}>{t('artifact.viewLatest')}</Button>
              : reviewing ?
                <Button size="sm" disabled={busy || Boolean(previewPath && previewReady !== previewPath) || Boolean(artifactStore.error)}
                  data-testid="artifact-accept" onClick={() => void accept()}>
                  {t(artifact.baseRevision === null ? 'artifact.acceptSave' : 'artifact.acceptUpdate')}
                </Button>
                : conflict ? <>
                  <Button size="sm" variant="outline" disabled={busy} data-testid="artifact-compare" onClick={() => void compare()}>
                    <ArrowLeftRight className="size-3.5" />{t(showTarget ? 'artifact.viewDraft' : 'artifact.viewDisk')}
                  </Button>
                  <Button size="sm" disabled={busy} data-testid="artifact-save-copy" onClick={() => {
                    const dot = name.lastIndexOf('.')
                    const proposed = dot > 0
                      ? `${name.slice(0, dot)}${t('artifact.copySuffix')}${name.slice(dot)}`
                      : `${name}${t('artifact.copySuffix')}`
                    setNotice(undefined)
                    setCopyName(proposed)
                  }}>{t('artifact.saveCopy')}</Button>
                </> : <>
                  {artifact.capabilities.edit && <Button size="sm" variant="outline" disabled={busy} data-testid="artifact-edit"
                    onClick={() => void startEditing()}>{t('artifact.edit')}</Button>}
                  <Button size="sm" disabled={busy} data-testid="artifact-submit" onClick={() => void submit()}>{t('artifact.submit')}</Button>
                </>}
          </div>}
      </footer>
    </section>
  )
}
