/**
 * EntityRow — Reusable visual skeleton for list items.
 *
 * Extracted from SessionItem/SourceItem/SkillItem which all share the same layout:
 * - Optional independent action on the left
 * - Title + badge/subtitle row
 * - Optional trailing content (timestamp, count)
 * - Hover-visible MoreHorizontal dropdown + context menu
 * - Selection/multi-select styling
 * - Optional separator above
 * - Optional children below the button (e.g. expanded child list)
 * - Optional overlay (e.g. match count badge)
 *
 * Domain-specific logic (what icon, what badges, what menu items) is injected via slots.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { MoreHorizontal } from '@phaneris/ui/icons'
import { Separator } from '@/components/ui/separator'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  StyledDropdownMenuContent,
} from '@/components/ui/styled-dropdown'
import {
  ContextMenu,
  ContextMenuTrigger,
  StyledContextMenuContent,
} from '@/components/ui/styled-context-menu'
import { DropdownMenuProvider, ContextMenuProvider } from '@/components/ui/menu-context'
import {
  LONG_PRESS_MS,
  MOVE_TOLERANCE_PX,
  shouldFireLongPress,
} from '@/components/ui/long-press-state'
import { cn } from '@/lib/utils'

/** Window the long-press / right-click handler keeps `suppressNextActivation`
 *  asserted for after the drawer opens. Activation events (`onMouseDown` /
 *  `onClick`) within this window are dropped so the row doesn't get selected
 *  underneath the drawer when the user releases the press. A normal tap is
 *  <300ms, so the window doesn't eat real taps. */
const SUPPRESS_ACTIVATION_MS = 300

export interface EntityRowProps {
  /** Left icon area — rendered in-flow as a flex child before the content column.
   *  Consumers can pass multiple icons (e.g. via a fragment) for a horizontal icon group. */
  icon?: React.ReactNode
  /** Navigator resource icons fill this fixed slot. Other rows keep their own sizing. */
  resourceIcon?: boolean
  /** Title content (ReactNode for search highlighting support) */
  title: React.ReactNode
  /** Additional className on the title wrapper (e.g. shimmer animation) */
  titleClassName?: string
  /** Trailing metadata (e.g. timestamp), swapped with the more button on hover. */
  titleTrailing?: React.ReactNode
  /** Inline metadata after the title. Rows with independent leading actions
   *  give it the space left over by the title. */
  titleSuffix?: React.ReactNode
  /** Optional subtitle line beneath the title */
  subtitle?: React.ReactNode
  /** Badge/subtitle row beneath the title */
  badges?: React.ReactNode
  /** Right-aligned content in the badge row (timestamp, child toggle) */
  trailing?: React.ReactNode
  /** Content rendered below the main button (e.g. expanded child list) */
  children?: React.ReactNode
  /** Independent action at the row's leading edge, rendered *outside* the row
   *  button. A listbox option must not contain other interactive controls, so a
   *  status chip that opens its own menu lives here rather than in `icon`. */
  leadingAction?: React.ReactNode
  /** Independent action immediately before the more menu; outside the row button. */
  beforeMenu?: React.ReactNode
  /** Absolutely-positioned overlay (e.g. match count badge) */
  overlay?: React.ReactNode

  // --- Interaction ---
  /** Selection state */
  isSelected?: boolean
  /** Multi-select highlight (left accent bar + tinted bg) */
  isInMultiSelect?: boolean
  /** Suppress the left-edge selection bar (background tint still shows). Used
   *  when an outer wrapper draws its own accent stripe (e.g. project color) at
   *  the same leading edge and the two would collide. */
  suppressSelectionBar?: boolean
  /** Click handler — use onMouseDown for modifier key detection (Session), or onClick for simple cases */
  onMouseDown?: (e: React.MouseEvent) => void
  /** Simple click handler (used when modifier key detection isn't needed) */
  onClick?: () => void
  /** Show separator above this row */
  showSeparator?: boolean

  // --- Menu ---
  /** Menu content — rendered in BOTH dropdown and context menu via providers.
   *  Should be a component that uses useMenuComponents() for its items. */
  menuContent?: React.ReactNode
  /** Context menu content when different from dropdown (e.g. batch menu in multi-select) */
  contextMenuContent?: React.ReactNode
  /** Whether to hide the more button (e.g. when overlay is showing) */
  hideMoreButton?: boolean
  /** Whether to render the menu surface in compact (drawer) mode. Pass-through
   *  from the consumer so EntityRow stays generic and usable from playground /
   *  non-AppShell surfaces. Only meaningful in combination with `compactMenu`. */
  isCompactMode?: boolean
  /** Render-prop for the compact (drawer) menu surface. EntityRow owns the
   *  open state (driven by both the `…` button and long-press / right-click)
   *  and hands it to the consumer so a single drawer instance is controlled
   *  by both triggers. When omitted OR `isCompactMode` is false: the
   *  existing dropdown/context-menu behaviour kicks in. */
  compactMenu?: (props: {
    open: boolean
    onOpenChange: (open: boolean) => void
  }) => React.ReactNode

  // --- Passthrough ---
  /** Additional props spread onto the <button> (aria attrs, keyboard handlers, tabIndex, ref) */
  buttonProps?: Record<string, unknown>
  /** Data attributes on the outer wrapper div */
  dataAttributes?: { role?: React.AriaRole; [key: `data-${string}`]: string | undefined }
  /** Outer wrapper className */
  className?: string
  /** Separator padding class (default: 'pl-12 pr-4') */
  separatorClassName?: string
}

export function EntityRow({
  icon,
  resourceIcon,
  title,
  titleClassName,
  titleTrailing,
  titleSuffix,
  subtitle,
  badges,
  trailing,
  children,
  leadingAction,
  beforeMenu,
  overlay,
  isSelected = false,
  isInMultiSelect = false,
  suppressSelectionBar = false,
  onMouseDown,
  onClick,
  showSeparator = false,
  menuContent,
  contextMenuContent,
  hideMoreButton = false,
  isCompactMode = false,
  compactMenu,
  buttonProps,
  dataAttributes,
  className,
  separatorClassName = 'pl-12 pr-4',
}: EntityRowProps) {
  const { t } = useTranslation()
  const iconSlotClass = cn('shrink-0 flex items-center gap-[10px]', resourceIcon
    ? 'resource-icon-list'
    : '[&>svg]:w-3 [&>svg]:h-3 [&>span]:w-3 [&>span]:h-3 [&>img]:w-3 [&>img]:h-3')
  const [menuOpen, setMenuOpen] = useState(false)
  const [contextMenuOpen, setContextMenuOpen] = useState(false)
  const [compactMenuOpen, setCompactMenuOpen] = useState(false)

  // Compact branch only kicks in when both the flag and the render-prop are
  // provided. Desktop callsites that don't pass `compactMenu` keep the
  // existing Radix dropdown/context-menu behaviour.
  const useCompactMenu = isCompactMode && !!compactMenu

  // Long-press + suppression state. Refs (not React state) because the
  // pointer event handlers run outside React's commit cycle — updating state
  // would re-render the row on every move, which we explicitly don't want.
  const pointerDownRef = React.useRef<{
    x: number
    y: number
    timer: number
  } | null>(null)
  const suppressNextActivationRef = React.useRef(false)

  const cancelLongPress = React.useCallback(() => {
    if (pointerDownRef.current) {
      window.clearTimeout(pointerDownRef.current.timer)
      pointerDownRef.current = null
    }
  }, [])

  // Cleanup pending long-press timer on unmount — otherwise a row that
  // unmounts mid-press would fire its callback after the React tree is gone.
  React.useEffect(() => {
    return () => {
      if (pointerDownRef.current) {
        window.clearTimeout(pointerDownRef.current.timer)
        pointerDownRef.current = null
      }
    }
  }, [])

  const armSuppression = React.useCallback(() => {
    suppressNextActivationRef.current = true
    window.setTimeout(() => {
      suppressNextActivationRef.current = false
    }, SUPPRESS_ACTIVATION_MS)
  }, [])

  const openCompactMenuFromGesture = React.useCallback(() => {
    setCompactMenuOpen(true)
    armSuppression()
  }, [armSuppression])

  const onPointerDown = React.useCallback(
    (e: React.PointerEvent) => {
      // Mouse uses the native context menu path (onContextMenu). Touch / pen
      // are the only inputs that need the long-press fallback.
      if (e.pointerType === 'mouse') return
      const start = { x: e.clientX, y: e.clientY }
      const timer = window.setTimeout(() => {
        openCompactMenuFromGesture()
        pointerDownRef.current = null
      }, LONG_PRESS_MS)
      pointerDownRef.current = { ...start, timer }
    },
    [openCompactMenuFromGesture],
  )

  const onPointerMove = React.useCallback(
    (e: React.PointerEvent) => {
      const state = pointerDownRef.current
      if (!state) return
      const decision = shouldFireLongPress(
        { x: state.x, y: state.y },
        { x: e.clientX, y: e.clientY },
        0, // elapsedMs is irrelevant for the move-cancellation path
        LONG_PRESS_MS,
        MOVE_TOLERANCE_PX,
      )
      if (decision.cancel) cancelLongPress()
    },
    [cancelLongPress],
  )

  const onContextMenuCompact = React.useCallback(
    (e: React.MouseEvent) => {
      // Desktop right-click in compact mode: open the drawer instead of
      // falling through to the native context menu (no Radix ContextMenu is
      // rendered in the compact branch).
      e.preventDefault()
      openCompactMenuFromGesture()
    },
    [openCompactMenuFromGesture],
  )

  // Wrap consumer handlers so a long-press / right-click that just opened
  // the drawer doesn't also trigger row selection on pointer release.
  const wrappedOnMouseDown = React.useCallback(
    (e: React.MouseEvent) => {
      if (suppressNextActivationRef.current) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      onMouseDown?.(e)
    },
    [onMouseDown],
  )

  const wrappedOnClick = React.useCallback(() => {
    if (suppressNextActivationRef.current) return
    onClick?.()
  }, [onClick])

  // In compact mode we don't render Radix ContextMenu, so don't expose the
  // override either — the batch menu / right-click is handled by the drawer.
  // In desktop mode the existing fallback applies.
  const resolvedContextMenu = useCompactMenu
    ? null
    : contextMenuContent ?? menuContent
  const hasMoreButton = (menuContent || useCompactMenu) && !hideMoreButton
  const titleMetadata = titleTrailing && (
    <span className={cn(
      hasMoreButton && 'craft-row-timestamp',
      leadingAction && 'block min-w-0',
      menuOpen || contextMenuOpen || compactMenuOpen
        ? 'invisible'
        : hasMoreButton && !useCompactMenu && 'group-hover:invisible group-focus-within:invisible',
    )}>
      {titleTrailing}
    </span>
  )
  const moreButtonClass = cn(
    'craft-icon-button craft-row-actions inline-flex items-center justify-center hover:bg-foreground/10 data-popup-open:bg-foreground/10 cursor-pointer',
    leadingAction ? 'size-control-sm' : 'size-7',
  )

  // Build the inner content (shared between with-context-menu and without)
  const innerContent = (
    <div className={cn(
      'relative group select-none pl-2 mr-2',
      leadingAction && 'grid grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[var(--entity-row-padding)_auto_auto_var(--entity-row-padding)] gap-x-1.5 pr-2 [--entity-row-padding:calc(var(--theme-row-padding-y)*0.6)]',
    )}>
      {/* Selection indicator bar — suppressed when an outer wrapper draws its
          own leading stripe (e.g. project color) so they don't stack on top of
          each other. Background tint on the inner button still indicates selection. */}
      {(isSelected || isInMultiSelect) && !suppressSelectionBar && (
        <div className="absolute left-0 inset-y-0 w-[2px] bg-accent" />
      )}

      {/* A row whose leading control is its own button (a status chip with a
          menu) cannot be a single interactive element: a listbox option must not
          contain other controls. The chip is rendered here, as a sibling of the
           row button, aligned to the same grid track as the title and menu. */}
      {leadingAction && (
        <div
          role="presentation"
          className="col-start-1 row-start-2 self-center z-component-chrome"
          onMouseDown={event => event.stopPropagation()}
          onClick={event => event.stopPropagation()}
          onKeyDown={event => event.stopPropagation()}
        >
          {leadingAction}
        </div>
      )}

      {/* Composite row can contain independent status/menu buttons. */}
      <div
        role="button"
        tabIndex={0}
        data-selected={isSelected || isInMultiSelect || undefined}
        {...(buttonProps as React.HTMLAttributes<HTMLDivElement>)}
        className={cn(
          "craft-focus craft-row-focus entity-row-btn w-full min-w-0 text-left text-body rounded-lg",
          "motion-interactive transition-[background-color]",
          leadingAction
            ? 'entity-row-action-body col-[1/-1] row-[1/5] grid grid-cols-subgrid grid-rows-subgrid'
            : cn('flex items-start gap-2 pl-2 pr-4 py-[var(--theme-row-padding-y)]', beforeMenu && 'pr-[96px]'),
          (isSelected || isInMultiSelect)
            ? "bg-foreground/3"
            : "hover:bg-foreground/2",
          (buttonProps as Record<string, unknown>)?.className as string | undefined,
        )}
        onMouseDown={wrappedOnMouseDown}
        onClick={!onMouseDown ? wrappedOnClick : undefined}
        onPointerDown={useCompactMenu ? onPointerDown : undefined}
        onPointerMove={useCompactMenu ? onPointerMove : undefined}
        onPointerUp={useCompactMenu ? cancelLongPress : undefined}
        onPointerCancel={useCompactMenu ? cancelLongPress : undefined}
        onPointerLeave={useCompactMenu ? cancelLongPress : undefined}
        onContextMenu={useCompactMenu ? onContextMenuCompact : undefined}
        onKeyDown={event => {
          const handle = buttonProps?.onKeyDown as React.KeyboardEventHandler<HTMLDivElement> | undefined
          handle?.(event)
          if (event.defaultPrevented || event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return
          event.preventDefault()
          if (onMouseDown) event.currentTarget.dispatchEvent(new MouseEvent('mousedown', { bubbles: true,
            ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey, altKey: event.altKey }))
          else event.currentTarget.click()
        }}
      >
        {/* Content column */}
        <div className={leadingAction ? 'contents' : 'flex flex-col gap-1.5 min-w-0 flex-1'}>
          <div className={cn(
            'flex items-center w-full min-w-0',
            leadingAction ? 'col-start-2 row-start-2 gap-1.5' : cn('gap-[10px]', !titleTrailing && 'pr-6'),
          )}>
            {icon && <div className={iconSlotClass}>{icon}</div>}
            <div className={leadingAction ? 'flex min-w-0 items-center' : 'contents'}>
              <div className={cn(
                'font-sans min-w-0',
                leadingAction ? 'shrink-0 max-w-full truncate' : titleTrailing ? 'truncate' : 'font-medium line-clamp-2 -mb-[2px]',
                titleClassName,
              )}>
                {title}
              </div>
              {titleSuffix && (
                <div className={leadingAction ? 'min-w-0 overflow-hidden' : 'shrink-0 flex items-center'}>
                  {titleSuffix}
                </div>
              )}
            </div>
            {!leadingAction && titleMetadata && (
              <div className="shrink-0 ml-auto relative -mr-1">{titleMetadata}</div>
            )}
          </div>
          {leadingAction && titleMetadata && (
            <div className="col-start-3 row-start-2 self-center justify-self-end min-w-0">
              {titleMetadata}
            </div>
          )}

          {(subtitle || badges || trailing) && (
            <div className={leadingAction ? 'col-start-2 col-span-2 row-start-3 min-w-0 flex flex-col gap-1 pt-1' : 'contents'}>
              {subtitle && (
                <div className={cn('flex items-start gap-[10px] w-full text-label text-text-secondary min-w-0', !leadingAction && '-mt-1')}>
                  {icon && !leadingAction && (
                    <div className={cn(iconSlotClass, 'invisible')} aria-hidden="true">
                      {!resourceIcon && icon}
                    </div>
                  )}
                  <div className="min-w-0 flex-1 line-clamp-2 leading-[1.35]">
                    {subtitle}
                  </div>
                </div>
              )}
              {(badges || trailing) && (
                <div className={cn('flex items-center gap-[10px] text-meta text-text-secondary w-full min-w-0', !leadingAction && '-mb-[2px]')}>
                  {icon && !leadingAction && (
                    <div className={cn(iconSlotClass, 'invisible')} aria-hidden="true">
                      {!resourceIcon && icon}
                    </div>
                  )}
                  {badges && (
                    <div
                      className="flex-1 flex items-center gap-1 min-w-0 overflow-x-auto scrollbar-hide"
                      style={{
                        maskImage: 'linear-gradient(to right, black calc(100% - 16px), transparent 100%)',
                        WebkitMaskImage: 'linear-gradient(to right, black calc(100% - 16px), transparent 100%)',
                      }}
                    >
                      {badges}
                    </div>
                  )}
                  {trailing && (
                    <div className="shrink-0 flex items-center gap-1 ml-auto">
                      {trailing}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Children rendered below the button */}
      {children}

      {/* Overlay (e.g. match count badge) */}
      {overlay}

      <div className={cn(
        'z-component-chrome flex items-center gap-1',
        leadingAction ? 'col-start-3 row-start-2 self-center justify-self-end' : 'absolute right-2 top-2',
      )}>
        {beforeMenu && (
          /* Presentation wrapper: it only shields the row's click from the
             control inside. */
          <div role="presentation" className={cn('shrink-0', !leadingAction && 'w-14')} onMouseDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
            {beforeMenu}
          </div>
        )}

        {/* More menu button — visible on hover, keyboard focus, or while the menu is open */}
        {hasMoreButton && (
          /* Presentation wrapper: it stops the row's mousedown from starting a
             drag; the menu buttons inside carry the semantics. */
          <div
            role="presentation"
            data-touch-reveal="true"
            className={cn(
              "craft-row-actions shrink-0",
              menuOpen || contextMenuOpen || compactMenuOpen
                ? "opacity-100"
                : useCompactMenu
                  ? "opacity-100"
                  : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
            )}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className={cn('flex items-center rounded-lg', !leadingAction && 'border border-transparent hover:border-border/50')}>
              {useCompactMenu ? (
                <button
                  type="button"
                  onClick={() => setCompactMenuOpen(true)}
                  className={moreButtonClass}
                  aria-label={t('common.moreActions')}
                  aria-haspopup="dialog"
                  aria-expanded={compactMenuOpen}
                >
                  <MoreHorizontal className="h-4 w-4 text-text-secondary" />
                </button>
              ) : (
                <DropdownMenu modal={true} open={menuOpen} onOpenChange={setMenuOpen}>
                  <DropdownMenuTrigger asChild>
                    <button type="button" aria-label={t('common.moreActions')} className={moreButtonClass}>
                      <MoreHorizontal className="h-4 w-4 text-text-secondary" />
                    </button>
                  </DropdownMenuTrigger>
                  <StyledDropdownMenuContent align="end">
                    <DropdownMenuProvider>
                      {menuContent}
                    </DropdownMenuProvider>
                  </StyledDropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
        )}

      </div>

      {/* Compact drawer mount — the render-prop is rendered here as a
       *  sibling of the row so the drawer's portal can mount above the
       *  current panel without being clipped by the row's overflow. */}
      {useCompactMenu && compactMenu?.({
        open: compactMenuOpen,
        onOpenChange: setCompactMenuOpen,
      })}
    </div>
  )

  return (
    <div
      className={className}
      data-selected={isSelected || undefined}
      {...dataAttributes}
    >
      {/* Separator */}
      {showSeparator && (
        <div className={separatorClassName}>
          <Separator />
        </div>
      )}

      {/* Wrap with ContextMenu if menu content is provided */}
      {resolvedContextMenu ? (
        <ContextMenu modal={true} onOpenChange={setContextMenuOpen}>
          <ContextMenuTrigger asChild>
            {innerContent}
          </ContextMenuTrigger>
          <StyledContextMenuContent>
            <ContextMenuProvider>
              {resolvedContextMenu}
            </ContextMenuProvider>
          </StyledContextMenuContent>
        </ContextMenu>
      ) : (
        innerContent
      )}
    </div>
  )
}


