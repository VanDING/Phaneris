import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { FileQuestion } from 'lucide-react'
import { RotateCcw } from '@phaneris/ui/icons'
import { Markdown, Spinner } from '@phaneris/ui'
import { resolveFileFormat } from '@phaneris/shared/artifacts/browser'
import { useTranslation } from 'react-i18next'
import { ShikiCodeViewer } from '@/components/shiki/ShikiCodeViewer'
import { getLanguageFromPath } from '@/lib/file-utils'
import { FileReadingScope } from './FileReadingScope'
import { SegmentedTabs } from '@/components/ui/segmented-tabs'


const PdfPreview = lazy(() => import('./PdfFilePreview'))
const OfficeFilePreview = lazy(() => import('./OfficeFilePreview'))
const JsonTree = lazy(() => import('@phaneris/ui/json-tree'))
const TEXT_LIMIT = 1_000_000
const READ_LIMIT = 50 * 1024 * 1024
const MARKUP_POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'">`

interface FilePreviewContentProps {
  filePath: string
  mode?: FilePreviewMode
  onOpenUrl?: (url: string) => void
  onFileClick?: (path: string) => void
  mimeType?: string
  fileSize?: number
  onPreviewSettled?: () => void
  /** Resolve links relative to the source document, not its immutable snapshot. */
  sourcePath?: string
  sessionId?: string
  location?: { line?: number; column?: number; page?: number }
}

export type FilePreviewMode = 'preview' | 'source'

function hasPreviewModes(format: ReturnType<typeof resolveFileFormat>) {
  return ['markdown', 'html', 'json'].includes(format.preview) || ['mermaid', 'svg', 'csv', 'tsv'].includes(format.id)
}

export function FilePreviewModes({ path, mimeType, mode, onChange }: {
  path: string; mimeType?: string; mode: FilePreviewMode; onChange(mode: FilePreviewMode): void
}) {
  const { t } = useTranslation()
  if (!hasPreviewModes(resolveFileFormat(path, mimeType))) return null
  return <SegmentedTabs<FilePreviewMode> appearance="segment" ariaLabel={t('filePreview.viewMode')}
    className="shrink-0 rounded-shape-md bg-muted p-0.5" value={mode} onChange={onChange}
    items={[{ id: 'preview', label: t('filePreview.preview') }, { id: 'source', label: t('filePreview.source') }]} />
}

function Loading() {
  return <div className="flex h-full items-center justify-center"><Spinner /></div>
}

export function FilePreviewContent(props: FilePreviewContentProps) {
  return <FilePreview key={`${props.filePath}:${props.mimeType ?? ''}`} {...props} />
}

function FilePreview(props: FilePreviewContentProps) {
  const { filePath, mimeType, fileSize } = props
  const { t } = useTranslation()
  const format = resolveFileFormat(filePath, mimeType)
  const office = format.preview === 'office-markdown' || ['csv', 'tsv'].includes(format.id)
  const markup = format.preview === 'html' || format.id === 'svg'
  const media = format.artifactKind === 'audio' || format.artifactKind === 'video'
  const textFile = format.safeText && !office
  const mode = hasPreviewModes(format) ? props.mode ?? 'preview' : 'preview'
  const [attempt, setAttempt] = useState(0)
  const [text, setText] = useState<string>()
  const [url, setUrl] = useState<string>()
  const [bytes, setBytes] = useState<Uint8Array>()
  const [error, setError] = useState<string>()
  const tooLarge = fileSize !== undefined && fileSize > READ_LIMIT
  const loadText = textFile || mode === 'source'
  const { onPreviewSettled } = props
  const settled = tooLarge || Boolean(error) || (loadText ? text !== undefined
    : format.preview === 'pdf' ? Boolean(bytes)
    : media || format.preview === 'image' ? Boolean(url) : true)

  useEffect(() => {
    if (settled) onPreviewSettled?.()
  }, [onPreviewSettled, settled])

  useEffect(() => {
    if (tooLarge) return
    let stale = false
    let objectUrl: string | undefined
    setError(undefined)
    setText(undefined)
    setBytes(undefined)
    setUrl(undefined)
    const load = async () => {
      if (loadText) {
        const value = await window.electronAPI.readFile(filePath)
        if (value.slice(0, 8192).includes('\u0000')) throw new Error(t('filePreview.binary'))
        if (!stale) setText(value)
      } else if (media || format.preview === 'image') {
        const data = await window.electronAPI.readFileBinary(filePath)
        if (stale) return
        const bytes = data.buffer instanceof ArrayBuffer
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data)
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: mimeType ?? format.mimeType }))
        setUrl(objectUrl)
      } else if (format.preview === 'pdf') {
        const data = await window.electronAPI.readFileBinary(filePath)
        if (!stale) setBytes(data)
      }
    }
    void load().catch(cause => { if (!stale) setError(cause instanceof Error ? cause.message : String(cause)) })
    return () => { stale = true; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [filePath, mimeType, loadText, media, format.mimeType, format.preview, attempt, tooLarge, t])

  const codeScroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const line = props.location?.line
    const host = codeScroll.current
    if (!line || !host || text === undefined) return
    const frame = requestAnimationFrame(() => {
      const target = host.querySelectorAll<HTMLElement>('.line')[line - 1]
      if (target) {
        target.classList.add('bg-accent/15')
        target.scrollIntoView({ block: 'center' })
      } else {
        const row = parseFloat(getComputedStyle(host.querySelector('pre') ?? host).lineHeight) || 20
        host.scrollTop = Math.max(0, (line - 1) * row - host.clientHeight / 2)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [props.location?.line, text, mode])
  const source = text === undefined ? <Loading /> : <div ref={codeScroll} className="h-full overflow-auto">
    {text.length > TEXT_LIMIT && <p className="p-2 text-meta text-muted-foreground">{t('filePreview.truncated')}</p>}
    <ShikiCodeViewer code={text.slice(0, TEXT_LIMIT)} filePath={filePath} language={getLanguageFromPath(filePath)} startLine={1} />
  </div>
  let content
  if (tooLarge || error) {
    content = <div className="p-4 text-body" role="alert">
      <p className="text-destructive">{tooLarge ? t('filePreview.tooLarge') : error}</p>
      {!tooLarge && <button type="button" className="mt-3 inline-flex items-center gap-1" onClick={() => setAttempt(value => value + 1)}><RotateCcw className="size-3" />{t('filePreview.retry')}</button>}
    </div>
  } else if (mode === 'source') content = source
  else if (office) content = <Suspense fallback={<Loading />}><OfficeFilePreview filePath={filePath} mimeType={mimeType} /></Suspense>
  else if (textFile) {
    if (text === undefined) content = <Loading />
    else if (text.length > TEXT_LIMIT) content = source
    else if (markup) content = <MarkupPreview text={text} sourcePath={props.sourcePath ?? filePath} />
    else if (format.preview === 'json') content = <JsonPreview text={text} />
    else if (format.preview === 'markdown' || format.id === 'mermaid') content = <div className="h-full overflow-auto @panel-medium/preview:bg-muted/40 @panel-medium/preview:p-6">
      <article className="mx-auto max-w-4xl bg-background px-4 py-5 @panel-medium/preview:rounded-shape-md @panel-medium/preview:border @panel-medium/preview:border-border @panel-medium/preview:px-9 @panel-medium/preview:py-8">
      <FileReadingScope sessionId={props.sessionId} sourcePath={props.sourcePath ?? filePath}><Markdown onUrlClick={props.onOpenUrl} onFileClick={props.onFileClick} collapsible={false}>
        {format.id === 'mermaid' ? `\`\`\`mermaid\n${text}\n\`\`\`` : text}
      </Markdown></FileReadingScope>
      </article>
    </div>
    else content = source
  } else if (format.preview === 'pdf') content = bytes ? <Suspense fallback={<Loading />}><PdfPreview bytes={bytes} initialPage={props.location?.page} onError={setError} /></Suspense> : <Loading />
  else if (format.preview === 'image') content = url ? <div className="flex h-full items-center justify-center overflow-auto p-4"><img src={url} alt={filePath} className="max-h-full max-w-full object-contain" onError={() => setError(t('filePreview.decodeFailed'))} /></div> : <Loading />
  else if (media) content = url ? <div className="flex h-full items-center justify-center p-4">
    {/* jsx-a11y/media-has-caption: these are the user's own audio/video files.
        A caption track would have to exist inside the file; the preview cannot
        invent one, and an empty <track> would lie to assistive technology. The
        finding is registered in scripts/visual-debt-ledger.json. */}
    {format.artifactKind === 'audio'
      ? <audio controls preload="metadata" src={url} className="w-full" onError={() => setError(t('filePreview.decodeFailed'))} />
      : <video controls preload="metadata" src={url} className="max-h-full max-w-full" onError={() => setError(t('filePreview.decodeFailed'))} />}
  </div> : <Loading />
  else content = <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
    <FileQuestion className="size-9 text-muted-foreground" />
    <p className="break-all text-body">{filePath.replaceAll('\\', '/').split('/').pop()}</p>
    <p className="text-meta text-muted-foreground">{mimeType ?? format.mimeType}{fileSize !== undefined ? ` · ${fileSize.toLocaleString()} B` : ''}</p>
    <p className="text-body text-muted-foreground">{t('artifact.previewUnavailable')}</p>
  </div>

  return <div className="@container/preview h-full min-h-0 overflow-hidden select-text">{content}</div>
}

function JsonPreview({ text }: { text: string }) {
  const value = useMemo(() => {
    try { return { data: JSON.parse(text) as unknown } } catch (cause) { return { error: String(cause) } }
  }, [text])
  return <div className="h-full overflow-auto p-4">
    {value.error ? <p role="alert" className="text-body text-destructive">{value.error}</p>
      : value.data !== null && typeof value.data === 'object' ? <Suspense fallback={<Loading />}>
        <JsonTree value={value.data} collapsed={2} />
      </Suspense>
        : <pre>{JSON.stringify(value.data)}</pre>}
  </div>
}

function MarkupPreview({ text, sourcePath }: { text: string; sourcePath: string }) {
  const { t } = useTranslation()
  const [html, setHtml] = useState<string>()
  useEffect(() => {
    let stale = false
    setHtml(undefined)
    const prepare = async () => {
      const doc = new DOMParser().parseFromString(text, 'text/html')
      doc.querySelectorAll('base, meta[http-equiv="refresh" i]').forEach(node => node.remove())
      const images = Array.from(doc.querySelectorAll('img[src], image[href], image[xlink\\:href]')).slice(0, 32)
      await Promise.all(images.map(async node => {
        const attribute = node.hasAttribute('src') ? 'src' : node.hasAttribute('href') ? 'href' : 'xlink:href'
        const path = node.getAttribute(attribute)!
        node.removeAttribute('srcset')
        if (/^(?:data:|blob:|https?:|\/\/|#)/i.test(path)) return
        try {
          const target = await window.electronAPI.resolveFileTarget(path, undefined, sourcePath)
          if (target.type !== 'file' || !target.mimeType.startsWith('image/') || target.size > 5 * 1024 * 1024) return
          const url = await window.electronAPI.readFileDataUrl(target.path)
          node.setAttribute(attribute, url)
        } catch { /* Missing assets remain blocked by frame CSP. */ }
      }))
      if (!stale) setHtml(MARKUP_POLICY + doc.documentElement.outerHTML)
    }
    void prepare().catch(() => { if (!stale) setHtml(MARKUP_POLICY + text) })
    return () => { stale = true }
  }, [text, sourcePath])
  return html === undefined ? <Loading /> : <iframe title={t('filePreview.preview')} sandbox="" srcDoc={html} className="h-full w-full border-0 bg-white" />
}
