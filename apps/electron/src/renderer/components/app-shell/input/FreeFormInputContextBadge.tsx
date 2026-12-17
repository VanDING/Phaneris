import * as React from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@phaneris/ui'
import { cn } from '@/lib/utils'

/** When a picker is launched from the + menu, the persistent button owns its anchor and focus. */
export interface ComposerPickerControl {
  anchorRef: React.RefObject<HTMLButtonElement | null>
  open: boolean
  onOpenChange: (open: boolean) => void
}

export interface FreeFormInputContextBadgeProps {
  /** Left area - fully customizable (icon, avatar stack, etc.) */
  icon: React.ReactNode
  /** Accessible name, including the current selection where relevant. */
  label: string
  hasSelection?: boolean
  /** Click handler */
  onClick?: () => void
  /** Tooltip content - can be string or ReactNode for rich content */
  tooltip?: React.ReactNode
  /** Whether the badge is currently "open" (e.g., dropdown is shown) */
  isOpen?: boolean
  /** Whether the badge is disabled */
  disabled?: boolean
  /** Additional className for the button */
  className?: string
  /** Data attribute for tutorials */
  'data-tutorial'?: string
}

/** Icon-only toolbar control. Forward popover props and focus to the button itself. */
export const FreeFormInputContextBadge = React.forwardRef<HTMLButtonElement, FreeFormInputContextBadgeProps & React.ButtonHTMLAttributes<HTMLButtonElement>>(
  function FreeFormInputContextBadge(
    {
      icon,
      label,
      hasSelection = false,
      onClick,
      tooltip,
      isOpen = false,
      disabled = false,
      className,
      'data-tutorial': dataTutorial,
      ...rest
    },
    ref
  ) {
    const button = (
      <button
        ref={ref}
        type="button"
        aria-label={label}
        onClick={onClick}
        disabled={disabled}
        {...rest}
        data-tutorial={dataTutorial}
        className={cn(
          "craft-control input-toolbar-btn inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-shape-md px-1.5 text-foreground select-none transition-colors hover:bg-foreground/5",
          "disabled:opacity-50 disabled:pointer-events-none",
          hasSelection && "bg-foreground/[0.06] hover:bg-foreground/10",
          isOpen && "bg-foreground/5",
          className
        )}
      >
        <span aria-hidden className="flex items-center">{icon}</span>
      </button>
    )

    // Keep the same trigger mounted when its picker opens so focus and refs survive.
    if (tooltip) {
      return (
        <Tooltip disabled={isOpen}>
          <TooltipTrigger asChild>
            {button}
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-xs break-words">
            {tooltip}
          </TooltipContent>
        </Tooltip>
      )
    }

    return button
  }
)

