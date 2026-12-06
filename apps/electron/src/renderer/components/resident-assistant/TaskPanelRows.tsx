import { useTranslation } from 'react-i18next'
import { AlertCircle, CalendarOff, CheckCircle, CheckSquare, ChevronRight, Clock, Loader2, MessageCircleQuestion, PauseCircle, XCircle } from '@phaneris/ui/icons'
import type { TaskProjectionView } from '@phaneris/session-tools-core/task-delegation-contracts'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { focusGroupOf, focusToneOf } from './focus-board'
import type { PanelOutput } from './task-panel-outputs'

export function boardGroup(task: TaskProjectionView) {
  return task.stage === 'failed' || task.assignments.at(-1)?.resultNotification?.phase === 'exhausted' ? 'needs' : focusGroupOf(task.stage)
}

export function taskTime(task: TaskProjectionView) {
  if (task.stage === 'accepted' && task.verification) return task.verification.createdAt
  if (task.stage === 'cancelled' && task.control) return task.control.at
  return Math.max(task.task.updatedAt, task.assignments.at(-1)?.updatedAt ?? 0, task.control?.at ?? 0, task.verification?.createdAt ?? 0)
}

export function PanelTime({ at }: { at: number }) {
  const { i18n } = useTranslation()
  const date = new Date(at)
  const sameDay = date.toDateString() === new Date().toDateString()
  return <time className="focus-meta" dateTime={date.toISOString()} title={date.toLocaleString(i18n.language)}>
    {date.toLocaleString(i18n.language, { ...(!sameDay && { month: 'short', day: 'numeric' }),
      ...(date.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }), hour: '2-digit', minute: '2-digit' })}
  </time>
}

export function TaskRowState({ task }: { task: TaskProjectionView }) {
  const { t } = useTranslation()
  const attempt = task.assignments.at(-1)
  const stage = task.stage
  const issue = attempt?.resultNotification?.phase === 'exhausted'
  const blocked = stage === 'queued' && attempt?.waitingFor && attempt.waitingFor.reason !== 'capacity'
  const label = issue ? 'residentAssistant.board.notificationIssue' : blocked ? 'residentAssistant.summary.blocked'
    : stage === 'running' && attempt?.workerState === 'submitting' ? 'residentAssistant.summary.starting'
    : stage === 'stopping' && task.control?.action === 'pause' ? 'residentAssistant.summary.pausing'
    : stage === 'stopping' && task.control?.action === 'terminate' ? 'residentAssistant.summary.terminating'
    : stage === 'candidate_result' ? 'residentAssistant.board.review' : stage === 'running' ? 'residentAssistant.summary.running'
    : stage === 'queued' ? 'residentAssistant.summary.waiting' : `residentAssistant.tasks.stage.${stage}`
  const Icon = issue || blocked || stage === 'failed' ? AlertCircle : stage === 'candidate_result' ? CheckSquare
    : stage === 'needs_user' || stage === 'rework' ? MessageCircleQuestion : stage === 'accepted' ? CheckCircle
    : stage === 'cancelled' ? XCircle : stage === 'paused' ? PauseCircle : stage === 'running' || stage === 'stopping' ? Loader2 : Clock
  return <span className="focus-state" data-state={stage} data-tone={issue ? 'failed' : blocked ? 'needs' : focusToneOf(stage)}>
    <Icon className="size-3.5" aria-hidden="true" />{t(label)}</span>
}

export function WatchState({ state }: { state: 'active' | 'delivered' | 'expired' | 'revoked' }) {
  const { t } = useTranslation()
  const Icon = state === 'expired' ? CalendarOff : state === 'revoked' ? XCircle : state === 'delivered' ? CheckCircle : Clock
  const label = { active: 'residentAssistant.summary.waiting', delivered: 'residentAssistant.board.delivered',
    expired: 'residentAssistant.board.expired', revoked: 'residentAssistant.tasks.stage.cancelled' }[state]
  return <span className="focus-state"><Icon className="size-3.5" aria-hidden="true" />{t(label)}</span>
}

export function OutputRow({ entry, onPreview, disabled, compact }: {
  entry: PanelOutput; onPreview(entry: PanelOutput): void; disabled: boolean; compact?: boolean
}) {
  const { t } = useTranslation()
  const { output } = entry
  const filename = output.sourcePath.split(/[/\\]/).at(-1) || output.title
  return <button type="button" className={`craft-control focus-output${compact ? ' focus-output-compact' : ''}`}
    data-testid="focus-task-artifact" disabled={disabled} onClick={() => onPreview(entry)} title={output.title}>
    <FileTypeIcon name={output.sourcePath} className="size-4" />
    <span className="focus-output-name">{filename}</span>
    {!compact && <><span className="focus-meta focus-revision" title={output.revision}>{output.revision.slice(0, 8)}</span><ChevronRight className="size-3" aria-hidden="true" /></>}
    {entry.status === 'pending' && <span className="sr-only">{t('residentAssistant.board.review')}</span>}
  </button>
}
