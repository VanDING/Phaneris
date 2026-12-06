import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { overlayRender } from "@phaneris/ui/overlay-render"
import { XIcon } from "@phaneris/ui/icons"
import { useTranslation } from "react-i18next"

import { cn } from "@/lib/utils"
import { PortalStackProvider, usePortalLayer } from '@phaneris/ui/context'

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({ asChild, children, ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger> & { asChild?: boolean }) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...overlayRender(asChild, children)} {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ asChild, children, ...props }: React.ComponentProps<typeof DialogPrimitive.Close> & { asChild?: boolean }) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...overlayRender(asChild, children)} {...props} />
}

function DialogOverlay({
  className,
  style,
  ...props
}: Omit<React.ComponentProps<typeof DialogPrimitive.Backdrop>, 'className' | 'style'> & { className?: string; style?: React.CSSProperties }) {
  const layer = usePortalLayer('modal', className)
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      style={{ zIndex: layer, ...style }}
      className={cn(
        "craft-float-motion motion-surface fixed inset-0 z-modal bg-black/50",
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  style,
  showCloseButton = true,
  ...props
}: Omit<React.ComponentProps<typeof DialogPrimitive.Popup>, 'className' | 'style'> & { className?: string; style?: React.CSSProperties } & {
  showCloseButton?: boolean
}) {
  const { t } = useTranslation()
  const layer = usePortalLayer('modal', className)
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <PortalStackProvider layer={String(style?.zIndex ?? layer)}>
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        style={{ zIndex: layer, ...style }}
        className={cn(
          "craft-dialog popover-styled craft-float-motion motion-surface fixed top-[50%] left-[50%] z-modal grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 p-6 outline-none sm:max-w-lg",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="craft-icon-button ring-offset-background focus:ring-ring data-open:bg-foreground/5 absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
            <span className="sr-only">{t("common.close")}</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
      </PortalStackProvider>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-center sm:text-left", className)}
      {...props}
    />
  )
}

/**
 * Dialog action row (cancel / optional extra / confirm).
 *
 * `gap-2` is the only spacing between those buttons: `flex-col-reverse` on
 * narrow viewports, a right-aligned row from `sm` up. Do not override it —
 * `className="gap-0"` or `sm:gap-0` collapses the row into touching buttons,
 * because a `sm:` utility beats the bare `gap-2` for every viewport ≥ 40rem,
 * which is every desktop window.
 */
function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    />
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-title leading-none font-semibold", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-muted-foreground text-body", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
