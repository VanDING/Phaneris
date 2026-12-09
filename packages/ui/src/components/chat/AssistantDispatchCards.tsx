import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssistantTaskDispatch, Message } from '@phaneris/core/types'
import { ArrowLeft, ArrowUpRight, ChevronDown, FileText, Send } from '@phaneris/ui/icons'
import { cn } from '../../lib/utils'
import { Stack } from '../layout/primitives'
import { ShareSelectableMessage } from './ShareSelection'
import { UserMessageAttachments } from './UserMessageBubble'

const cardClass = 'min-w-0 overflow-hidden rounded-shape-lg border border-border bg-background text-foreground'
const actionClass = 'craft-control inline-flex min-h-control-md max-w-full items-center gap-1.5 rounded-shape-sm px-2 text-label text-text-secondary hover:bg-foreground/5 hover:text-foreground'
const titleClass = 'text-title font-semibold [overflow-wrap:anywhere]'

function DispatchTime({ timestamp, showDate = false }: { timestamp: number; showDate?: boolean }) {
  const { i18n } = useTranslation()
  const date = new Date(timestamp)
  if (!Number.isFinite(date.getTime())) return null
  const locale = i18n.resolvedLanguage || i18n.language
  const time = date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  const day = date.toLocaleDateString(locale, { month: 'short', day: 'numeric' })
  return <time className="tabular-nums" dateTime={date.toISOString()} title={showDate ? undefined : day}>
    {showDate ? `${day} ${time}` : time}
  </time>
}

function DispatchDestination({ task, onOpenWorker, className }: {
  task: AssistantTaskDispatch
  onOpenWorker?: (task: AssistantTaskDispatch) => void
  className?: string
}) {
  const { t } = useTranslation()
  if (!task.deliverable && !onOpenWorker) return null
  const openLabel = t('residentAssistant.summary.openWorker')
  return <div className={cn('flex flex-wrap items-center justify-between gap-x-3 gap-y-1', className)}>
    {task.deliverable && <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-meta [overflow-wrap:anywhere]">
      <span className="text-text-secondary">{t('residentAssistant.dispatch.deliverable')}</span>
      <span className="inline-flex min-w-0 items-baseline gap-1.5">
        <FileText aria-hidden="true" className="size-3.5 shrink-0 self-center text-text-secondary" />
        <span className="min-w-0">{task.deliverable}</span>
      </span>
    </div>}
    {onOpenWorker && <button type="button" data-dispatch-id={task.delegationId} aria-label={`${openLabel} (${task.title})`}
      className={cn(actionClass, 'ms-auto text-accent-text hover:bg-accent/10 hover:text-accent-text')} onClick={() => onOpenWorker(task)}>
      {openLabel}<ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
    </button>}
  </div>
}

/** A receipt for the successful handoffs confirmed in one assistant reply. */
export function AssistantDispatchReceipt({ tasks, onOpenWorker }: {
  tasks: readonly AssistantTaskDispatch[]
  onOpenWorker?: (task: AssistantTaskDispatch) => void
}) {
  const { t } = useTranslation()
  const first = tasks[0]
  if (!first) return null
  const batch = tasks.length > 1
  const sharedGoal = tasks.every(task => task.goal === first.goal) ? first.goal : undefined
  const receiptLabel = t('residentAssistant.dispatch.receipt')
  return <article aria-label={receiptLabel} data-assistant-dispatch-receipt className={cn(cardClass,
    'mt-2 grid grid-cols-[clamp(4.5rem,16%,6rem)_minmax(0,1fr)]')}>
    <Stack gap="xs" align="center" className="justify-center border-e border-dashed border-accent/30 bg-accent/10 px-2 py-2.5 text-center text-meta text-accent-text [overflow-wrap:anywhere]">
      <Send aria-hidden="true" className={batch ? 'size-4' : 'size-5'} />
      <span className="font-semibold">{t('residentAssistant.dispatch.fromAssistant')}</span>
      <DispatchTime timestamp={first.dispatchedAt} />
    </Stack>
    <div className="min-w-0 self-center px-3 py-2.5">
      <h3 className={titleClass}>{batch ? sharedGoal || receiptLabel : first.title}</h3>
      {batch ? <p className="mt-0.5 text-meta text-text-secondary">
        {t('residentAssistant.dispatch.count', { count: tasks.length })}
      </p> : <>
        {first.goal && first.goal !== first.title && <p className="mt-0.5 text-meta text-text-secondary [overflow-wrap:anywhere]">{first.goal}</p>}
        <DispatchDestination task={first} onOpenWorker={onOpenWorker} className="mt-2 border-t border-border pt-1.5" />
      </>}
    </div>
    {batch && <ul className="col-span-full m-0 list-none p-0">
      {tasks.map(task => <li key={task.delegationId} className={cn('min-w-0 border-t border-border px-3 py-2',
        !task.deliverable && 'flex flex-wrap items-center gap-x-3')}>
        <h4 className="min-w-0 flex-1 text-body font-semibold [overflow-wrap:anywhere]">{task.title}</h4>
        <DispatchDestination task={task} onOpenWorker={onOpenWorker} className={task.deliverable ? undefined : 'ms-auto'} />
      </li>)}
    </ul>}
  </article>
}

/** A delegated input with its original prompt available on demand. */
export function DelegatedTaskInputCard({ message, onOpenOrigin, onFileClick }: {
  message: Message
  onOpenOrigin?: () => void
  onFileClick?: (path: string) => void
}) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const instructionsId = useId()
  const input = message.delegationInput
  const title = input?.title || t('residentAssistant.dispatch.received')
  const brief = input?.dispatchBrief
  const goal = brief?.goal && brief.goal !== title ? brief.goal : undefined
  const criteria = input?.acceptanceCriteria
  return <ShareSelectableMessage messageId={message.id} messageRole="user" content={title} className="w-full min-w-0">
    <article className={cardClass} aria-label={t('residentAssistant.dispatch.received')} data-delegated-task-input data-message-id={message.id}>
      <header className="flex items-center gap-3 px-4 py-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-shape-md bg-accent/10 text-accent-text">
          <Send aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0">
          <h3 className={titleClass}>{title}</h3>
          <div className="mt-0.5 flex flex-wrap gap-x-2 text-meta text-text-secondary">
            <span>{t('residentAssistant.dispatch.fromAssistant')}</span>
            <DispatchTime timestamp={brief?.dispatchedAt ?? message.timestamp} showDate />
          </div>
        </div>
      </header>
      {(goal || brief?.deliverable || !!criteria?.length) && <dl className="mx-4 mb-3 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 text-meta [overflow-wrap:anywhere]">
        {goal && <><dt className="text-text-secondary">{t('residentAssistant.dispatch.goal')}</dt><dd>{goal}</dd></>}
        {brief?.deliverable && <><dt className="text-text-secondary">{t('residentAssistant.dispatch.deliverable')}</dt><dd>{brief.deliverable}</dd></>}
        {!!criteria?.length && <>
          <dt className="text-text-secondary">{t('residentAssistant.dispatch.acceptance')}</dt>
          <dd>{criteria.length === 1 ? criteria[0] : <ul className="list-disc space-y-1 ps-4">
            {criteria.map((criterion, index) => <li key={index}>{criterion}</li>)}
          </ul>}</dd>
        </>}
      </dl>}
      <UserMessageAttachments attachments={message.attachments} onFileClick={onFileClick} className="mx-4 mb-3" />
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-border bg-foreground/[0.025] px-2 py-1">
        <button type="button" className={actionClass} aria-expanded={expanded} aria-controls={instructionsId} onClick={() => setExpanded(!expanded)}>
          {t('residentAssistant.dispatch.instructions')}<ChevronDown aria-hidden="true" className={cn('size-3.5 shrink-0', expanded && 'rotate-180')} />
        </button>
        {onOpenOrigin && <button type="button" className={actionClass} onClick={onOpenOrigin}>
          <ArrowLeft aria-hidden="true" className="size-3.5 shrink-0" />{t('residentAssistant.dispatch.openOrigin')}
        </button>}
      </div>
      <div id={instructionsId} hidden={!expanded} className="border-t border-border px-4 py-3">
        {expanded && <pre className="m-0 whitespace-pre-wrap text-meta [font-family:inherit] [overflow-wrap:anywhere]">{message.content}</pre>}
      </div>
    </article>
  </ShareSelectableMessage>
}
