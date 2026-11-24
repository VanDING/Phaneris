import { atom } from 'jotai'
import type { LoadedProject } from '@phaneris/shared/projects/types'

export const projectsStateAtom = atom<{
  workspaceId: string | null
  projects: LoadedProject[]
  status: 'loading' | 'ready' | 'error'
}>({ workspaceId: null, projects: [], status: 'loading' })

export const projectsAtom = atom(get => get(projectsStateAtom).projects)
