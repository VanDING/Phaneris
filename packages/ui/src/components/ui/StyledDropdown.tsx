/**
 * StyledDropdown - Shared styled dropdown components
 *
 * Styled Base UI menu components matching the app's vibrancy style:
 * - popover-styled background with blur
 * - Consistent item spacing and subtle hover states (foreground/[0.03])
 * - Icon sizing standardization (3.5 × 3.5)
 *
 * Uses Base UI menu primitives with the full class set
 * (shadcn base layer + styled additions) so consumers get the correct look
 * without depending on the shadcn wrapper layer in apps/electron.
 */

import * as React from 'react'
import { MenuPopup } from './MenuPopup'
import { overlayRender } from '../../lib/overlay-render'
import { menuItemClick, popupFocus } from '../../lib/popup-events'
import { Menu as DropdownMenuPrimitive } from '@base-ui/react/menu'
import { ChevronRightIcon } from '@phaneris/ui/icons'
import { cn } from '../../lib/utils'

const SUPPORTED_HOVER_PREFIXES = ['bg-', 'text-', 'border-', 'ring-', 'opacity-']

/**
 * Mirror hover styles to open-state styles for menu triggers.
 *
 * Example:
 * - hover:bg-foreground/5 -> data-popup-open:bg-foreground/5
 *
 * Consumers can still provide explicit data-popup-open:* classes to override.
 */
export function mirrorHoverToOpenStateClasses(className?: string): string | undefined {
  if (!className) return className

  const tokens = className.trim().split(/\s+/)
  const mirrored: string[] = []

  for (const token of tokens) {
    if (!token.includes('hover:')) continue

    const hoverIdx = token.indexOf('hover:')
    const afterHover = token.slice(hoverIdx + 'hover:'.length)
    const utility = afterHover.includes(':') ? afterHover.slice(afterHover.lastIndexOf(':') + 1) : afterHover

    if (!SUPPORTED_HOVER_PREFIXES.some(prefix => utility.startsWith(prefix))) continue

    mirrored.push(token.replace('hover:', 'data-popup-open:'))
  }

  return cn(...mirrored, className)
}

// Re-export raw primitives that need no styling
const DropdownMenu = DropdownMenuPrimitive.Root
const DropdownMenuSub = DropdownMenuPrimitive.SubmenuRoot

interface DropdownMenuTriggerProps extends Omit<React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Trigger>, 'className'> {
  /** Auto-mirror hover:* classes to data-popup-open:* while menu is open. Default: true */
  className?: string
    autoMirrorHoverToOpen?: boolean
    asChild?: boolean
}

const DropdownMenuTrigger = React.forwardRef<
  HTMLButtonElement,
  DropdownMenuTriggerProps
>(({ className, autoMirrorHoverToOpen = true, asChild, children, ...props }, ref) => {
  const triggerClassName = autoMirrorHoverToOpen ? mirrorHoverToOpenStateClasses(className) : className

  if (asChild && autoMirrorHoverToOpen && React.isValidElement(children)) {
    const childClassName = (children.props as { className?: string }).className
    const mergedChildClassName = mirrorHoverToOpenStateClasses(cn(childClassName, className))

    return (
      <DropdownMenuPrimitive.Trigger
        ref={ref}
        render={React.cloneElement(children as React.ReactElement<{ className?: string }>, { className: mergedChildClassName })}
        {...props}
      />
    )
  }

  return (
    <DropdownMenuPrimitive.Trigger
      ref={ref}
      {...overlayRender(asChild, children)}
      className={triggerClassName}
      {...props}
    />
  )
})
DropdownMenuTrigger.displayName = 'DropdownMenuTrigger'

export { DropdownMenu, DropdownMenuTrigger, DropdownMenuSub }

// ── Content ──────────────────────────────────────────────────────────────────

interface StyledDropdownMenuContentProps
  extends React.ComponentPropsWithoutRef<typeof MenuPopup> {
  onCloseAutoFocus?: (event: Event) => void
  minWidth?: string
  /** Force light mode instead of dark */
  light?: boolean
}

export const StyledDropdownMenuContent = React.forwardRef<
  React.ComponentRef<typeof MenuPopup>,
  StyledDropdownMenuContentProps
>(({ className, minWidth = 'min-w-40', light = false, sideOffset = 4, style, children, onCloseAutoFocus, ...props }, ref) => {

  return (
    <MenuPopup
      ref={ref}
      finalFocus={onCloseAutoFocus && popupFocus(onCloseAutoFocus)}
      sideOffset={sideOffset}
      style={style}
      className={cn(
        // shadcn base layer
        'craft-popover popover-styled motion-surface overflow-x-hidden overflow-y-auto p-1 z-dropdown',
        'max-h-(--available-height)',
        'origin-(--transform-origin)',
        'data-[starting-style]:opacity-0 data-[ending-style]:opacity-0',
        '',
        '',
        'data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2',
        'data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2',
        // styled additions
        'w-fit font-sans whitespace-nowrap text-meta flex flex-col gap-0.5',
        minWidth,
        className,
      )}
      {...props}
    >{children}</MenuPopup>
  )
})
StyledDropdownMenuContent.displayName = 'StyledDropdownMenuContent'

// ── Item ─────────────────────────────────────────────────────────────────────

type LegacyItemProps = Omit<React.ComponentProps<typeof DropdownMenuPrimitive.Item>, 'className' | 'onSelect'> & { className?: string; onSelect?: (event: Event) => void }

interface StyledDropdownMenuItemProps
  extends LegacyItemProps {
  variant?: 'default' | 'destructive'
}

export const StyledDropdownMenuItem = React.forwardRef<
  React.ComponentRef<typeof DropdownMenuPrimitive.Item>,
  StyledDropdownMenuItemProps
>(({ className, variant = 'default', onClick, onSelect, ...props }, ref) => (
  <DropdownMenuPrimitive.Item
      onClick={menuItemClick(onClick, onSelect)}
    ref={ref}
    className={cn(
      // shadcn base layer
      'craft-menu-item relative flex cursor-default items-center gap-2 px-2 py-[var(--theme-menu-item-padding-y)] text-body outline-hidden select-none',
      '[&_svg]:pointer-events-none [&_svg]:shrink-0',
      'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
      // styled additions
      'pr-4 rounded-sm hover:bg-foreground/[0.04] focus:bg-foreground/[0.04]',
      '[&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0',
      variant === 'destructive' && 'text-destructive focus:text-destructive hover:text-destructive [&_svg]:!text-destructive',
      className,
    )}
    {...props}
  />
))
StyledDropdownMenuItem.displayName = 'StyledDropdownMenuItem'

// ── Separator ────────────────────────────────────────────────────────────────

export const StyledDropdownMenuSeparator = React.forwardRef<
  React.ComponentRef<typeof DropdownMenuPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <DropdownMenuPrimitive.Separator
    ref={ref}
    className={cn('bg-foreground/10 -mx-1 my-1 h-px', className)}
    {...props}
  />
))
StyledDropdownMenuSeparator.displayName = 'StyledDropdownMenuSeparator'

// ── Label ────────────────────────────────────────────────────────────────────

export const StyledDropdownMenuLabel = React.forwardRef<
  React.ComponentRef<typeof DropdownMenuPrimitive.GroupLabel>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.GroupLabel>
>(({ className, ...props }, ref) => (
  <DropdownMenuPrimitive.GroupLabel
    ref={ref}
    className={cn('px-2 py-1.5 text-micro font-medium text-text-tertiary', className)}
    {...props}
  />
))
StyledDropdownMenuLabel.displayName = 'StyledDropdownMenuLabel'

// ── Sub-menu trigger ─────────────────────────────────────────────────────────

export const StyledDropdownMenuSubTrigger = React.forwardRef<
  React.ComponentRef<typeof DropdownMenuPrimitive.SubmenuTrigger>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubmenuTrigger>
>(({ className, children, ...props }, ref) => (
  <DropdownMenuPrimitive.SubmenuTrigger
    ref={ref}
    className={cn(
      'craft-menu-item relative flex cursor-default items-center gap-2 px-2 py-1.5 text-body outline-hidden select-none',
      '[&_svg]:pointer-events-none [&_svg]:shrink-0',
      'pr-1.5 rounded-sm hover:bg-foreground/10 focus:bg-foreground/10 data-popup-open:bg-foreground/10',
      '[&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0',
      className,
    )}
    {...props}
  >
    {children}
    <ChevronRightIcon className="ml-auto size-4" />
  </DropdownMenuPrimitive.SubmenuTrigger>
))
StyledDropdownMenuSubTrigger.displayName = 'StyledDropdownMenuSubTrigger'

// ── Sub-menu content ─────────────────────────────────────────────────────────

interface StyledDropdownMenuSubContentProps
  extends React.ComponentPropsWithoutRef<typeof MenuPopup> {
  minWidth?: string
  onCloseAutoFocus?: (event: Event) => void
}

export const StyledDropdownMenuSubContent = React.forwardRef<
  React.ComponentRef<typeof MenuPopup>,
  StyledDropdownMenuSubContentProps
>(({ className, minWidth = 'min-w-36', sideOffset = -4, style, children, ...props }, ref) => {

  return (
    <MenuPopup
      ref={ref}
      sideOffset={sideOffset}
      style={style}
      className={cn(
        'craft-popover popover-styled motion-surface w-fit font-sans whitespace-nowrap text-meta flex flex-col gap-0.5 z-dropdown overflow-x-hidden overflow-y-auto p-1',
        'max-h-(--available-height)',
        'data-[starting-style]:opacity-0 data-[ending-style]:opacity-0',
        '',
        '',
        minWidth,
        className,
      )}
      {...props}
    >{children}</MenuPopup>
  )
})
StyledDropdownMenuSubContent.displayName = 'StyledDropdownMenuSubContent'

// ── Shortcut ─────────────────────────────────────────────────────────────────

export function DropdownMenuShortcut({
  className,
  ...props
}: React.ComponentProps<'span'>) {
  return (
    <span
      className={cn('text-muted-foreground ml-auto text-meta tracking-widest', className)}
      {...props}
    />
  )
}
