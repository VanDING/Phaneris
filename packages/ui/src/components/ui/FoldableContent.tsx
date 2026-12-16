import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from '@phaneris/ui/icons'
import { cn } from '../../lib/utils'

export function FoldableContent({ children, previewLines, className }: {
  children: ReactNode
  previewLines: number
  className?: string
}) {
  const { t } = useTranslation()
  const id = useId()
  const bodyRef = useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = useState<boolean>()
  const [expanded, setExpanded] = useState(false)

  useLayoutEffect(() => {
    const body = bodyRef.current!
    // ResizeObserver supplies the initial layout too. A synchronous offsetHeight
    // read here forces layout of every distant content-visibility row on mount.
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const lineHeight = parseFloat(getComputedStyle(body).lineHeight)
      const height = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height
      setOverflows(Math.round(height) > Math.round(previewLines * lineHeight))
    })
    observer.observe(body)
    return () => observer.disconnect()
  }, [previewLines])

  // Apply the preview limit before the first measurement so a long message
  // cannot briefly expand the transcript and displace its scroll anchor.
  const folded = overflows !== false && !expanded
  return (
    <>
      <div id={id} className={cn(className, folded && 'overflow-clip')} data-expanded={overflows && expanded}
        style={folded ? { maxHeight: previewLines + 'lh' } : undefined}
        onFocusCapture={event => {
          if (folded && event.target.getBoundingClientRect().bottom > event.currentTarget.getBoundingClientRect().bottom) {
            setExpanded(true)
          }
        }}>
        <div className="flow-root" ref={bodyRef}>{children}</div>
      </div>
      {overflows && (
        <button type="button" aria-controls={id} aria-expanded={expanded}
          className="craft-control ml-auto mt-1 flex items-center gap-1 rounded-shape-sm px-1 py-0.5 text-meta text-text-secondary hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
          onClick={() => setExpanded(!expanded)}>
          {expanded ? t('chat.collapseMessage') : t('chat.expandMessage')}
          <ChevronDown aria-hidden="true" className={cn('size-3', expanded && 'rotate-180')} />
        </button>
      )}
    </>
  )
}
