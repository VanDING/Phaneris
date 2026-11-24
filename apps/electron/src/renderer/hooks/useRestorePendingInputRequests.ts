import { useEffect, type Dispatch, type SetStateAction } from 'react'
import { useStore } from 'jotai'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import type { AskUserRequest, CredentialRequest, PermissionRequest } from '../../shared/types'

interface RequestSnapshotOptions {
  ready: boolean
  workspaceId: string | null
  selectedSessionId?: string | null
  revisions: { readonly current: Map<string, number> }
  setPendingPermissions: Dispatch<SetStateAction<Map<string, PermissionRequest[]>>>
  setPendingCredentials: Dispatch<SetStateAction<Map<string, CredentialRequest[]>>>
  setPendingQuestions: Dispatch<SetStateAction<Map<string, AskUserRequest[]>>>
}

/** Reconcile a live Host snapshot with push events that arrived while reading it. */
export function useRestorePendingInputRequests({
  ready, workspaceId, selectedSessionId, revisions,
  setPendingPermissions, setPendingCredentials, setPendingQuestions,
}: RequestSnapshotOptions): void {
  const store = useStore()
  useEffect(() => {
    if (!ready || !workspaceId) return
    let disposed = false
    const refresh = async (sessionId: string): Promise<void> => {
      const revision = revisions.current.get(sessionId)
      const requests = await window.electronAPI.sessionCommand(sessionId, { type: 'getPendingInputRequests' })
      if (disposed || !Array.isArray(requests)) return
      if (revision !== revisions.current.get(sessionId)) return refresh(sessionId)
      const replace = <T,>(items: T[]) => (current: Map<string, T[]>) => {
        const next = new Map(current)
        if (items.length) next.set(sessionId, items)
        else next.delete(sessionId)
        return next
      }
      setPendingPermissions(replace(requests.flatMap(event => event.type === 'permission_request' ? [event.request] : [])))
      setPendingCredentials(replace(requests.flatMap(event => event.type === 'credential_request' ? [event.request] : [])))
      setPendingQuestions(replace(requests.flatMap(event => event.type === 'ask_user_request' ? [event.request] : [])))
    }
    const refreshVisible = () => {
      const sessions = [...store.get(sessionMetaMapAtom).values()].filter(session => session.workspaceId === workspaceId && session.isProcessing).map(session => session.id)
      if (selectedSessionId) sessions.push(selectedSessionId)
      for (const id of new Set(sessions)) void refresh(id).catch(error => console.warn('Could not recover input requests:', error))
    }
    refreshVisible()
    const unsubscribe = window.electronAPI.onReconnected(refreshVisible)
    return () => { disposed = true; unsubscribe() }
  }, [ready, store, workspaceId, selectedSessionId, revisions, setPendingPermissions, setPendingCredentials, setPendingQuestions])
}
