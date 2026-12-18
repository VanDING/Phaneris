export type Box = [number, number, number, number]
export type Layout = {
  display: string
  displays: { id: string; xywh: Box; dpi: number }[]
  dpi: number
  outer: Box
  frame: Box
}
export type Endpoint = { layout: string; rect: Box }

/** A single image scale must explain both axes after rounding to full pixels. */
export function matchesImageSize(w: number, h: number, width: number, height: number) {
  if (![w, h, width, height].every(n => Number.isSafeInteger(n) && n > 0)) return false
  return Math.abs(w * height - h * width) <= (width + height) / 2
}

/** The local preview clips PrintWindow to the visible DWM frame. */
export function previewBox(layout: string): Box | undefined {
  const { frame: [x, y, w, h], outer: [l, t, width, height] }: Layout = JSON.parse(layout)
  const left = Math.max(x, l), top = Math.max(y, t)
  const dx = Math.min(x + w, l + width) - left, dy = Math.min(y + h, t + height) - top
  if (dx >= 2 && dy >= 2) return [left, top, dx, dy]
}

export function previewPoint(endpoint: Endpoint, to: [number, number]) {
  const p = physicalPoint(endpoint, to)
  const bounds = previewBox(endpoint.layout)
  if (!bounds || !p) return
  const [l, t, w, h] = bounds
  const x = p[0]! - l, y = p[1]! - t
  if (x >= 0 && x < w && y >= 0 && y < h)
    return { size: [w, h] as [number, number], path: [[x / w, y / h] as [number, number]] }
}

export function geometry(layout: string, rect: Box) {
  const map: Layout = JSON.parse(layout)
  const [x, y, w, h] = rect
  if (w < 1 || h < 1 || !rect.every(Number.isSafeInteger)) return
  // Cua may use the visible frame or the outer window (including resize margins).
  if (![map.frame, map.outer].some((box) => box.every((n, i) => Math.abs(n - rect[i]!) <= 1))) return
  return {
    display: map.display,
    displays: map.displays,
    dpi: map.dpi,
    windowXYWH: [x, y, w, h],
    units: 'physical pixels',
  }
}

export function physicalPoint(endpoint: Endpoint, [u, v]: [number, number]) {
  if (![u, v].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) return
  const map = geometry(endpoint.layout, endpoint.rect)
  if (!map) return
  const [x, y, w, h] = endpoint.rect
  const px = x + Math.round(u * (w - 1)),
    py = y + Math.round(v * (h - 1))
  if (map.displays.some(({ xywh: [l, t, width, height] }) => px >= l && px < l + width && py >= t && py < t + height))
    return [px, py]
}
