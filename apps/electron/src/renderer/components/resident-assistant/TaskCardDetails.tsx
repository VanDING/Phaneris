import * as React from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown } from '@phaneris/ui/icons'
import type { TaskProjectionView } from '@phaneris/session-tools-core/task-delegation-contracts'
import { ensureSessionMessagesLoadedAtom, sessionAtomFamily } from '@/atoms/sessions'
import { useSessionCacheReader } from '@/hooks/useSessionCacheReader'
import { Button } from '@/components/ui/button'
import { navigate, routes } from '@/lib/navigate'
import { actionsFor, type FocusAction } from './focus-board'
import { residentNavigationAtom } from './resident-navigation'
import { summarizeActivities } from './task-summary-activities'
import { boardGroup, PanelTime, TaskRowState, taskTime } from './TaskPanelRows'

const ACTION_LABEL = {
  start: 'residentAssistant.summary.start',
  pause: 'residentAssistant.tasks.pause',
  resume: 'residentAssistant.tasks.resume',
  terminate: 'residentAssistant.tasks.terminate',
  accept: 'residentAssistant.board.accept',
  rework: 'residentAssistant.board.rework',
} satisfies Record<FocusAction, string>

export function TaskCard({ task, workspaceId, connected, onRefresh, summary, assessment, blockerTitle, expanded, onToggle, files, dependencies, onAccepted }: {
  task: TaskProjectionView
  workspaceId: string
  connected: boolean
  onRefresh(): Promise<void>
  summary?: string
  assessment?: string
  blockerTitle?: string
  expanded: boolean
  onToggle(): void
  files?: React.ReactNode
  dependencies?: React.ReactNode
  onAccepted(taskId: string): void
}) {
  const { t } = useTranslation()
  const [pending, setPending] = React.useState<FocusAction | 'retry'>()
  const inFlight = React.useRef(false)
  const [error, setError] = React.useState<string>()
  const [confirming, setConfirming] = React.useState(false)
  const detailsId = React.useId()
  const priority = boardGroup(task) === 'needs'
  const archived = boardGroup(task) === 'settled'
  const readEvidence = expanded || task.stage === 'running'
  const keepTask = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => {
    if (confirming) keepTask.current?.focus()
  }, [confirming])
  const attempt = task.assignments.at(-1)
  const workerId = attempt?.sessionId
  const candidate = attempt?.result?.definitionVersion === task.definitionVersion ? attempt.result : undefined
  const result = task.verification?.result ?? candidate
  const evidenceId = result?.source.sessionId ?? workerId
  useSessionCacheReader(connected && readEvidence ? evidenceId : null)
  const session = useAtomValue(sessionAtomFamily(readEvidence ? evidenceId ?? '' : ''))
  const load = useSetAtom(ensureSessionMessagesLoadedAtom)
  const present = useSetAtom(residentNavigationAtom)
  React.useEffect(() => {
    if (readEvidence && evidenceId && connected) void load(evidenceId).catch(() => {})
  }, [connected, readEvidence, evidenceId, load])
  const consumed = attempt?.definitionDelivery?.phase === 'consumed' ? attempt.definitionDelivery.input?.messageId : undefined
  const evidence = React.useMemo(() => summarizeActivities(session?.messages ?? [], evidenceId === workerId ? consumed ?? attempt?.inputMessageId : undefined,
    !!workerId, result?.source.messageId), [session?.messages, evidenceId, workerId, consumed, attempt?.inputMessageId, result?.source.messageId])
  const completed = evidence.todos.filter(todo => todo.status === 'completed').length
  const currentRequirement = task.definitionAheadOfExecution
    ? task.activeRequirements.findLast(requirement => requirement.version > (task.executedVersion ?? 0))?.statement
    : undefined
  const reason = summary
    ?? (archived ? task.control?.reason ?? task.verification?.reason : undefined)
    ?? currentRequirement ?? task.currentProgress ?? evidence.progress ?? evidence.todos.find(todo => todo.status === 'in_progress')?.content
    ?? task.task.deliverable ?? task.activeRequirements[0]?.statement
  const notification = attempt?.resultNotification
  const actions = actionsFor(task)
  const disabled = !!pending || !connected
  const openSession = (id: string) => {
    present(current => current ? { ...current, open: false, closing: true, returnFocus: false } : null)
    navigate(routes.view.allSessions(id))
  }
  const run = (action: FocusAction | 'retry', invoke: () => Promise<unknown>) => {
    if (inFlight.current || !connected) return
    inFlight.current = true
    setPending(action)
    setError(undefined)
    setConfirming(false)
    void invoke().catch(failure => setError(String(failure))).finally(async () => {
      await onRefresh()
      inFlight.current = false
      setPending(undefined)
    })
  }
  const control = (action: FocusAction) => run(action, async () => {
    const requestId = crypto.randomUUID()
    if (action === 'start') {
      const { receipt } = await window.electronAPI.dispatchAssistantTask(workspaceId, task.task.id, {
        requestId, expectedDefinitionVersion: task.definitionVersion, config: {},
      })
      if (receipt.state === 'failed') throw new Error(receipt.error ?? t('residentAssistant.summary.updateFailed'))
    } else if (action === 'accept' || action === 'rework') {
      await window.electronAPI.verifyAssistantTask(workspaceId, {
        requestId, taskId: task.task.id, expectedDefinitionVersion: task.definitionVersion,
        expectedResult: attempt && candidate ? { assignmentId: attempt.id, manifestRevision: candidate.manifestRevision } : undefined,
        verdict: action === 'accept' ? 'accepted' : 'rework',
        results: task.task.acceptance.map(criterion => ({ criterionId: criterion.id, outcome: action === 'accept' ? 'met' : 'undecided' })),
      })
      if (action === 'accept') onAccepted(task.task.id)
    } else {
      const response = await window.electronAPI.controlAssistantTasks(workspaceId, { requestId, taskIds: [task.task.id], action })
      const failure = response.receipts[0]?.assignments?.find(assignment => assignment.error)?.error
      if (failure) throw new Error(failure)
    }
  })
  const blockerId = attempt?.waitingFor?.sessionId
  const showWorker = !blockerId && workerId && session
  const started = ['running', 'stopping'].includes(task.stage) || !!attempt?.result
    || !!attempt?.inputMessageId && ['paused', 'needs_user'].includes(task.stage) && !attempt.waitingFor

  const toggleProps = { type: 'button' as const, 'aria-expanded': expanded, 'aria-controls': detailsId, onClick: onToggle,
    'data-testid': 'focus-task-row', 'data-task': task.task.id }
  const reasonLine = reason && <span className="focus-card-reason" data-testid={task.stage === 'queued' && attempt?.waitingFor ? 'focus-dispatch-wait' : undefined}>{reason}</span>
  const canAccept = actions.includes('accept') && !(attempt?.dispatchRequestId && attempt.requiresReportedResult !== false && !candidate)
  const progress = evidence.todos.length > 0 && <span className="focus-progress">
    <progress value={completed} max={evidence.todos.length} aria-label={t('residentAssistant.summary.todoProgress', { completed, total: evidence.todos.length })} />
    <span>{t('residentAssistant.summary.todoProgress', { completed, total: evidence.todos.length })}</span></span>
  return <article className="focus-card" data-priority={priority} data-expanded={expanded} data-testid="focus-task-card" data-task={task.task.id}>
    {priority ? <>
      <div className="focus-line"><TaskRowState task={task} /><PanelTime at={taskTime(task)} /></div>
      <h3 className="focus-card-title">{task.task.title}</h3>{reasonLine}{files}
      <div className="focus-card-actions">
        {canAccept && <Button size="sm" disabled={disabled} data-testid="focus-accept" onClick={() => control('accept')}>
          <Check className="size-3.5" />{t('residentAssistant.board.accept')}</Button>}
        <Button size="sm" variant="ghost" {...toggleProps}>{t('residentAssistant.board.details')}<ChevronDown className="size-3 focus-chevron" /></Button>
      </div>
    </> : <button className="craft-control focus-task-row" {...toggleProps}>
      <span className="focus-line"><span className="focus-card-title">{task.task.title}</span><TaskRowState task={task} /><ChevronDown className="size-3 focus-chevron" /></span>
      {archived ? <PanelTime at={taskTime(task)} /> : <>{reasonLine}{progress}</>}
    </button>}
    {error && <p role="alert" className="focus-card-error">{error}</p>}
    {expanded && <div className="focus-card-details" id={detailsId}>
      {archived && reasonLine}
      {assessment && <p className="focus-card-reason">{assessment}</p>}
      {task.task.acceptance.length > 0 && <div className="focus-criteria">
        <h4 className="focus-meta">{t('tasks.acceptanceCriteria')}</h4>
        <ul>{task.task.acceptance.map(criterion => <li key={criterion.id}>{criterion.statement}</li>)}</ul>
      </div>}
      {!priority && files}{dependencies}
      {attempt?.learnedMethods?.map(method => <p key={method.id} className="focus-meta" title={method.id}>
        {t('residentAssistant.summary.learnedMethod', { name: method.name ?? method.id, revision: method.revision, reason: method.reason })}
      </p>)}
      {(priority || archived) && progress}
      {blockerId && <Button size="sm" variant="ghost" className="focus-card-link" onClick={() => openSession(blockerId)}>{blockerTitle}</Button>}
      {notification?.phase === 'exhausted' && <div data-testid="focus-notification-exhausted">
        <p className="focus-meta">{t('residentAssistant.tasks.notificationFailed', { count: notification.attempts })}</p>
        <Button size="sm" variant="ghost" data-testid="focus-retry-notification" disabled={disabled}
          onClick={() => run('retry', () => window.electronAPI.retryAssistantTaskDelivery(workspaceId, {
            taskId: task.task.id, eventId: notification.eventId, requestId: crypto.randomUUID(),
          }))}>{t('residentAssistant.tasks.retryNotification')}</Button>
      </div>}
      {confirming ? <div className="focus-card-actions">
        <p>{t('residentAssistant.summary.confirmTerminate')}</p>
        <Button size="sm" variant="ghost" className="focus-card-destructive" data-testid="focus-confirm-terminate"
          disabled={disabled} onClick={() => control('terminate')}>{t('residentAssistant.summary.confirmTerminateAction')}</Button>
        <Button ref={keepTask} size="sm" variant="outline" onClick={() => setConfirming(false)}>{t('residentAssistant.summary.keepTask')}</Button>
      </div> : (actions.length > 0 || showWorker) && <div className="focus-card-actions" aria-busy={!!pending}>
        {actions.filter(action => !priority || action !== 'accept').map(action => {
          const label = t(action === 'pause' && task.stage === 'queued' ? 'residentAssistant.summary.pauseQueue' : ACTION_LABEL[action])
          return <Button key={action} size="sm" variant={action === 'terminate' ? 'ghost' : ['start', 'resume', 'accept'].includes(action) ? 'default' : 'outline'}
            className={action === 'terminate' ? 'focus-card-destructive' : undefined} data-testid={'focus-' + action}
            disabled={disabled || action === 'accept' && !!attempt?.dispatchRequestId && attempt.requiresReportedResult !== false && !candidate}
            onClick={() => action === 'terminate' && started ? setConfirming(true) : control(action)}>{label}</Button>
        })}
        {showWorker && <Button size="sm" variant="ghost" className="focus-card-link focus-card-worker"
          onClick={() => openSession(workerId)}>{t('residentAssistant.summary.openWorker')}</Button>}
      </div>}
    </div>}
  </article>
}
