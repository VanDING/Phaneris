/**
 * PanelHeader - Standardized header component for panels
 *
 * Provides consistent header styling with:
 * - Shared first-row height, with room for subtitles and touch controls
 * - Title with optional badge
 * - Optional action buttons
 * - Optional title dropdown menu (renders chevron and makes title interactive)
 * - Automatic padding compensation for macOS traffic lights (via StoplightContext)
 *
 * Usage:
 * ```tsx
 * <PanelHeader
 *   title="Conversations"
 *   actions={<Button>Add</Button>}
 * />
 *
 * // With interactive title menu:
 * <PanelHeader
 *   title="Chat Name"
 *   titleMenu={<><MenuItem>Rename</MenuItem><MenuItem>Delete</MenuItem></>}
 * />
 * ```
 *
 * The header automatically compensates for macOS traffic lights when rendered
 * inside a StoplightProvider (e.g., in MainContentPanel during focused mode).
 * You can also explicitly control this with the `compensateForStoplight` prop.
 */

import * as React from 'react'
import { useState } from 'react'
import { motion, useReducedMotionConfig } from 'motion/react'
import { motionSpring, motionTween } from '@phaneris/ui/motion'
import { ChevronDown } from '@phaneris/ui/icons'
import { cn } from '@/lib/utils'
import { useCompensateForStoplight } from '@/context/StoplightContext'
import { useSurfacePresentation } from '@/context/SurfacePresentationContext'
import { useAppShellContext } from '@/context/AppShellContext'
import {
  DropdownMenu,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { StyledDropdownMenuContent } from '@/components/ui/styled-dropdown'

// Padding to compensate for macOS traffic lights (stoplight buttons)
// Traffic lights positioned at x:18, ~52px wide = 70px + 14px gap
const STOPLIGHT_PADDING = 84

// Compact header controls are 44px touch targets with a 6px flex gap.
// Reserve the real occupied width for the centered title so long titles truncate
// before the right-side action cluster instead of rendering underneath it.
const COMPACT_HEADER_SIDE_PADDING = 8
const COMPACT_HEADER_BUTTON_SIZE = 44
const COMPACT_HEADER_GAP = 6
const COMPACT_HEADER_TITLE_GAP = 8

function compactTitleInset(controlCount: number): number {
  if (controlCount <= 0) return 16
  return COMPACT_HEADER_SIDE_PADDING
    + (controlCount * COMPACT_HEADER_BUTTON_SIZE)
    + (controlCount * COMPACT_HEADER_GAP)
    + COMPACT_HEADER_TITLE_GAP
}

export interface PanelHeaderProps {
  /** Header title (undefined hides with animation) */
  title?: string
  /** Custom inline heading, used by session rename without changing other panels. */
  titleContent?: React.ReactNode
  titleAlignment?: 'center' | 'start'
  /** Number of controls in the actions slot for compact title collision avoidance. */
  actionCount?: number
  /** Optional badge element (e.g., agent badge) */
  badge?: React.ReactNode
  /** Optional secondary line rendered below the title (e.g., a bound session). */
  subtitle?: React.ReactNode
  /** Optional dropdown menu content for interactive title (renders chevron when provided) */
  titleMenu?: React.ReactNode
  /**
   * Compact-mode replacement for the interactive title. When provided AND
   * `isCompactMode === true`, this node is rendered in place of the desktop
   * Radix DropdownMenu wrapper of `titleMenu`. Caller is responsible for
   * rendering its own trigger button (matching the title styling) — see
   * `CompactSessionMenu` for the canonical example. Radix popovers + nested
   * submenus get clipped by the panel container query on narrow viewports;
   * this lets consumers swap to a vaul `Drawer` instead.
   */
  compactTitleMenu?: React.ReactNode
  /** Optional leading action rendered before the title (e.g., back button in compact mode) */
  leadingAction?: React.ReactNode
  /** Optional center button rendered between title and right actions */
  centerButton?: React.ReactNode
  /** Optional action buttons rendered on the right */
  actions?: React.ReactNode
  /** Optional surface-level trailing action rendered after local actions */
  trailingAction?: React.ReactNode
  /** When true, animates left margin to avoid macOS traffic lights (use when this is the first panel on screen) */
  compensateForStoplight?: boolean
  /** Left padding override (e.g., for focused mode with traffic lights) */
  paddingLeft?: string
  /** Optional className for additional styling */
  className?: string
  /** Whether title is being regenerated (shows shimmer effect) */
  isRegeneratingTitle?: boolean
  /** Center the title against the full panel width rather than the remaining flex space. */
  centerTitleInPanel?: boolean
  /**
   * Heading level for the panel title.
   *
   * One screen has one `h1`: the primary surface. Navigator, workbench and
   * sub-panels are `h2`. Before this prop every PanelHeader emitted `h1`, so a
   * two-panel screen announced two document titles (and the workbench header,
   * which has the highest type, announced none).
   */
  headingLevel?: 1 | 2
}

/**
 * Standardized panel header with title and actions
 */
export function PanelHeader({
  title,
  titleContent: customTitleContent,
  titleAlignment = 'center',
  actionCount = 1,
  badge,
  subtitle,
  titleMenu,
  compactTitleMenu,
  leadingAction: explicitLeadingAction,
  centerButton,
  actions,
  trailingAction,
  compensateForStoplight,
  paddingLeft,
  className,
  isRegeneratingTitle,
  centerTitleInPanel = false,
  headingLevel = 1,
}: PanelHeaderProps) {
  const TitleHeading = (headingLevel === 1 ? 'h1' : 'h2') as 'h1' | 'h2'
  const reduceMotion = useReducedMotionConfig()
  // Fall back to the surface's leading action so per-panel back buttons (set by
  // SurfaceSlot in compact mode) propagate to every page's PanelHeader without each
  // page having to forward the prop manually. ChatPage explicitly passes its own
  // value, which overrides the context.
  const {
    leadingAction: contextLeadingAction,
    trailingAction: contextTrailingAction,
  } = useSurfacePresentation()
  const { isCompactMode } = useAppShellContext()
  const leadingAction = explicitLeadingAction ?? contextLeadingAction
  // Context fallback lets SurfaceSlot inject workbench close + expand buttons
  // into every page header (content panels and ChatPage alike).
  const resolvedTrailingAction = trailingAction ?? contextTrailingAction

  // Use context as fallback when prop is not explicitly set.
  // Skip stoplight compensation when leadingAction is present — the back button
  // occupies the space where traffic lights would be.
  const contextCompensate = useCompensateForStoplight()
  const shouldCompensate = leadingAction ? false : (compensateForStoplight ?? contextCompensate)

  // Controlled dropdown state for anchoring to chevron while keeping full title clickable
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [showFullMenuTitle, setShowFullMenuTitle] = useState(false)
  const titleRef = React.useRef<HTMLHeadingElement>(null)

  // Force-close the desktop dropdown when compact mode takes over the title
  // slot — otherwise the open state survives unmount and the dropdown
  // resurrects open the next time the user resizes back to desktop width.
  React.useEffect(() => {
    if (isCompactMode && dropdownOpen) setDropdownOpen(false)
  }, [isCompactMode, dropdownOpen])

  // Title content - either static or interactive with dropdown
  // Shimmer effect shows during title regeneration
  const titleContent = (
    <motion.div
      initial={false}
      animate={{ opacity: title ? 1 : 0 }}
      transition={motionTween(reduceMotion, 'standard', 'enter')}
      className={cn(
        'flex min-w-0 items-center gap-1',
        subtitle && 'flex-col justify-center gap-0.5',
      )}
    >
      <div className="flex min-w-0 max-w-full items-center justify-center gap-1">
        {title && <TitleHeading ref={titleRef} title={title || undefined} className={cn(
          "min-w-0 truncate font-sans text-title font-semibold leading-tight",
          isRegeneratingTitle && "animate-shimmer-text"
        )}>{title}</TitleHeading>}
        {badge}
      </div>
      {subtitle && (
        <div className="flex min-w-0 max-w-full items-center justify-center text-meta leading-tight text-muted-foreground">
          {subtitle}
        </div>
      )}
    </motion.div>
  )

  // Title node — wrapped in interactive dropdown trigger when titleMenu is provided,
  // bare when not. Shared between the desktop and compact layouts below.
  // In compact mode, `compactTitleMenu` (if provided) takes over the slot so
  // consumers can render a Drawer-based menu instead of a Radix popover that
  // would otherwise get clipped by the panel container query.
  const desktopTitleNode = titleMenu ? (
    <DropdownMenu open={dropdownOpen} onOpenChange={open => {
      const heading = titleRef.current
      if (open) setShowFullMenuTitle(!!heading && heading.scrollWidth > heading.clientWidth)
      setDropdownOpen(open)
    }}>
      {/* The whole clickable area is the trigger.
          The chevron used to be its own `DropdownMenuTrigger asChild` wrapping a
          `<span>` inside this button, so Radix stamped `type="button"
          aria-haspopup aria-expanded` onto a roleless span nested inside a real
          button — invalid ARIA on an element that could never be activated on its
          own, and one `aria-allowed-attr` finding per panel header. Making the
          button the trigger removes the nested control and keeps the same hit area;
          the chevron stays as a visual affordance. */}
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={title || undefined}
          className={cn(
            "craft-row-focus flex items-center gap-1 px-2 py-1 rounded-md titlebar-no-drag min-w-0 max-w-full",
            "hover:bg-foreground/[0.04] transition-colors",
            "focus:outline-none focus-visible:ring-1 focus-visible:ring-ring",
            dropdownOpen && "bg-foreground/[0.04]"
          )}
        >
          {titleContent}
          <span className="shrink-0 flex items-center justify-center" aria-hidden="true">
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground translate-y-[1px]" />
          </span>
        </button>
      </DropdownMenuTrigger>
      <StyledDropdownMenuContent align="center" sideOffset={8}>
        {showFullMenuTitle && (
          <p className="max-w-[34ch] px-2 py-2 text-label font-medium [overflow-wrap:anywhere]">{title}</p>
        )}
        {titleMenu}
      </StyledDropdownMenuContent>
    </DropdownMenu>
  ) : titleContent

  const titleNode = customTitleContent
    ? <TitleHeading className="min-w-0 max-w-full">{customTitleContent}</TitleHeading>
    : ((isCompactMode && compactTitleMenu) ? compactTitleMenu : desktopTitleNode)

  // Compact (mobile) layout puts the title in an absolute-positioned overlay.
  // The side insets are based on the actual number of control slots so a long
  // title truncates before the right-side action cluster instead of overlapping it.
  const compactLeadingControlCount = leadingAction ? 1 : 0
  const compactTrailingControlCount = [centerButton, resolvedTrailingAction].filter(Boolean).length + (actions ? actionCount : 0)
  const useCompactTitleOverlay = isCompactMode && titleAlignment === 'center'
  const compactTitleInsetStyle = useCompactTitleOverlay
    ? {
        left: compactTitleInset(compactLeadingControlCount),
        right: compactTitleInset(compactTrailingControlCount),
      }
    : undefined

  const content = useCompactTitleOverlay ? (
    <>
      {leadingAction && (
        <div className="titlebar-no-drag shrink-0 z-component-overlay">
          {leadingAction}
        </div>
      )}
      <div className="flex-1" />
      {centerButton && (
        <div className="titlebar-no-drag shrink-0 z-component-overlay">
          {centerButton}
        </div>
      )}
      {actions && (
        <div className="titlebar-no-drag shrink-0 z-component-overlay">
          {actions}
        </div>
      )}
      {resolvedTrailingAction && (
        <div className="titlebar-no-drag shrink-0 z-component-overlay">
          {resolvedTrailingAction}
        </div>
      )}
      <div
        className="absolute inset-y-0 flex items-center justify-center pointer-events-none"
        style={compactTitleInsetStyle}
      >
        <div className="max-w-full overflow-hidden pointer-events-auto">
          {titleNode}
        </div>
      </div>
    </>
  ) : centerTitleInPanel && !isCompactMode ? (
    <>
      {leadingAction && <div className="titlebar-no-drag shrink-0 z-component-overlay">{leadingAction}</div>}
      <div className="flex-1" />
      {centerButton && <div className="titlebar-no-drag shrink-0 z-component-overlay">{centerButton}</div>}
      {actions && <div className="titlebar-no-drag shrink-0 z-component-overlay">{actions}</div>}
      {resolvedTrailingAction && <div className="titlebar-no-drag shrink-0 z-component-overlay">{resolvedTrailingAction}</div>}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="pointer-events-auto max-w-[45%] overflow-hidden">{titleNode}</div>
      </div>
    </>
  ) : (
    <>
      {leadingAction && (
        <div className="titlebar-no-drag shrink-0">
          {leadingAction}
        </div>
      )}
      <div className="flex-1 min-w-0 flex items-center select-none">
        <div className={cn("min-w-0 max-w-full", !leadingAction && titleAlignment === 'center' && "mx-auto")}>
          {titleNode}
        </div>
      </div>
      {centerButton && (
        <div className="titlebar-no-drag shrink-0">
          {centerButton}
        </div>
      )}
      {actions && (
        <div className="titlebar-no-drag shrink-0">
          {actions}
        </div>
      )}
      {resolvedTrailingAction && (
        <div className="titlebar-no-drag shrink-0">
          {resolvedTrailingAction}
        </div>
      )}
    </>
  )

  // Base padding (16px = pl-4, matches pr-2 when leading action present for symmetry)
  const basePadding = leadingAction ? 8 : 16

  const baseClassName = cn(
    'craft-panel-header flex shrink-0 items-center pr-2 min-w-0 gap-1.5 relative z-panel',
    subtitle && 'craft-panel-header-subtitle',
    isCompactMode && 'craft-panel-header-compact',
    // Only use static paddingLeft class when not animating
    !shouldCompensate && (paddingLeft || (leadingAction ? 'pl-2' : 'pl-4')),
    className
  )

  // Use motion.div with animated paddingLeft to shift content while keeping background full-width
  return (
    <motion.div
      initial={false}
      animate={{ paddingLeft: shouldCompensate ? STOPLIGHT_PADDING : basePadding }}
      transition={motionSpring(reduceMotion, 'responsive')}
      className={baseClassName}
    >
      {content}
    </motion.div>
  )
}

