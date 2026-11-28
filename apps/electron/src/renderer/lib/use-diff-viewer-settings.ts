/**
 * useDiffViewerSettings - Diff viewer display preferences.
 *
 * Loaded from ~/.phaneris/preferences.json (diffViewer scope) and persisted
 * on change. Extracted from ChatDisplay's inline logic so the Review panel
 * shares the exact same settings source (the plan reuses the same stats/UI).
 *
 * The persisted read is asynchronous while the toggle is immediately
 * interactive, so a late read must never clobber a choice the user already
 * made. `update` flips `userChosenRef`; the initial read only applies when
 * that flag is still false.
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import type { DiffViewerSettings } from '@phaneris/ui'
import { updatePreferencesDocument } from './update-preferences'

export interface ResolvedDiffViewerSettings {
  diffStyle: 'unified' | 'split'
  disableBackground: boolean
}

export function useDiffViewerSettings(): [
  ResolvedDiffViewerSettings,
  (settings: DiffViewerSettings) => void,
] {
  const [settings, setSettings] = useState<Partial<DiffViewerSettings>>({})
  const userChosenRef = useRef(false)
  const pending = useRef(Promise.resolve())

  useEffect(() => {
    let stale = false
    window.electronAPI.readPreferences().then(({ content }) => {
      if (stale) return
      try {
        const prefs = JSON.parse(content)
        if (!prefs.diffViewer) return
        // The user toggled before the read resolved: keep their selection.
        if (userChosenRef.current) return
        setSettings(prefs.diffViewer)
      } catch {
        // Ignore parse errors, use defaults
      }
    }).catch(error => console.error('Failed to load diff viewer settings:', error))
    return () => { stale = true }
  }, [])

  const update = useCallback((next: DiffViewerSettings) => {
    userChosenRef.current = true
    setSettings(next)
    pending.current = pending.current.then(async () => {
      await updatePreferencesDocument(document => ({ ...document, diffViewer: next }))
    }).catch(error => console.error('Failed to save diff viewer settings:', error))
  }, [])

  return [
    {
      diffStyle: settings.diffStyle ?? 'unified',
      disableBackground: settings.disableBackground ?? false,
    },
    update,
  ]
}
