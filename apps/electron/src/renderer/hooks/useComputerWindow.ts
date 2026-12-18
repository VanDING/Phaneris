import { useEffect, useState } from 'react'
import { atom, useStore } from 'jotai'
import { activeSessionIdAtom } from '@/atoms/active-session'
import { closeWorkbenchItemAtom, workbenchStateAtom } from '@/atoms/workbench'
import type { WindowState } from '../../shared/computer-use'

// Kept out of the navigation URL and persistent session store. A new turn must
// explicitly open its own viewer, even when reusing the same session or tab.
export const computerViewerAtom = atom<{ sessionId: string; turn: string } | null>(null)

/** The viewer can be collapsed or behind another tab when its grant ends. */
export function useComputerViewerLifetime() {
  const store = useStore()
  useEffect(() => {
    const bridge = window.computerUse
    if (!bridge) return
    function close() {
      const item = store.get(workbenchStateAtom).items.find(item => item.kind === 'computer')
      store.set(computerViewerAtom, null)
      if (item) store.set(closeWorkbenchItemAtom, item.id)
    }
    const unsubscribe = bridge.subscribe(next => {
      const open = store.get(computerViewerAtom)
      if (open && next.sessionId === open.sessionId && next.turn !== open.turn) close()
    })
    const onSwitch = store.sub(activeSessionIdAtom, () => {
      const open = store.get(computerViewerAtom)
      if (open && store.get(activeSessionIdAtom) !== open.sessionId) close()
    })
    return () => {
      unsubscribe()
      onSwitch()
    }
  }, [store])
}

export function useComputerWindow(sessionId: string | undefined, model?: string) {
  const [state, setState] = useState<WindowState>()
  const bridge = window.computerUse
  useEffect(() => {
    if (!bridge || !sessionId) return
    let pending = true
    const off = bridge.subscribe(next => {
      if (next.sessionId === sessionId) {
        pending = false
        setState(next)
      }
    })
    void bridge.state(sessionId).then(
      next => { if (pending) setState(next) },
      () => { if (pending) setState(undefined) },
    )
    return () => {
      pending = false
      off()
    }
  }, [bridge, sessionId, model])
  return state?.sessionId === sessionId ? state : undefined
}
