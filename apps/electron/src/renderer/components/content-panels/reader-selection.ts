import type { ReaderLocation, ReaderSource } from '@phaneris/shared/protocol'
import { collectHighlightRanges } from '../app-shell/transcript-highlights'

export type ReaderSelection = ReaderLocation & { quote: string; location?: string; image?: string }
export type SelectedPassage = { selection: ReaderSelection; anchor: { x: number; y: number } }

function elementFor(node: Node): Element | null {
  return node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement
}

function sourceLine(node: Node, offset: number): number | undefined {
  const code = elementFor(node)?.closest('pre code')
  if (!code) return
  const range = code.ownerDocument.createRange()
  range.selectNodeContents(code)
  range.setEnd(node, offset)
  return range.toString().split('\n').length
}

function spreadsheetRange(first: HTMLElement, last: HTMLElement): { address: string; quote: string } | undefined {
  const parse = (text?: string) => {
    const match = /^([A-Z]+)([1-9]\d*)$/i.exec(text ?? '')
    if (!match) return
    const col = [...match[1].toUpperCase()].reduce((sum, ch) => sum * 26 + ch.charCodeAt(0) - 64, 0)
    return { row: Number(match[2]), col }
  }
  const a = parse(first.dataset.cell), b = parse(last.dataset.cell)
  const table = first.closest('table')
  if (!a || !b || !table || last.closest('table') !== table) return
  const values: string[] = []
  for (const cell of table.querySelectorAll<HTMLElement>('[data-cell]')) {
    const c = parse(cell.dataset.cell)
    if (c && c.row >= Math.min(a.row, b.row) && c.row <= Math.max(a.row, b.row) &&
        c.col >= Math.min(a.col, b.col) && c.col <= Math.max(a.col, b.col)) values.push(cell.dataset.cell + ' = ' + cell.innerText)
  }
  return { address: first.dataset.cell + ':' + last.dataset.cell, quote: values.join('\n') }
}

/** Resolve locations against the actual viewer DOM, including virtualized sheet
 * addresses and a frame's viewport. Preserve the text as the reader saw it. */
export function selectedPassage(root: HTMLElement, frame?: HTMLIFrameElement): SelectedPassage | undefined {
  const doc = root.ownerDocument
  const selection = doc.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return
  const first = elementFor(range.startContainer), last = elementFor(range.endContainer)
  if (first?.closest('button, input, textarea, [role="tablist"], [data-ca-annotation-ignore]')) return
  const quote = range.toString()
  if (!quote.trim()) return
  const rect = range.getClientRects()[0]
  if (!rect) return
  const frameRect = frame?.getBoundingClientRect()
  const anchor = { x: rect.left + Math.min(rect.width / 2, 120) + (frameRect?.left ?? 0), y: rect.top + (frameRect?.top ?? 0) }
  const result: ReaderSelection = { quote }
  const firstCell = first?.closest<HTMLElement>('[data-cell]')
  const lastCell = last?.closest<HTMLElement>('[data-cell]')
  const slide = first?.closest<HTMLElement>('[data-slide-index]')?.dataset.slideIndex
  const pdf = first?.closest<HTMLElement>('[data-page-number]')?.dataset.pageNumber
  const paragraph = first?.closest('.ofv-docx-document p')
  if (firstCell) {
    const sheet = doc.querySelector<HTMLElement>('.ofv-tabs [aria-selected="true"], .ofv-tabs button.is-active')
    const cells = lastCell && lastCell !== firstCell ? spreadsheetRange(firstCell, lastCell) : undefined
    if (cells) result.quote = cells.quote
    result.sheet = sheet?.title || sheet?.textContent || undefined
    result.cell = firstCell.dataset.cell
    result.location = [result.sheet, cells?.address ?? result.cell].filter(Boolean).join('!')
  } else if (pdf) {
    result.page = Number(pdf)
    result.location = 'p. ' + pdf
  } else if (slide !== undefined) {
    result.slide = Number(slide) + 1
    result.location = 'Slide ' + result.slide
  } else if (paragraph) {
    result.paragraph = Array.from(root.querySelectorAll('.ofv-docx-document p')).indexOf(paragraph) + 1
    result.location = '¶ ' + result.paragraph
  } else {
    const line = sourceLine(range.startContainer, range.startOffset)
    const end = sourceLine(range.endContainer, range.endOffset)
    if (line) { result.line = line; result.location = 'L' + line + (end && end !== line ? '–L' + end : '') }
    else {
      const before = range.cloneRange()
      before.selectNodeContents(root)
      before.setEnd(range.startContainer, range.startOffset)
      result.occurrence = before.toString().split(quote).length - 1
    }
  }
  return { selection: result, anchor }
}

export function readerSourceLabel(source: ReaderSource) {
  return [source.title, source.location].filter(Boolean).join(' · ')
}

/** Office and PDF render asynchronously. Stop looking after the first reveal
 * or when the reader starts interacting with the document. */
export function revealReaderLocation(root: HTMLElement, location?: ReaderLocation) {
  if (!location || !(location.quote || location.cell || location.slide || location.paragraph || location.page || location.line)) return
  function reveal() {
    if (!location) return false
    if (location.sheet) {
      const tab = Array.from(root.querySelectorAll<HTMLElement>('.ofv-tabs button'))
        .find(el => (el.title || el.textContent) === location.sheet)
      if (!tab) return false
      if (tab.getAttribute('aria-selected') !== 'true' && !tab.classList.contains('is-active')) { tab.click(); return false }
    }
    let target: HTMLElement | undefined | null
    if (location.cell) target = root.querySelector('[data-cell="' + CSS.escape(location.cell) + '"]')
    else if (location.slide) target = root.querySelector('[data-slide-index="' + (location.slide - 1) + '"]')
    else if (location.paragraph) target = root.querySelectorAll<HTMLElement>('.ofv-docx-document p')[location.paragraph - 1]
    else if (location.line) target = root.querySelectorAll<HTMLElement>('.shiki code .line')[location.line - 1]
    else if (location.page) {
      const page = root.querySelector<HTMLElement>('[data-page-number="' + location.page + '"]')
      if (page && !location.quote) {
        page.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        return true
      }
      target = page?.querySelector('.textLayer')
    }
    if ((location.cell || location.slide || location.paragraph || location.line || location.page) && !target) return false
    let range = location.quote && collectHighlightRanges(target ?? root, location.quote, 1, location.occurrence)[0]
    if (!range && target && !location.page) {
      range = root.ownerDocument.createRange()
      range.selectNodeContents(target)
    }
    if (!range) return false
    const selection = root.ownerDocument.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    elementFor(range.startContainer)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    return true
  }
  if (reveal()) return
  const observer = new MutationObserver(() => { if (reveal()) stop() })
  function stop() {
    observer.disconnect()
    root.removeEventListener('pointerdown', stop, true)
    root.removeEventListener('keydown', stop, true)
  }
  observer.observe(root, { childList: true, subtree: true, characterData: true })
  root.addEventListener('pointerdown', stop, true)
  root.addEventListener('keydown', stop, true)
  return stop
}

export function capturePixels(element: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement, region: { x: number; y: number; w: number; h: number }) {
  const width = element instanceof HTMLImageElement ? element.naturalWidth : element instanceof HTMLVideoElement ? element.videoWidth : element.width
  const height = element instanceof HTMLImageElement ? element.naturalHeight : element instanceof HTMLVideoElement ? element.videoHeight : element.height
  if (!width || !height) throw new Error('Image is still loading')
  const w = region.w * width, h = region.h * height
  const scale = Math.min(1, 1600 / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Image capture unavailable')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(element, region.x * width, region.y * height, w, h, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.88).split(',')[1]
}
