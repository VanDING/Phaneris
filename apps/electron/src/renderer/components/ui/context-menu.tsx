import * as React from "react"
import { MenuPopup } from '@phaneris/ui/ui/menu-popup'
import { overlayRender } from '@phaneris/ui/overlay-render'
import { menuItemClick } from '@phaneris/ui/popup-events'
import { ContextMenu as ContextMenuPrimitive } from '@base-ui/react/context-menu'
import { CheckIcon, ChevronRightIcon, CircleIcon } from "@phaneris/ui/icons"

import { cn } from "@/lib/utils"

// Context for keyboard shortcut registration and menu control
type ShortcutHandler = () => void
const ContextMenuShortcutContext = React.createContext<{
  register: (key: string, handler: ShortcutHandler) => void
  unregister: (key: string) => void
} | null>(null)

function ContextMenu({
  onOpenChange,
  ...props
}: ContextMenuPrimitive.Root.Props & { modal?: boolean }) {
  return (
    <ContextMenuPrimitive.Root
      data-slot="context-menu"
      onOpenChange={onOpenChange}
      {...props}
    />
  )
}

function ContextMenuTrigger({ asChild, children, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Trigger> & { asChild?: boolean }) {
  return <ContextMenuPrimitive.Trigger data-slot="context-menu-trigger" {...overlayRender(asChild, children)} {...props} />
}

function ContextMenuGroup({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Group>) {
  return (
    <ContextMenuPrimitive.Group data-slot="context-menu-group" {...props} />
  )
}

function ContextMenuPortal({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Portal>) {
  return (
    <ContextMenuPrimitive.Portal data-slot="context-menu-portal" {...props} />
  )
}

function ContextMenuSub({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.SubmenuRoot>) {
  return <ContextMenuPrimitive.SubmenuRoot data-slot="context-menu-sub" {...props} />
}

function ContextMenuRadioGroup({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.RadioGroup>) {
  return (
    <ContextMenuPrimitive.RadioGroup
      data-slot="context-menu-radio-group"
      {...props}
    />
  )
}

function ContextMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.SubmenuTrigger> & {
  inset?: boolean
}) {
  return (
    <ContextMenuPrimitive.SubmenuTrigger
      data-slot="context-menu-sub-trigger"
      data-inset={inset}
      className={cn(
        "data-highlighted:bg-foreground/5 data-popup-open:bg-foreground/5 [&>svg:not([class*='text-'])]:text-muted-foreground flex cursor-default items-center rounded-sm px-2 py-[var(--theme-menu-item-padding-y)] text-body outline-hidden select-none data-[inset]:pl-8 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      {children}
      <ChevronRightIcon className="ml-auto" />
    </ContextMenuPrimitive.SubmenuTrigger>
  )
}

function ContextMenuSubContent({
  className,
  ...props
}: React.ComponentProps<typeof MenuPopup>) {
  return (
    <MenuPopup
      data-slot="context-menu-sub-content"
      className={cn(
        "craft-popover popover-styled motion-surface transition-opacity data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-dropdown min-w-[8rem] origin-(--transform-origin) overflow-hidden p-1",
        className
      )}
      {...props}
    />
  )
}

function ContextMenuContent({
  className,
  onKeyDown,
  children,
  ...props
}: React.ComponentProps<typeof MenuPopup>) {
  const shortcutRegistry = React.useRef<Map<string, ShortcutHandler>>(new Map())
  const contentRef = React.useRef<HTMLDivElement>(null)


  const contextValue = React.useMemo(() => ({
    register: (key: string, handler: ShortcutHandler) => {
      shortcutRegistry.current.set(key.toLowerCase(), handler)
    },
    unregister: (key: string) => {
      shortcutRegistry.current.delete(key.toLowerCase())
    },
  }), [])

  const handleKeyDown = React.useCallback<NonNullable<React.ComponentProps<typeof MenuPopup>["onKeyDown"]>>((e) => {
    // Call original onKeyDown if provided
    onKeyDown?.(e)

    // Check if key matches a registered shortcut
    const handler = shortcutRegistry.current.get(e.key.toLowerCase())
    if (handler && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault()
      handler()
    }
  }, [onKeyDown])

  return (
      <MenuPopup
        ref={contentRef}
        data-slot="context-menu-content"
        isContextMenu
        onKeyDown={handleKeyDown}
        className={cn(
          "craft-popover popover-styled motion-surface transition-opacity data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-dropdown max-h-(--available-height) min-w-[8rem] origin-(--transform-origin) overflow-x-hidden overflow-y-auto p-1",
          className
        )}
        {...props}
      >
        <ContextMenuShortcutContext.Provider value={contextValue}>
          {children}
        </ContextMenuShortcutContext.Provider>
      </MenuPopup>
  )
}

type LegacyItemProps = Omit<React.ComponentProps<typeof ContextMenuPrimitive.Item>, 'className' | 'onSelect'> & { className?: string; onSelect?: (event: Event) => void }

function ContextMenuItem({
  className,
  inset,
  variant = "default",
  shortcut,
  children,
  onClick,
  onSelect,
  ref,
  ...props
}: LegacyItemProps & {
  inset?: boolean
  variant?: "default" | "destructive"
  shortcut?: string
}) {
  const itemRef = React.useRef<HTMLDivElement>(null)
  const shortcutContext = React.useContext(ContextMenuShortcutContext)

  React.useEffect(() => {
    if (!shortcut || !shortcutContext || !(onClick || onSelect)) return

    // Activate the same menu item as a pointer click.
    const handler = () => {
      itemRef.current?.click()
    }
    shortcutContext.register(shortcut, handler)

    return () => {
      shortcutContext.unregister(shortcut)
    }
  }, [shortcut, shortcutContext, onClick, onSelect])

  return (
    <ContextMenuPrimitive.Item
      data-slot="context-menu-item"
      data-inset={inset}
      data-variant={variant}
      ref={(element) => {
        itemRef.current = element as HTMLDivElement | null
        if (typeof ref === "function") return ref(element)
        if (ref) ref.current = element
      }}
      onClick={menuItemClick(onClick, onSelect)}
      className={cn(
        "data-highlighted:bg-foreground/5 data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 dark:data-[variant=destructive]:focus:bg-destructive/20 data-[variant=destructive]:focus:text-destructive data-[variant=destructive]:*:[svg]:!text-destructive [&>svg:not([class*='text-'])]:text-muted-foreground craft-menu-item relative flex cursor-default items-center gap-2 rounded-sm px-2 py-[var(--theme-menu-item-padding-y)] text-body outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-8 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      {children}
      {shortcut && <ContextMenuShortcut>{shortcut}</ContextMenuShortcut>}
    </ContextMenuPrimitive.Item>
  )
}

function ContextMenuCheckboxItem({
  className,
  children,
  checked,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.CheckboxItem>) {
  return (
    <ContextMenuPrimitive.CheckboxItem
      data-slot="context-menu-checkbox-item"
      className={cn(
        "data-highlighted:bg-foreground/5 craft-menu-item relative flex cursor-default items-center gap-2 rounded-sm py-[var(--theme-menu-item-padding-y)] pr-2 pl-8 text-body outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      checked={checked}
      {...props}
    >
      <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
        <ContextMenuPrimitive.CheckboxItemIndicator>
          <CheckIcon className="size-4" />
        </ContextMenuPrimitive.CheckboxItemIndicator>
      </span>
      {children}
    </ContextMenuPrimitive.CheckboxItem>
  )
}

function ContextMenuRadioItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.RadioItem>) {
  return (
    <ContextMenuPrimitive.RadioItem
      data-slot="context-menu-radio-item"
      className={cn(
        "data-highlighted:bg-foreground/5 craft-menu-item relative flex cursor-default items-center gap-2 rounded-sm py-[var(--theme-menu-item-padding-y)] pr-2 pl-8 text-body outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
        <ContextMenuPrimitive.RadioItemIndicator>
          <CircleIcon className="size-2 fill-current" />
        </ContextMenuPrimitive.RadioItemIndicator>
      </span>
      {children}
    </ContextMenuPrimitive.RadioItem>
  )
}

function ContextMenuLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.GroupLabel> & {
  inset?: boolean
}) {
  return (
    <ContextMenuPrimitive.GroupLabel
      data-slot="context-menu-label"
      data-inset={inset}
      className={cn(
        "text-foreground px-2 py-[var(--theme-menu-item-padding-y)] text-body font-medium data-[inset]:pl-8",
        className
      )}
      {...props}
    />
  )
}

function ContextMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Separator>) {
  return (
    <ContextMenuPrimitive.Separator
      data-slot="context-menu-separator"
      className={cn("bg-foreground/5 -mx-1 my-1 h-px", className)}
      {...props}
    />
  )
}

function ContextMenuShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="context-menu-shortcut"
      className={cn(
        "ml-auto text-micro font-medium opacity-50 px-1.5 py-0.5 rounded border border-foreground/15",
        className
      )}
      {...props}
    />
  )
}

export {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuCheckboxItem,
  ContextMenuRadioItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuGroup,
  ContextMenuPortal,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuRadioGroup,
}
