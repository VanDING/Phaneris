import { useState, useLayoutEffect, type RefObject } from 'react'

/**
 * Tracks the outer width so padding changes at a layout breakpoint do not
 * change the measurement that selected that layout.
 *
 * Used by AppShell to derive `isAutoCompact` — when the shell container
 * is narrower than the mobile threshold, sidebar/navigator auto-collapse
 * and panels switch to single-panel mode.
 *
 * Returns 0 until the element is first measured.
 */
export function useContainerWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return

    const measure = () => setWidth(el.getBoundingClientRect().width)
    const observer = new ResizeObserver(measure)
    observer.observe(el, { box: 'border-box' })
    window.addEventListener('resize', measure)
    measure()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [ref])

  return width
}
