import * as React from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import type { TaskProjectionView } from '@phaneris/session-tools-core/task-delegation-contracts'
import { ensureSessionMessagesLoadedAtom, sessionAtomFamily } from '@/atoms/sessions'
import { useSessionCacheReader } from '@/hooks/useSessionCacheReader'
import { Button } from '@/components/ui/button'
import { navigate, routes } from '@/lib/navigate'
import { actionsFor, askedReasonOf, type FocusAction } from './focus-board'
import { residentNavigationAtom } from './resident-navigation'
import { summarizeActivities } from './task-summary-activities'

const ACTION_LABEL = {
  start: 'residentAssistant.summary.start',
  pause: 'residentAssistant.tasks.pause',
  resume: 'residentAssistant.tasks.resume',
  terminate: 'residentAssistant.tasks.terminate',
  accept: 'residentAssistant.board.accept',
  rework: 'residentAssistant.board.rework',
} satisfies Record<FocusAction, string>

export function TaskCardDetails({ task, workspaceId, connected, onRefresh, waitText, blockerTitle }: {
  task: TaskProjectionView
  workspaceId: string
  connected: boolean
  onRefresh(): Promise<void>
  waitText?: string
  blockerTitle?: string
}) {
  const { t } = useTranslation()
  const [pending, setPending] = React.useState<FocusAction | 'retry'>()
  const inFlight = React.useRef(false)
  const [error, setError] = React.useState<string>()
  const [confirming, setConfirming] = React.useState(false)
  const keepTask = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => {
    if (confirming) keepTask.current?.focus()
  }, [confirming])
  const attempt = task.assignments.at(-1)
  const workerId = attempt?.sessionId
  const candidate = attempt?.result?.definitionVersion === task.definitionVersion ? attempt.result : undefined
  const result = task.verification?.result ?? candidate
  const evidenceId = result?.source.sessionId ?? workerId
  useSessionCacheReader(connected ? evidenceId : null)
  const session = useAtomValue(sessionAtomFamily(evidenceId ?? ''))
  const load = useSetAtom(ensureSessionMessagesLoadedAtom)
  const present = useSetAtom(residentNavigationAtom)
  React.useEffect(() => {
    if (evidenceId && connected) void load(evidenceId).catch(() => {})
  }, [connected, evidenceId, load])
  const consumed = attempt?.definitionDelivery?.phase === 'consumed' ? attempt.definitionDelivery.input?.messageId : undefined
  const evidence = summarizeActivities(session?.messages ?? [], evidenceId === workerId ? consumed ?? attempt?.inputMessageId : undefined,
    !!workerId, result?.source.messageId)
  const completed = evidence.todos.filter(todo => todo.status === 'completed').length
  const currentRequirement = task.definitionAheadOfExecution
    ? task.activeRequirements.findLast(requirement => requirement.version > (task.executedVersion ?? 0))?.statement
    : undefined
  const reason = waitText ?? askedReasonOf(task) ?? (task.stage === 'failed' ? attempt?.error : undefined)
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

  return <div className="focus-card-details">
    {reason && <p className="focus-card-reason" data-testid={waitText ? 'focus-dispatch-wait' : undefined}>{reason}</p>}
    {attempt?.learnedMethods?.map(method => <p key={method.id} className="focus-meta" title={method.id}>
      {t('residentAssistant.summary.learnedMethod', { name: method.name ?? method.id, revision: method.revision, reason: method.reason })}
    </p>)}
    {evidence.todos.length > 0 && <p className="focus-meta">{t('residentAssistant.summary.todoProgress', { completed, total: evidence.todos.length })}</p>}
    {blockerId && <Button size="sm" variant="ghost" className="focus-card-link" onClick={() => openSession(blockerId)}>{blockerTitle}</Button>}
    {notification?.phase === 'exhausted' && <div data-testid="focus-notification-exhausted">
      <p className="focus-meta">{t('residentAssistant.tasks.notificationFailed', { count: notification.attempts })}</p>
      <Button size="sm" variant="ghost" data-testid="focus-retry-notification" disabled={disabled}
        onClick={() => run('retry', () => window.electronAPI.retryAssistantTaskDelivery(workspaceId, {
          taskId: task.task.id, eventId: notification.eventId, requestId: crypto.randomUUID(),
        }))}>{t('residentAssistant.tasks.retryNotification')}</Button>
    </div>}
    {error && <p className="focus-card-error" role="alert">{error}</p>}
    {confirming ? <div className="focus-card-actions">
      <p>{t('residentAssistant.summary.confirmTerminate')}</p>
      <Button size="sm" variant="ghost" className="focus-card-destructive" data-testid="focus-confirm-terminate"
        disabled={disabled} onClick={() => control('terminate')}>{t('residentAssistant.summary.confirmTerminateAction')}</Button>
      <Button ref={keepTask} size="sm" variant="outline" onClick={() => setConfirming(false)}>{t('residentAssistant.summary.keepTask')}</Button>
    </div> : (actions.length > 0 || showWorker) && <div className="focus-card-actions" aria-busy={!!pending}>
      {actions.map(action => {
        const label = t(action === 'pause' && task.stage === 'queued' ? 'residentAssistant.summary.pauseQueue' : ACTION_LABEL[action])
        return <Button key={action} size="sm" variant={action === 'terminate' ? 'ghost' : ['start', 'resume', 'accept'].includes(action) ? 'default' : 'outline'}
          className={action === 'terminate' ? 'focus-card-destructive' : undefined} data-testid={'focus-' + action}
          disabled={disabled || action === 'accept' && !!attempt?.dispatchRequestId && attempt.requiresReportedResult !== false && !candidate}
          onClick={() => action === 'terminate' && started ? setConfirming(true) : control(action)}>{label}</Button>
      })}
      {showWorker && <Button size="sm" variant="ghost" className="focus-card-link focus-card-worker"
        onClick={() => openSession(workerId)}>{t('residentAssistant.summary.openWorker')}</Button>}
    </div>}
  </div>
}
