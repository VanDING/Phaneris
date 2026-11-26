import * as React from 'react'
import { useAtomValue } from 'jotai'
import { useTranslation } from 'react-i18next'
import type { AssistantWork } from '@phaneris/session-tools-core/delegation-contracts'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { Button } from '@/components/ui/button'
import { navigate, routes } from '@/lib/navigate'

export function AssistantAssignmentStatus({ workspaceId, sessionId, delegationId }: { workspaceId: string; sessionId: string; delegationId: string }) {
  const { t } = useTranslation()
  const metadata = useAtomValue(sessionMetaMapAtom)
  const [work, setWork] = React.useState<AssistantWork>()

  React.useEffect(() => {
    let cancelled = false
    let inFlight = false
    let settled = false
    const load = async () => {
      if (inFlight) return
      inFlight = true
      try {
        const page = await window.electronAPI.getAssistantWork(workspaceId, { id: delegationId, attemptLimit: 1 })
        const assignment = page.items.find(item => item.sessionId === sessionId)
        settled = !!assignment && ['result_ready', 'failed', 'cancelled'].includes(assignment.state)
        if (!cancelled) setWork(assignment)
      } catch { /* Keep the last confirmed receipt while the connection recovers. */ }
      finally { inFlight = false }
    }
    void load()
    const timer = window.setInterval(() => { if (!settled && !document.hidden) void load() }, 5000)
    const unsubscribe = window.electronAPI.onAssistantTasksChanged(id => { if (id === workspaceId) void load() })
    return () => { cancelled = true; clearInterval(timer); unsubscribe() }
  }, [delegationId, sessionId, workspaceId])

  if (!work || work.id !== delegationId) return null
  const waiting = work.state === 'accepted' || work.state === 'submitting'
  if (!waiting && !work.requiredResources?.length) return null
  const blockerId = work.waitingFor?.sessionId
  const blocker = blockerId ? metadata.get(blockerId)?.name ?? blockerId : undefined
  const waitingForFiles = work.waitingFor?.reason === 'file_scope'
  return <div role="status" className="px-3 py-2 text-body text-text-secondary" data-testid="assistant-assignment-status">
    {waiting && <p>{work.state === 'submitting' ? t('residentAssistant.summary.starting')
      : waitingForFiles && blocker ? t('residentAssistant.summary.waitForWorker', { name: blocker })
        : work.waitingFor ? t(`residentAssistant.panel.blocker.${work.waitingFor.reason}`)
          : t('residentAssistant.summary.queued')}</p>}
    {blockerId && <Button size="sm" variant="ghost" onClick={() => navigate(routes.view.allSessions(blockerId))}>{blocker}</Button>}
    {!!work.requiredResources?.length && <ul className="space-y-1">
      {work.requiredResources.map(resource => <li key={JSON.stringify([resource.sourceSlug, resource.uri])}
        className="flex flex-wrap items-baseline justify-between gap-x-3" title={`${resource.sourceSlug} · ${resource.uri}`}>
        <span className="min-w-0 truncate">{resource.sourceSlug} · {resource.uri}</span>
        <span>{t(resource.status === 'read' ? 'residentAssistant.assignment.resourceRead' : 'residentAssistant.assignment.resourceUnverified')}</span>
      </li>)}
    </ul>}
  </div>
}
