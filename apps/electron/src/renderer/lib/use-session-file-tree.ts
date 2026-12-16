/**
 * Hooks behind Files > Browse.
 *
 * Browse shows several roots of one tree, so the loading/watching logic lives
 * here instead of inside a single-root section component. Both roots share the
 * same storage layout the sidebar already uses for expanded folders
 * (`session-files-expanded`, suffixed per session + root).
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { SessionFile, SessionFileScope } from '../../shared/types'
import * as storage from './local-storage'
import { collectDirectoryPaths } from './session-file-tree'
import { restoreSessionFileWatch } from '@/components/right-sidebar/session-files-watch'

export interface SessionFileTreeState {
  files: SessionFile[]
  isLoading: boolean
  isLoaded: boolean
  loadError: boolean
}

const emptyTree: SessionFile[] = []

/** Load and watch one file scope of a session (working directory / session folder). */
export function useSessionFileTree(
  sessionId: string | undefined,
  scope: SessionFileScope,
  rootPath?: string,
): SessionFileTreeState {
  const [tree, setTree] = useState<{ sessionId: string; scope: SessionFileScope; rootPath?: string; files: SessionFile[] }>()
  const [isLoading, setIsLoading] = useState(false)
  const [loadError, setLoadError] = useState(false)
  useEffect(() => {
    setTree(undefined)
    setLoadError(false)
    setIsLoading(!!sessionId)
    if (!sessionId) return
    // Scope the lifecycle to this root. A reconnected watch may finish after
    // teardown, and multiple filesystem notifications may resolve out of order.
    let active = true
    let sequence = 0
    const loadFiles = async () => {
      if (!active) return
      const request = ++sequence
      setIsLoading(true)
      try {
        const next = await window.electronAPI.getSessionFiles(sessionId, scope)
        if (!active || request !== sequence) return
        setLoadError(false)
        setTree({ sessionId, scope, rootPath, files: next })
      } catch (error) {
        if (!active || request !== sequence) return
        console.error(`Failed to load ${scope} files:`, error)
        setLoadError(true)
        setTree(undefined)
      } finally {
        if (active && request === sequence) setIsLoading(false)
      }
    }

    void window.electronAPI.watchSessionFiles(sessionId, scope)
    void loadFiles()
    const unsubscribe = window.electronAPI.onSessionFilesChanged((changedSessionId, changedScope = 'session') => {
      if (changedSessionId === sessionId && changedScope === scope) {
        void loadFiles()
      }
    })
    const unsubscribeReconnect = window.electronAPI.onReconnected(() => {
      if (!active) return
      void restoreSessionFileWatch(sessionId, loadFiles, scope)
    })

    return () => {
      active = false
      unsubscribe()
      unsubscribeReconnect()
      void window.electronAPI.unwatchSessionFiles(scope)
    }
  }, [rootPath, scope, sessionId])

  const current = tree && tree.sessionId === sessionId && tree.scope === scope && tree.rootPath === rootPath
  return { files: current ? tree.files : emptyTree, isLoaded: !!current, isLoading, loadError }
}

/**
 * Expanded folder paths for one tree root, persisted per session + root.
 *
 * The first visit seeds the expansion: a work folder opens at its root only
 * (children stay collapsed — the tree can be enormous), while a session folder
 * opens its structure too.
 */
export function useFileTreeExpansion(
  sessionId: string | undefined,
  rootKey: 'working' | 'session',
  files: SessionFile[],
): {
  expandedPaths: Set<string>
  toggleExpand: (path: string) => void
} {
  const storageKey = `${sessionId ?? 'none'}:browse:${rootKey}`
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set())
  // Whether the current (session, root) pair has a persisted or seeded value.
  const initializedRef = useRef(false)

  // Reload expansion whenever the session or root changes.
  useEffect(() => {
    const raw = sessionId ? storage.getRaw(storage.KEYS.sessionFilesExpandedFolders, storageKey) : null
    if (raw === null) {
      initializedRef.current = false
      setExpandedPaths(new Set())
      return
    }
    initializedRef.current = true
    setExpandedPaths(new Set(storage.get<string[]>(storage.KEYS.sessionFilesExpandedFolders, [], storageKey)))
  }, [rootKey, sessionId, storageKey])

  // First visit only, once the tree has loaded: seed the default expansion.
  useEffect(() => {
    if (!sessionId || initializedRef.current || files.length === 0) return
    const seeded = rootKey === 'working'
      ? [rootKey]
      : [rootKey, ...collectDirectoryPaths(files)]
    initializedRef.current = true
    setExpandedPaths(new Set(seeded))
    storage.set(storage.KEYS.sessionFilesExpandedFolders, seeded, storageKey)
  }, [files, rootKey, sessionId, storageKey])

  const toggleExpand = useCallback((path: string) => {
    setExpandedPaths((previous) => {
      const next = new Set(previous)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      if (sessionId) {
        storage.set(storage.KEYS.sessionFilesExpandedFolders, Array.from(next), storageKey)
      }
      return next
    })
  }, [sessionId, storageKey])

  return { expandedPaths, toggleExpand }
}
