/** Compact workbench and filter tabs share the COSS auto-activation model. */
import * as React from 'react'
import { Tabs } from '@base-ui/react/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@phaneris/ui'
import { cn } from '@/lib/utils'

export type SegmentedTabsAppearance = 'underline' | 'segment'

export interface SegmentedTabItem<T extends string> {
  id: T
  label: React.ReactNode
  /** Accessible name and hover/focus help for an icon-only tab. */
  tooltip?: string
}

export interface SegmentedTabsProps<T extends string> {
  items: ReadonlyArray<SegmentedTabItem<T>>
  value: T
  onChange: (value: T) => void
  appearance?: SegmentedTabsAppearance
  /** Accessible name for the tablist. */
  ariaLabel: string
  className?: string
}

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  appearance = 'underline',
  ariaLabel,
  className,
}: SegmentedTabsProps<T>) {
  return (
    <Tabs.Root value={value} onValueChange={onChange}>
      <Tabs.List aria-label={ariaLabel} activateOnFocus className={cn('flex min-w-0 items-stretch', className)}>
        {items.map(item => {
          const selected = item.id === value
          const tab = (
            <Tabs.Tab
              key={item.id}
              type="button"
              value={item.id}
              aria-label={item.tooltip}
              className={cn(
                'craft-segment relative shrink-0 px-0.5 text-label font-medium',
                appearance === 'segment' && 'rounded-shape-sm px-2',
                item.tooltip && 'flex flex-1 items-center justify-center',
                selected
                  ? 'text-foreground'
                  : 'text-text-secondary hover:text-foreground',
                // The underline is drawn by the selected tab, not the container:
                // it tracks the tab's own width so the marker cannot drift.
                appearance === 'underline' && selected
                  && 'after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-t after:bg-accent',
                appearance === 'segment' && selected && 'bg-background shadow-minimal',
              )}
            >
              {item.label}
            </Tabs.Tab>
          )
          if (!item.tooltip) return tab
          return (
            <Tooltip key={item.id}>
              <TooltipTrigger asChild>{tab}</TooltipTrigger>
              <TooltipContent side="bottom">{item.tooltip}</TooltipContent>
            </Tooltip>
          )
        })}
      </Tabs.List>
    </Tabs.Root>
  )
}
