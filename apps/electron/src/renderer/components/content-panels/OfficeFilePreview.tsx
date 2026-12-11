import { useContext, useEffect, useRef, useState } from 'react'
import { FramePassageContext } from './FileQuoteSurface'
import { revealReaderLocation, selectedPassage } from './reader-selection'
import type { ReaderLocation } from '@phaneris/shared/protocol'
import { useTranslation } from 'react-i18next'
import { createViewer, officePlugin, type FileViewer } from '@open-file-viewer/core'
import viewerStyles from '@open-file-viewer/core/style.css?inline'
import { resolveFileFormat } from '@phaneris/shared/artifacts/browser'

const FRAME_DOCUMENT = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data: blob:; base-uri 'none'; form-action 'none'"><body style="margin:0;height:100vh"><div id="viewer" style="height:100%;border:0"></div></body>`

const chromeColors = {
  '--ofv-bg': '--foreground-3',
  '--ofv-surface': '--background',
  '--ofv-surface-muted': '--muted',
  '--ofv-text': '--foreground',
  '--ofv-text-muted': '--text-secondary',
  '--ofv-border': '--border',
  '--ofv-button-hover': '--action-hover',
  '--ofv-accent': '--accent',
  '--ofv-accent-soft': '--action-selected',
}

/** Library code runs in Craft; document nodes live in a script-disabled frame. */
export default function OfficeFilePreview({ filePath, mimeType, location }: { filePath: string; mimeType?: string; location?: ReaderLocation }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const { i18n, t } = useTranslation()
  const [loaded, setLoaded] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState<string>()
  const onPassage = useContext(FramePassageContext)
  const interactive = Boolean(onPassage)
  useEffect(() => {
    const body = frame.current?.contentDocument?.body
    if (loaded && body && interactive) return revealReaderLocation(body, location)
  }, [loaded, location, interactive])
  useEffect(() => {
    const el = frame.current, doc = el?.contentDocument
    if (!loaded || !el || !doc || !onPassage) return
    const selected = (event: Event) => {
      const passage = selectedPassage(doc.body, el)
      if (passage) { onPassage(passage); return }
      const node = event.target as Element
      const cell = node?.closest?.<HTMLElement>('[data-cell]')
      const slide = node?.closest?.<HTMLElement>('[data-slide-index]')
      if ((!cell && !slide) || event.type !== 'mouseup') return
      const sheet = doc.querySelector<HTMLElement>('.ofv-tabs [aria-selected="true"], .ofv-tabs button.is-active')
      const outer = el.getBoundingClientRect()
      const sheetName = sheet?.title || sheet?.textContent || undefined
      const slideNumber = slide ? Number(slide.dataset.slideIndex) + 1 : undefined
      const selection = cell ? { quote: cell.innerText, sheet: sheetName, cell: cell.dataset.cell, location: [sheetName, cell.dataset.cell].filter(Boolean).join('!') } :
        { quote: slide?.textContent?.trim() ?? '', slide: slideNumber, location: 'Slide ' + slideNumber }
      onPassage({ selection, anchor: { x: outer.left + (event as MouseEvent).clientX, y: outer.top + (event as MouseEvent).clientY } })
    }
    doc.addEventListener('mouseup', selected)
    doc.addEventListener('keyup', selected)
    return () => { doc.removeEventListener('mouseup', selected); doc.removeEventListener('keyup', selected) }
  }, [loaded, onPassage])
  useEffect(() => {
    if (!loaded) return
    const doc = frame.current?.contentDocument
    const host = doc?.getElementById('viewer')
    if (!doc || !host) return
    let stale = false
    let viewer: FileViewer | undefined
    const styles = doc.createElement('style')
    styles.textContent = viewerStyles + `
      #viewer .ofv-tabs [aria-selected="true"] {
        border-color: var(--ofv-accent);
        background: var(--ofv-accent-soft);
        color: var(--ofv-text);
      }`
    doc.head.append(styles)
    // The iframe has its own cascade. Update the viewer chrome in place so switching
    // workspace themes preserves the active sheet, page and zoom.
    const app = document.documentElement
    const syncTheme = () => {
      const dark = app.classList.contains('dark')
      host.classList.toggle('ofv-theme-dark', dark)
      host.classList.toggle('ofv-theme-light', !dark)
      host.style.colorScheme = dark ? 'dark' : 'light'
      host.style.fontFamily = getComputedStyle(document.body).fontFamily
      const colors = getComputedStyle(app)
      for (const [viewerToken, appToken] of Object.entries(chromeColors)) {
        host.style.setProperty(viewerToken, colors.getPropertyValue(appToken))
      }
    }
    syncTheme()
    const themeObserver = new MutationObserver(syncTheme)
    themeObserver.observe(app, { attributes: true, attributeFilter: ['class', 'data-theme-revision'] })
    // docx-preview writes its generated style container to the host document.
    // Mirror those rules into the frame; static library styles stay isolated.
    const documentStyles = doc.createElement('style')
    doc.head.append(documentStyles)
    const syncStyles = () => {
      documentStyles.textContent = Array.from(document.head.querySelectorAll('style.ofv-docx-style-container'))
        .map(node => node.textContent ?? '').join('\n')
    }
    const observer = new MutationObserver(syncStyles)
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    const blockNavigation = (event: MouseEvent) => {
      const target = event.target as Element | null
      if (target?.closest?.('a')) event.preventDefault()
    }
    doc.addEventListener('click', blockNavigation, true)
    setError(undefined)
    void window.electronAPI.readFileBinary(filePath).then(bytes => {
      if (stale) return
      const format = resolveFileFormat(filePath, mimeType)
      if (format.validation === 'ooxml' && (bytes[0] !== 0x50 || bytes[1] !== 0x4b)) {
        throw new Error(t('filePreview.decodeFailed'))
      }
      viewer = createViewer({
        container: host,
        file: new Blob([new Uint8Array(bytes)], { type: mimeType ?? format.mimeType }),
        fileName: `preview.${format.extensions[0] ?? 'bin'}`,
        mimeType: mimeType ?? format.mimeType,
        width: '100%', height: '100%', fit: 'width', theme: app.classList.contains('dark') ? 'dark' : 'light',
        locale: i18n.language.startsWith('zh') ? 'zh-CN' : 'en-US',
        plugins: [officePlugin()],
        toolbar: { download: false, print: false, fullscreen: false, search: true },
        onError: cause => { if (!stale) setError(cause.message) },
      })
    }).catch(cause => { if (!stale) setError(String(cause)) })
    return () => {
      stale = true
      themeObserver.disconnect()
      observer.disconnect()
      doc.removeEventListener('click', blockNavigation, true)
      viewer?.destroy()
      host.replaceChildren()
      styles.remove()
      documentStyles.remove()
    }
  }, [filePath, mimeType, i18n.language, loaded, attempt, t])
  return <div className="flex h-full min-h-0 flex-col">
    {error && <div role="alert" className="p-3 text-body text-destructive"><p>{error}</p>
      <button type="button" className="mt-2 underline" onClick={() => setAttempt(value => value + 1)}>{t('filePreview.retry')}</button>
    </div>}
    <iframe ref={frame} title={t('filePreview.office')} sandbox="allow-same-origin" srcDoc={FRAME_DOCUMENT}
      onLoad={() => setLoaded(true)} className="min-h-0 w-full flex-1 border-0 bg-background" />
  </div>
}
