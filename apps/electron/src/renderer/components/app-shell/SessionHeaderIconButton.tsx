import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { Tooltip, TooltipTrigger, TooltipContent } from '@phaneris/ui'
import { cn } from '@/lib/utils'

export const SessionHeaderIconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & {
  tooltip: string
  active?: boolean
}>(({ tooltip, active, className, ...props }, ref) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button
        ref={ref}
        type="button"
        aria-label={tooltip}
        data-selected={active || undefined}
        className={cn(
          'craft-icon-button titlebar-no-drag inline-grid size-control-md shrink-0 cursor-pointer place-items-center bg-transparent',
          'text-text-secondary enabled:hover:bg-foreground/8 focus-visible:text-foreground',
          'aria-expanded:text-foreground aria-pressed:text-foreground disabled:cursor-default disabled:text-text-disabled',
          '[&_svg]:size-4',
          active && 'text-foreground',
          className,
        )}
        {...props}
      />
    </TooltipTrigger>
    <TooltipContent>{tooltip}</TooltipContent>
  </Tooltip>
))
SessionHeaderIconButton.displayName = 'SessionHeaderIconButton'
