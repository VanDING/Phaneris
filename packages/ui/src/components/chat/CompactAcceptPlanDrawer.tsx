import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Send } from '@phaneris/ui/icons'
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerClose,
} from '../ui/drawer'
import { cn } from '../../lib/utils'

/**
 * CompactAcceptPlanDrawer — drawer-based Accept-Plan picker for compact /
 * mobile contexts.
 *
 * Same UX shape as `CompactPermissionModeSelector` / `CompactModelSelector` in
 * apps/electron: a slim trigger button opens a bottom-sheet (`vaul` drawer)
 * with the two acceptance options as full-width tap targets. Used by
 * `TurnCard`'s compact footer (WebUI mobile / auto-compact / EditPopover).
 *
 * Desktop and non-compact contexts keep using `AcceptPlanDropdown`
 * (Radix dropdown menu).
 */

interface CompactAcceptPlanDrawerProps {
  /** Callback when user selects "Accept" (execute immediately) */
  onAccept: () => void
  /** Callback when user selects "Accept & Compact" (compact first, then execute) */
  onAcceptWithCompact: () => void
  /** Trigger label */
  acceptLabel?: string
  /** Primary drawer option label */
  acceptOptionLabel?: string
  /** Additional className for the trigger button */
  className?: string
}

export function CompactAcceptPlanDrawer({
  onAccept,
  onAcceptWithCompact,
  acceptLabel,
  acceptOptionLabel,
  className,
}: CompactAcceptPlanDrawerProps) {
  const { t } = useTranslation()
  const [open, setOpen] = React.useState(false)

  const effectiveAcceptLabel = acceptLabel ?? t('plan.acceptPlan')
  const effectiveAcceptOptionLabel = acceptOptionLabel ?? t('plan.accept')

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger asChild>
        <button
          type="button"
          aria-label={effectiveAcceptLabel}
          className={cn(
            'motion-interactive group/accept h-control-sm pl-2.5 pr-2 text-meta font-medium rounded-shape-md flex items-center gap-1.5 transition-[color,background-color,box-shadow,opacity,transform]',
            'bg-success/5 text-success hover:bg-success/10 shadow-tinted',
            'focus:outline-none focus-visible:ring-1 focus-visible:ring-ring',
            className,
          )}
          style={{ '--shadow-color': 'rgb(34, 136, 82)' } as React.CSSProperties}
        >
          <Send className="h-3.5 w-3.5" />
          <span>{effectiveAcceptLabel}</span>
          <ChevronDown className="h-3 w-3 transition-transform duration-150 group-data-popup-open/accept:rotate-180" />
        </button>
      </DrawerTrigger>

      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{t('plan.acceptPlan')}</DrawerTitle>
        </DrawerHeader>

        <div className="px-4 pb-6 flex flex-col gap-1">
          <DrawerClose asChild>
            <button
              type="button"
              className="flex flex-col items-start gap-0.5 w-full px-3 py-3 rounded-lg text-left transition-colors hover:bg-foreground/5"
              onClick={() => onAccept()}
            >
              <span className="text-body font-medium">{effectiveAcceptOptionLabel}</span>
              <span className="text-meta text-muted-foreground">
                {t('plan.executeImmediately')}
              </span>
            </button>
          </DrawerClose>

          <DrawerClose asChild>
            <button
              type="button"
              className="flex flex-col items-start gap-0.5 w-full px-3 py-3 rounded-lg text-left transition-colors hover:bg-foreground/5"
              onClick={() => onAcceptWithCompact()}
            >
              <span className="text-body font-medium">{t('plan.acceptAndCompact')}</span>
              <span className="text-meta text-muted-foreground">
                {t('plan.worksForComplex')}
              </span>
            </button>
          </DrawerClose>
        </div>
      </DrawerContent>
    </Drawer>
  )
}
