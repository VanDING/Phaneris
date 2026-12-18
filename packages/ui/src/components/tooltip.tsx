import * as React from 'react'
import { Tooltip as Primitive } from '@base-ui/react/tooltip'
import { cn } from '../lib/utils'
import { overlayRender } from '../lib/overlay-render'
import { usePortalLayer } from '../context/PortalStackContext'

function TooltipProvider({ delayDuration = 300, ...props }: Primitive.Provider.Props & { delayDuration?: number }) {
  return <Primitive.Provider delay={delayDuration} {...props} />
}

const TooltipDelay = React.createContext<number | undefined>(undefined)

function Tooltip({ delayDuration, ...props }: Primitive.Root.Props & { delayDuration?: number }) {
  return <TooltipDelay.Provider value={delayDuration}><Primitive.Root {...props} /></TooltipDelay.Provider>
}

function TooltipTrigger({ asChild, children, ...props }: Primitive.Trigger.Props & { asChild?: boolean }) {
  const delay = React.useContext(TooltipDelay)
  return <Primitive.Trigger delay={delay} {...overlayRender(asChild, children)} {...props} />
}

function TooltipContent({
  className, side, align, sideOffset = 4, style, ...props
}: Omit<Primitive.Popup.Props, 'className' | 'style'> & {
  className?: string
  style?: React.CSSProperties
  side?: Primitive.Positioner.Props['side']
  align?: Primitive.Positioner.Props['align']
  sideOffset?: number
}) {
  const layer = usePortalLayer('tooltip', className)
  return (
    <Primitive.Portal>
      <Primitive.Positioner side={side} align={align} sideOffset={sideOffset} style={{ zIndex: style?.zIndex ?? layer }}>
        <Primitive.Popup
          role="tooltip"
          data-slot="tooltip-content"
          style={style}
          className={cn('craft-tooltip overflow-hidden border border-border/50 px-2.5 py-1.5 text-meta shadow-modal-small motion-interactive transition-opacity data-[starting-style]:opacity-0 data-[ending-style]:opacity-0', className)}
          {...props}
        />
      </Primitive.Positioner>
    </Primitive.Portal>
  )
}

// Keep the action itself as the focus target. Its visible text or aria-label supplies the name.
function ActionTooltip({ label, children }: { label: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export { ActionTooltip, Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
