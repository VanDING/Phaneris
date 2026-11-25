import * as React from 'react'
import type { TaskPageView, TaskProjectionView } from '@phaneris/session-tools-core/task-delegation-contracts'
import type { TaskDeliverable } from '@phaneris/session-tools-core/task-result-contracts'
import { useTransportConnectionState } from '@/hooks/useTransportConnectionState'

const emptyPage: TaskPageView = { observedAt: 0, items: [], counts: {}, total: 0 }

export function useAssistantTasks(workspaceId: string, taskId?: string) {
  const [page, setPage] = React.useState(emptyPage)
  const [detail, setDetail] = React.useState<TaskProjectionView>()
  const [deliverables, setDeliverables] = React.useState<TaskDeliverable[]>([])
  const [error, setError] = React.useState<string>()
  const [loading, setLoading] = React.useState(true)
  const generation = React.useRef(0)
  const inFlight = React.useRef(false)
  const invalidate = React.useCallback(() => {
    generation.current++
    inFlight.current = false
  }, [])
  const connection = useTransportConnectionState()
  const connected = !connection || connection.status === 'connected'

  const refresh = React.useCallback(async () => {
    if (!connected) return
    const token = ++generation.current
    inFlight.current = true
    setLoading(true)
    const [tasks, files] = await Promise.allSettled([
      window.electronAPI.getAssistantTasks(workspaceId, { limit: 50 }),
      window.electronAPI.getAssistantWork(workspaceId, { view: 'deliverables', limit: 20 }),
    ])
    if (token !== generation.current) return
    if (tasks.status === 'fulfilled') {
      setPage(tasks.value)
      setError(undefined)
    } else setError(String(tasks.reason))
    if (files.status === 'fulfilled') setDeliverables(files.value.deliverables ?? [])

    // A task opened from the peek may have fallen outside the recent page.
    if (taskId && (tasks.status !== 'fulfilled' || !tasks.value.items.some(item => item.task.id === taskId))) {
      const [result] = await Promise.allSettled([window.electronAPI.getAssistantTasks(workspaceId, { taskId })])
      if (token !== generation.current) return
      if (result.status === 'fulfilled') setDetail(result.value.items[0])
      else setError(String(result.reason))
    } else setDetail(undefined)
    inFlight.current = false
    setLoading(false)
  }, [workspaceId, connected, taskId])

  React.useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => { if (!document.hidden && !inFlight.current) void refresh() }, 5000)
    const visible = () => { if (!document.hidden) void refresh() }
    document.addEventListener('visibilitychange', visible)
    const changed = window.electronAPI.onAssistantTasksChanged(id => { if (id === workspaceId) void refresh() })
    return () => {
      invalidate()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visible)
      changed()
    }
  }, [workspaceId, refresh, invalidate])

  return { page, detail: detail?.task.id === taskId ? detail : undefined, deliverables, error, loading, connected, refresh }
}
