import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Spinner, Tooltip, TooltipContent, TooltipTrigger } from '@phaneris/ui'
import { AlertCircle } from '@phaneris/ui/icons'
import type { LlmConnectionWithStatus } from '@config/llm-connections'
import { ConnectionIcon } from '@/components/icons/ConnectionIcon'
import * as storage from '@/lib/local-storage'
import { cn } from '@/lib/utils'
import { formatTokenCount, type getContextMeter, type getModelPickerDetails } from './model-picker-helpers'

type ContextMeter = ReturnType<typeof getContextMeter>

function ContextRing({ meter }: { meter: ContextMeter }) {
  if (meter.isCompacting) return <Spinner className="size-4 shrink-0 text-text-secondary" />
  const { percent } = meter
  const unknown = meter.isUsageUnknown || (meter.tokens != null && percent == null)
  return (
    <svg aria-hidden className="size-4 shrink-0 -rotate-90 text-text-secondary" viewBox="0 0 16 16" fill="none" stroke="currentColor">
      <circle cx="8" cy="8" r="6" opacity={percent == null ? 0.5 : 0.22} strokeDasharray={unknown ? '2.5 2.2' : undefined} />
      {percent != null && percent > 0 && (
        <circle cx="8" cy="8" r="6" pathLength="100" strokeDasharray={`${Math.min(percent, 100)} 100`} />
      )}
    </svg>
  )
}

/** Keep the same context figures in the tooltip and in both picker menus. */
export function useContextLabel(meter: ContextMeter): string {
  const { t } = useTranslation()
  const { tokens, capacity, percent } = meter
  const unit = t('trajectory.execution.tokens')
  if (tokens == null) {
    if (capacity && !meter.isUsageUnknown) return `${formatTokenCount(capacity)} ${unit}`
    return t('chat.contextUsage.unknown')
  }
  const used = formatTokenCount(tokens)
  return capacity && percent != null
    ? `${used} / ${formatTokenCount(capacity)} ${unit} (${Math.round(percent * 10) / 10}%)`
    : t('chat.tokensUsed', { displayCount: used })
}

interface ModelPickerTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  model: ReturnType<typeof getModelPickerDetails>
  meter: ContextMeter
  contextLabel: string
  connection?: LlmConnectionWithStatus | null
  unavailable: boolean
  open: boolean
}

/** One trigger for the desktop menu and compact drawer. The wrapper keeps usage
 *  readable on hover even while generation disables the model button. */
export const ModelPickerTrigger = React.forwardRef<HTMLButtonElement, ModelPickerTriggerProps>(
  function ModelPickerTrigger({ model, meter, contextLabel, connection, unavailable, open, className, ...props }, ref) {
    const { t } = useTranslation()
    const contextId = React.useId()
    const name = unavailable ? t('common.unavailable') : model.name || t('common.model')
    const effort = !unavailable && model.selected ? t(model.selected.nameKey) : null
    const effortLabel = effort ? `${t('chat.modelPicker.thinkingSection')} ${effort}` : null
    const contextTitle = meter.isCompacting ? t('trajectory.execution.kind.compaction') : t('chat.context')
    return (
      <Tooltip disabled={open}>
        <TooltipTrigger asChild>
          <span className="inline-flex min-w-0">
            <button
              {...props}
              ref={ref}
              type="button"
              aria-label={unavailable ? name : [`${t('common.model')}: ${name}`, effortLabel].filter(Boolean).join(', ')}
              aria-describedby={unavailable ? undefined : contextId}
              className={cn(
                'craft-control input-toolbar-btn inline-flex min-w-0 h-7 items-center gap-1.5 rounded-shape-md px-1.5 text-label text-foreground select-none transition-colors hover:bg-foreground/5 disabled:pointer-events-none disabled:opacity-60',
                open && 'bg-foreground/5',
                unavailable && 'text-destructive',
                className,
              )}
            >
              {unavailable ? <AlertCircle className="size-3.5 shrink-0" /> : <ContextRing meter={meter} />}
              <span className="composer-model-label truncate">{name}</span>
              {effort && <span className="composer-thinking-label max-w-1/2 shrink-0 truncate text-text-secondary">{effort}</span>}
              {!unavailable && <span id={contextId} hidden>{contextTitle} {contextLabel}</span>}
            </button>
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="flex max-w-xs flex-col gap-0.5">
          {!unavailable && connection && (
            <div className="flex items-center gap-1.5 break-all">
              {storage.get(storage.KEYS.showConnectionIcons, true) && <ConnectionIcon connection={connection} size={14} />}
              {connection.name}
            </div>
          )}
          <span className="break-all">{name}{effortLabel && ` · ${effortLabel}`}</span>
          {!unavailable && <span className="tabular-nums">{contextTitle} {contextLabel}</span>}
        </TooltipContent>
      </Tooltip>
    )
  },
)
