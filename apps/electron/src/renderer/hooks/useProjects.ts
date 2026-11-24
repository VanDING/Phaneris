import { useCallback, useLayoutEffect, useRef } from 'react'
import { useAtom } from 'jotai'
import { projectsStateAtom } from '@/atoms/projects'
import { readAfterReconnect } from '@/lib/read-after-reconnect'
import type { LoadedProject } from '@phaneris/shared/projects/types'

/** The shell owns project reads. Other surfaces subscribe to projectsAtom. */
export function useProjects(workspaceId: string | null | undefined) {
  const [state, setState] = useAtom(projectsStateAtom)
  const generation = useRef(0)
  const active = useRef<string | null | undefined>(undefined)

  const refresh = useCallback(async () => {
    if (!workspaceId || active.current !== workspaceId) return
    const version = ++generation.current
    setState(previous => ({ ...previous, status: 'loading' }))
    try {
      const projects = await readAfterReconnect(() => window.electronAPI.getProjects(workspaceId))
      if (active.current === workspaceId && generation.current === version) setState({ workspaceId, projects, status: 'ready' })
    } catch (error) {
      if (active.current !== workspaceId || generation.current !== version) return
      console.error('[Projects] Failed to load projects:', error)
      setState(previous => ({ ...previous, status: 'error' }))
    }
  }, [workspaceId, setState])

  useLayoutEffect(() => {
    active.current = workspaceId
    setState({ workspaceId: workspaceId ?? null, projects: [], status: 'loading' })
    if (!workspaceId) return
    const unsubscribe = window.electronAPI.onProjectsChanged((id, projects) => {
      if (id !== workspaceId) {
        // Web handshakes accept the workspace slug; notifications carry the config ID.
        if (import.meta.env.IS_WEBUI) void refresh()
        return
      }
      ++generation.current
      setState({ workspaceId, projects, status: 'ready' })
    })
    void refresh()
    return () => {
      active.current = undefined
      unsubscribe()
    }
  }, [workspaceId, refresh, setState])

  return state.workspaceId === workspaceId
    ? { ...state, refresh }
    : { projects: [] as LoadedProject[], status: 'loading' as const, refresh }
}
