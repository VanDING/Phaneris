import * as React from 'react'
import { useAtomValue } from 'jotai'
import { useTranslation } from 'react-i18next'
import { ArrowRight, ChevronDown, ChevronRight, Files, ListTodo, X } from 'lucide-react'
import { PreviewHeaderIconButton } from '@phaneris/ui'
import type { TaskProjectionView } from '@phaneris/session-tools-core/task-delegation-contracts'
import type { DelegationWaitBlocker } from '@phaneris/session-tools-core/delegation-contracts'
import type { TaskOutputReference } from '@phaneris/session-tools-core/task-result-contracts'
import type { ResolvedArtifact } from '@phaneris/shared/artifacts'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { sessionAtomFamily, sessionMetaMapAtom } from '@/atoms/sessions'
import { useAssistantTasks } from './useAssistantTasks'
import { askedReasonOf, focusGroupOf, focusToneOf } from './focus-board'
import { TaskCardDetails } from './TaskCardDetails'
import { summarizeActivities } from './task-summary-activities'
import './focus-board.css'

type Selection = { taskId?: string; onChange(taskId?: string): void }
type BoardProps = { workspaceId: string } & (
  | { surface: 'peek'; onOpenTask(taskId?: string): void; onOpenOutput?(output: TaskOutputReference): void }
  | { surface: 'dock'; selection?: Selection; onClose?(): void; onPreview(artifact: ResolvedArtifact): void }
)

function hasNotificationIssue(task: TaskProjectionView) {
  return task.assignments.at(-1)?.resultNotification?.phase === 'exhausted'
}

function taskGroup(task: TaskProjectionView) {
  return hasNotificationIssue(task) || task.stage === 'failed' ? 'needs' : focusGroupOf(task.stage)
}

const CARD_STATES = {
  blocked: 'residentAssistant.summary.blocked',
  starting: 'residentAssistant.summary.starting',
  pausing: 'residentAssistant.summary.pausing',
  terminating: 'residentAssistant.summary.terminating',
  accepted: 'residentAssistant.summary.completed',
  queued: 'residentAssistant.summary.waiting',
  running: 'residentAssistant.summary.running',
} as const

function TaskRowState({ task }: { task: TaskProjectionView }) {
  const { t } = useTranslation()
  const attempt = task.assignments.at(-1)
  const blocker = attempt?.waitingFor
  const blocked = task.stage === 'queued' && blocker && blocker.reason !== 'capacity'
  let status: keyof typeof CARD_STATES | typeof task.stage = task.stage
  if (blocked) status = 'blocked'
  else if (task.stage === 'running' && attempt?.workerState === 'submitting') status = 'starting'
  else if (task.stage === 'stopping' && task.control?.action === 'pause') status = 'pausing'
  else if (task.stage === 'stopping' && task.control?.action === 'terminate') status = 'terminating'
  const tone = blocked || hasNotificationIssue(task) ? 'needs' : focusToneOf(task.stage)

  return <span className="focus-state" data-state={status} data-tone={tone}>
    {hasNotificationIssue(task) ? t('residentAssistant.board.notificationIssue')
      : t(CARD_STATES[status as keyof typeof CARD_STATES] ?? `residentAssistant.tasks.stage.${task.stage}`)}
  </span>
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
  const taskId = dock ? (props.selection ? props.selection.taskId : localTaskId) : undefined
  const { page, deliverables, loading, error, connected, refresh, detail } =
    useAssistantTasks(props.workspaceId, taskId)
  const tasks = detail && !page.items.some(item => item.task.id === detail.task.id) ? [...page.items, detail] : page.items
  const active = tasks.filter(item => taskGroup(item) !== 'settled')
  const goals = page.goals ?? []
  const openClauses = goals.flatMap(goal => goal.outstanding.filter(step => !step.taskId || step.state === 'blocked' || step.state === 'unknown'))
  const clauses = openClauses.map(step => <p key={step.inputId + '/' + step.position} className="focus-lead-summary">
    {t(step.state === 'blocked' || step.state === 'unknown' ? 'residentAssistant.summary.blocked' : 'residentAssistant.pending')} · {step.purpose}
    {step.evidence && (step.state === 'blocked' || step.state === 'unknown') && <span> · {step.evidence}</span>}
  </p>)
  const ordered = [...new Set([
    ...active.filter(item => taskGroup(item) === 'needs'),
    ...active.filter(item => item.assignments.at(-1)?.waitingFor),
    ...active.filter(item => item.stage === 'running' || item.stage === 'stopping'),
    ...active,
  ])]
  const [turnArtifacts, setTurnArtifacts] = React.useState<ResolvedArtifact[]>([])
  React.useEffect(() => {
    if (!dock || !assistantId || !connected) return
    let disposed = false
    const load = () => void window.electronAPI.listArtifacts(props.workspaceId, { sessionId: assistantId }).then(
      artifacts => { if (!disposed) setTurnArtifacts(artifacts) }, () => {},
    )
    load()
    const off = window.electronAPI.onArtifactsChanged(id => { if (id === props.workspaceId) load() })
    return () => { disposed = true; off() }
  }, [assistantId, connected, dock, props.workspaceId])
  React.useLayoutEffect(() => () => { previewGeneration.current++ }, [props.workspaceId])
  const directEvidence = React.useMemo(() => summarizeActivities(assistant?.messages ?? [], latestInput).turnIds, [assistant?.messages, latestInput])
  const directOutputs = turnArtifacts.flatMap(({ artifact }) => {
    if (!artifact.turnId || !directEvidence.has(artifact.turnId) || !artifact.currentRevision
      || !['current', 'accepted'].includes(artifact.status)) return []
    const output: TaskOutputReference = { id: artifact.id, key: artifact.id, artifactId: artifact.id, role: 'final', title: artifact.title,
      revision: artifact.currentRevision, sourcePath: artifact.sourcePath, mimeType: artifact.mimeType,
      size: artifact.revisions.find(revision => revision.id === artifact.currentRevision)?.size ?? 0 }
    return [{ output, title: artifact.title, at: artifact.updatedAt, pending: false }]
  })
  const taskOutputs = tasks.flatMap(item => {
    const attempt = item.assignments.at(-1)
    const review = item.verification?.verdict === 'accepted' ? item.verification : undefined
    const result = review?.result ?? (attempt?.result?.definitionVersion === item.definitionVersion ? attempt.result : undefined)
    const at = review?.createdAt ?? attempt?.updatedAt ?? item.task.updatedAt
    return result?.outputs.filter(output => output.role === 'final' && !output.hidden)
      .map(output => ({ output, title: item.task.title, at, pending: !review })) ?? []
  })
  const outputs = [...new Map([
    ...taskOutputs, ...directOutputs,
    ...deliverables.map(output => ({ output, title: output.taskTitle, at: output.createdAt, pending: false })),
  ].sort((a, b) => a.at - b.at).map(entry => [entry.output.artifactId, entry])).values()].sort((a, b) => b.at - a.at)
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
    const [result] = await Promise.allSettled([window.electronAPI.getArtifact(props.workspaceId, output.artifactId, output.revision)])
    if (generation !== previewGeneration.current) return
    if (result.status === 'fulfilled') props.onPreview(result.value)
    else setPreviewError(String(result.reason))
  }

  if (props.surface === 'peek') {
    const visibleOutput = outputs[0]
    return <div className="focus-board focus-peek" data-testid="focus-board" data-surface="peek">
      {notice}
      {clauses.slice(0, 3)}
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
      {!ordered.length && !clauses.length && !notice && <p className="focus-empty">{t(loading ? 'residentAssistant.loading' : 'residentAssistant.noCurrentWork')}</p>}
      {visibleOutput && props.onOpenOutput && <div className="focus-disclosure pt-2">
        <p className="focus-meta">{t(visibleOutput.pending ? 'residentAssistant.tasks.stage.candidate_result' : 'residentAssistant.recentDelivery')} · {visibleOutput.title}</p>
        <OutputRow output={visibleOutput.output} onPreview={props.onOpenOutput} disabled={!connected} />
      </div>}
      {(ordered.length > 3 || !ordered.length && tasks.length > 0) && <button type="button" className="craft-control focus-peek-footer"
        disabled={!connected} onClick={() => props.onOpenTask()}>{t('residentAssistant.summary.title')}<ArrowRight className="size-4" aria-hidden="true" /></button>}
    </div>
  }

  const selectTask = props.selection?.onChange ?? setLocalTaskId
  return <div className="focus-board" data-testid="focus-board" data-surface="dock">
    <ScrollArea className="focus-scroll" viewportClassName="focus-viewport" data-testid="focus-record">
      <section className="focus-section">
        <header className="focus-section-heading">
          <ListTodo className="size-4" aria-hidden="true" />
          <h2 id={props.onClose ? 'resident-work-panel-title' : undefined}>{t('residentAssistant.panel.view.tasks')}</h2>
          {props.onClose && <PreviewHeaderIconButton tooltip={t('common.close')} aria-label={t('common.close')} onClick={props.onClose}><X className="size-4" /></PreviewHeaderIconButton>}
        </header>
        {notice}
        {clauses}
        {goals.filter(goal => goal.ready || goal.assessment).map(goal => <div key={goal.id} className="focus-disclosure">
          <p className="focus-meta">{goal.title} · {t(goal.assessment ? 'residentAssistant.summary.completed' : 'residentAssistant.pending')}</p>
          {goal.assessment && <p>{goal.assessment}</p>}
        </div>)}
        {tasks.length > 0 ? <ul className="focus-cards">{tasks.map(task => {
          const expanded = taskId === task.task.id
          const waiting = task.stage === 'queued' ? task.assignments.at(-1)?.waitingFor : undefined
          return <li key={task.task.id}>
            <details className="focus-card" data-testid="focus-task-card" data-task={task.task.id} open={expanded}>
              <summary className="craft-control" data-testid="focus-task-row" data-task={task.task.id}
                onClick={event => { event.preventDefault(); selectTask(expanded ? undefined : task.task.id) }}>
                <span className="focus-card-title" title={task.task.title}>{task.task.title}</span>
                <TaskRowState task={task} />
                <ChevronDown className="size-3.5 focus-card-chevron" aria-hidden="true" />
              </summary>
              {expanded && <TaskCardDetails task={task} workspaceId={props.workspaceId} connected={connected} onRefresh={refresh}
                waitText={waiting && waitText(waiting)} blockerTitle={waiting && waitTitle(waiting)} />}
            </details>
          </li>
        })}</ul> : !notice && !goals.length && <p className="focus-empty" role="status">{t(loading ? 'residentAssistant.loading' : 'residentAssistant.tasks.empty')}</p>}
      </section>
      <section className="focus-section">
        <header className="focus-section-heading"><Files className="size-4" aria-hidden="true" /><h2>{t('residentAssistant.summary.filesHeading')}</h2></header>
        {outputs.length > 0 ? <ul>{outputs.map(({ output, pending }) => <li key={output.artifactId}>
          <OutputRow output={output} onPreview={openOutput} disabled={!connected} pending={pending} />
        </li>)}</ul> : <p className="focus-empty">{t('residentAssistant.summary.noOutputs')}</p>}
      </section>
    </ScrollArea>
  </div>
}

function OutputRow({ output, onPreview, disabled, pending }: {
  output: TaskOutputReference; onPreview(output: TaskOutputReference): void; disabled: boolean; pending?: boolean
}) {
  const { t } = useTranslation()
  const filename = output.sourcePath.split(/[/\\]/).at(-1) || output.title
  return <button type="button" className="craft-control focus-output" data-testid="focus-task-artifact"
    disabled={disabled} onClick={() => onPreview(output)} title={output.title}>
    <FileTypeIcon name={output.sourcePath} className="size-4" />
    <span className="focus-output-name">{filename}
      {pending && <span className="sr-only"> · {t('residentAssistant.tasks.stage.candidate_result')}</span>}</span>
    <ChevronRight className="size-3" aria-hidden="true" />
  </button>
}
