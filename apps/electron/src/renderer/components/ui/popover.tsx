import * as React from 'react'
import { Popover as Primitive } from '@base-ui/react/popover'
import { useRender } from '@base-ui/react/use-render'
import { overlayRender } from '@phaneris/ui/overlay-render'
import { popupFocus } from '@phaneris/ui/popup-events'
import { PortalStackProvider, usePortalLayer } from '@phaneris/ui/context'
import { cn } from '@/lib/utils'

type Dismiss = Pick<PopoverContentProps, 'onEscapeKeyDown' | 'onInteractOutside'>
const PopoverContext = React.createContext<{
  anchor: React.RefObject<HTMLElement | null>
  dismiss: React.RefObject<Dismiss | null>
} | null>(null)

function Popover({ onOpenChange, ...props }: Primitive.Root.Props) {
  const anchor = React.useRef<HTMLElement>(null)
  const dismiss = React.useRef<Dismiss | null>(null)
  return (
    <PopoverContext.Provider value={{ anchor, dismiss }}>
      <Primitive.Root {...props} onOpenChange={(open, details) => {
        if (!open) {
          const handler = details.reason === 'escape-key' ? dismiss.current?.onEscapeKeyDown
            : details.reason === 'outside-press' || details.reason === 'focus-out' ? dismiss.current?.onInteractOutside
              : undefined
          if (handler) {
            handler(details.event as KeyboardEvent)
            if (details.event.defaultPrevented) {
              details.cancel()
              return
            }
          }
        }
        onOpenChange?.(open, details)
      }} />
    </PopoverContext.Provider>
  )
}

function PopoverTrigger({ asChild, children, ...props }: Primitive.Trigger.Props & { asChild?: boolean }) {
  return <Primitive.Trigger data-slot="popover-trigger" {...overlayRender(asChild, children)} {...props} />
}

type PopoverContentProps = Omit<React.ComponentProps<typeof Primitive.Popup>, 'className' | 'style'> &
  Pick<Primitive.Positioner.Props, 'align' | 'side' | 'sideOffset' | 'alignOffset' | 'collisionPadding' | 'collisionBoundary' | 'sticky' | 'anchor'> & {
    className?: string
    style?: React.CSSProperties
    onOpenAutoFocus?: (event: Event) => void
    onCloseAutoFocus?: (event: Event) => void
    onInteractOutside?: (event: Event) => void
    onEscapeKeyDown?: (event: KeyboardEvent) => void
  }

function PopoverContent({
  className, style, align = 'center', side, sideOffset = 4, alignOffset, collisionPadding = 20,
  collisionBoundary, sticky, anchor, children, onOpenAutoFocus, onCloseAutoFocus, onInteractOutside,
  onEscapeKeyDown, ...props
}: PopoverContentProps) {
  const context = React.useContext(PopoverContext)
  const layer = usePortalLayer('dropdown', className)
  const zIndex = style?.zIndex ?? layer
  const anchorRef = context?.anchor
  const dismissRef = context?.dismiss
  React.useLayoutEffect(() => {
    if (!dismissRef) return
    dismissRef.current = { onEscapeKeyDown, onInteractOutside }
    return () => { dismissRef.current = null }
  }, [dismissRef, onEscapeKeyDown, onInteractOutside])

  return (
    <Primitive.Portal>
      <Primitive.Positioner
        anchor={anchor ?? anchorRef}
        align={align}
        side={side}
        alignOffset={alignOffset}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        collisionBoundary={collisionBoundary}
        sticky={sticky}
        className="isolate"
        style={{ zIndex }}
      >
        <Primitive.Popup
          data-slot="popover-content"
          className={cn('craft-popover popover-styled craft-float-motion motion-surface w-72 origin-(--transform-origin) p-4 outline-hidden', className)}
          style={style}
          initialFocus={onOpenAutoFocus && popupFocus(onOpenAutoFocus)}
          finalFocus={onCloseAutoFocus && popupFocus(onCloseAutoFocus)}
          {...props}
        >
          <PortalStackProvider layer={String(zIndex)}>{children}</PortalStackProvider>
        </Primitive.Popup>
      </Primitive.Positioner>
    </Primitive.Portal>
  )
}

function PopoverAnchor({ asChild, children, ...props }: React.ComponentProps<'div'> & { asChild?: boolean }) {
  const context = React.useContext(PopoverContext)
  const composition = overlayRender(asChild, children)
  return useRender({
    defaultTagName: 'div',
    ref: context?.anchor,
    render: composition.render,
    props: { 'data-slot': 'popover-anchor', children: composition.children, ...props },
  })
}

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor }
