import { useId, type ElementType, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Tabs } from '@base-ui/react/tabs'
import { LayoutGroup, motion, useReducedMotionConfig } from 'motion/react'
import { X } from '@phaneris/ui/icons'
import { motionSpring } from '@phaneris/ui/motion'
import { cn } from '@/lib/utils'

export function WorkbenchTabStrip({ items, activeId, onActivate, onClose, hideActiveClose, children }: {
  items: { id: string; icon: ElementType; label: string }[]
  activeId: string | null; onActivate(id: string): void; onClose?(id: string, index: number): void
  hideActiveClose?: boolean; children?: ReactNode
}) {
  const { t } = useTranslation()
  const groupId = useId()
  const reduceMotion = useReducedMotionConfig()
  return (
    <Tabs.Root data-workbench-tabs value={activeId} onValueChange={(id, details) => {
      if (typeof id === 'string' && details.reason === 'none') onActivate(id)
    }}
      className="flex h-control-lg shrink-0 items-center gap-1 border-b border-border/50 bg-background px-1.5"
    >
      <LayoutGroup id={groupId}>
        <Tabs.List activateOnFocus aria-label={t('contentPanel.workbench')} className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {items.map((item, index) => {
            const Icon = item.icon
            const active = item.id === activeId
            const label = item.label
            return (
              <div
                key={item.id}
                className={cn(
                  'group relative isolate flex h-7 max-w-40 shrink-0 items-center rounded-lg text-meta transition-colors',
                  active
                    ? 'text-foreground'
                    : 'text-muted-foreground hover:bg-secondary/45 hover:text-foreground',
                )}
                role="presentation"
              >
                {active && (
                  <motion.div
                    layoutId="workbench-active-tab"
                    className="pointer-events-none absolute inset-0 z-component-content rounded-lg border border-border/50 bg-background/90"
                    transition={motionSpring(reduceMotion, 'responsive')}
                  />
                )}
                <Tabs.Tab value={item.id} id={`workbench-tab-${item.id}`}
                  className="craft-focus relative z-component-overlay flex min-w-0 flex-1 items-center gap-1.5 rounded-l-lg py-1 pl-2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{label}</span>
                </Tabs.Tab>
                {onClose && !(active && hideActiveClose) && <button
                  type="button"
                  aria-label={`${t('common.close')} ${label}`}
                  onClick={() => onClose(item.id, index)}
                  className={`craft-row-actions ${cn(
                    'craft-focus relative z-component-overlay mr-1 rounded-sm p-0.5 opacity-0 transition-opacity hover:bg-foreground/10 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100',
                    active && 'opacity-60',
                  )}`}
                >
                  <X className="h-3 w-3" />
                </button>}
              </div>
            )
          })}
        </Tabs.List>
      </LayoutGroup>
      {children}
    </Tabs.Root>
  )
}
