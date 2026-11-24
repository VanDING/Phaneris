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
    const load = async () => {
      if (inFlight) return
      inFlight = true
      try {
        const page = await window.electronAPI.getAssistantWork(workspaceId, { id: delegationId, attemptLimit: 1 })
        if (!cancelled) setWork(page.items.find(item => item.sessionId === sessionId))
      } catch { /* Keep the last confirmed receipt while the connection recovers. */ }
      finally { inFlight = false }
    }
    void load()
    const timer = window.setInterval(() => { if (!document.hidden) void load() }, 5000)
    const unsubscribe = window.electronAPI.onAssistantTasksChanged(id => { if (id === workspaceId) void load() })
    return () => { cancelled = true; clearInterval(timer); unsubscribe() }
  }, [delegationId, sessionId, workspaceId])

  if (!work || work.id !== delegationId || work.state !== 'accepted' && work.state !== 'submitting') return null
  const blockerId = work.waitingFor?.sessionId
  const blocker = blockerId ? metadata.get(blockerId)?.name ?? blockerId : undefined
  const waitingForFiles = work.waitingFor?.reason === 'file_scope'
  return <div role="status" className="px-3 py-2 text-body text-text-secondary" data-testid="assistant-assignment-status">
    <p>{work.state === 'submitting' ? t('residentAssistant.summary.starting')
      : waitingForFiles && blocker ? t('residentAssistant.summary.waitForWorker', { name: blocker })
        : work.waitingFor ? t(`residentAssistant.panel.blocker.${work.waitingFor.reason}`)
          : t('residentAssistant.summary.queued')}</p>
    {blockerId && <Button size="sm" variant="ghost" onClick={() => navigate(routes.view.allSessions(blockerId))}>{blocker}</Button>}
  </div>
}
