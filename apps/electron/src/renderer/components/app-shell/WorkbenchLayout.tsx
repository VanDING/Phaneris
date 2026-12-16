import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { animate, motion, useMotionValue, useReducedMotionConfig } from 'motion/react'
import { motionTween } from '@phaneris/ui/motion'
import { MIN_COMPANION_PRIMARY_WIDTH, MIN_WORKBENCH_WIDTH } from '@/atoms/workbench'
import { PANEL_GAP } from './panel-constants'
import { WorkbenchResizeSash } from './WorkbenchResizeSash'

const DEFAULT_PRIMARY_SHARE = 0.45

/** Both panels spend one content-row budget, excluding the sidebar/navigator. */
function workbenchWidths(row: number, requested: number | undefined, open: boolean, full: boolean) {
  if (!open) return { primary: row, workbench: 0, gap: 0, maximum: 0 }
  if (full) return { primary: 0, workbench: row, gap: 0, maximum: 0 }

  const gap = Math.min(row, PANEL_GAP)
  const budget = row - gap
  const preferredMinimum = MIN_COMPANION_PRIMARY_WIDTH + MIN_WORKBENCH_WIDTH
  // On narrow rows both sides yield proportionally. The saved sash preference
  // remains effective when the row can meet both preferred minimums again.
  const workbenchMinimum = MIN_WORKBENCH_WIDTH * Math.min(1, budget / preferredMinimum)
  const maximum = budget - workbenchMinimum
  const preferred = requested ?? Math.round(budget * DEFAULT_PRIMARY_SHARE)
  const primary = Math.min(maximum, Math.max(MIN_COMPANION_PRIMARY_WIDTH, preferred))
  return { primary, workbench: budget - primary, gap, maximum }
}

interface WorkbenchLayoutProps<Entry> {
  entry?: Entry
  fullWidth: boolean
  primaryWidth?: number
  isResizing?: boolean
  onResize(width: number | undefined, maximum: number): void
  onDraggingChange?(dragging: boolean): void
  primary: React.ReactNode
  renderWorkbench: (entry: Entry) => React.ReactNode
}

/** A persistent dock gives opening and closing the same painted starting point. */
export function WorkbenchLayout<Entry extends object>({ entry, fullWidth, primaryWidth, isResizing, onResize, onDraggingChange, primary, renderWorkbench }: WorkbenchLayoutProps<Entry>) {
  const rowRef = useRef<HTMLDivElement>(null)
  const [rowWidth, setRowWidth] = useState(0)
  const previousRowWidth = useRef(rowWidth)
  const [retained, setRetained] = useState(entry)
  const reduceMotion = useReducedMotionConfig()
  const primarySize = useMotionValue(0)
  const dockSize = useMotionValue(0)
  const gapSize = useMotionValue(0)
  const primaryRef = useRef<HTMLDivElement>(null)
  const dockRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const row = rowRef.current
    if (!row) return
    setRowWidth(row.getBoundingClientRect().width)
    // ResizeObserver runs before paint. Commit and jump the motion values here,
    // rather than scheduling a zero-duration tween for a later animation frame.
    const observer = new ResizeObserver(([size]) => flushSync(() => setRowWidth(size.contentRect.width)))
    observer.observe(row)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => { if (entry) setRetained(entry) }, [entry])
  const widths = workbenchWidths(rowWidth, primaryWidth, !!entry, fullWidth)
  const open = !!entry
  useLayoutEffect(() => {
    const snap = isResizing || reduceMotion || previousRowWidth.current !== rowWidth
    previousRowWidth.current = rowWidth
    const targets = [[primarySize, widths.primary], [dockSize, widths.workbench], [gapSize, widths.gap]] as const
    if (snap) {
      for (const [value, target] of targets) value.jump(target)
      // Motion normally paints on the next rAF. Resize and pointer ownership
      // require these dimensions in this paint, including a resize mid-tween.
      if (primaryRef.current) primaryRef.current.style.width = `${widths.primary}px`
      if (dockRef.current) {
        dockRef.current.style.width = `${widths.workbench}px`
        dockRef.current.style.marginLeft = `${widths.gap}px`
      }
      if (!open) setRetained(undefined)
      return
    }
    let active = true
    const controls = targets.map(([value, target]) => animate(value, target, motionTween(reduceMotion, 'spatial', 'move')))
    void controls[1].then(() => { if (active && !open) setRetained(undefined) })
    return () => { active = false; controls.forEach(control => control.stop()) }
  }, [widths.primary, widths.workbench, widths.gap, rowWidth, open, isResizing, reduceMotion, primarySize, dockSize, gapSize])
  const rendered = entry ?? retained

  return (
    // The content row is the document's main landmark: everything the user came
    // to read or act on lives here. Without it the whole app had no `main`, so a
    // screen reader had no "skip to content" target and every axe run reported
    // `landmark-one-main` on all 25 surfaces.
    <div ref={rowRef} className="flex h-full min-w-0 flex-1" data-workbench-row role="main">
      <motion.div ref={primaryRef} className="flex h-full shrink-0" style={{ gap: PANEL_GAP, width: primarySize }} initial={false}>
        {primary}
      </motion.div>
      <motion.div ref={dockRef} className="relative flex h-full shrink-0" data-workbench-dock
        inert={!entry} aria-hidden={!entry || undefined}
        initial={false} style={{ width: dockSize, marginLeft: gapSize }}>
        {entry && widths.maximum > MIN_COMPANION_PRIMARY_WIDTH && (
          <WorkbenchResizeSash primaryWidth={widths.primary} maxWidth={widths.maximum} onResize={onResize} onDraggingChange={onDraggingChange} />
        )}
        {rendered && renderWorkbench(rendered)}
      </motion.div>
    </div>
  )
}
