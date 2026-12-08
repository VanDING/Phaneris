import { chatFocusRequestAtom } from '@/atoms/content-panel-ui'
import { navigate, routes } from '@/lib/navigate'
import { useEffect, useState } from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { FileReadingSurface, Markdown, Spinner, ShikiDiffViewer, UnifiedDiffViewer } from '@phaneris/ui'
import { ShikiCodeViewer } from '@/components/shiki/ShikiCodeViewer'
import type { ResolvedFileTarget } from '@phaneris/shared/protocol'
import { closeReaderPageAtom, fileReaderAtom, openReaderAtom, type ReaderTarget } from '@/atoms/file-reader'
import { getPathBasename } from '@/lib/platform'
import { ReaderFileActions } from './ReaderFileActions'
import { Button } from '@/components/ui/button'
import { useDiffViewerSettings } from '@/lib/use-diff-viewer-settings'
import { ArtifactReview } from './ArtifactReview'
import { FilePreviewContent } from './FilePreviewContent'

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
  if (file?.artifact) return <ArtifactReview workspaceId={workspaceId} {...file.artifact}
    onOpenFile={onOpenFile} onOpenUrl={onOpenUrl} onOpenRevision={onOpenRevision} onOpenSource={onOpenSource} />
  const name = getPathBasename(file?.path ?? path) || path
  return <section className="flex h-full min-h-0 flex-col">
    <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-4 py-3">
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-title font-semibold" title={name}>{name}</h2>
        <p className="text-meta text-muted-foreground">{t(file?.type === 'directory' ? 'fileReader.folder' : 'fileReader.currentFile')}</p>
      </div>
      {file && <ReaderFileActions file={{ ...file, name }} directory={file.type === 'directory'} />}
    </header>
    {!result ? <div className="m-auto" aria-label={t('artifact.loading')}><Spinner /></div>
      : result.error ? <div role="alert" className="space-y-3 p-4"><p>{result.error}</p>
        <Button variant="outline" size="sm" onClick={() => setRetry(value => value + 1)}>{t('common.retry')}</Button></div>
      : file?.type === 'directory' ? <p className="p-4 text-muted-foreground">{file.path}</p>
      : file && <div className="min-h-0 flex-1">
        <FilePreviewContent filePath={file.path} mimeType={file.mimeType} fileSize={file.size} sessionId={sessionId} location={file.location}
          onFileClick={next => onOpenFile(next, sessionId, file.path)} onOpenUrl={onOpenUrl} />
      </div>}
  </section>
}

function SnapshotPage({ target, onOpenFile, onOpenUrl }: {
  target: Extract<ReaderTarget, { type: 'snapshot' }>; onOpenFile: OpenFile; onOpenUrl: OpenUrl
}) {
  return <article className="flex h-full min-h-0 flex-col">
    <h2 className="border-b border-border px-4 py-3 text-title font-semibold">{target.title}</h2>
    <div className="min-h-0 flex-1 overflow-auto px-4 py-5">
      <div className="mx-auto max-w-4xl">
        {target.renderMode === 'source' ? <ShikiCodeViewer code={target.content} filePath="response.md" language="markdown" startLine={1} />
          : <Markdown mode="minimal" onUrlClick={onOpenUrl} onFileClick={path => onOpenFile(path, target.sessionId)}>
            {target.content}
          </Markdown>}
      </div>
    </div>
  </article>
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
    <header className="flex items-center gap-3 border-b border-border px-4 py-2">
      <h2 className="mr-auto text-title font-semibold">{t('chat.viewFileChanges')}</h2>
      <Button variant="outline" size="sm" onClick={() => setSettings({ ...settings, diffStyle: layout === 'unified' ? 'split' : 'unified' })}>
        {t(layout === 'split' ? 'fileReader.unifiedDiff' : 'fileReader.splitDiff')}
      </Button>
    </header>
    <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4">
      {target.changes.map(change => <article id={'reader-change-' + change.id} key={change.id} className="rounded-shape-md border border-border">
        <div className="flex items-center justify-between gap-3 border-b px-3 py-2">
          <h3 className="min-w-0 truncate text-body">{change.filePath}</h3>
          <Button variant="ghost" size="sm" onClick={() => onOpenFile(change.filePath, target.sessionId)}>{t('fileReader.openCurrent')}</Button>
        </div>
        {change.error ? <p role="alert" className="p-3">{change.error}</p>
          : change.unifiedDiff ? <UnifiedDiffViewer unifiedDiff={change.unifiedDiff} filePath={change.filePath} diffStyle={layout} disableBackground={settings.disableBackground} />
          : <ShikiDiffViewer original={change.original} modified={change.modified} filePath={change.filePath}
              diffStyle={layout} disableBackground={settings.disableBackground} />}
      </article>)}
    </div>
  </section>
}

export function FileReader({ workspaceId, onOpenFile, onOpenUrl }: { workspaceId: string | null; onOpenFile: OpenFile; onOpenUrl: OpenUrl }) {
  const stack = useAtomValue(fileReaderAtom)
  const open = useSetAtom(openReaderAtom)
  const back = useSetAtom(closeReaderPageAtom)
  const closeStack = useSetAtom(fileReaderAtom)
  const focusSource = useSetAtom(chatFocusRequestAtom)
  const goToSource = (sessionId: string, turnId?: string) => {
    closeStack(undefined)
    navigate(routes.view.allSessions(sessionId))
    if (turnId) focusSource({ sessionId, turnId, nonce: Date.now() })
  }
  const pages = stack?.workspaceId === workspaceId ? stack?.pages ?? [] : []
  const current = pages.at(-1)
  const [split, setSplit] = useState(false)
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 1000px)').matches)
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1000px)')
    const resize = () => setWide(query.matches)
    query.addEventListener('change', resize)
    return () => query.removeEventListener('change', resize)
  }, [])
  useEffect(() => { if (!current) setSplit(false) }, [current])
  if (!current || !workspaceId) return null
  return <FileReadingSurface top="var(--topbar-height)" nested={pages.length > 1} onBack={back}
    split={wide && split} onToggleSplit={wide ? () => setSplit(value => !value) : undefined}>
    {pages.map(({ key, target }) => <div key={key} hidden={key !== current.key} className="min-h-0 flex-1">
            {target.type === 'file' ? <FilePage target={target} workspaceId={workspaceId} onOpenFile={onOpenFile} onOpenUrl={onOpenUrl}
              onOpenRevision={(artifactId, revision, sessionId) => open(workspaceId, { type: 'artifact', artifactId, revision, sessionId })}
              onOpenSource={goToSource} />
              : target.type === 'snapshot' ? <SnapshotPage target={target} onOpenFile={onOpenFile} onOpenUrl={onOpenUrl} />
              : target.type === 'diff' ? <DiffPage target={target} onOpenFile={onOpenFile} />
              : <ArtifactReview workspaceId={workspaceId} artifactId={target.artifactId} revision={target.revision}
                sessionId={target.sessionId} onOpenFile={onOpenFile} onOpenUrl={onOpenUrl}
                onOpenRevision={(artifactId, revision, sessionId) => open(workspaceId, { type: 'artifact', artifactId, revision, sessionId, source: target.source })}
                onOpenSource={target.source ? () => { closeStack(undefined); target.source?.() } : goToSource} />}
          </div>)}
  </FileReadingSurface>
}
