import { useEffect, useState } from 'react'
import ReactCrop, { type PercentCrop } from 'react-image-crop'
import 'react-image-crop/dist/ReactCrop.css'
import { useSetAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { Focus } from '@phaneris/ui/icons'
import { toast } from '@phaneris/ui/ui/toast'
import type { ReaderSource } from '@phaneris/shared/protocol'
import { accessReaderDraftAtom, submitSavedFollowUp, type ReaderOwner } from '@/atoms/reader-follow-ups'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const initial: PercentCrop = { unit: '%', x: 25, y: 25, width: 50, height: 50 }

/** Use a small preview for interaction. The host renders against the pinned original. */
export function ImageEditButton({ source, owner }: { source: ReaderSource; owner: ReaderOwner }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  if (!source.artifactId || !source.revision || owner.sessionId !== source.sourceSessionId ||
      !/\.(png|jpe?g|webp)$/i.test(source.path)) return null
  return <>
    <Button type="button" size="compact" variant="ghost" onClick={() => setOpen(true)} data-image-edit>
      <Focus className="size-3.5" />{t('imageFlow.editRegion')}
    </Button>
    {open && <ImageRegionEditor key={source.artifactId + source.revision} source={source} owner={owner} close={() => setOpen(false)} />}
  </>
}

function ImageRegionEditor({ source, owner, close }: { source: ReaderSource; owner: ReaderOwner; close: () => void }) {
  const { t } = useTranslation()
  const [preview, setPreview] = useState<string>()
  const [region, setRegion] = useState(initial)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const access = useSetAtom(accessReaderDraftAtom)
  useEffect(() => {
    let active = true
    void window.electronAPI.readFilePreviewDataUrl(source.path, 768).then(data => {
      if (active) setPreview(data)
    }).catch(() => { if (active) setError(t('artifact.previewUnavailable')) })
    return () => { active = false }
  }, [source.path, t])
  const valid = ready && region.width > 0 && region.height > 0 && note.trim() && !busy
  const submit = async (send: boolean) => {
    if (!valid) return
    const id = crypto.randomUUID()
    const { x, y, width, height } = region
    const percent = (n: number) => Math.round(n * 10000) / 10000
    const editRegion = { x: percent(x), y: percent(y), width: percent(percent(x + width) - percent(x)), height: percent(percent(y + height) - percent(y)) }
    const location = t('imageFlow.editRegion') + ' · ' + Math.round(width) + '% × ' + Math.round(height) + '%'
    setBusy(true)
    try {
      await access(owner, { type: 'save', item: {
        id, createdAt: Date.now(), note: note.trim(), quote: '', source: { ...source, location }, editRegion,
      } })
      close()
      if (!send || !submitSavedFollowUp({ sessionId: owner.sessionId, annotationId: id })) toast.info(t('fileReader.savedInChat'))
    } catch (cause) {
      setBusy(false)
      setError(cause instanceof Error ? cause.message : t('fileReader.followUpFailed'))
    }
  }
  return <Dialog open onOpenChange={value => { if (!value && !busy) close() }}>
    <DialogContent data-image-editor className="max-h-[92dvh] gap-3 overflow-y-auto p-4 sm:max-w-[min(92vw,820px)]">
      <DialogHeader className="gap-1 pr-7 text-left">
        <DialogTitle>{t('imageFlow.editRegion')}</DialogTitle>
        <DialogDescription>{t('imageFlow.editHint')}</DialogDescription>
      </DialogHeader>
      <div className="flex min-h-20 min-w-0 items-center justify-center overflow-hidden rounded-shape-lg bg-muted">
        {preview ? <ReactCrop crop={region} onChange={(_, next) => setRegion(next)}
          minWidth={4} minHeight={4} disabled={busy}>
          <img src={preview} alt={source.title} className="block max-w-full" style={{ maxHeight: '52dvh' }} draggable={false}
            onLoad={() => setReady(true)} onError={() => setError(t('artifact.previewUnavailable'))} />
        </ReactCrop> : !error && t('common.loading')}
      </div>
      <textarea data-image-instruction rows={2} value={note} onChange={e => setNote(e.target.value)} disabled={busy}
        className="craft-field-input craft-focus w-full resize-none rounded-shape-md border border-border bg-background px-3 py-2 text-body"
        placeholder={t('imageFlow.instruction')} aria-label={t('imageFlow.instruction')} />
      {error && <p role="alert" className="text-meta text-destructive-text">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button className="mr-auto" variant="ghost" disabled={busy} onClick={() => setRegion(initial)}>{t('common.reset')}</Button>
        <Button variant="outline" disabled={!valid} onClick={() => void submit(false)}>{t('imageFlow.add')}</Button>
        <Button data-image-edit-send disabled={!valid} onClick={() => void submit(true)}>{t('chat.followUpSaveAndSend')}</Button>
      </div>
    </DialogContent>
  </Dialog>
}
