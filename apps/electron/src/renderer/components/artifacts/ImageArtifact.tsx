import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionTooltip } from '@phaneris/ui'
import { AlertCircle, ChevronRight, Copy, Download, Image as ImageIcon, Maximize2, MessageSquare, RefreshCw } from '@phaneris/ui/icons'
import { toast } from '@phaneris/ui/ui/toast'
import type { ArtifactEventSnapshot, ArtifactProvenance } from '@phaneris/shared/artifacts/browser'
import type { ReaderFollowUp } from '@phaneris/shared/protocol'
import type { ReaderOwner } from '@/atoms/reader-follow-ups'
import { Button } from '@/components/ui/button'
import { ReaderFollowUpMenu } from '@/components/content-panels/ReaderFollowUpMenu'
import { capturePixels } from '@/components/content-panels/reader-selection'
import { getPathBasename } from '@/lib/platform'
import { transferFile } from '@/platform/file-actions'
import { ImageEditButton } from './ImageRegionEditor'

const previews = new Map<string, Promise<string>>()

function loadPreview(path: string) {
  let pending = previews.get(path)
  if (!pending) {
    if (previews.size >= 8) previews.delete(previews.keys().next().value!)
    pending = window.electronAPI.readFilePreviewDataUrl(path, 768)
    previews.set(path, pending)
    void pending.catch(() => { if (previews.get(path) === pending) previews.delete(path) })
  }
  return pending
}

async function copyOriginal(path: string) {
  const original = new Image()
  original.src = await window.electronAPI.readFileDataUrl(path)
  await original.decode()
  const canvas = document.createElement('canvas')
  canvas.width = original.naturalWidth
  canvas.height = original.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Image unavailable')
  context.drawImage(original, 0, 0)
  const data = canvas.toDataURL('image/png')
  if (window.electronAPI.shareImages) return window.electronAPI.shareImages.copy(data.split(',')[1]!)
  const png = await (await fetch(data)).blob()
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
}

export function ImageArtifact({ path, event, owner, multiple, label, action, warning, provenance, onOpen, onReuse }: {
  path: string
  event: ArtifactEventSnapshot
  owner?: ReaderOwner
  multiple: boolean
  label: string
  action: string
  warning: boolean
  provenance?: ArtifactProvenance
  onOpen: (trigger: HTMLButtonElement) => void
  onReuse?: (params: Record<string, unknown>) => void
}) {
  const { t } = useTranslation()
  const target = useRef<HTMLButtonElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const [url, setUrl] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [quote, setQuote] = useState<{ item: ReaderFollowUp; anchor: { x: number; y: number } }>()
  const name = getPathBasename(event.sourcePath)
  const source = { title: event.title, path, artifactId: event.artifactId, revision: event.revision ?? undefined, sourceSessionId: event.sessionId }
  useEffect(() => {
    let active = true
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return
      observer.disconnect()
      void loadPreview(path).then(value => { if (active) setUrl(value) }, () => { if (active) setFailed(true) })
    }, { rootMargin: '240px' })
    if (target.current) observer.observe(target.current)
    return () => { active = false; observer.disconnect() }
  }, [path])
  const cite = (trigger: HTMLButtonElement) => {
    if (!image.current) return
    const rect = trigger.getBoundingClientRect()
    try {
      setQuote({ item: { source, id: crypto.randomUUID(), createdAt: Date.now(), note: '', quote: '',
        image: capturePixels(image.current, { x: 0, y: 0, w: 1, h: 1 }) },
        anchor: { x: rect.left + rect.width / 2, y: rect.top } })
    } catch { toast.error(t('fileReader.followUpFailed')) }
  }
  const reuse = () => {
    const params = { ...provenance?.parameters }
    if (typeof params.editRegion === 'string') {
      try { params.editRegion = JSON.parse(params.editRegion) } catch { return }
    }
    onReuse?.({ ...params, prompt: provenance?.prompt })
  }
  const invoke = async (task: () => Promise<unknown>, copy = false) => {
    try {
      await task()
      if (copy) toast.success(t('common.copied'))
    } catch { toast.error(t(copy ? 'chat.imageShare.copyFailed' : 'artifact.actionFailed')) }
  }
  return <li className="min-w-0" data-artifact-id={event.artifactId} data-image-artifact>
    <button type="button" ref={target} onClick={e => onOpen(e.currentTarget)}
      className="craft-control craft-focus group/picture relative flex w-full items-center justify-center overflow-hidden rounded-shape-lg bg-muted"
      aria-label={event.title + ' · ' + action}>
      {failed ? <span className="flex h-28 items-center gap-2 text-meta text-text-secondary"><ImageIcon className="size-4" />{t('artifact.previewUnavailable')}</span>
        : url ? <img ref={image} src={url} alt={event.title} loading="lazy" draggable={false} onError={() => setFailed(true)}
          className={multiple ? 'aspect-[4/3] max-h-80 w-full object-contain' : 'max-h-[min(60dvh,560px)] w-full object-contain'} />
          : <span className="aspect-[3/2] max-h-96 w-full bg-foreground/5 motion-safe:animate-pulse" />}
      <span className="absolute right-2 top-2 rounded-shape-md bg-background/90 p-1.5 opacity-0 transition-opacity group-hover/picture:opacity-100 group-focus-visible/picture:opacity-100">
        <Maximize2 className="size-4" />
      </span>
    </button>
    <div className="mt-1.5 flex min-w-0 items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-label font-medium" title={name}>{event.title}</span>
      <ActionTooltip label={action}>
        <button type="button" className="craft-control craft-focus inline-flex shrink-0 items-center gap-1.5 rounded-shape-sm text-meta text-text-secondary hover:text-foreground"
          aria-label={action + ' · ' + event.title}
          onClick={e => onOpen(e.currentTarget)}>
          {warning && <AlertCircle className="size-3.5 text-info" aria-label={t('artifact.validationWarnings')} />}
          {label}<ChevronRight className="size-3.5" />
        </button>
      </ActionTooltip>
    </div>
    <div className="mt-1 flex flex-wrap items-center gap-0.5">
      {owner && url && !failed && <>
        <Button type="button" variant="ghost" size="compact" data-image-quote onClick={e => cite(e.currentTarget)}>
          <MessageSquare className="size-3.5" />{t('imageFlow.quote')}
        </Button>
        <ImageEditButton source={source} owner={owner} />
      </>}
      <span className="flex flex-1 justify-end">
        {provenance?.prompt && onReuse && (
          <ActionTooltip label={t('imageFlow.regenerate')}>
            <Button type="button" size="compact" variant="ghost" aria-label={t('imageFlow.regenerate')} onClick={reuse}>
              <RefreshCw className="size-3.5" />
            </Button>
          </ActionTooltip>
        )}
        <ActionTooltip label={t('common.copy')}>
          <Button type="button" size="compact" variant="ghost" aria-label={t('common.copy')}
            onClick={() => void invoke(() => copyOriginal(path), true)}><Copy className="size-3.5" /></Button>
        </ActionTooltip>
        <ActionTooltip label={t('artifact.saveCopy')}>
          <Button type="button" size="compact" variant="ghost" aria-label={t('artifact.saveCopy')}
            onClick={() => void invoke(() => transferFile({ path, name, copy: true }, 'download'))}><Download className="size-3.5" /></Button>
        </ActionTooltip>
      </span>
    </div>
    {quote && owner && <ReaderFollowUpMenu owner={owner} {...quote} startEditing onClose={() => setQuote(undefined)} />}
  </li>
}
