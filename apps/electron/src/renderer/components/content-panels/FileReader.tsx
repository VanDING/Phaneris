import { chatFocusRequestAtom } from '@/atoms/content-panel-ui'
import { navigate, routes } from '@/lib/navigate'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { selectAtom } from 'jotai/utils'
import { useTranslation } from 'react-i18next'
import { AnnotatableMarkdownDocument, Markdown, ReadingFrame, Spinner } from '@phaneris/ui'
import { sessionAtomFamily } from '@/atoms/sessions'
import { useInputPreferences } from '@/hooks/useInputPreferences'
import { useMessageAnnotationActions } from '@/hooks/useMessageAnnotationActions'
import { ReaderOwnerContext } from './FileQuoteSurface'
import { submitSavedFollowUp } from '@/atoms/reader-follow-ups'
import { ShikiCodeViewer } from '@/components/shiki/ShikiCodeViewer'
import type { ResolvedFileTarget } from '@phaneris/shared/protocol'
import { closeReaderAtom, closeReaderPageAtom, fileReaderAtom, openReaderAtom, type ReaderStack, type ReaderTarget } from '@/atoms/file-reader'
import { getPathBasename } from '@/lib/platform'
import { ReaderFileActions } from './ReaderFileActions'
import { Button } from '@/components/ui/button'
import { useDiffViewerSettings } from '@/lib/use-diff-viewer-settings'
import { ArtifactReview } from './ArtifactReview'
import { FilePreviewContent, FilePreviewModes, type FilePreviewMode } from './FilePreviewContent'
import { FileReadingScope } from './FileReadingScope'
import { ReaderHeader, ReaderNavigation } from './ReaderHeader'
import { TurnDetails } from './TurnDetails'
import { DiffStyleSwitch, FileChangeDiff } from './FileChangeDiff'

type OpenFile = (path: string, sessionId?: string, relativeTo?: string) => void
type OpenUrl = (url: string) => void

function FilePage({ target, workspaceId, onOpenFile, onOpenUrl, onOpenRevision, onOpenSource }: {
  target: Extract<ReaderTarget, { type: 'file' }>; workspaceId: string; onOpenFile: OpenFile; onOpenUrl: OpenUrl
  onOpenRevision(artifactId: string, revision?: string, sessionId?: string): void
  onOpenSource(sessionId: string, turnId?: string): void
}) {
  const { t } = useTranslation()
  const [result, setResult] = useState<{ file?: ResolvedFileTarget; error?: string }>()
  const [retry, setRetry] = useState(0)
  const [chosenMode, setMode] = useState<FilePreviewMode>()
  const { path, sessionId, relativeTo } = target
  useEffect(() => {
    let live = true
    setResult(undefined)
    void window.electronAPI.resolveFileTarget(path, sessionId, relativeTo).then(file => {
      if (live) setResult({ file })
    }, error => {
      if (live) setResult({ error: error instanceof Error ? error.message : String(error) })
    })
    return () => { live = false }
  }, [path, sessionId, relativeTo, retry])
  const file = result?.file
  if (file?.artifact) return <ArtifactReview workspaceId={workspaceId} {...file.artifact} location={target.location ?? file.location}
    onOpenFile={onOpenFile} onOpenUrl={onOpenUrl} onOpenRevision={onOpenRevision} onOpenSource={onOpenSource} />
  const name = getPathBasename(file?.path ?? path) || path
  const location = target.location ?? file?.location
  const changed = target.location?.modifiedAt != null && file?.modifiedAt != null && target.location.modifiedAt !== file.modifiedAt
  const mode = chosenMode ?? (location?.line ? 'source' : 'preview')
  return <section className="flex h-full min-h-0 flex-col">
    <ReaderHeader title={name}>
      {file?.type === 'file' && <FilePreviewModes path={file.path} mimeType={file.mimeType} mode={mode} onChange={setMode} />}
      {file && <ReaderFileActions file={{ ...file, name }} sourcePath={file.path} revealPath={file.path} directory={file.type === 'directory'} />}
    </ReaderHeader>
    {changed && <p role="status" className="px-4 py-2 text-label text-text-secondary">{t('chat.references.fileChanged')}</p>}
    <div className="min-h-0 flex-1">
      {!result ? <div className="grid h-full place-items-center bg-foreground-3" aria-label={t('artifact.loading')}><Spinner /></div>
        : result.error ? <ReadingFrame><div role="alert" className="space-y-3"><p>{result.error}</p>
          <Button variant="outline" size="sm" onClick={() => setRetry(value => value + 1)}>{t('common.retry')}</Button></div></ReadingFrame>
        : file?.type === 'directory' ? <ReadingFrame><p>{file.path}</p></ReadingFrame>
        : file && <FilePreviewContent filePath={file.path} mode={mode} mimeType={file.mimeType} fileSize={file.size} sessionId={sessionId} location={changed ? undefined : location}
            readerSource={{ title: name, path: file.path, modifiedAt: file.modifiedAt, sourceSessionId: sessionId }} onRequestSource={() => setMode('source')}
            onFileClick={next => onOpenFile(next, sessionId, file.path)} onOpenUrl={onOpenUrl} />}
    </div>
  </section>
}

function MessageSnapshot({ sessionId, messageId, content, mode, onOpenFile, onOpenUrl }: {
  sessionId: string; messageId: string; content: string; mode: FilePreviewMode; onOpenFile(path: string): void; onOpenUrl: OpenUrl
}) {
  const message = useAtomValue(useMemo(() => selectAtom(sessionAtomFamily(sessionId),
    s => s?.messages.find(m => m.id === messageId)), [sessionId, messageId]))
  const { sendMessageKey } = useInputPreferences()
  const actions = useMessageAnnotationActions(message && sessionId)
  return <AnnotatableMarkdownDocument host="reader" content={content} sessionId={sessionId} messageId={messageId}
    annotations={message?.annotations} isStreaming={message?.isStreaming} {...actions} sendMessageKey={sendMessageKey}
    onSaveAndSendFollowUp={({ annotationId }) => { submitSavedFollowUp({ sessionId, annotationId }) }}
    onOpenUrl={onOpenUrl} onOpenFile={onOpenFile}>
    {mode === 'source' ? <ShikiCodeViewer code={content} filePath="response.md" language="markdown" startLine={1} /> : undefined}
  </AnnotatableMarkdownDocument>
}

function SnapshotPage({ target, active, onOpenFile, onOpenUrl }: {
  target: Extract<ReaderTarget, { type: 'snapshot' }>; active: boolean; onOpenFile: OpenFile; onOpenUrl: OpenUrl
}) {
  const [mode, setMode] = useState<FilePreviewMode>(target.renderMode === 'source' ? 'source' : 'preview')
  const { content, sessionId, messageId } = target
  // A new callback invalidates Markdown's component map and reparses the entire snapshot on every layout change.
  const onFileClick = useCallback((path: string) => onOpenFile(path, sessionId), [onOpenFile, sessionId])
  return <section className="flex h-full min-h-0 flex-col">
    <ReaderHeader title={target.title}><FilePreviewModes path="response.md" mode={mode} onChange={setMode} /></ReaderHeader>
    <div className="min-h-0 flex-1">
      <ReadingFrame layout={mode === 'source' ? 'viewer' : 'document'}>
        <FileReadingScope sessionId={sessionId}>
          {typeof content !== 'string'
            ? <TurnDetails detail={content} mode={mode} onFileClick={onFileClick} onUrlClick={onOpenUrl} />
            : active && sessionId && messageId ? <div className={mode === 'source' ? 'min-h-0 flex-1 overflow-auto' : undefined}>
                <MessageSnapshot key={mode} sessionId={sessionId} messageId={messageId} content={content}
                  mode={mode} onOpenFile={onFileClick} onOpenUrl={onOpenUrl} />
              </div>
            : mode === 'source' ? <ShikiCodeViewer code={content} filePath="response.md" language="markdown" startLine={1} />
            : <Markdown onUrlClick={onOpenUrl} onFileClick={onFileClick} hideFirstMermaidExpand={false}>{content}</Markdown>}
        </FileReadingScope>
      </ReadingFrame>
    </div>
  </section>
}

function DiffPage({ target, onOpenFile }: { target: Extract<ReaderTarget, { type: 'diff' }>; onOpenFile: OpenFile }) {
  const { t } = useTranslation()
  const [settings, setSettings] = useDiffViewerSettings()
  const layout = settings.diffStyle
  useEffect(() => {
    if (!target.focusedChangeId) return
    document.getElementById('reader-change-' + target.focusedChangeId)?.scrollIntoView({ block: 'nearest' })
  }, [target.focusedChangeId])
  return <section className="flex h-full min-h-0 flex-col">
    <ReaderHeader title={t('chat.viewFileChanges')}>
      <DiffStyleSwitch value={layout} onChange={diffStyle => setSettings({ ...settings, diffStyle })} />
    </ReaderHeader>
    <ReadingFrame layout="viewer">
      <div className="min-h-0 flex-1 divide-y divide-border overflow-auto">
        {target.changes.map(change => <section id={'reader-change-' + change.id} key={change.id}>
          <div className="flex items-center justify-between gap-3 border-b px-3 py-2">
            <h3 className="min-w-0 truncate text-body">{change.filePath}</h3>
            <Button variant="ghost" size="sm" onClick={() => onOpenFile(change.filePath, target.sessionId)}>{t('fileReader.openCurrent')}</Button>
          </div>
          <FileChangeDiff change={change} settings={settings} />
        </section>)}
      </div>
    </ReadingFrame>
  </section>
}

export function FileReader({ stack, expanded, onToggleExpand, onOpenFile, onOpenUrl }: {
  stack: ReaderStack; expanded: boolean; onToggleExpand?: () => void; onOpenFile: OpenFile; onOpenUrl: OpenUrl
}) {
  const { workspaceId, pages } = stack
  const { t } = useTranslation()
  const open = useSetAtom(openReaderAtom)
  const back = useSetAtom(closeReaderPageAtom)
  const close = useSetAtom(closeReaderAtom)
  const closeStack = useSetAtom(fileReaderAtom)
  const focusSource = useSetAtom(chatFocusRequestAtom)
  const goToSource = (sessionId: string, turnId?: string) => {
    closeStack(undefined)
    navigate(routes.view.allSessions(sessionId))
    if (turnId) focusSource({ sessionId, turnId, nonce: Date.now() })
  }
  const current = pages.at(-1)
  const root = useRef<HTMLElement>(null)
  useLayoutEffect(() => { root.current?.focus({ preventScroll: true }) }, [current?.key])
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      const pane = root.current
      if (event.key !== 'Escape' || event.defaultPrevented || !pane || pane.closest('[hidden], [inert]')) return
      if (!pane.contains(event.target as Node) && event.target !== document.body) return
      event.preventDefault()
      event.stopPropagation()
      if (expanded && onToggleExpand) onToggleExpand()
      else back()
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [back, expanded, onToggleExpand])
  if (!current) return null
  return <ReaderNavigation.Provider value={{ onBack: pages.length > 1 ? back : undefined, onClose: close, expanded, onToggleExpand }}>
    <section ref={root} tabIndex={-1} aria-label={t('fileReader.title')} data-testid="file-reader"
      className="flex h-full min-h-0 min-w-0 flex-col bg-background focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring">
      {pages.map(({ key, target, ownerSessionId }) => <div key={key} hidden={key !== current.key} className="min-h-0 flex-1">
        <ReaderOwnerContext.Provider value={key === current.key && ownerSessionId ? { workspaceId, sessionId: ownerSessionId } : undefined}>
        {target.type === 'file' ? <FilePage target={target} workspaceId={workspaceId} onOpenFile={onOpenFile} onOpenUrl={onOpenUrl}
          onOpenRevision={(artifactId, revision, sessionId) => open(workspaceId, { type: 'artifact', artifactId, revision, sessionId })}
          onOpenSource={goToSource} />
          : target.type === 'snapshot' ? <SnapshotPage target={target} active={key === current.key} onOpenFile={onOpenFile} onOpenUrl={onOpenUrl} />
          : target.type === 'diff' ? <DiffPage target={target} onOpenFile={onOpenFile} />
          : <ArtifactReview workspaceId={workspaceId} artifactId={target.artifactId} revision={target.revision} location={target.location}
              sessionId={target.sessionId} onOpenFile={onOpenFile} onOpenUrl={onOpenUrl} sourceKind={target.sourceKind}
              onOpenRevision={(artifactId, revision, sessionId) => open(workspaceId, { ...target, artifactId, revision, sessionId })}
              onOpenSource={target.source ? () => { closeStack(undefined); target.source?.() } : goToSource} />}
        </ReaderOwnerContext.Provider>
      </div>)}
    </section>
  </ReaderNavigation.Provider>
}
