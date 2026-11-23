import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowRight, ChevronLeft, ChevronRight, MoreHorizontal, RefreshCw, X } from 'lucide-react'
import { PreviewHeaderIconButton, useInitialFocus } from '@phaneris/ui'
import type { TaskProjectionView, TaskStage } from '@phaneris/session-tools-core/task-delegation-contracts'
import type { DelegationWaitBlocker } from '@phaneris/session-tools-core/delegation-contracts'
import type { TaskOutputReference } from '@phaneris/session-tools-core/task-result-contracts'
import type { ResolvedArtifact } from '@phaneris/shared/artifacts'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { useAssistantTasks } from './useAssistantTasks'
import { actionsFor, askedReasonOf, focusGroupOf, focusToneOf, initialFocus, type FocusAction } from './focus-board'
import './focus-board.css'

type Selection = { taskId?: string; onChange(taskId?: string): void }
type Preview = (artifact: ResolvedArtifact) => void
type BoardProps = { workspaceId: string } & (
  | { surface: 'peek'; onOpenTask(taskId?: string): void }
  | { surface: 'dock'; selection?: Selection; onClose?(): void; onPreview: Preview }
)

function TaskState({ stage }: { stage: TaskStage }) {
  const { t } = useTranslation()
  return <span className="focus-state" data-state={stage} data-tone={focusToneOf(stage)}>
    {t(`residentAssistant.tasks.stage.${stage}`)}
  </span>
}

function hasNotificationIssue(task: TaskProjectionView) {
  return task.assignments.at(-1)?.resultNotification?.phase === 'exhausted'
}

function TaskRowState({ task }: { task: TaskProjectionView }) {
  const { t } = useTranslation()
  return hasNotificationIssue(task)
    ? <span className="focus-state focus-notification-state">{t('residentAssistant.board.notificationIssue')}</span>
    : <TaskState stage={task.stage} />
}

function taskGroup(task: TaskProjectionView) {
  return hasNotificationIssue(task) || task.stage === 'failed'
    ? 'needs' : focusGroupOf(task.stage)
}

function taskUpdatedAt(task: TaskProjectionView) {
  const attempt = task.assignments.at(-1)
  return Math.max(task.task.updatedAt, attempt?.updatedAt ?? 0, task.verification?.createdAt ?? 0,
    task.control?.at ?? 0, attempt?.resultNotification?.lastAttemptAt ?? 0)
}

function TaskUpdate({ task }: { task: TaskProjectionView }) {
  const { t, i18n } = useTranslation()
  const date = new Date(taskUpdatedAt(task))
  const time = date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString(i18n.resolvedLanguage, { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString(i18n.resolvedLanguage, { month: 'short', day: 'numeric' })
  return <time className="focus-meta" dateTime={date.toISOString()}>{t('residentAssistant.panel.updated', { time })}</time>
}

const WAIT_REASON = {
  session: 'residentAssistant.board.wait.session',
  source: 'residentAssistant.board.wait.source',
  directory: 'residentAssistant.board.wait.directory',
  configuration: 'residentAssistant.board.wait.configuration',
  capacity: 'residentAssistant.board.wait.capacity',
  file_scope: 'residentAssistant.board.wait.fileScope',
  dependency: 'residentAssistant.board.wait.dependency',
} satisfies Record<DelegationWaitBlocker['reason'], string>

export function FocusBoard(props: BoardProps) {
  const { t } = useTranslation()
  const [localTaskId, setLocalTaskId] = React.useState<string>()
  const selection = props.surface === 'dock' ? props.selection : undefined
  const taskId = selection ? selection.taskId : props.surface === 'dock' ? localTaskId : undefined
  const setTaskId = selection?.onChange ?? setLocalTaskId
  const { page, scheduling, deliverables, loading, error, connected, refresh, detail } =
    useAssistantTasks(props.workspaceId, { taskId, includeDeliverables: props.surface === 'dock' })
  const list = React.useRef<HTMLDivElement>(null)
  const returnTo = React.useRef<{ button: HTMLButtonElement; top: number } | undefined>(undefined)
  const backFocus = useInitialFocus<HTMLButtonElement>(!!taskId)
  const startsOnList = React.useRef(!taskId).current
  const closeFocus = useInitialFocus<HTMLButtonElement>(startsOnList)
  const projection = page.items.find(item => item.task.id === taskId) ?? detail
  const [previewError, setPreviewError] = React.useState<string>()
  const previewRequest = React.useRef(0)
  React.useLayoutEffect(() => () => { previewRequest.current++ }, [taskId])
  const initialLoad = loading && !page.observedAt
  const showNotice = !connected || !!error
  const notice = !connected ? t('residentAssistant.status.offline') : error
  const openPreview = (output: TaskOutputReference) => {
    if (props.surface !== 'dock') return
    setPreviewError(undefined)
    const request = ++previewRequest.current
    void window.electronAPI.getArtifact(props.workspaceId, output.artifactId, output.revision)
      .then(artifact => { if (previewRequest.current === request) props.onPreview(artifact) },
        failure => { if (previewRequest.current === request) setPreviewError(failure instanceof Error ? failure.message : String(failure)) })
  }
  const openTask = (id: string, button: HTMLButtonElement) => {
    returnTo.current = { button, top: list.current?.scrollTop ?? 0 }
    setPreviewError(undefined)
    setTaskId(id)
  }
  const back = (event: React.MouseEvent<HTMLButtonElement>) => {
    const from = returnTo.current
    const header = event.currentTarget.parentElement
    setPreviewError(undefined)
    setTaskId(undefined)
    requestAnimationFrame(() => {
      if (list.current && from) list.current.scrollTop = from.top
      if (from?.button.isConnected) from.button.focus({ preventScroll: true })
      else header?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
    })
  }
  const noticeNode = showNotice && <div className="focus-notice">
    <p role={error ? 'alert' : 'status'}>{notice}</p>
    {error && connected && <Button size="sm" variant="ghost" disabled={loading} onClick={() => void refresh()}>{t('common.retry')}</Button>}
  </div>

  if (props.surface === 'peek') {
    const current = page.items.filter(item => taskGroup(item) !== 'settled')
    const lead = current.find(item => item.task.id === initialFocus(current))
    const others = [
      ...current.filter(item => taskGroup(item) === 'needs'),
      ...current.filter(item => taskGroup(item) === 'active' && (item.stage === 'running' || item.stage === 'stopping')),
      ...current.filter(item => taskGroup(item) === 'active' && item.stage !== 'running' && item.stage !== 'stopping'),
    ].filter(item => item !== lead).slice(0, 3)
    const attempt = lead?.assignments.at(-1)
    const waiting = attempt?.waitingFor
    const submitted = lead?.stage === 'candidate_result' && attempt?.result?.definitionVersion === lead.definitionVersion
      ? attempt.result.outputs.filter(output => output.role === 'final').length : 0
    const summary = lead && (attempt?.resultNotification?.phase === 'exhausted'
      ? t('residentAssistant.tasks.notificationFailed', { count: attempt.resultNotification.attempts })
      : askedReasonOf(lead) ?? (waiting ? waiting.detail ?? t(WAIT_REASON[waiting.reason]) : undefined)
        ?? (lead.stage === 'failed' ? attempt?.error : undefined)
        ?? (submitted ? t('residentAssistant.board.submissionCount', { count: submitted }) : undefined))
    return <div className="focus-board focus-peek" data-testid="focus-board" data-surface="peek">
      {noticeNode}
      {lead ? <>
        <button type="button" className="craft-control focus-peek-lead" data-testid="focus-peek-task"
          data-task={lead.task.id} disabled={!connected} onClick={() => props.onOpenTask(lead.task.id)}>
          <span className="focus-lead-meta"><TaskRowState task={lead} /><TaskUpdate task={lead} /></span>
          <span className="focus-lead-title">{lead.task.title}</span>
          {summary && <span className="focus-lead-summary">{summary}</span>}
          <span className="focus-link">
            {t(lead.stage === 'candidate_result' ? 'residentAssistant.board.reviewResult' : 'residentAssistant.board.openTask')}
            <ArrowRight size={14} aria-hidden="true" />
          </span>
        </button>
        {others.map(item => <button key={item.task.id} type="button" className="craft-control focus-row focus-peek-row"
          data-testid="focus-peek-task" data-task={item.task.id} disabled={!connected} onClick={() => props.onOpenTask(item.task.id)}>
          <span className="focus-row-title">{item.task.title}</span><TaskRowState task={item} />
        </button>)}
      </> : !showNotice && <p className="focus-empty" data-testid="focus-empty" role="status">
        {t(initialLoad ? 'residentAssistant.loading' : 'residentAssistant.board.noCurrentTasks')}
      </p>}
      <button type="button" className="craft-control focus-peek-footer" data-testid="focus-open-list"
        disabled={!connected || initialLoad} onClick={() => props.onOpenTask()}>
        {t('residentAssistant.board.openList')}<ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
  }

  return <div className="focus-board" data-testid="focus-board" data-surface="dock">
    <header className="focus-header">
      {taskId ? <Button ref={backFocus} size="sm" variant="ghost" data-testid="focus-back" onClick={back}>
        <ChevronLeft aria-hidden="true" />{t('common.backToList')}
      </Button> : <h2 tabIndex={-1} id={props.onClose ? 'resident-work-panel-title' : undefined}>{t('residentAssistant.board.taskList')}</h2>}
      {taskId && props.onClose && <span id="resident-work-panel-title" className="sr-only">{t('residentAssistant.board.taskList')}</span>}
      <div className="focus-header-actions">
        {(taskId || !props.onClose) && <PreviewHeaderIconButton tooltip={t('residentAssistant.refresh')}
          aria-label={t('residentAssistant.refresh')} disabled={!connected || loading} onClick={() => void refresh()}><RefreshCw className="size-4" /></PreviewHeaderIconButton>}
        {props.onClose && <PreviewHeaderIconButton ref={closeFocus} data-testid="resident-board-close"
          tooltip={t('common.close')} aria-label={t('common.close')} onClick={props.onClose}><X className="size-4" /></PreviewHeaderIconButton>}
      </div>
    </header>
    {noticeNode}
    {previewError && <p className="focus-error" role="alert">{previewError}</p>}
    <div className="focus-scroll focus-list" ref={list} hidden={!!taskId}>
      {(['needs', 'active', 'settled'] as const).map(group => {
        const items = page.items.filter(item => taskGroup(item) === group)
        if (!items.length) return null
        return <section className="focus-group" key={group}>
          <h3>{t(`residentAssistant.board.group.${group}`)}<span>{items.length}</span></h3>
          {items.map(item => <button key={item.task.id} type="button" className="craft-control focus-row" data-testid="focus-task-row"
            data-task={item.task.id} data-stage={item.stage} onClick={event => openTask(item.task.id, event.currentTarget)}>
            <span className="focus-row-title">{item.task.title}</span>
            <TaskRowState task={item} />
            <ChevronRight size={14} aria-hidden="true" />
          </button>)}
        </section>
      })}
      {!page.items.length && !showNotice && <p className="focus-empty" role="status">
        {t(initialLoad ? 'residentAssistant.loading' : 'residentAssistant.tasks.empty')}
      </p>}
      {!!deliverables.length && <details className="focus-disclosure" data-testid="focus-delivered">
        <summary className="craft-control">{t('residentAssistant.board.publishedFiles')}<span className="focus-meta">{deliverables.length}</span><ChevronRight size={14} aria-hidden="true" /></summary>
        {deliverables.map(output => <OutputRow key={output.id} output={output} description={output.taskTitle} onPreview={openPreview} disabled={!connected} />)}
      </details>}
    </div>
    {taskId && (projection ? <TaskDetail key={taskId} task={projection} workspaceId={props.workspaceId} scheduling={scheduling}
      onRefresh={refresh} onPreview={openPreview} connected={connected} /> : !showNotice &&
        <p className="focus-empty" role="status">{t(loading ? 'residentAssistant.loading' : 'residentAssistant.board.taskUnavailable')}</p>)}
  </div>
}

function OutputRow({ output, description, onPreview, disabled }: {
  output: TaskOutputReference; description?: string; onPreview(output: TaskOutputReference): void; disabled: boolean
}) {
  const { t } = useTranslation()
  return <button type="button" className="craft-control focus-output" data-testid="focus-task-artifact"
    disabled={disabled} onClick={() => onPreview(output)}>
    <FileTypeIcon name={output.sourcePath} />
    <span className="focus-output-name">{output.title}{description && <small>{description}</small>}</span>
    <span className="focus-link">{t('residentAssistant.board.preview')}</span>
    <ChevronRight size={14} aria-hidden="true" />
  </button>
}

function TaskDetail({ task, workspaceId, scheduling, connected, onRefresh, onPreview }: {
  task: TaskProjectionView; workspaceId: string; scheduling: ReturnType<typeof useAssistantTasks>['scheduling']
  connected: boolean; onRefresh(): Promise<void>; onPreview(output: TaskOutputReference): void
}) {
  const { t, i18n } = useTranslation()
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string>()
  const attempt = task.assignments.at(-1)
  const waiting = attempt?.waitingFor
  const notification = attempt?.resultNotification
  const notificationFailed = notification?.phase === 'exhausted'
  const candidate = attempt?.result?.definitionVersion === task.definitionVersion ? attempt?.result : undefined
  const accepted = task.verification?.verdict === 'accepted' ? task.verification.result : undefined
  const result = accepted ?? candidate
  const finalOutputs = result?.outputs.filter(output => output.role === 'final') ?? []
  const supporting = result?.outputs.filter(output => output.role !== 'final') ?? []
  const reason = askedReasonOf(task)
  const actions = actionsFor(task)
  const disabled = busy || !connected
  const run = (action: () => Promise<unknown>) => {
    if (disabled) return
    setBusy(true)
    setError(undefined)
    void action().then(onRefresh, failure => setError(failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setBusy(false))
  }
  const control = (action: FocusAction) => run(() => action === 'accept' || action === 'rework'
    ? window.electronAPI.verifyAssistantTask(workspaceId, {
      requestId: crypto.randomUUID(), taskId: task.task.id, expectedDefinitionVersion: task.definitionVersion,
      expectedResult: attempt && candidate ? { assignmentId: attempt.id, manifestRevision: candidate.manifestRevision } : undefined,
      verdict: action === 'accept' ? 'accepted' : 'rework',
      results: task.task.acceptance.map(criterion => ({ criterionId: criterion.id, outcome: action === 'accept' ? 'met' as const : 'undecided' as const })),
    })
    : window.electronAPI.controlAssistantTasks(workspaceId, { requestId: crypto.randomUUID(), taskIds: [task.task.id], action }))
  const outputRow = (output: TaskOutputReference) =>
    <OutputRow key={output.id} output={output} onPreview={onPreview} disabled={!connected} />
  return <>
    <div className="focus-scroll focus-detail" data-testid="focus-record">
      <div className="focus-lead-meta"><TaskState stage={task.stage} /><TaskUpdate task={task} /></div>
      <h3 className="focus-title">{task.task.title}</h3>
      {reason && <p className="focus-description" data-testid="focus-asked">{reason}</p>}
      {task.stage === 'failed' && attempt?.error && <p className="focus-error" role="alert">{attempt.error}</p>}
      {task.definitionAheadOfExecution && task.executedVersion !== undefined &&
        <p className="focus-context" data-testid="focus-executed">{t('residentAssistant.tasks.pendingVersion', {
          version: task.definitionVersion, executed: task.executedVersion,
        })}</p>}
      {waiting && <section className="focus-context" data-testid="focus-dispatch-wait">
        <h4>{t(WAIT_REASON[waiting.reason])}</h4>
        {waiting.detail && <p>{waiting.detail}</p>}
        {waiting.reason === 'capacity' && scheduling && <p className="focus-meta">{t('residentAssistant.board.capacity', scheduling)}</p>}
        {(waiting.taskId || waiting.sessionId || waiting.sourceSlug) &&
          <p className="focus-meta">{[waiting.taskId ?? waiting.sessionId, waiting.sourceSlug].filter(Boolean).join(' · ')}</p>}
        {waiting.nextCheckAt && <p className="focus-meta">{t('residentAssistant.tasks.waitingNextCheck', {
          time: new Date(waiting.nextCheckAt).toLocaleTimeString(i18n.resolvedLanguage, { hour: '2-digit', minute: '2-digit' }),
        })}</p>}
      </section>}
      {notificationFailed && <section className="focus-context" data-testid="focus-notification-exhausted">
        <p>{t('residentAssistant.tasks.notificationFailed', { count: notification.attempts })}</p>
        <Button size="sm" variant="ghost" disabled={disabled} data-testid="focus-retry-notification"
          onClick={() => run(() => window.electronAPI.retryAssistantTaskDelivery(workspaceId, {
            taskId: task.task.id, eventId: notification.eventId, requestId: crypto.randomUUID(),
          }))}>{t('residentAssistant.tasks.retryNotification')}</Button>
      </section>}
      {!!finalOutputs.length && <section className="focus-detail-section">
        <h4>{t(task.stage === 'candidate_result' || task.stage === 'rework'
          ? 'residentAssistant.board.submittedFiles' : 'residentAssistant.board.resultFiles')}</h4>
        {finalOutputs.map(outputRow)}
      </section>}
      {!!task.task.acceptance.length && <section className="focus-detail-section" data-testid="focus-criteria">
        <h4>{t('residentAssistant.tasks.acceptance')}</h4>
        <ul className="focus-criteria">
          {task.task.acceptance.map(criterion => {
            const outcome = task.verification?.results.find(item => item.criterionId === criterion.id)
            return <li key={criterion.id}>
              <div>{criterion.statement}{outcome?.evidence && <small>{outcome.evidence}</small>}</div>
              {outcome && <span className="focus-meta">{t(`residentAssistant.board.outcome.${outcome.outcome}`)}</span>}
            </li>
          })}
        </ul>
      </section>}
      <details className="focus-disclosure">
        <summary className="craft-control">{t('residentAssistant.board.requirementsAndScope')}
          <span className="focus-meta" data-testid="focus-version">{t('residentAssistant.tasks.version', { version: task.definitionVersion })}</span><ChevronRight size={14} aria-hidden="true" /></summary>
        <dl className="focus-facts">
          <dt>{t('residentAssistant.tasks.goal')}</dt><dd>{task.goal.title}</dd>
          {!!(task.task.scopeIn.length || task.task.scopeOut.length) && <>
            <dt>{t('residentAssistant.tasks.scope')}</dt><dd>{[...task.task.scopeIn, ...task.task.scopeOut.map(item => `−${item}`)].join(' · ')}</dd>
          </>}
          {task.task.deliverable && <><dt>{t('residentAssistant.board.deliverable')}</dt><dd>{task.task.deliverable}</dd></>}
        </dl>
        {!!task.requirements.length && <ul className="focus-history">
          {task.requirements.map(requirement => <li key={requirement.id} data-state={requirement.state}>
            <span>{requirement.statement}</span>
            <small>{t('residentAssistant.tasks.version', { version: requirement.version })} · {t(`residentAssistant.board.requirement.${requirement.state}`)}</small>
          </li>)}
        </ul>}
      </details>
      {!!(task.assignments.length || supporting.length) && <details className="focus-disclosure">
        <summary className="craft-control">{t('residentAssistant.board.executionHistory')}<ChevronRight size={14} aria-hidden="true" /></summary>
        <ul className="focus-history">
          {task.assignments.map(assignment => <li key={assignment.id}>
            <span>{t(`residentAssistant.board.assignment.${assignment.state}`)} · {t('residentAssistant.tasks.version', { version: assignment.definitionVersion })}</span>
            {assignment.sessionId && <small>{assignment.sessionId}</small>}
          </li>)}
        </ul>
        {supporting.map(outputRow)}
      </details>}
    </div>
    {error && <p className="focus-error focus-action-error" role="alert">{error}</p>}
    {!!actions.length && <footer className="focus-actions" data-testid="focus-actions">
      {actions.includes('terminate') && <DropdownMenu>
        <DropdownMenuTrigger asChild><PreviewHeaderIconButton tooltip={t('common.moreActions')} aria-label={t('common.moreActions')} disabled={disabled}>
          <MoreHorizontal className="size-4" />
        </PreviewHeaderIconButton></DropdownMenuTrigger>
        <DropdownMenuContent align="start"><DropdownMenuItem variant="destructive" data-testid="focus-terminate"
          onSelect={() => control('terminate')}>{t('residentAssistant.tasks.terminate')}</DropdownMenuItem></DropdownMenuContent>
      </DropdownMenu>}
      {actions.includes('rework') && <Button size="sm" variant="ghost" disabled={disabled} data-testid="focus-rework"
        onClick={() => control('rework')}>{t('residentAssistant.board.rework')}</Button>}
      {actions.includes('accept') && <Button size="sm" className="focus-primary" data-testid="focus-accept"
        disabled={disabled || !!attempt?.dispatchRequestId && !candidate} onClick={() => control('accept')}>{t('residentAssistant.board.accept')}</Button>}
      {actions.includes('pause') && <Button size="sm" className="focus-primary" variant="ghost" disabled={disabled} data-testid="focus-pause"
        onClick={() => control('pause')}>{t('residentAssistant.tasks.pause')}</Button>}
      {actions.includes('resume') && <Button size="sm" className="focus-primary" disabled={disabled} data-testid="focus-resume"
        onClick={() => control('resume')}>{t('residentAssistant.tasks.resume')}</Button>}
    </footer>}
  </>
}
