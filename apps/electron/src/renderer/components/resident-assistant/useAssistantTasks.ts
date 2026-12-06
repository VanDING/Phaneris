import * as React from 'react'
import type { TaskPageView } from '@phaneris/session-tools-core/task-delegation-contracts'
import type { TaskDeliverable } from '@phaneris/session-tools-core/task-result-contracts'
import { useTransportConnectionState } from '@/hooks/useTransportConnectionState'

const emptyPage: TaskPageView = { observedAt: 0, items: [], counts: {}, total: 0 }

export function useAssistantTasks(workspaceId: string) {
  const [page, setPage] = React.useState(emptyPage)
  const [deliverables, setDeliverables] = React.useState<TaskDeliverable[]>([])
  const [error, setError] = React.useState<string>()
  const [loading, setLoading] = React.useState(true)
  const generation = React.useRef(0)
  const inFlight = React.useRef(false)
  const taskPages = React.useRef<TaskPageView[]>([])
  const filePages = React.useRef<Awaited<ReturnType<typeof window.electronAPI.getAssistantWork>>[]>([])
  const connection = useTransportConnectionState()
  const connected = !connection || connection.status === 'connected'

  const refresh = React.useCallback(async (full = true) => {
    if (!connected) return
    const token = ++generation.current
    inFlight.current = true
    const readTasks = async () => {
      const pages = [await window.electronAPI.getAssistantTasks(workspaceId, { limit: 50 })]
      const previous = taskPages.current
      if (!full && pages[0]!.nextBeforeTaskId === previous[0]?.nextBeforeTaskId &&
          previous.slice(1).every(p => p.items.every(item => ['accepted', 'cancelled'].includes(item.stage)))) {
        pages.push(...previous.slice(1))
      } else {
        let cursor = pages[0]!.nextBeforeTaskId
        while (cursor && token === generation.current) {
          const next = await window.electronAPI.getAssistantTasks(workspaceId, { limit: 50, beforeTaskId: cursor })
          pages.push(next)
          cursor = next.nextBeforeTaskId
        }
      }
      if (token !== generation.current) return
      taskPages.current = pages
      const items = [...new Map(pages.flatMap(p => p.items.map(item => [item.task.id, item] as const))).values()]
      const goals = [...new Map(pages.flatMap(p => (p.goals ?? []).map(goal => [goal.id, goal] as const))).values()]
      const counts: TaskPageView['counts'] = {}
      for (const item of items) counts[item.stage] = (counts[item.stage] ?? 0) + 1
      setPage({ observedAt: pages[0]!.observedAt, watches: pages[0]!.watches, items, goals, counts, total: items.length })
    }
    const readFiles = async () => {
      const pages = [await window.electronAPI.getAssistantWork(workspaceId, { view: 'deliverables', limit: 20 })]
      let cursor = pages[0]!.nextCursor
      const previous = filePages.current
      if (!full && cursor?.id === previous[0]?.nextCursor?.id && cursor?.createdAt === previous[0]?.nextCursor?.createdAt) {
        pages.push(...previous.slice(1))
      } else {
        while (cursor && token === generation.current) {
          const next = await window.electronAPI.getAssistantWork(workspaceId, { view: 'deliverables', limit: 20, cursor })
          pages.push(next)
          cursor = next.nextCursor
        }
      }
      if (token !== generation.current) return
      filePages.current = pages
      setDeliverables(pages.flatMap(p => p.deliverables ?? []))
    }
    const results = await Promise.allSettled([readTasks(), readFiles()])
    if (token !== generation.current) return
    const failure = results.find(r => r.status === 'rejected')
    setError(failure ? String(failure.reason) : undefined)
    setLoading(false)
    inFlight.current = false
  }, [workspaceId, connected])

  React.useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => { if (!document.hidden && !inFlight.current) void refresh(false) }, 5000)
    const visible = () => { if (!document.hidden) void refresh() }
    document.addEventListener('visibilitychange', visible)
    const changed = window.electronAPI.onAssistantTasksChanged(id => { if (id === workspaceId) void refresh() })
    return () => {
      generation.current += 1
      inFlight.current = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visible)
      changed()
    }
  }, [workspaceId, refresh])

  return { page, deliverables, error, loading, connected, refresh }
}
