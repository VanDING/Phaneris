/**
 * Reveal a chat edit in the Files list belonging to its conversation.
 */

import { useCallback } from 'react'
import { useStore } from 'jotai'
import type { FileChange } from '@phaneris/ui'
import { openWorkbenchItemAtom, primarySessionIdAtom, renderedWorkbenchItemAtom, setWorkbenchItemBindingAtom } from '@/atoms/workbench'
import { filesPanelFocusRequestAtom, filesPanelViewAtom } from '@/atoms/content-panel-ui'
import { openResidentFilesAtom, residentNavigationAtom } from '@/components/resident-assistant/resident-navigation'

export function useOpenFileChanges(workspaceId?: string, sessionId?: string) {
  const store = useStore()

  return useCallback((changes: FileChange[], changeId?: string) => {
    if (!sessionId || !workspaceId || !changes.length) return
    const resident = store.get(residentNavigationAtom)
    if (resident?.open && resident.sessionId === sessionId) {
      store.set(openResidentFilesAtom, 'changed')
    } else {
      store.set(filesPanelViewAtom, 'changed')
      store.set(openWorkbenchItemAtom, 'files')
      const files = store.get(renderedWorkbenchItemAtom)
      const primaryId = store.get(primarySessionIdAtom)
      if (files && (files.binding.type === 'session' ? files.binding.sessionId : primaryId) !== sessionId) {
        store.set(setWorkbenchItemBindingAtom, { id: files.id, binding: primaryId === sessionId
          ? { type: 'follow-primary' } : { type: 'session', sessionId } })
      }
    }
    store.set(filesPanelFocusRequestAtom, { sessionId, view: 'changed', changeId: changeId ?? changes[0]?.id, nonce: Date.now() })
  }, [sessionId, store, workspaceId])
}
