import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AutomationInputSource, Message } from '@phaneris/core/types'
import { ArrowUpRight, ChevronDown, Zap } from '@phaneris/ui/icons'
import { cn } from '../../lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip'
import { ShareSelectableMessage } from './ShareSelection'

interface AutomationRunCardProps {
  message: Message
  source: AutomationInputSource
  /** null when the workspace no longer has the rule. Read-only viewers omit this action. */
  onOpenSettings?: (() => void) | null
}

const actionClass = 'craft-control inline-flex min-h-control-md items-center gap-1 rounded-shape-sm px-1.5 text-label text-text-secondary enabled:hover:bg-foreground/5 enabled:hover:text-foreground'

export function AutomationRunCard({ message, source, onOpenSettings }: AutomationRunCardProps) {
  const { t, i18n } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const promptId = useId()
  const unavailableId = useId()
  // Older unnamed rules used the prompt itself (or its opening words) as their title.
  const savedName = source.automationName
  const legacyPromptTitle = !source.trigger && savedName &&
    (savedName === message.content || (savedName.endsWith('...') && message.content.startsWith(savedName.slice(0, -3))))
  const name = savedName && !legacyPromptTitle ? savedName : t('automations.runCard.unnamed')
  const triggerLabels = {
    scheduled: t('automations.runCard.scheduled'),
    event: t('automations.runCard.event'),
    manual: t('automations.runCard.manual'),
    test: t('automations.runCard.test'),
  }
  const trigger = source.trigger ? triggerLabels[source.trigger] : t('automations.runCard.automatic')
  const date = new Date(source.triggeredAt ?? message.timestamp)
  const locale = i18n.resolvedLanguage || i18n.language
  const disposition = message.inputReception?.disposition
  const receipt = message.isQueued || disposition === 'queued' ? t('chat.queuedBadge')
    : disposition === 'rejected' ? t('chat.inputRejected')
    : disposition === 'unknown' ? t('chat.inputUnknown') : undefined
  const settingsLabel = t('automations.runCard.settings')
  const unavailableReason = onOpenSettings === null ? t('automations.runCard.settingsUnavailable') : undefined
  const settingsButton = (
    <button type="button" aria-disabled={onOpenSettings === null || undefined}
      aria-describedby={unavailableReason ? unavailableId : undefined} onClick={onOpenSettings ?? undefined}
      className={cn(actionClass, 'aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent aria-disabled:hover:text-text-secondary')}>
      {settingsLabel}<ArrowUpRight aria-hidden="true" className="size-3.5" />
    </button>
  )

  return (
    <ShareSelectableMessage messageId={message.id} messageRole="user" content={name} className="w-full min-w-0">
      <article data-message-id={message.id} aria-label={name}
        className="min-w-0 overflow-hidden rounded-shape-lg border border-border bg-background text-foreground">
        <div className="flex items-center gap-3 px-4 py-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-shape-lg bg-accent/10 text-accent-text">
            <Zap aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <h3 className="text-title font-semibold [overflow-wrap:anywhere]">{name}</h3>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-label text-text-secondary">
              <span>{trigger}</span>
              {Number.isFinite(date.getTime()) && (
                <time dateTime={date.toISOString()} title={date.toLocaleString(locale, { dateStyle: 'full', timeStyle: 'long' })} className="tabular-nums">
                  {date.toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </time>
              )}
              {receipt && <span role="status" data-input-reception={disposition}>{receipt}</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 border-t border-border bg-muted px-3 py-1">
          <button type="button" aria-expanded={expanded} aria-controls={promptId} className={actionClass}
            onClick={() => setExpanded(open => !open)}>
            {expanded ? t('automations.runCard.collapse') : t('automations.runCard.instruction')}
            <ChevronDown aria-hidden="true" className={cn('size-3.5', expanded && 'rotate-180')} />
          </button>
          {onOpenSettings === null ? (
            <>
              <Tooltip>
                <TooltipTrigger render={settingsButton} />
                <TooltipContent>{unavailableReason}</TooltipContent>
              </Tooltip>
              <span className="sr-only" id={unavailableId}>{unavailableReason}</span>
            </>
          ) : onOpenSettings && settingsButton}
        </div>
        <div id={promptId} hidden={!expanded} className="border-t border-border px-4 py-3">
          {expanded && <>
            <p className="mb-1.5 text-label font-medium text-text-secondary">{t('automations.runCard.instructionFull')}</p>
            <pre className="m-0 select-text whitespace-pre-wrap font-sans text-reading [overflow-wrap:anywhere]">{message.content}</pre>
          </>}
        </div>
      </article>
    </ShareSelectableMessage>
  )
}
