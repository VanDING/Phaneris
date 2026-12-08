import { atom } from 'jotai'
import type { FileChange } from '@phaneris/ui'

export interface ReadingSnapshot {
  id: string
  title: string
  content: string
  sessionId?: string
  renderMode?: 'formatted' | 'source'
}

export type ReaderTarget =
  | { type: 'diff'; changes: FileChange[]; focusedChangeId?: string; sessionId?: string }
  | ({ type: 'snapshot' } & ReadingSnapshot)
  | { type: 'file'; path: string; sessionId?: string; relativeTo?: string }
  | { type: 'artifact'; artifactId: string; revision?: string; sessionId?: string; source?: () => void }

export interface ReaderPage {
  key: number
  target: ReaderTarget
  trigger?: HTMLElement
}

export const fileReaderAtom = atom<{ workspaceId: string; pages: ReaderPage[] }>()
let pageKey = 0

export const openReaderAtom = atom(null, (get, set, workspaceId: string, target: ReaderTarget) => {
  const current = get(fileReaderAtom)
  const pages = current?.workspaceId === workspaceId ? current.pages : []
  const previous = pages.at(-1)?.target
  if (target.type === 'file' && previous?.type === 'file' && target.path === previous.path &&
      target.sessionId === previous.sessionId && target.relativeTo === previous.relativeTo) return
  if (target.type === 'artifact' && previous?.type === 'artifact' &&
      target.artifactId === previous.artifactId && target.revision === previous.revision &&
      target.sessionId === previous.sessionId) return
  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
  set(fileReaderAtom, { workspaceId, pages: [...pages, { key: ++pageKey, target, trigger }] })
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
