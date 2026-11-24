import * as React from "react"
import { ScrollArea as ScrollAreaPrimitive } from "@base-ui/react/scroll-area"
import { cn } from "@/lib/utils"

interface ScrollAreaProps extends React.ComponentProps<typeof ScrollAreaPrimitive.Root> {
  /** Ref to the scrollable viewport element */
  viewportRef?: React.RefObject<HTMLDivElement | null>
  /** Classes for the element that actually scrolls (e.g. scroll-driven masks). */
  viewportClassName?: string
  /** Keep vertically scrolling content within the viewport's inline size. */
  constrainContentWidth?: boolean
}

function ScrollArea({
  className,
  children,
  viewportRef,
  viewportClassName,
  constrainContentWidth,
  ...props
}: ScrollAreaProps) {
  const fallbackViewportRef = React.useRef<HTMLDivElement>(null)
  const resolvedViewportRef = viewportRef ?? fallbackViewportRef

  React.useLayoutEffect(() => {
    const viewport = resolvedViewportRef.current
    if (!viewport || !viewportClassName) return

    // Base UI keeps overflow: scroll on its viewport. When content shrinks, its
    // scroll timeline can retain the previous filled frame at a zero range.
    const updateOverflow = () => {
      viewport.dataset.scrollableY = String(viewport.scrollHeight > viewport.clientHeight)
    }
    const observer = new ResizeObserver(updateOverflow)
    observer.observe(viewport)
    if (viewport.firstElementChild) observer.observe(viewport.firstElementChild)
    updateOverflow()
    return () => { observer.disconnect() }
  }, [resolvedViewportRef, viewportClassName])

  return (
    <ScrollAreaPrimitive.Root
      data-slot="scroll-area"
      className={cn("relative overflow-hidden", className)}
      {...props}
    >
      <ScrollAreaPrimitive.Viewport
        ref={resolvedViewportRef}
        data-slot="scroll-area-viewport"
        className={cn("h-full w-full rounded-[inherit]", viewportClassName)}
      >
        <ScrollAreaPrimitive.Content style={constrainContentWidth ? { minWidth: 0 } : undefined}>
          {children}
        </ScrollAreaPrimitive.Content>
      </ScrollAreaPrimitive.Viewport>
      <ScrollBar />
      <ScrollAreaPrimitive.Corner />
    </ScrollAreaPrimitive.Root>
  )
}

function ScrollBar({
  className,
  orientation = "vertical",
  ...props
}: React.ComponentProps<typeof ScrollAreaPrimitive.Scrollbar>) {
  return (
    <ScrollAreaPrimitive.Scrollbar
      data-slot="scroll-bar"
      orientation={orientation}
      className={cn(
        "absolute z-component-content flex touch-none select-none transition-colors",
        orientation === "vertical" &&
          "inset-y-0 end-0 w-2 border-l border-l-transparent p-[1px]",
        orientation === "horizontal" &&
          "inset-x-0 bottom-0 h-2.5 flex-col border-t border-t-transparent p-[1px]",
        className
      )}
      {...props}
    >
      <ScrollAreaPrimitive.Thumb className="relative h-(--scroll-area-thumb-height) w-(--scroll-area-thumb-width) rounded-full bg-border" />
    </ScrollAreaPrimitive.Scrollbar>
  )
}

export { ScrollArea, ScrollBar }
