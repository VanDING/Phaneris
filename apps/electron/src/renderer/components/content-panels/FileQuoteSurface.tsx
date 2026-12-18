import { createContext, useCallback, useContext, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionTooltip } from '@phaneris/ui'
import type { ReaderFollowUp, ReaderLocation, ReaderSource } from '@phaneris/shared/protocol'
import type { ReaderOwner } from '@/atoms/reader-follow-ups'
import { Button } from '@/components/ui/button'
import { toast } from '@phaneris/ui/ui/toast'
import { ReaderFollowUpMenu } from './ReaderFollowUpMenu'
import { ImageEditButton } from '@/components/artifacts/ImageRegionEditor'
import { capturePixels, revealReaderLocation, selectedPassage, type SelectedPassage } from './reader-selection'

export const ReaderOwnerContext = createContext<ReaderOwner | undefined>(undefined)
export const FramePassageContext = createContext<((passage: SelectedPassage) => void) | undefined>(undefined)
type Format = 'text' | 'image' | 'pdf' | 'media' | 'markup'
type Point = { x: number; y: number }
const whole = { x: 0, y: 0, w: 1, h: 1 }

export function FileQuoteSurface({ source, format, children, onSource, location }: {
  source: ReaderSource; format: Format; children: ReactNode; onSource?: () => void; location?: ReaderLocation
}) {
  const owner = useContext(ReaderOwnerContext)
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<{ item: ReaderFollowUp; anchor: Point; edit?: boolean }>()
  const [selecting, setSelecting] = useState(false)
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number }>()
  const start = useRef<Point | null>(null)
  const cropControl = useRef<HTMLButtonElement>(null)
  const keyboardRegion = useRef({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 })
  const [startTime, setStartTime] = useState<number>()
  const sessionId = owner?.sessionId
  useEffect(() => {
    if (root.current && sessionId) return revealReaderLocation(root.current, location)
  }, [location, sessionId])
  const seconds = location?.seconds
  useEffect(() => {
    const player = root.current?.querySelector<HTMLMediaElement>('audio,video')
    if (!player || seconds === undefined) return
    const seek = () => { player.currentTime = Math.min(seconds, player.duration || Infinity) }
    if (player.readyState >= HTMLMediaElement.HAVE_METADATA) seek()
    else player.addEventListener('loadedmetadata', seek, { once: true })
    return () => player.removeEventListener('loadedmetadata', seek)
  }, [seconds, sessionId])
  const bitmap = () => root.current?.querySelector<HTMLImageElement | HTMLCanvasElement>(
    format === 'pdf' ? '.react-pdf__Page canvas' : 'img')
  const open = useCallback(({ selection: { quote, image, ...location }, anchor }: SelectedPassage, edit = false) => {
    setMenu({ item: { id: crypto.randomUUID(), createdAt: Date.now(), note: '', quote, image, source: { ...source, ...location } }, anchor, edit })
  }, [source])
  useEffect(() => {
    const surface = root.current
    if (!surface || !sessionId || selecting) return
    const selected = () => {
      const passage = selectedPassage(surface)
      if (passage) open(passage)
    }
    const keyboard = (event: KeyboardEvent) => { if (event.shiftKey) selected() }
    surface.addEventListener('mouseup', selected)
    surface.addEventListener('keyup', keyboard)
    return () => { surface.removeEventListener('mouseup', selected); surface.removeEventListener('keyup', keyboard) }
  }, [open, sessionId, selecting])
  useEffect(() => { if (selecting) cropControl.current?.focus({ preventScroll: true }) }, [selecting])
  function snapshot(region: typeof whole, anchor: Point) {
    const el = bitmap()
    if (!el) return
    const page = Number(el.closest<HTMLElement>('[data-page-number]')?.dataset.pageNumber) || undefined
    const location = [page && 'p. ' + page, region !== whole &&
      [region.x, region.y, region.w, region.h].map(v => (v * 100).toFixed(1) + '%').join(', ')].filter(Boolean).join(' · ')
    try { open({ selection: { quote: '', image: capturePixels(el, region), location, page }, anchor }, true) }
    catch (error) { toast.error(t('fileReader.followUpFailed'), { description: String(error) }) }
  }
  function point(event: PointerEvent) {
    const rect = bitmap()?.getBoundingClientRect()
    if (!rect || !rect.width || !rect.height) return
    return { x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)), rect }
  }
  function begin(event: PointerEvent<HTMLButtonElement>) {
    if (!selecting || event.button !== 0) return
    const pos = point(event)
    if (!pos || event.clientX < pos.rect.left || event.clientX > pos.rect.right || event.clientY < pos.rect.top || event.clientY > pos.rect.bottom) return
    event.preventDefault()
    start.current = { x: pos.x, y: pos.y }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function drag(event: PointerEvent<HTMLButtonElement>, finish: boolean) {
    const from = start.current, to = point(event), host = root.current?.getBoundingClientRect()
    if (!from || !to || !host) return
    const region = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(from.x - to.x), h: Math.abs(from.y - to.y) }
    if (finish) {
      start.current = null
      setBox(undefined)
      if (region.w * to.rect.width < 2 || region.h * to.rect.height < 2) return
      setSelecting(false)
      snapshot(region, { x: event.clientX, y: event.clientY })
    } else setBox({ left: to.rect.left - host.left + region.x * to.rect.width, top: to.rect.top - host.top + region.y * to.rect.height,
      width: region.w * to.rect.width, height: region.h * to.rect.height })
  }
  function cropWithKeyboard(event: ReactKeyboardEvent<HTMLButtonElement>) {
    const rect = bitmap()?.getBoundingClientRect(), host = root.current?.getBoundingClientRect()
    if (!rect || !host) return
    const region = keyboardRegion.current
    const delta = ({ ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] } as Record<string, [number, number]>)[event.key]
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setSelecting(false)
      setBox(undefined)
      snapshot(region, { x: rect.left + (region.x + region.w / 2) * rect.width, y: rect.top + region.y * rect.height })
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setSelecting(false)
      setBox(undefined)
    } else if (delta) {
      event.preventDefault()
      if (event.shiftKey) {
        region.w = Math.max(0.05, Math.min(1 - region.x, region.w + delta[0]))
        region.h = Math.max(0.05, Math.min(1 - region.y, region.h + delta[1]))
      } else {
        region.x = Math.max(0, Math.min(1 - region.w, region.x + delta[0]))
        region.y = Math.max(0, Math.min(1 - region.h, region.y + delta[1]))
      }
      setBox({ left: rect.left - host.left + region.x * rect.width, top: rect.top - host.top + region.y * rect.height,
        width: region.w * rect.width, height: region.h * rect.height })
    }
  }
  function quoteTime(anchor: Point, from?: number) {
    const player = root.current?.querySelector<HTMLMediaElement>('audio,video')
    if (!player || !Number.isFinite(player.currentTime)) return
    const time = player.currentTime
    const seconds = (n: number) => Math.floor(n / 3600).toString().padStart(2, '0') + ':' + new Date(n * 1000).toISOString().slice(14, 23)
    const location = from === undefined ? seconds(time) : seconds(Math.min(from, time)) + ' – ' + seconds(Math.max(from, time))
    setStartTime(undefined)
    try {
      const image = player instanceof HTMLVideoElement && player.videoWidth && from === undefined ? capturePixels(player, whole) : undefined
      open({ selection: { quote: '', location, seconds: Math.min(from ?? time, time),
        endSeconds: from === undefined ? undefined : Math.max(from, time), image }, anchor }, true)
    } catch (error) { toast.error(t('fileReader.followUpFailed'), { description: String(error) }) }
  }
  if (!owner) return <>{children}</>
  return <div className="flex h-full min-h-0 flex-col">
    <FramePassageContext.Provider value={open}>
      <div ref={root} role="document" aria-label={source.title} className="relative min-h-0 flex-1">
        {children}
        {selecting && (
          <ActionTooltip label={t('fileReader.regionKeys')}>
            <button type="button" ref={cropControl} className="craft-control absolute inset-0 size-full cursor-crosshair touch-none select-none"
              aria-label={t('fileReader.regionKeys')} onKeyDown={cropWithKeyboard}
              onPointerDown={begin} onPointerMove={e => { if (start.current) drag(e, false) }}
              onPointerUp={e => { if (start.current) drag(e, true) }} onPointerCancel={() => { start.current = null; setBox(undefined) }} />
          </ActionTooltip>
        )}
        {box && <div className="pointer-events-none absolute border border-accent bg-accent/15" style={box} />}
      </div>
    </FramePassageContext.Provider>
    {format !== 'text' && <div className="flex shrink-0 flex-wrap items-center justify-end gap-1 border-t px-2 py-1">
      {(format === 'image' || format === 'pdf') && <>
        <Button size="compact" variant="ghost" onClick={e => snapshot(whole, { x: e.clientX || innerWidth / 2, y: e.currentTarget.getBoundingClientRect().top })}>
          {t(format === 'pdf' ? 'fileReader.askPage' : 'fileReader.askImage')}</Button>
        <Button size="compact" variant="ghost" aria-pressed={selecting} onClick={() => { setSelecting(!selecting); setBox(undefined); start.current = null }}>
          {t(selecting ? 'common.cancel' : 'fileReader.selectRegion')}</Button>
        {format === 'image' && !selecting && <ImageEditButton source={source} owner={owner} />}
      </>}
      {format === 'media' && <>
        <Button size="compact" variant="ghost" onClick={e => quoteTime({ x: e.currentTarget.getBoundingClientRect().left, y: e.currentTarget.getBoundingClientRect().top })}>{t('fileReader.askTime')}</Button>
        <Button size="compact" variant="ghost" onClick={e => startTime === undefined
          ? setStartTime(root.current?.querySelector<HTMLMediaElement>('audio,video')?.currentTime)
          : quoteTime({ x: e.currentTarget.getBoundingClientRect().left, y: e.currentTarget.getBoundingClientRect().top }, startTime)}>
          {t(startTime === undefined ? 'fileReader.markStart' : 'fileReader.askRange')}</Button>
        {startTime !== undefined && <Button size="compact" variant="ghost" onClick={() => setStartTime(undefined)}>{t('common.cancel')}</Button>}
      </>}
      {format === 'markup' && <Button size="compact" variant="ghost" onClick={onSource}>{t('fileReader.selectSource')}</Button>}
    </div>}
    {menu && <ReaderFollowUpMenu key={menu.item.id} owner={owner} {...menu} startEditing={menu.edit} onClose={() => setMenu(undefined)} />}
  </div>
}
