import * as React from "react"
import { Select as SelectPrimitive } from "@base-ui/react/select"
import { Check, ChevronDown, ChevronUp } from "@phaneris/ui/icons"
import { cn } from "@/lib/utils"
import { PortalStackProvider, usePortalLayer } from '@phaneris/ui/context'

function Select({ onValueChange, ...props }: Omit<SelectPrimitive.Root.Props<string>, "onValueChange"> & {
  onValueChange?: (value: string) => void
}) {
  return <SelectPrimitive.Root {...props} onValueChange={(value) => { if (value !== null) onValueChange?.(value) }} />
}

const SelectGroup = SelectPrimitive.Group

const SelectValue = SelectPrimitive.Value

/** Shared face for a select and a searchable combobox. Each primitive owns its keyboard behavior. */
export function SelectTriggerButton({ className, children, ...props }: React.ComponentPropsWithRef<'button'>) {
  return <button type="button" data-slot="select-trigger" {...props} className={cn(
    "craft-control craft-field-input flex h-control-lg w-full items-center justify-between gap-2 whitespace-nowrap rounded-md border not-focus-visible:shadow-xs px-3 py-2 text-body placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1 select-none data-popup-open:ring-1 data-popup-open:ring-foreground/30",
    className,
  )}>
    {children}
    <ChevronDown aria-hidden="true" className="size-4 shrink-0 opacity-50" />
  </button>
}

function SelectTrigger(props: React.ComponentProps<typeof SelectPrimitive.Trigger>) {
  return <SelectPrimitive.Trigger render={<SelectTriggerButton />} {...props} />
}

function SelectScrollUpButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollUpArrow>) {
  return (
    <SelectPrimitive.ScrollUpArrow
      data-slot="select-scroll-up-button"
      className={cn(
        "flex cursor-default items-center justify-center py-1",
        className
      )}
      {...props}
    >
      <ChevronUp className="size-4" />
    </SelectPrimitive.ScrollUpArrow>
  )
}

function SelectScrollDownButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollDownArrow>) {
  return (
    <SelectPrimitive.ScrollDownArrow
      data-slot="select-scroll-down-button"
      className={cn(
        "flex cursor-default items-center justify-center py-1",
        className
      )}
      {...props}
    >
      <ChevronDown className="size-4" />
    </SelectPrimitive.ScrollDownArrow>
  )
}

function SelectContent({
  className, children, container, style, side, align, sideOffset = 4, ...props
}: Omit<React.ComponentProps<typeof SelectPrimitive.Popup>, "className" | "style"> &
  Pick<SelectPrimitive.Positioner.Props, "side" | "align" | "sideOffset"> & {
    container?: HTMLElement | null
    className?: string
    style?: React.CSSProperties
  }) {
  const layer = usePortalLayer("dropdown", className)
  const zIndex = style?.zIndex ?? layer
  return (
    <SelectPrimitive.Portal container={container}>
      <SelectPrimitive.Positioner side={side} align={align} sideOffset={sideOffset} alignItemWithTrigger={false} className="isolate" style={{ zIndex }}>
        <SelectPrimitive.Popup
          data-slot="select-content"
          style={style}
          className={cn("craft-popover popover-styled motion-surface relative min-w-(--anchor-width) origin-(--transform-origin) overflow-hidden outline-none transition-opacity data-[starting-style]:opacity-0 data-[ending-style]:opacity-0", className)}
          {...props}
        >
          <PortalStackProvider layer={String(zIndex)}>
            <SelectScrollUpButton />
            <SelectPrimitive.List className="max-h-[min(24rem,var(--available-height))] overflow-y-auto p-1">{children}</SelectPrimitive.List>
            <SelectScrollDownButton />
          </PortalStackProvider>
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  )
}

function SelectLabel({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.GroupLabel>) {
  return (
    <SelectPrimitive.GroupLabel
      data-slot="select-label"
      className={cn("px-2 py-1.5 text-body font-semibold", className)}
      {...props}
    />
  )
}

export const selectItemClassName = "craft-menu-item relative flex w-full cursor-default select-none items-center rounded-sm py-[var(--theme-menu-item-padding-y)] pl-2 pr-8 text-body outline-none data-highlighted:bg-foreground/5 data-[disabled]:pointer-events-none data-[disabled]:opacity-50"

function SelectItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(selectItemClassName, className)}
      {...props}
    >
      <span className="absolute right-2 flex size-3.5 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <Check className="size-4" />
        </SelectPrimitive.ItemIndicator>
      </span>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Separator>) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("-mx-1 my-1 h-px bg-muted", className)}
      {...props}
    />
  )
}

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
}
