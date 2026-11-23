import * as React from "react"
import { Drawer as DrawerPrimitive } from "@base-ui/react/drawer"
import { overlayRender } from "../../lib/overlay-render"
import { popupFocus } from "../../lib/popup-events"

import { cn } from "../../lib/utils"
import { PortalStackProvider, usePortalLayer } from '../../context/PortalStackContext'

const directions = { bottom: "down", top: "up", left: "left", right: "right" } as const
const Direction = React.createContext<keyof typeof directions>("bottom")

function Drawer({ direction = "bottom", ...props }: DrawerPrimitive.Root.Props & { direction?: keyof typeof directions }) {
  return <Direction.Provider value={direction}><DrawerPrimitive.Root swipeDirection={directions[direction]} {...props} /></Direction.Provider>
}

function DrawerTrigger({ asChild, children, ...props }: React.ComponentProps<typeof DrawerPrimitive.Trigger> & { asChild?: boolean }) {
  return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...overlayRender(asChild, children)} {...props} />
}

function DrawerPortal({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Portal>) {
  return <DrawerPrimitive.Portal data-slot="drawer-portal" {...props} />
}

function DrawerClose({ asChild, children, ...props }: React.ComponentProps<typeof DrawerPrimitive.Close> & { asChild?: boolean }) {
  return <DrawerPrimitive.Close data-slot="drawer-close" {...overlayRender(asChild, children)} {...props} />
}

function DrawerOverlay({
  className,
  style,
  ...props
}: Omit<React.ComponentProps<typeof DrawerPrimitive.Backdrop>, 'className' | 'style'> & { className?: string; style?: React.CSSProperties }) {
  const layer = usePortalLayer('modal', className)
  return (
    <DrawerPrimitive.Backdrop
      data-slot="drawer-overlay"
      style={{ zIndex: layer, ...style }}
      className={cn(
        "motion-surface transition-opacity data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 fixed inset-0 z-modal bg-black/50",
        className
      )}
      {...props}
    />
  )
}

function DrawerContent({
  className,
  children,
  overlay,
  onOpenAutoFocus,
  style,
  ...props
}: Omit<React.ComponentProps<typeof DrawerPrimitive.Popup>, 'className' | 'style'> & { className?: string; style?: React.CSSProperties } & {
  overlay?: React.ReactNode
  onOpenAutoFocus?: (event: Event) => void
}) {
  const layer = usePortalLayer('modal', className)
  const direction = React.useContext(Direction)
  return (
    <DrawerPortal data-slot="drawer-portal">
      {overlay !== undefined ? overlay : <DrawerOverlay />}
      <DrawerPrimitive.Viewport className="pointer-events-none fixed inset-0" style={{ zIndex: layer }}>
      <DrawerPrimitive.Popup
        initialFocus={onOpenAutoFocus && popupFocus(onOpenAutoFocus)}
        data-direction={direction}
        data-slot="drawer-content"
        style={{ zIndex: layer, ...style }}
        className={cn(
          "group/drawer-content pointer-events-auto bg-background fixed flex h-auto flex-col outline-none transition-transform duration-300 data-swiping:duration-0 motion-reduce:transition-none",
          "data-[direction=top]:translate-y-(--drawer-swipe-movement-y) data-[direction=top]:data-[starting-style]:-translate-y-full data-[direction=top]:data-[ending-style]:-translate-y-full data-[direction=top]:inset-x-0 data-[direction=top]:top-0 data-[direction=top]:mb-24 data-[direction=top]:max-h-[80vh] data-[direction=top]:rounded-b-lg data-[direction=top]:border-b",
          "data-[direction=bottom]:translate-y-(--drawer-swipe-movement-y) data-[direction=bottom]:data-[starting-style]:translate-y-full data-[direction=bottom]:data-[ending-style]:translate-y-full data-[direction=bottom]:inset-x-0 data-[direction=bottom]:bottom-0 data-[direction=bottom]:mt-24 data-[direction=bottom]:max-h-[80vh] data-[direction=bottom]:rounded-t-lg data-[direction=bottom]:border-t",
          "data-[direction=right]:translate-x-(--drawer-swipe-movement-x) data-[direction=right]:data-[starting-style]:translate-x-full data-[direction=right]:data-[ending-style]:translate-x-full data-[direction=right]:inset-y-0 data-[direction=right]:right-0 data-[direction=right]:w-3/4 data-[direction=right]:border-l data-[direction=right]:sm:max-w-sm",
          "data-[direction=left]:translate-x-(--drawer-swipe-movement-x) data-[direction=left]:data-[starting-style]:-translate-x-full data-[direction=left]:data-[ending-style]:-translate-x-full data-[direction=left]:inset-y-0 data-[direction=left]:left-0 data-[direction=left]:w-3/4 data-[direction=left]:border-r data-[direction=left]:sm:max-w-sm",
          className
        )}
        {...props}
      >
        <PortalStackProvider layer={String(style?.zIndex ?? layer)}>
        <div className="bg-muted mx-auto mt-4 hidden h-2 w-[100px] shrink-0 rounded-full group-data-[direction=bottom]/drawer-content:block" />
        {children}
        </PortalStackProvider>
      </DrawerPrimitive.Popup>
      </DrawerPrimitive.Viewport>
    </DrawerPortal>
  )
}

function DrawerHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-header"
      className={cn(
        "flex flex-col gap-0.5 p-4 group-data-[direction=bottom]/drawer-content:text-center group-data-[direction=top]/drawer-content:text-center md:gap-1.5 md:text-left",
        className
      )}
      {...props}
    />
  )
}

function DrawerFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  )
}

function DrawerTitle({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Title>) {
  return (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={cn("text-foreground font-semibold", className)}
      {...props}
    />
  )
}

function DrawerDescription({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Description>) {
  return (
    <DrawerPrimitive.Description
      data-slot="drawer-description"
      className={cn("text-muted-foreground text-body", className)}
      {...props}
    />
  )
}

export {
  Drawer,
  DrawerPortal,
  DrawerOverlay,
  DrawerTrigger,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
}
