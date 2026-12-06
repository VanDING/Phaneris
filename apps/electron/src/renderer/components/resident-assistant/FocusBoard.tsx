import * as React from 'react'
import { useAtomValue } from 'jotai'
import { useTranslation } from 'react-i18next'
import { Tabs } from '@base-ui/react/tabs'
import { Archive, ArrowRight, ChevronDown, ChevronRight, ListTodo, MessageSquare, X } from '@phaneris/ui/icons'
import { toast } from '@phaneris/ui/ui/toast'
import type { TaskProjectionView } from '@phaneris/session-tools-core/task-delegation-contracts'
import type { DelegationWaitBlocker } from '@phaneris/session-tools-core/delegation-contracts'
import { SessionHeaderIconButton } from '@/components/app-shell/SessionHeaderIconButton'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { useArtifacts } from '@/hooks/useArtifacts'
import { useAssistantTasks } from './useAssistantTasks'
import { askedReasonOf } from './focus-board'
import { TaskCard } from './TaskCardDetails'
import { boardGroup, OutputRow, PanelTime, TaskRowState, taskTime, WatchState } from './TaskPanelRows'
import { TaskPanelChannels } from './TaskPanelChannels'
import { outputKey, panelOutputs, sourceKey, type OutputSource, type PanelOutput, type PanelPreview } from './task-panel-outputs'
import './focus-board.css'

type Tab = 'tasks' | 'files'
type Selection = { taskId?: string; tab?: Tab; onChange(taskId?: string, tab?: Tab): void }
type Props = { workspaceId: string; sessionId?: string; onPreview?(preview: PanelPreview): void } & (
  | { surface: 'peek'; onOpenTask(taskId?: string): void; activity?: { title: string; status: string; open(): void } }
  | { surface: 'dock'; selection?: Selection; onClose?(): void; onOpenSession?(source: Exclude<OutputSource, { kind: 'task' }>): void }
)
const WAIT_REASON = {
  session: 'residentAssistant.board.wait.session', source: 'residentAssistant.board.wait.source',
  directory: 'residentAssistant.board.wait.directory', configuration: 'residentAssistant.board.wait.configuration',
  capacity: 'residentAssistant.board.wait.capacity', file_scope: 'residentAssistant.board.wait.fileScope',
  dependency: 'residentAssistant.board.wait.dependency',
} satisfies Record<DelegationWaitBlocker['reason'], string>

export function FocusBoard(props: Props) {
  const { t } = useTranslation()
  const dock = props.surface === 'dock'
  const [local, setLocal] = React.useState<{ taskId?: string; tab?: Tab }>({})
  const selection = dock && props.selection || local
  const tab = selection.tab ?? 'tasks'
  const selected = selection.taskId
  const [archiveOpen, setArchiveOpen] = React.useState(false)
  const [previewError, setPreviewError] = React.useState<string>()
  const generation = React.useRef(0)
  const root = React.useRef<HTMLDivElement>(null)
  const archiveButton = React.useRef<HTMLButtonElement>(null)
  const returnToHistory = React.useRef<string | undefined>(undefined)
  const archiveId = React.useId()
  const metadata = useAtomValue(sessionMetaMapAtom)
  const assistantId = props.sessionId ?? [...metadata.values()].find(s => s.workspaceId === props.workspaceId && s.sessionKind === 'resident_assistant')?.id
  const { page, deliverables, error, loading, connected, refresh } = useAssistantTasks(props.workspaceId)
  const artifacts = useArtifacts(assistantId && connected ? props.workspaceId : null, assistantId)
  const outputs = React.useMemo(() => panelOutputs(page.items, deliverables, artifacts.artifacts), [page.items, deliverables, artifacts.artifacts])
  const groups = React.useMemo(() => {
    const map = new Map<string, PanelOutput[]>()
    for (const entry of outputs) {
      const key = sourceKey(entry.source)
      const list = map.get(key)
      if (list) list.push(entry)
      else map.set(key, [entry])
    }
    return map
  }, [outputs])
  const select = (taskId: string | undefined, nextTab: Tab = 'tasks') => {
    if (props.surface === 'dock' && props.selection) props.selection.onChange(taskId, nextTab)
    else setLocal({ taskId, tab: nextTab })
  }
  const openSource = (source: OutputSource) => {
    if (source.kind === 'task') {
      if (props.surface === 'peek') props.onOpenTask(source.taskId)
      else select(source.taskId)
    } else if (props.surface === 'dock') props.onOpenSession?.(source)
  }
  React.useEffect(() => () => { generation.current++ }, [props.workspaceId])
  const preview = async (entry: PanelOutput) => {
    const request = ++generation.current
    setPreviewError(undefined)
    try {
      const { output } = entry
      const artifact = await window.electronAPI.getArtifact(props.workspaceId, output.artifactId, output.revision)
      if (artifact.viewedRevision !== output.revision || !artifact.activePath) throw new Error(t('residentAssistant.summary.updateFailed'))
      if (request === generation.current) props.onPreview?.({ artifact, entry })
    } catch (cause) { if (request === generation.current) setPreviewError(String(cause)) }
  }
  const notice = (!connected || error || artifacts.error || previewError) && <div className="focus-notice">
    <p role={connected ? 'alert' : 'status'}>{!connected ? t('residentAssistant.status.offline') : previewError ?? t('residentAssistant.summary.updateFailed')}</p>
    {connected && (error || artifacts.error) && <Button size="sm" variant="ghost" onClick={() => { void refresh(); void artifacts.refresh() }}>{t('common.retry')}</Button>}
  </div>

  const tasks = new Map(page.items.map(task => [task.task.id, task]))
  const needs = page.items.filter(task => boardGroup(task) === 'needs')
  const queue = page.items.filter(task => boardGroup(task) === 'active').sort((a, b) =>
    Number(b.stage === 'running' || b.stage === 'stopping') - Number(a.stage === 'running' || a.stage === 'stopping'))
  const past = page.items.filter(task => boardGroup(task) === 'settled').sort((a, b) => taskTime(b) - taskTime(a))
  const goals = page.goals ?? []
  const watches = page.watches ?? []
  const watchKey = (step: { inputId: string; position: number }) => JSON.stringify([step.inputId, step.position])
  const watchIds = new Set(watches.map(watchKey))
  const steps = goals.flatMap(goal => goal.outstanding).filter(step => !watchIds.has(watchKey(step)))
  const loose = steps.filter(step => !step.taskId || !tasks.has(step.taskId))
  const reviewing = goals.filter(goal => goal.ready && !goal.assessment)
  const currentWatches = watches.filter(watch => watch.state === 'active')
  const endedWatches = watches.filter(watch => watch.state !== 'active')
  const assessmentOwners = new Map<string, string>()
  for (const task of past) if (!assessmentOwners.has(task.goal.id)) assessmentOwners.set(task.goal.id, task.task.id)
  for (const watch of endedWatches) if (!assessmentOwners.has(watch.goalId)) assessmentOwners.set(watch.goalId, watchKey(watch))
  const assessments = goals.filter(goal => goal.assessment && !assessmentOwners.has(goal.id))
  const assessmentFor = (goalId: string, owner: string) => assessmentOwners.get(goalId) === owner ? goals.find(goal => goal.id === goalId)?.assessment : undefined
  const activeCount = needs.length + queue.length + loose.length + currentWatches.length + reviewing.length
  const historyCount = past.length + endedWatches.length + assessments.length
  const selectedInHistory = !!selected && past.some(task => task.task.id === selected)
  const selectedKnown = !!selected && tasks.has(selected)
  const located = React.useRef<string | undefined>(undefined)
  React.useEffect(() => {
    const target = selectedKnown && tab === 'tasks' ? selected : undefined
    if (target && selectedInHistory && located.current !== target) setArchiveOpen(true)
    located.current = target
  }, [selectedKnown, selectedInHistory, selected, tab])
  React.useEffect(() => {
    if (returnToHistory.current && page.items.some(item => item.task.id === returnToHistory.current && boardGroup(item) === 'settled')) {
      returnToHistory.current = undefined
      archiveButton.current?.focus({ preventScroll: true })
    }
  }, [page.items])
  React.useEffect(() => {
    if (!selected || tab !== 'tasks') return
    const row = root.current?.querySelector<HTMLElement>(`[data-testid="focus-task-row"][data-task="${CSS.escape(selected)}"]`)
    row?.scrollIntoView({ block: 'nearest' })
    if (document.activeElement === document.body) row?.focus({ preventScroll: true })
  }, [selected, tab, archiveOpen, loading])

  const reason = (task: TaskProjectionView) => {
    const attempt = task.assignments.at(-1)
    const wait = attempt?.waitingFor
    if (task.stage === 'queued' && wait) {
      const blocker = wait.sessionId && metadata.get(wait.sessionId)?.name
      if (wait.reason === 'file_scope' && blocker) return t('residentAssistant.summary.waitForWorker', { name: blocker })
      return [t(WAIT_REASON[wait.reason]), wait.taskId && tasks.get(wait.taskId)?.task.title, wait.sourceSlug].filter(Boolean).join(' · ')
    }
    const clause = steps.find(step => step.taskId === task.task.id && ['blocked', 'unknown', 'awaiting_answer'].includes(step.state))
    return clause?.evidence ?? (clause && clause.purpose) ?? askedReasonOf(task) ?? (task.stage === 'failed' ? attempt?.error : undefined)
      ?? task.currentProgress
  }
  const sourceTitle = (source: OutputSource) => source.kind === 'assistant' ? t('residentAssistant.board.direct') : source.title
  const filesFor = (entries?: PanelOutput[]) => entries?.length ? <ul className="focus-files">{entries.map(entry =>
    <li key={outputKey(entry)}><OutputRow entry={entry} onPreview={preview} disabled={!connected} /></li>)}</ul> : null
  const accepted = (taskId: string) => {
    returnToHistory.current = taskId
    select(undefined)
    toast.success(t('residentAssistant.board.archived', { title: tasks.get(taskId)?.task.title }), {
      action: { label: t('residentAssistant.board.history'), onClick: () => { select(taskId); setArchiveOpen(true) } },
    })
  }
  const card = (task: TaskProjectionView) => {
    const waiting = task.assignments.at(-1)?.waitingFor
    const id = task.task.id
    return <TaskCard key={id} task={task} workspaceId={props.workspaceId} connected={connected} expanded={selected === id}
      onToggle={() => select(selected === id ? undefined : id)} onAccepted={accepted} onRefresh={refresh}
      summary={reason(task)} assessment={assessmentFor(task.goal.id, id)} blockerTitle={waiting?.sessionId && (metadata.get(waiting.sessionId)?.name ?? waiting.sessionId)}
      files={filesFor(groups.get('task:' + id))}
      dependencies={task.task.dependsOn.map(dep => tasks.has(dep) && <button type="button" className="craft-control focus-source-link" key={dep}
        onClick={() => select(dep)}>{t('residentAssistant.board.dependency', { title: tasks.get(dep)!.task.title })}<ArrowRight className="size-3" /></button>)} />
  }
  const stepNodes = loose.map(step => <div key={watchKey(step)} className="focus-obligation"><strong>{step.purpose}</strong>
    <span className="focus-meta">{t(step.state === 'blocked' || step.state === 'unknown' ? 'residentAssistant.summary.blocked' : 'residentAssistant.pending')}</span>
    {step.evidence && <p className="focus-card-reason">{step.evidence}</p>}</div>)
  const watchNode = (watch: typeof watches[number]) => <div className="focus-obligation" key={watchKey(watch)}><strong>{watch.purpose}</strong><WatchState state={watch.state} />
    {watch.expiresAt != null && (watch.state === 'expired' || watch.state === 'active') && <p className="focus-meta">
      {t(watch.state === 'active' && watch.expiresAt < page.observedAt ? 'residentAssistant.board.overdue' : 'residentAssistant.board.deadline')} <PanelTime at={watch.expiresAt} /></p>}
    {assessmentFor(watch.goalId, watchKey(watch)) && <p className="focus-card-reason">{assessmentFor(watch.goalId, watchKey(watch))}</p>}</div>
  const reviewNodes = reviewing.map(goal => <div className="focus-obligation" key={goal.id}><strong>{goal.title}</strong><span className="focus-meta">{t('residentAssistant.pending')}</span></div>)

  if (props.surface === 'peek') {
    const compactTask = (task: TaskProjectionView, showFile: boolean) => {
      const files = groups.get('task:' + task.task.id)
      const why = reason(task) ?? task.task.deliverable ?? task.activeRequirements[0]?.statement
      return <div className="focus-peek-item" key={task.task.id}>
        <button type="button" className="craft-control focus-peek-lead" data-testid="focus-peek-task" data-task={task.task.id} disabled={!connected}
          onClick={() => props.onOpenTask(task.task.id)}>
          <span className="focus-line"><strong className="focus-card-title">{task.task.title}</strong>
            <TaskRowState task={task} /><ChevronRight className="size-3" aria-hidden="true" /></span>
          {why && <span className="focus-card-reason">{why}</span>}
        </button>
        {showFile && props.onPreview && files?.length ? <div className="focus-peek-files"><OutputRow entry={files[0]!} disabled={!connected} compact onPreview={preview} />
          {files.length > 1 && <button className="craft-control focus-meta" disabled={!connected} onClick={() => props.onOpenTask(task.task.id)}>
            {t('residentAssistant.board.moreFiles', { count: files.length - 1 })}</button>}</div> : null}
      </div>
    }
    const recent = outputs[0]
    return <div className="focus-board focus-peek" data-testid="focus-board" data-surface="peek">
      {notice}
      {[...needs.slice(0, 3).map((task, i) => compactTask(task, i === 0)), ...stepNodes, ...reviewNodes,
        ...queue.slice(0, 3).map((task, i) => compactTask(task, !needs.length && i === 0)), ...currentWatches.map(watchNode)].slice(0, 3)}
      {!activeCount && !notice && (props.activity ? <button type="button" className="craft-control focus-peek-lead" onClick={props.activity.open}>
        <span className="focus-line"><strong className="focus-card-title" data-testid="resident-current-work">{props.activity.title}</strong>
          <span className="focus-state">{props.activity.status}</span><ChevronRight className="size-3" aria-hidden="true" /></span>
      </button> : <p className="focus-empty">{t(loading ? 'residentAssistant.loading' : 'residentAssistant.noCurrentWork')}</p>)}
      {!activeCount && !props.activity && recent && props.onPreview && <div className="focus-peek-recent"><p className="focus-meta">{t('residentAssistant.recentDelivery')} · {sourceTitle(recent.source)}</p>
        <OutputRow entry={recent} onPreview={preview} disabled={!connected} /></div>}
      <button type="button" className="craft-control focus-peek-footer" disabled={!connected} onClick={() => props.onOpenTask()}>
        {activeCount ? t('residentAssistant.board.allTasks', { count: activeCount }) : t('residentAssistant.summary.title')}<ArrowRight className="size-3.5" /></button>
    </div>
  }

  return <div ref={root} className="focus-board" data-testid="focus-board" data-surface="dock">
    <Tabs.Root className="focus-tabs" value={tab} onValueChange={value => select(selected, value === 'files' ? 'files' : 'tasks')}>
      <header className="focus-header"><Tabs.List className="focus-tablist" activateOnFocus aria-label={t('residentAssistant.summary.title')}>
        <Tabs.Tab value="tasks" className="craft-control focus-tab">{t('residentAssistant.board.currentTasks')}<span>{activeCount}</span></Tabs.Tab>
        <Tabs.Tab value="files" className="craft-control focus-tab">{t('residentAssistant.board.files')}<span>{outputs.length}</span></Tabs.Tab>
      </Tabs.List>{props.onClose && <SessionHeaderIconButton tooltip={t('common.close')} onClick={props.onClose}><X /></SessionHeaderIconButton>}</header>
      <ScrollArea className="focus-scroll" viewportClassName="focus-viewport" data-testid="focus-record">
        {notice}
        <Tabs.Panel value="tasks" className="focus-section">
          {needs.map(card)}{stepNodes}{reviewNodes}
          {(queue.length > 0 || currentWatches.length > 0) && <section className="focus-queue">
            <h3 className="focus-subhead">{t('residentAssistant.board.queue')} <span>{queue.length + currentWatches.length}</span></h3>
            {queue.map(card)}{currentWatches.map(watchNode)}</section>}
          {!activeCount && !notice && <p className="focus-empty">{t(loading ? 'residentAssistant.loading' : historyCount ? 'residentAssistant.board.settled' : 'residentAssistant.tasks.empty')}</p>}
          {historyCount > 0 && <section className="focus-archive"><button ref={archiveButton} type="button" className="craft-control focus-archive-trigger" data-testid="focus-history"
            aria-expanded={archiveOpen} aria-controls={archiveId} onClick={() => { if (archiveOpen && selectedInHistory) select(undefined); setArchiveOpen(!archiveOpen) }}>
            <Archive className="size-4" />{t('residentAssistant.board.history')}<span className="focus-meta">{historyCount}</span><ChevronDown className="size-3 focus-chevron" /></button>
            {archiveOpen && <div id={archiveId}>{past.map(card)}{endedWatches.map(watchNode)}
              {assessments.map(goal => <div className="focus-obligation" key={goal.id}><strong>{goal.title}</strong><p className="focus-card-reason">{goal.assessment}</p></div>)}</div>}
          </section>}
        </Tabs.Panel>
        <Tabs.Panel value="files" className="focus-section">
          {[...groups].map(([key, entries]) => {
            const source = entries[0]!.source
            const Icon = source.kind === 'task' ? ListTodo : MessageSquare
            return <section className="focus-file-group" key={key}>
              <button className="craft-control focus-source" type="button" onClick={() => openSource(source)}><Icon className="size-3.5" />
                <strong>{sourceTitle(source)}</strong>{source.kind === 'task' && tasks.has(source.taskId) && <TaskRowState task={tasks.get(source.taskId)!} />}
                <ChevronRight className="size-3" /></button>{filesFor(entries)}</section>
          })}
          {!outputs.length && !notice && <p className="focus-empty">{t(loading || artifacts.isLoading ? 'residentAssistant.loading' : 'residentAssistant.summary.noOutputs')}</p>}
        </Tabs.Panel>
      </ScrollArea>
    </Tabs.Root>
    {assistantId && <TaskPanelChannels key={assistantId} workspaceId={props.workspaceId} sessionId={assistantId} connected={connected} />}
  </div>
}
