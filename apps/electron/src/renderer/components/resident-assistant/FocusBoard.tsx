import * as React from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { ArrowRight, BookOpen, ChevronRight, Circle, CircleCheck, CircleDot, MoreHorizontal, X } from 'lucide-react'
import { PreviewHeaderIconButton } from '@phaneris/ui'
import type { Message } from '@phaneris/core/types'
import type { TaskProjectionView, TaskStage } from '@phaneris/session-tools-core/task-delegation-contracts'
import type { DelegationWaitBlocker } from '@phaneris/session-tools-core/delegation-contracts'
import type { TaskOutputReference } from '@phaneris/session-tools-core/task-result-contracts'
import type { ResolvedArtifact } from '@phaneris/shared/artifacts'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { ensureSessionMessagesLoadedAtom, sessionAtomFamily, sessionMetaMapAtom } from '@/atoms/sessions'
import { useAppShellContext } from '@/context/AppShellContext'
import { navigate, routes } from '@/lib/navigate'
import { residentNavigationAtom } from './resident-navigation'
import { useAssistantTasks } from './useAssistantTasks'
import { actionsFor, askedReasonOf, focusGroupOf, focusToneOf, type FocusAction } from './focus-board'
import { summarizeActivities } from './task-summary-activities'
import './focus-board.css'

type Selection = { taskId?: string; onChange(taskId?: string): void }
type BoardProps = { workspaceId: string } & (
  | { surface: 'peek'; onOpenTask(taskId?: string): void; onOpenOutput?(output: TaskOutputReference): void }
  | { surface: 'dock'; selection?: Selection; onClose?(): void; onPreview(artifact: ResolvedArtifact): void }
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
  const [previewError, setPreviewError] = React.useState<string>()
  const previewGeneration = React.useRef(0)
  const metadata = useAtomValue(sessionMetaMapAtom)
  const assistantId = [...metadata.values()].find(session => session.workspaceId === props.workspaceId && session.sessionKind === 'resident_assistant')?.id
  const assistant = useAtomValue(sessionAtomFamily(assistantId ?? ''))
  const latestMessage = assistant?.messages.findLast(message => message.role === 'user' && !message.hidden && !message.isQueued)
  const latestInput = assistant?.assistantTurn?.inputId ?? latestMessage?.backendMessageId ?? latestMessage?.id
  const dock = props.surface === 'dock'
  const taskId = dock ? props.selection?.taskId ?? localTaskId : undefined
  const { page, deliverables, loading, error, connected, refresh, detail } =
    useAssistantTasks(props.workspaceId, { taskId, includeDeliverables: true })
  const active = page.items.filter(item => taskGroup(item) !== 'settled')
  const ordered = [...new Set([
    ...active.filter(item => taskGroup(item) === 'needs'),
    ...active.filter(item => item.assignments.at(-1)?.waitingFor),
    ...active.filter(item => item.stage === 'running' || item.stage === 'stopping'),
    ...active,
  ])]
  const matched = latestInput ? page.items.find(item => item.requirements.some(requirement => requirement.inputMessageId === latestInput)) : undefined
  const standalone = !!latestInput && !matched
  const task = taskId === '' ? undefined
    : (taskId ? page.items.find(item => item.task.id === taskId) ?? detail : matched ?? (standalone ? undefined : ordered[0] ?? page.items[0]))
  React.useLayoutEffect(() => () => { previewGeneration.current++ }, [task?.task.id, latestInput])
  const tasks = detail && !page.items.some(item => item.task.id === detail.task.id) ? [...page.items, detail] : page.items
  const currentInput = assistant?.messages.find(message => message.id === latestInput || !!latestInput && message.backendMessageId === latestInput)
  const nextSelection = dock ? props.selection?.onChange ?? setLocalTaskId : setLocalTaskId
  const submitted = tasks.flatMap(item => {
    const attempt = item.assignments.at(-1)
    const outcome = item.stage === 'candidate_result' && attempt?.result?.definitionVersion === item.definitionVersion
      ? attempt.result.outputs.find(output => output.role === 'final' && !output.hidden) : undefined
    return outcome && attempt ? [{ output: outcome, title: item.task.title, at: attempt.updatedAt }] : []
  }).sort((a, b) => b.at - a.at)[0]
  const delivered = deliverables[0]
  const visibleOutput = submitted && submitted.at > (delivered?.createdAt ?? 0)
    ? { ...submitted, pending: true } : delivered && { output: delivered, title: delivered.taskTitle, pending: false }
  const waitTitle = (waiting: DelegationWaitBlocker) => waiting.sessionId ? metadata.get(waiting.sessionId)?.name ?? waiting.sessionId : undefined
  const waitText = (waiting: DelegationWaitBlocker) => waiting.reason === 'file_scope' && waitTitle(waiting)
    ? t('residentAssistant.summary.waitForWorker', { name: waitTitle(waiting) })
    : [t(WAIT_REASON[waiting.reason]), waiting.sourceSlug].filter(Boolean).join(' · ')
  const notice = (!connected || error || previewError) && <div className="focus-notice">
    <p role={error || previewError ? 'alert' : 'status'}>{previewError ?? (error ? t('residentAssistant.summary.updateFailed') : t('residentAssistant.status.offline'))}</p>
    {error && connected && <Button size="sm" variant="ghost" onClick={() => void refresh()}>{t('common.retry')}</Button>}
  </div>
  const openOutput = async (output: TaskOutputReference) => {
    if (props.surface !== 'dock') return
    setPreviewError(undefined)
    const generation = ++previewGeneration.current
    try {
      const artifact = await window.electronAPI.getArtifact(props.workspaceId, output.artifactId, output.revision)
      if (generation === previewGeneration.current) props.onPreview(artifact)
    } catch (failure) {
      if (generation === previewGeneration.current) setPreviewError(String(failure))
    }
  }

  if (!dock) return <div className="focus-board focus-peek" data-testid="focus-board" data-surface="peek">
    {notice}
    {ordered.slice(0, 3).map(item => {
      const assignment = item.assignments.at(-1)
      const reason = assignment?.waitingFor ? waitText(assignment.waitingFor)
        : askedReasonOf(item) ?? item.currentProgress ?? (item.stage === 'failed' ? assignment?.error : undefined)
      return <button key={item.task.id} type="button" className="craft-control focus-peek-lead"
        data-testid="focus-peek-task" data-task={item.task.id} disabled={!connected} onClick={() => props.onOpenTask(item.task.id)}>
        <span className="focus-lead-meta"><span className="focus-row-title">{item.task.title}</span><TaskRowState task={item} /></span>
        {reason && <span className="focus-lead-summary">{reason}</span>}
      </button>
    })}
    {!ordered.length && !notice && <p className="focus-empty">{t(loading ? 'residentAssistant.loading' : 'residentAssistant.noCurrentWork')}</p>}
    {visibleOutput && props.onOpenOutput && <div className="focus-disclosure pt-2">
      <p className="focus-meta">{t(visibleOutput.pending ? 'residentAssistant.tasks.stage.candidate_result' : 'residentAssistant.recentDelivery')} · {visibleOutput.title}</p>
      <OutputRow output={visibleOutput.output} onPreview={props.onOpenOutput} disabled={!connected} />
    </div>}
    {(ordered.length > 3 || !ordered.length && tasks.length > 0) && <button type="button" className="craft-control focus-peek-footer"
      disabled={!connected} onClick={() => props.onOpenTask()}>{t('residentAssistant.summary.title')}<ArrowRight className="size-4" aria-hidden="true" /></button>}
  </div>

  return <div className="focus-board" data-testid="focus-board" data-surface="dock">
    <header className="focus-header">
      <h2 id="resident-work-panel-title">{t('residentAssistant.summary.title')}</h2>
      {props.onClose && <PreviewHeaderIconButton tooltip={t('common.close')} aria-label={t('common.close')} onClick={props.onClose}><X className="size-4" /></PreviewHeaderIconButton>}
    </header>
    {notice}
    <div className="focus-scroll focus-detail" data-testid="focus-record">
      {(task || standalone || tasks.length > 0) && <div className="focus-lead-meta">
        {tasks.length + Number(standalone) > 1 ? <DropdownMenu>
          <DropdownMenuTrigger asChild><Button size="sm" variant="ghost" className="min-w-0" data-testid="focus-task-picker">
            <span className="truncate">{task?.task.title ?? t('residentAssistant.summary.currentTurn')}</span><ChevronRight className="size-3 rotate-90" />
          </Button></DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {standalone && <DropdownMenuItem onSelect={() => nextSelection('')}>{t('residentAssistant.summary.currentTurn')}</DropdownMenuItem>}
            {tasks.map(item => <DropdownMenuItem key={item.task.id} data-testid="focus-task-row" data-task={item.task.id}
              onSelect={() => nextSelection(item.task.id)}>{item.task.title}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu> : <h3 className="focus-title">{task?.task.title ?? t('residentAssistant.summary.currentTurn')}</h3>}
        {task && <TaskRowState task={task} />}
      </div>}
      {task || standalone ? <TaskSummary key={task?.task.id ?? latestInput} task={task} workspaceId={props.workspaceId}
        assistantId={assistantId} directInput={currentInput} connected={connected} onRefresh={refresh} onPreview={openOutput} waitText={waitText} waitTitle={waitTitle} />
        : <p className="focus-empty" role="status">{t(loading ? 'residentAssistant.loading' : 'residentAssistant.tasks.empty')}</p>}
    </div>
  </div>
}

function OutputRow({ output, onPreview, disabled }: {
  output: TaskOutputReference; onPreview(output: TaskOutputReference): void; disabled: boolean
}) {
  const name = output.sourcePath.split(/[/\\]/).at(-1)
  return <button type="button" className="craft-control focus-output" data-testid="focus-task-artifact"
    disabled={disabled} onClick={() => onPreview(output)}>
    <FileTypeIcon name={output.sourcePath} />
    <span className="focus-output-name">{output.title}{name !== output.title && <small>{name}</small>}</span>
    <ChevronRight className="size-3" aria-hidden="true" />
  </button>
}

function TaskSummary({ task, workspaceId, assistantId, directInput, connected, onRefresh, onPreview, waitText, waitTitle }: {
  task?: TaskProjectionView; workspaceId: string; assistantId?: string; directInput?: Message
  connected: boolean; onRefresh(): Promise<void>; onPreview(output: TaskOutputReference): void
  waitText(wait: DelegationWaitBlocker): string; waitTitle(wait: DelegationWaitBlocker): string | undefined
}) {
  const { t } = useTranslation()
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string>()
  const [turnArtifacts, setTurnArtifacts] = React.useState<ResolvedArtifact[]>([])
  const attempt = task?.assignments.at(-1)
  const waiting = attempt?.waitingFor
  const candidate = attempt?.result?.definitionVersion === task?.definitionVersion ? attempt?.result : undefined
  const result = task?.verification?.verdict === 'accepted' ? task.verification.result : candidate
  const finalOutputs = result?.outputs.filter(output => output.role === 'final' && !output.hidden) ?? []
  const workerId = attempt?.sessionId
  const evidenceId = result?.source.sessionId ?? workerId ?? assistantId
  const session = useAtomValue(sessionAtomFamily(evidenceId ?? ''))
  const load = useSetAtom(ensureSessionMessagesLoadedAtom)
  const setPresentation = useSetAtom(residentNavigationAtom)
  const { onOpenFile } = useAppShellContext()
  React.useEffect(() => {
    if (evidenceId && evidenceId !== assistantId && connected) void load(evidenceId).catch(() => {})
  }, [assistantId, connected, evidenceId, load])
  const consumedInput = attempt?.definitionDelivery?.phase === 'consumed' ? attempt.definitionDelivery.input?.messageId : undefined
  const evidenceInput = workerId ? (evidenceId === workerId ? consumedInput ?? attempt?.inputMessageId : undefined)
    : task?.activeRequirements.findLast(requirement => requirement.inputMessageId)?.inputMessageId ?? directInput?.id
  const evidence = React.useMemo(() => summarizeActivities(session?.messages ?? [], evidenceInput,
    !!workerId, result?.source.messageId), [session?.messages, evidenceInput, workerId, result?.source.messageId])
  React.useEffect(() => {
    if (task || !assistantId || !connected) return
    let disposed = false
    const update = () => void window.electronAPI.listArtifacts(workspaceId, { sessionId: assistantId }).then(
      artifacts => { if (!disposed) setTurnArtifacts(artifacts) }, () => {},
    )
    update()
    const off = window.electronAPI.onArtifactsChanged(id => { if (id === workspaceId) update() })
    return () => { disposed = true; off() }
  }, [assistantId, connected, task, workspaceId])
  const directOutputs = task ? [] : turnArtifacts.flatMap(({ artifact }) => {
    if (!artifact.turnId || !evidence.turnIds.has(artifact.turnId)
      || !artifact.currentRevision || !['current', 'accepted'].includes(artifact.status)) return []
    return [{ id: artifact.id, key: artifact.id, artifactId: artifact.id, role: 'final' as const, title: artifact.title,
      revision: artifact.currentRevision, sourcePath: artifact.sourcePath, mimeType: artifact.mimeType,
      size: artifact.revisions.find(revision => revision.id === artifact.currentRevision)?.size ?? 0 }]
  })
  const disabled = busy || !connected
  const actions = task ? actionsFor(task) : []
  const notification = attempt?.resultNotification
  const changedRequirements = task?.definitionAheadOfExecution && task.executedVersion !== undefined
    ? task.activeRequirements.filter(requirement => task.changes.some(change => change.producedVersion > task.executedVersion!
      && change.items.some(item => item.requirementId === requirement.id && item.action !== 'kept'))).map(requirement => requirement.statement) : []
  const openSession = (id: string) => {
    setPresentation(current => current ? { ...current, open: false, closing: true, returnFocus: false } : null)
    navigate(routes.view.allSessions(id))
  }
  const run = (action: () => Promise<unknown>) => {
    if (disabled) return
    setBusy(true)
    setError(undefined)
    void action().then(onRefresh).catch(failure => setError(String(failure))).finally(() => setBusy(false))
  }
  const control = (action: FocusAction) => task && run(() => action === 'accept' || action === 'rework'
    ? window.electronAPI.verifyAssistantTask(workspaceId, {
      requestId: crypto.randomUUID(), taskId: task.task.id, expectedDefinitionVersion: task.definitionVersion,
      expectedResult: attempt && candidate ? { assignmentId: attempt.id, manifestRevision: candidate.manifestRevision } : undefined,
      verdict: action === 'accept' ? 'accepted' : 'rework',
      results: task.task.acceptance.map(criterion => ({ criterionId: criterion.id, outcome: action === 'accept' ? 'met' as const : 'undecided' as const })),
    })
    : window.electronAPI.controlAssistantTasks(workspaceId, { requestId: crypto.randomUUID(), taskIds: [task.task.id], action }))
  return <>
    <details open className="focus-disclosure">
      <summary className="craft-control">{t('residentAssistant.summary.todo')}<ChevronRight className="size-3" aria-hidden="true" /></summary>
      {waiting && <div className="pb-2" data-testid="focus-dispatch-wait">
        <p className="text-info-text">{waitText(waiting)}</p>
        {waiting.sessionId && <Button size="sm" variant="ghost" onClick={() => openSession(waiting.sessionId!)}>{waitTitle(waiting)}</Button>}
      </div>}
      {task && askedReasonOf(task) && <p className="pb-2 text-text-secondary">{askedReasonOf(task)}</p>}
      {task?.stage === 'failed' && attempt?.error && <p className="focus-error" role="alert">{attempt.error}</p>}
      {task?.definitionAheadOfExecution && task.executedVersion !== undefined &&
        <div className="pb-2 text-info-text">
          <p>{t('residentAssistant.summary.changedRequirements')}</p>
          {changedRequirements.map(statement => <p key={statement}>{statement}</p>)}
        </div>}
      {evidence.todos.length ? <ul className="space-y-1 pb-2">
        {evidence.todos.map((todo, index) => {
          const Icon = todo.status === 'completed' ? CircleCheck : todo.status === 'in_progress' ? CircleDot : Circle
          return <li key={index} className="flex items-start gap-2"><Icon className={todo.status === 'completed' ? 'mt-1 size-3 shrink-0 text-success-text' : 'mt-1 size-3 shrink-0 text-text-secondary'} aria-hidden="true" />
            <span><span className="sr-only">{t(`residentAssistant.summary.todoState.${todo.status}`)} </span>{todo.content}</span></li>
        })}
      </ul> : !waiting && <p className="focus-empty">{task?.currentProgress ?? evidence.progress ?? t('residentAssistant.summary.noTodo')}</p>}
      {workerId && <Button size="sm" variant="ghost" onClick={() => openSession(workerId)}>{t('residentAssistant.summary.openWorker')}</Button>}
    </details>
    <details open className="focus-disclosure">
      <summary className="craft-control">{t('residentAssistant.summary.outputs')}<ChevronRight className="size-3" aria-hidden="true" /></summary>
      {task?.stage === 'candidate_result' && <p className="focus-meta">{t('residentAssistant.tasks.stage.candidate_result')}</p>}
      {task && notification?.phase === 'exhausted' && <div data-testid="focus-notification-exhausted">
        <p className="text-info-text">{t('residentAssistant.tasks.notificationFailed', { count: notification.attempts })}</p>
        <Button size="sm" variant="ghost" data-testid="focus-retry-notification" disabled={disabled}
          onClick={() => run(() => window.electronAPI.retryAssistantTaskDelivery(workspaceId, {
            taskId: task.task.id, eventId: notification.eventId, requestId: crypto.randomUUID(),
          }))}>{t('residentAssistant.tasks.retryNotification')}</Button>
      </div>}
      {[...finalOutputs, ...directOutputs].map(output => <OutputRow key={output.id} output={output} onPreview={onPreview} disabled={!connected} />)}
      {!finalOutputs.length && !directOutputs.length && <p className="focus-empty">{t('residentAssistant.summary.noOutputs')}</p>}
      {error && <p className="focus-error" role="alert">{error}</p>}
    {!!actions.length && <footer className="flex flex-wrap items-center gap-1 pt-2">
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
    </details>
    <details open className="focus-disclosure">
      <summary className="craft-control">{t('residentAssistant.summary.references')}<ChevronRight className="size-3" aria-hidden="true" /></summary>
      {evidence.skills.length > 0 && <div>
        <p className="focus-meta">{t('residentAssistant.summary.skills')}</p>
        {evidence.skills.map(skill => <div key={skill} className="flex items-center gap-2 py-1"><BookOpen className="size-3 text-text-secondary" aria-hidden="true" />{skill}</div>)}
      </div>}
      {evidence.files.length > 0 && <div>
        <p className="focus-meta">{t('residentAssistant.summary.files')}</p>
        {evidence.files.map(path => <button key={path} type="button" className="craft-control focus-output" onClick={() => onOpenFile(path, evidenceId)}>
          <FileTypeIcon name={path} /><span className="focus-output-name">{path.split(/[/\\]/).at(-1)}</span>
        </button>)}
      </div>}
      {evidence.sources.length > 0 && <div>
        <p className="focus-meta">{t('residentAssistant.summary.sources')}</p>
        {evidence.sources.map(source => <div key={source} className="py-1">{source}</div>)}
      </div>}
      {!evidence.files.length && !evidence.skills.length && !evidence.sources.length && <p className="focus-empty">{t('residentAssistant.summary.noReferences')}</p>}
    </details>
  </>
}
