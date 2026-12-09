import { atom } from 'jotai'
import type { ViewRoute } from '../../../shared/routes'
import type { ReaderStack } from '@/atoms/file-reader'
import type { FilesPanelView } from '@/atoms/content-panel-ui'

/** Independent foreground presentation; the Primary route stays mounted below it. */
export const residentNavigationAtom = atom<{
  workspaceId: string
  sessionId: string
  route: ViewRoute
  open: boolean
  closing?: boolean
  returnFocus?: boolean
  reader?: ReaderStack
} | null>(null)

export const residentOriginAtom = atom({ left: 0, top: 9, width: 360, height: 30 })
export const residentReturnFocusAtom = atom(0)

export interface ResidentDock {
  open: boolean
  activeItem?: 'tasks' | 'files'
  expanded?: boolean
  primaryWidth?: number
  taskId?: string
  tab?: 'tasks' | 'files'
}
export const residentTaskPanelsAtom = atom<Record<string, ResidentDock>>({})
export const residentFilesViewAtom = atom<FilesPanelView>('browse')

export const updateResidentDockAtom = atom(null, (get, set, workspaceId: string, patch: Partial<ResidentDock>) => {
  const docks = get(residentTaskPanelsAtom)
  const prior = docks[workspaceId] ?? { open: false }
  set(residentTaskPanelsAtom, { ...docks, [workspaceId]: { ...prior, ...(!prior.open && patch.open && { primaryWidth: undefined }), ...patch } })
})

export const openResidentFilesAtom = atom(null, (get, set, view?: FilesPanelView) => {
  const resident = get(residentNavigationAtom)
  if (!resident?.open) return false
  if (view) set(residentFilesViewAtom, view)
  if (resident.reader) set(residentNavigationAtom, { ...resident, reader: undefined })
  set(updateResidentDockAtom, resident.workspaceId, { open: true, activeItem: 'files' })
  return true
})
