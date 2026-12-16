import { useEffect } from 'react'
import { atom, useAtomValue, useSetAtom, useStore } from 'jotai'
import { atomFamily } from 'jotai-family'
import type { ReaderFollowUpChange, ReaderFollowUpState } from '@phaneris/shared/protocol'

export interface ReaderOwner { workspaceId: string; sessionId: string }
export interface SavedFollowUpRequest { sessionId: string; annotationId: string }

export function submitSavedFollowUp(detail: SavedFollowUpRequest) {
  return !window.dispatchEvent(new CustomEvent('craft:send-saved-follow-up', { detail, cancelable: true }))
}
const empty: ReaderFollowUpState = { version: -1, items: [] }
const drafts = atomFamily((_key: string) => atom(empty))
const key = (owner?: ReaderOwner) => JSON.stringify([owner?.workspaceId, owner?.sessionId])

export const accessReaderDraftAtom = atom(null, async (get, set, owner: ReaderOwner, change?: ReaderFollowUpChange) => {
  const target = drafts(key(owner))
  const next = await window.electronAPI.accessReaderFollowUps(owner.sessionId, change)
  if (next.version > get(target).version) set(target, next)
})

export function useReaderDrafts(workspaceId?: string, sessionId?: string) {
  const target = drafts(key(workspaceId && sessionId ? { workspaceId, sessionId } : undefined))
  const state = useAtomValue(target)
  const store = useStore()
  const access = useSetAtom(accessReaderDraftAtom)
  useEffect(() => {
    if (!workspaceId || !sessionId || !window.electronAPI.accessReaderFollowUps) return
    const refresh = () => { void access({ workspaceId, sessionId }).catch(error => console.warn('Could not load reader follow-ups', error)) }
    const unsubscribe = window.electronAPI.onReaderFollowUpsChanged((id, version) => {
      if (id === sessionId && version > store.get(target).version) refresh()
    })
    // Routed and Web transports replay their current state during subscription.
    let subscribed = false
    const reconnect = window.electronAPI.onTransportConnectionStateChanged?.(s => { if (subscribed && s.status === 'connected') refresh() })
    subscribed = true
    refresh()
    return () => { unsubscribe(); reconnect?.() }
  }, [workspaceId, sessionId, access, target, store])
  return state.items
}
