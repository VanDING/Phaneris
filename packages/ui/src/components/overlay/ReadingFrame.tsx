import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

export type ReadingLayout = 'document' | 'viewer' | 'media'

const sheetLayout: Record<ReadingLayout, string> = {
  document: 'm-auto w-full max-w-[960px]',
  viewer: 'flex min-h-0 flex-1 flex-col overflow-hidden',
  media: cn(
    'm-auto max-w-full overflow-hidden p-1.5 has-[>audio]:w-96 [&>audio]:block',
    '[&>:is(img,video)]:max-h-[calc(100cqh-0.75rem)] [&>:is(img,video)]:max-w-full [&>:is(img,video)]:object-contain',
  ),
}

/** Prose scrolls with the sheet. Native viewers own their viewport and media fits its canvas. */
export function ReadingFrame({ children, header, layout = 'document', inOverlay = false }: {
  children: ReactNode
  header?: ReactNode
  layout?: ReadingLayout
  /** FullscreenOverlayBase already supplies the backdrop, scrolling and edge fades. */
  inOverlay?: boolean
}) {
  return (
    <div data-slot="reading-canvas" className={cn('@container/reading min-w-0', !inOverlay && [
      'h-full min-h-0 bg-foreground-3', layout === 'document' ? 'overflow-auto' : 'overflow-hidden',
    ])}>
      <div className={cn('flex flex-col px-2 @panel-compact/reading:px-4 @panel-medium/reading:px-6',
        layout === 'document'
          ? 'min-h-full py-4 @panel-compact/reading:py-8 @panel-medium/reading:py-16'
          : 'h-full min-h-0 py-2 @panel-compact/reading:py-4 @panel-medium/reading:py-6',
        layout === 'media' && '[container-type:size]',
      )}>
        <article data-slot="reading-sheet" data-layout={layout} className={cn(
          'min-w-0 select-text rounded-shape-xl bg-background shadow-strong', sheetLayout[layout],
        )}>
          {header}
          {layout === 'document' ? <div className="break-words px-4 py-4 text-body @panel-compact/reading:px-6 @panel-compact/reading:py-6 @panel-medium/reading:px-10 @panel-medium/reading:py-8">
            {children}
          </div> : children}
        </article>
      </div>
    </div>
  )
}
