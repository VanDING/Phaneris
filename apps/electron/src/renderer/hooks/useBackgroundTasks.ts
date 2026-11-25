import { useAtom } from 'jotai'
import { useCallback } from 'react'
import { backgroundTasksAtomFamily } from '@/atoms/sessions'

export function useBackgroundTasks(sessionId: string) {
  const [tasks, setTasks] = useAtom(backgroundTasksAtomFamily(sessionId))

  const killTask = useCallback(async (taskId: string) => {
    const task = tasks.find(t => t.id === taskId)
    if (task?.type === 'shell') {
      try {
        await window.electronAPI.killShell(sessionId, taskId)
      } catch {
        // The shell may have already exited. Dismiss its chip either way.
      }
    } else {
      console.warn('Killing agent tasks not yet implemented')
    }

    if (task) {
      setTasks(prev => prev.filter(t => t.id !== taskId))
    }
  }, [sessionId, tasks, setTasks])

  return { tasks, killTask }
}
