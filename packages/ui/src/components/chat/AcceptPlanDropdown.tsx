import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Send } from '@phaneris/ui/icons'
import { cn } from '../../lib/utils'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  StyledDropdownMenuContent,
  StyledDropdownMenuItem,
} from '../ui/StyledDropdown'

/**
 * AcceptPlanDropdown — Accept-Plan trigger with two options.
 *
 * Uses the shared Base UI dropdown for collision-aware positioning.
 *
 * Options:
 *  - "Accept" — execute the plan immediately
 *  - "Accept & Compact" — summarize conversation first, then execute (useful
 *    when context is running low after a long planning session)
 */

interface AcceptPlanDropdownProps {
  /** Callback when user selects "Accept" (execute immediately) */
  onAccept: () => void
  /** Callback when user selects "Accept & Compact" (compact first, then execute) */
  onAcceptWithCompact: () => void
  /** Trigger label */
  acceptLabel?: string
  /** Primary dropdown option label */
  acceptOptionLabel?: string
  /** Additional className for the trigger button */
  className?: string
}

export function AcceptPlanDropdown({
  onAccept,
  onAcceptWithCompact,
  acceptLabel,
  acceptOptionLabel,
  className,
}: AcceptPlanDropdownProps) {
  const { t } = useTranslation()
  const effectiveAcceptLabel = acceptLabel ?? t('plan.acceptPlan')
  const effectiveAcceptOptionLabel = acceptOptionLabel ?? t('plan.accept')

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            'craft-control motion-interactive group/accept h-control-sm pl-2.5 pr-2 text-meta font-medium rounded-shape-md flex items-center gap-1.5 transition-[color,background-color,box-shadow,opacity,transform]',
            'bg-success/5 text-success hover:bg-success/10 data-popup-open:bg-success/10 shadow-tinted',
            'focus:outline-none focus-visible:ring-1 focus-visible:ring-ring',
            className,
          )}
          style={{ '--shadow-color': 'rgb(34, 136, 82)' } as React.CSSProperties}
        >
          <Send className="h-3.5 w-3.5" />
          <span>{effectiveAcceptLabel}</span>
          <ChevronDown className="h-3 w-3 transition-transform duration-150 group-data-popup-open/accept:rotate-180" />
        </button>
      </DropdownMenuTrigger>

      <StyledDropdownMenuContent align="end" minWidth="min-w-64" sideOffset={6}>
        <StyledDropdownMenuItem onSelect={() => onAccept()} className="items-start py-2">
          <div className="flex flex-col gap-0.5">
            <span className="text-body leading-tight">{effectiveAcceptOptionLabel}</span>
            <span className="max-w-[220px] whitespace-normal text-meta leading-tight text-muted-foreground">
              {t('plan.executeImmediately')}
            </span>
          </div>
        </StyledDropdownMenuItem>

        <StyledDropdownMenuItem onSelect={() => onAcceptWithCompact()} className="items-start py-2">
          <div className="flex flex-col gap-0.5">
            <span className="text-body leading-tight">{t('plan.acceptAndCompact')}</span>
            <span className="max-w-[220px] whitespace-normal text-meta leading-tight text-muted-foreground">
              {t('plan.worksForComplex')}
            </span>
          </div>
        </StyledDropdownMenuItem>
      </StyledDropdownMenuContent>
    </DropdownMenu>
  )
}
