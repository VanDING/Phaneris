import * as React from 'react'
import { ChevronDown } from '@phaneris/ui/icons'
import { cn } from '@/lib/utils'

export interface MetadataBadgeProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Primary label text */
  label: string
  /** Optional secondary value text */
  value?: string
  /** When set, the value text renders as a clickable link and calls this on click.
   *  The handler stops propagation so the chip's surrounding popover/trigger doesn't toggle. */
  /** Zero-argument on purpose: the activation is shared by click and keyboard. */
  onValueClick?: () => void
  /** Optional leading icon */
  icon?: React.ReactNode
  /** Optional trailing hint icon when no value is set */
  valueHintIcon?: React.ReactNode
  /** Color tint source for chip background/text */
  badgeColor?: string
  /** Enable hover/click styling */
  interactive?: boolean
  /** Active/open state styling */
  isActive?: boolean
  /** Show dropdown chevron on the right */
  showChevron?: boolean
  /** Shadow style for the chip */
  shadow?: 'none' | 'minimal'
}

export const MetadataBadge = React.forwardRef<HTMLButtonElement, MetadataBadgeProps>(
  function MetadataBadge(
    {
      label,
      value,
      onValueClick,
      icon,
      valueHintIcon,
      badgeColor = 'var(--foreground)',
      interactive = false,
      isActive = false,
      showChevron = false,
      shadow = 'minimal',
      className,
      type = 'button',
      style,
      ...buttonProps
    },
    ref
  ) {
    return (
      <button
        ref={ref}
        type={type}
        data-selected={(interactive && isActive) || undefined}
        {...buttonProps}
        className={cn(
          'craft-control h-control-md pl-3 pr-4 text-meta font-medium rounded-shape-lg flex items-center shrink-0',
          'outline-none select-none transition-colors',
          shadow === 'minimal' && 'shadow-minimal',
          'bg-[color-mix(in_srgb,var(--background)_97%,var(--badge-color))]',
          'text-[color-mix(in_srgb,var(--foreground)_80%,var(--badge-color))]',
          interactive && 'cursor-pointer hover:bg-[color-mix(in_srgb,var(--background)_92%,var(--badge-color))]',
          interactive && isActive && 'bg-[color-mix(in_srgb,var(--background)_92%,var(--badge-color))]',
          !interactive && 'cursor-default',
          className
        )}
        style={{ ...style, '--badge-color': badgeColor } as React.CSSProperties}
      >
        {icon}

        <span className={cn('truncate', icon ? 'ml-2' : '')}>{label}</span>

        {value ? (
          <>
            <span className="opacity-30 mx-1">·</span>
            <span
              className={cn(
                'whitespace-nowrap max-w-[140px] truncate',
                onValueClick
                  ? 'opacity-80 cursor-pointer hover:underline underline-offset-2'
                  : 'opacity-60'
              )}
              title={onValueClick ? value : undefined}
              onClick={onValueClick ? (e) => { e.stopPropagation(); onValueClick() } : undefined}
              role={onValueClick ? 'button' : undefined}
              tabIndex={onValueClick ? 0 : undefined}
              onKeyDown={onValueClick ? (e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return
                e.preventDefault()
                e.stopPropagation()
                onValueClick()
              } : undefined}

            >
              {value}
            </span>
          </>
        ) : (
          valueHintIcon && (
            <>
              <span className="opacity-30 mx-1">·</span>
              {valueHintIcon}
            </>
          )
        )}

        {showChevron && (
          <ChevronDown className="h-3 w-3 opacity-40 ml-1 shrink-0" />
        )}
      </button>
    )
  }
)
