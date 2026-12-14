export type Box = [number, number, number, number]
export type Layout = {
  display: string
  displays: { id: string; xywh: Box; dpi: number }[]
  dpi: number
  outer: Box
  frame: Box
}
export type Endpoint = { layout: string; rect: Box }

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
