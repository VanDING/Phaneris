import * as React from 'react'
import { useStore } from 'jotai'
import { upsertSessionMetadataAtom } from '@/atoms/sessions'

/** The same Host singleton is registered in the normal Session view model. */
export function useResidentAssistantSession(workspaceId: string | null, enabled: boolean): { ready: boolean; sessionId?: string; error?: string } {
  const store = useStore()
  const [state, setState] = React.useState<{ workspaceId: string; sessionId?: string; error?: string }>()
  React.useEffect(() => {
    if (!workspaceId || !enabled) return
    let cancelled = false
    let request = 0
    let retry: number | undefined
    const refresh = async () => {
      window.clearTimeout(retry)
      const revision = ++request
      try {
        const session = await window.electronAPI.getResidentAssistantMetadata(workspaceId)
        if (cancelled || revision !== request) return
        store.set(upsertSessionMetadataAtom, session)
        setState({ workspaceId, sessionId: session.id })
      } catch (error) {
        if (cancelled || revision !== request) return
        setState(previous => ({ workspaceId, sessionId: previous?.workspaceId === workspaceId ? previous.sessionId : undefined, error: String(error) }))
        retry = window.setTimeout(() => { void refresh() }, 5000)
      }
    }
    void refresh()
    const unsubscribe = window.electronAPI.onReconnected(() => { void refresh() })
    return () => { cancelled = true; window.clearTimeout(retry); unsubscribe() }
  }, [workspaceId, enabled, store])
  return state?.workspaceId === workspaceId ? { ...state, ready: true } : { ready: false }
}
