import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Document, Page, pdfjs } from 'react-pdf'
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'
pdfjs.GlobalWorkerOptions.workerSrc = pdfjsWorker

export default function PdfPreview({ bytes, onError, initialPage = 1 }: { bytes: Uint8Array; initialPage?: number; onError: (error: string) => void }) {
  const { t } = useTranslation()
  const file = useMemo(() => ({ data: new Uint8Array(bytes) }), [bytes])
  const [pages, setPages] = useState(0)
  const [page, setPage] = useState(1)
  const [width, setWidth] = useState(660)
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) setWidth(Math.min(960, Math.floor(entry.contentRect.width)))
    })
    if (host.current) observer.observe(host.current)
    return () => observer.disconnect()
  }, [])
  return <div className="flex h-full min-h-0 flex-col">
    <div className="flex shrink-0 items-center justify-center gap-3 border-b p-2 text-body">
      <button type="button" className="craft-control rounded-control px-2 text-text-secondary hover:bg-action-hover disabled:opacity-50" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>{t('filePreview.previous')}</button>
      <span>{page} / {pages || '…'}</span>
      <button type="button" className="craft-control rounded-control px-2 text-text-secondary hover:bg-action-hover disabled:opacity-50" disabled={page >= pages} onClick={() => setPage(value => value + 1)}>{t('filePreview.next')}</button>
    </div>
    <div ref={host} className="min-h-0 flex-1 overflow-auto bg-foreground-3 p-4">{/* react-pdf 11 defaults to Suspense; this panel owns its loading/error state. */}
      <Document className="mx-auto w-fit shadow-minimal" suspense={false} file={file} onLoadSuccess={value => { setPages(value.numPages); setPage(Math.max(1, Math.min(initialPage, value.numPages))) }} onLoadError={cause => onError(cause.message)}>
      <Page pageNumber={page} width={width} />
    </Document></div>
  </div>
}
