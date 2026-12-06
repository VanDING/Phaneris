import * as React from 'react'
import { useAtomValue } from 'jotai'
import { selectAtom } from 'jotai/utils'
import { useTranslation } from 'react-i18next'
import type { AssistantWork } from '@phaneris/session-tools-core/delegation-contracts'
import { sessionAtomFamily, sessionMetaMapAtom } from '@/atoms/sessions'
import { useAppShellContext } from '@/context/AppShellContext'
import { useTransportConnectionState } from '@/hooks/useTransportConnectionState'

export function useResidentSnapshot(expanded: boolean) {
  const { t } = useTranslation()
  const { activeWorkspaceId, pendingPermissions, pendingCredentials, pendingQuestions } = useAppShellContext()
  const metadata = useAtomValue(sessionMetaMapAtom)
  const resident = [...metadata.values()].find(session => session.workspaceId === activeWorkspaceId && session.sessionKind === 'resident_assistant')
  const residentId = resident?.id
  const connection = useTransportConnectionState()
  const connected = !connection || connection.status === 'connected'
  const [snapshot, setSnapshot] = React.useState<{ workspaceId: string; work: AssistantWork[]; error?: string }>()
  const [revision, refresh] = React.useReducer(value => value + 1, 0)
  const activityAtom = React.useMemo(() => selectAtom(sessionAtomFamily(resident?.id ?? ''), session => {
    if (!session?.assistantTurn) return ''
    const tool = session.messages.findLast(message => message.role === 'tool' && (message.toolStatus === 'executing' || message.toolStatus === 'pending'))
    return tool?.toolDisplayMeta?.displayName ?? session.messages.findLast(message => message.role === 'user')?.content ?? ''
  }), [resident?.id])
  const activity = useAtomValue(activityAtom)

  React.useEffect(() => {
    if (!activeWorkspaceId || !connected || !residentId) return
    let cancelled = false
    const workspaceId = activeWorkspaceId
    const read = async () => {
      const page = await window.electronAPI.getAssistantWork(workspaceId, { view: 'current', limit: 20 })
      if (!cancelled) setSnapshot({ workspaceId, work: page.items })
    }
    void read().catch(error => {
      if (cancelled) return
      setSnapshot(previous => ({ workspaceId, work: previous?.workspaceId === workspaceId ? previous.work : [], error: String(error) }))
    })
    return () => { cancelled = true }
  }, [activeWorkspaceId, residentId, resident?.lastMessageAt, resident?.isProcessing, connected, connection?.attempt, revision])

  React.useEffect(() => {
    const interval = window.setInterval(() => { if (!document.hidden) refresh() }, expanded ? 5000 : 15000)
    const onVisible = () => { if (!document.hidden) refresh() }
    document.addEventListener('visibilitychange', onVisible)
    const off = window.electronAPI.onAssistantTasksChanged(workspaceId => { if (workspaceId === activeWorkspaceId) refresh() })
    return () => { clearInterval(interval); off(); document.removeEventListener('visibilitychange', onVisible) }
  }, [activeWorkspaceId, expanded])
  React.useEffect(() => { if (expanded) refresh() }, [expanded])

  const data = snapshot?.workspaceId === activeWorkspaceId ? snapshot : undefined
  const related = new Set(data?.work.flatMap(work => [work.sessionId, work.execution?.continuationSessionId]).filter((id): id is string => !!id))
  if (resident) related.add(resident.id)
  for (const session of metadata.values()) {
    if (resident && session.workspaceId === activeWorkspaceId && session.parentSessionId === resident.id) related.add(session.id)
  }
  let pendingCount = 0
  let pendingSession: string | undefined
  for (const id of related) {
    const count = (pendingPermissions.get(id)?.length ?? 0) + (pendingCredentials.get(id)?.length ?? 0) + (pendingQuestions.get(id)?.length ?? 0)
    if (count && (!pendingSession || id === residentId)) pendingSession = id
    pendingCount += count
  }
  const currentWork = data?.work.find(work => ['accepted', 'preparing', 'submitting', 'submitted', 'cancel_requested'].includes(work.state))
  const worker = currentWork?.sessionId ? metadata.get(currentWork.sessionId) : undefined
  const processing = !!activity || data?.work.some(work => ['preparing', 'submitting', 'submitted'].includes(work.state))
  const status = !activeWorkspaceId ? 'noWorkspace' : !connected ? 'offline' : data?.error ? 'unavailable' : pendingCount ? 'needsDecision' : processing ? 'working' : 'ready'
  const recentResult = data?.work.filter(work => work.state === 'result_ready').sort((a, b) => b.updatedAt - a.updatedAt)[0]
  const statusLabel = status === 'ready' && (recentResult ? t('residentAssistant.tasks.stage.candidate_result')
    : currentWork?.state === 'accepted' ? t('residentAssistant.panel.activity.queued') : undefined)
  return {
    workspaceId: activeWorkspaceId, resident, connected, pendingCount, status, statusLabel,
    activitySession: pendingSession ?? worker?.id ?? residentId,
    question: pendingSession ? pendingQuestions.get(pendingSession)?.[0]?.questions[0]?.question : undefined,
    loading: !!activeWorkspaceId && !!resident && !data,
    error: data?.error,
    current: processing ? (worker?.name ?? (activity || t('residentAssistant.status.working'))) : undefined,
    recent: recentResult ? metadata.get(recentResult.sessionId ?? '')?.name ?? t('residentAssistant.event.result_ready') : undefined,
  }
}
