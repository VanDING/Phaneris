import * as React from 'react'
import { useStore } from 'jotai'
import { upsertSessionMetadataAtom } from '@/atoms/sessions'

/** Keep the titlebar assistant's metadata current in the background. */
export function useResidentAssistantSession(workspaceId: string | null, enabled: boolean): void {
  const store = useStore()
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
      } catch {
        if (cancelled || revision !== request) return
        retry = window.setTimeout(() => { void refresh() }, 5000)
      }
    }
    void refresh()
    const unsubscribe = window.electronAPI.onReconnected(() => { void refresh() })
    return () => { cancelled = true; window.clearTimeout(retry); unsubscribe() }
  }, [workspaceId, enabled, store])
}
