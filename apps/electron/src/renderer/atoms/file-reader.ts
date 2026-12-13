import { atom } from 'jotai'
import type { ActivityItem, AssistantTurn, FileChange } from '@phaneris/ui'
import type { ReaderLocation } from '@phaneris/shared/protocol'
import { residentNavigationAtom, residentTaskPanelsAtom, updateResidentDockAtom, type ResidentDock } from '@/components/resident-assistant/resident-navigation'
import { focusedSurfaceAtom, openWorkbenchItemAtom, primarySessionIdAtom, renderedWorkbenchItemAtom, workbenchStateAtom, type WorkbenchState } from './workbench'

export interface ReadingSnapshot {
  id: string
  title: string
  /** Keep immutable chat details structured until the reader needs their Markdown. */
  content: string | AssistantTurn | ActivityItem
  sessionId?: string
  messageId?: string
  renderMode?: 'formatted' | 'source'
}

export type ReaderTarget =
  | { type: 'diff'; changes: FileChange[]; focusedChangeId?: string; sessionId?: string }
  | ({ type: 'snapshot' } & ReadingSnapshot)
  | { type: 'file'; path: string; sessionId?: string; relativeTo?: string; location?: ReaderLocation }
  | { type: 'artifact'; artifactId: string; revision?: string; sessionId?: string; source?: () => void; sourceKind?: 'task' | 'chat'; location?: ReaderLocation }

export interface ReaderPage {
  key: number
  ownerSessionId?: string
  target: ReaderTarget
  trigger?: HTMLElement
}

export interface ReaderStack {
  workspaceId: string
  pages: ReaderPage[]
  returnResident?: Pick<ResidentDock, 'open' | 'activeItem' | 'expanded'>
  returnDock?: Pick<WorkbenchState, 'open' | 'activeItemId' | 'expandedItemId'> & { createdFilesTab: boolean }
}

/** A document belongs to the surface that opened it. Hidden tabs never intercept Back or Ctrl+W. */
export const fileReaderAtom = atom(
  get => {
    const resident = get(residentNavigationAtom)
    if (!resident?.open) return get(renderedWorkbenchItemAtom)?.reader
    const dock = get(residentTaskPanelsAtom)[resident.workspaceId]
    return dock?.open && dock.activeItem === 'files' ? resident.reader : undefined
  },
  (get, set, stack: ReaderStack | undefined) => {
    const resident = get(residentNavigationAtom)
    if (resident?.open && (!stack || resident.workspaceId === stack.workspaceId)) {
      const dock = get(residentTaskPanelsAtom)[resident.workspaceId]
      if (stack && !stack.returnResident) {
        stack = { ...stack, returnResident: { open: !!dock?.open, activeItem: dock?.activeItem, expanded: dock?.expanded } }
        set(updateResidentDockAtom, resident.workspaceId, { open: true, activeItem: 'files', expanded: false })
      } else if (!stack && resident.reader?.returnResident) {
        set(updateResidentDockAtom, resident.workspaceId, resident.reader.returnResident)
      }
      set(residentNavigationAtom, { ...resident, reader: stack })
      return
    }
    const dock = get(workbenchStateAtom)
    let item = get(renderedWorkbenchItemAtom)
    if (!item?.reader && stack) {
      const id = set(openWorkbenchItemAtom, 'files')
      item = get(renderedWorkbenchItemAtom)
      stack = { ...stack, returnDock: {
        open: dock.open, activeItemId: dock.activeItemId, expandedItemId: dock.expandedItemId,
        createdFilesTab: !dock.items.some(tab => tab.id === id),
      } }
    }
    if (!item || (!stack && !item.reader)) return
    const previous = item.reader?.returnDock
    const current = get(workbenchStateAtom)
    const items = !stack && previous?.createdFilesTab ? current.items.filter(tab => tab.id !== item.id)
      : current.items.map(tab => tab.id === item.id ? { ...tab, reader: stack } : tab)
    if (!stack && previous) {
      const active = items.find(tab => tab.id === previous.activeItemId) ?? items.at(-1)
      const open = previous.open && !!active
      set(workbenchStateAtom, { ...current, items, open, activeItemId: active?.id ?? null,
        expandedItemId: open && active.id === previous.expandedItemId ? active.id : null })
      set(focusedSurfaceAtom, open ? 'workbench' : 'primary')
    } else {
      set(workbenchStateAtom, { ...current, items, expandedItemId: item.reader ? current.expandedItemId : null })
    }
  },
)
let pageKey = 0

export const openReaderAtom = atom(null, (get, set, workspaceId: string, target: ReaderTarget, owner?: string) => {
  const visible = get(fileReaderAtom)
  const current = visible?.workspaceId === workspaceId ? visible : undefined
  const pages = current?.pages ?? []
  const resident = get(residentNavigationAtom)
  const activeElement = typeof document === 'undefined' ? null : document.activeElement
  const nested = activeElement?.closest('[data-testid="file-reader"]')
  const ownerSessionId = resident?.open && resident.workspaceId === workspaceId ? resident.sessionId :
    owner ?? (nested ? pages.at(-1)?.ownerSessionId : undefined) ??
    get(primarySessionIdAtom) ?? target.sessionId
  const previous = pages.at(-1)?.target
  const sameOwner = pages.at(-1)?.ownerSessionId === ownerSessionId
  const sameDocument = sameOwner && previous?.sessionId === target.sessionId && (
    (target.type === 'file' && previous?.type === 'file' && target.path === previous.path && target.relativeTo === previous.relativeTo) ||
    (target.type === 'artifact' && previous?.type === 'artifact' && target.artifactId === previous.artifactId && target.revision === previous.revision)
  )
  if (sameDocument && (target.type === 'file' || target.type === 'artifact') && (previous?.type === 'file' || previous?.type === 'artifact')) {
    if (target.location?.quote !== undefined) {
      set(fileReaderAtom, { ...current, workspaceId, pages: [...pages.slice(0, -1), { ...pages.at(-1)!, key: ++pageKey, target }] })
      return
    }
    if (target.location?.page === previous.location?.page && target.location?.line === previous.location?.line) return
  }
  const trigger = activeElement && activeElement instanceof HTMLElement ? activeElement : undefined
  set(fileReaderAtom, { ...current, workspaceId, pages: [...pages, { key: ++pageKey, target, ownerSessionId, trigger }] })
})

export const closeReaderAtom = atom(null, (get, set) => {
  const trigger = get(fileReaderAtom)?.pages[0]?.trigger
  set(fileReaderAtom, undefined)
  requestAnimationFrame(() => { if (trigger?.isConnected) trigger.focus({ preventScroll: true }) })
})

export const closeReaderPageAtom = atom(null, (get, set) => {
  const current = get(fileReaderAtom)
  const last = current?.pages.at(-1)
  if (!current || !last) return
  const pages = current.pages.slice(0, -1)
  set(fileReaderAtom, pages.length ? { ...current, pages } : undefined)
  requestAnimationFrame(() => {
    if (last.trigger?.isConnected) last.trigger.focus({ preventScroll: true })
  })
})
