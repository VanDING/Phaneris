import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from 'react'
import type { InputPreferences } from '@phaneris/shared/protocol'

const defaults: InputPreferences = { autoCapitalisation: true, sendMessageKey: 'enter', spellCheck: false }
const Preferences = createContext<InputPreferences | null>(null)
const Home = createContext<string | null>(null)

function useLocalPreferences(enabled: boolean, workspaceId?: string | null) {
  const [preferences, setPreferences] = useState<InputPreferences>(defaults)
  const [loadedWorkspace, setLoadedWorkspace] = useState(workspaceId)

  useEffect(() => {
    const api = window.electronAPI
    if (!enabled || !api?.getAutoCapitalisation) return
    let version = 0
    const load = () => {
      const request = ++version
      void Promise.all([api.getAutoCapitalisation(), api.getSendMessageKey(), api.getSpellCheck()])
        .then(([autoCapitalisation, sendMessageKey, spellCheck]) => {
          if (request !== version) return
          setLoadedWorkspace(workspaceId)
          setPreferences({ autoCapitalisation, sendMessageKey: sendMessageKey ?? 'enter', spellCheck })
        })
        .catch(error => console.error('Failed to load input preferences:', error))
    }
    const unsubscribe = api.onInputPreferencesChange?.(current => {
      ++version
      setLoadedWorkspace(workspaceId)
      setPreferences(current)
    })
    const reconnect = api.onReconnected?.(load)
    load()
    return () => {
      ++version
      unsubscribe?.()
      reconnect?.()
    }
  }, [enabled, workspaceId])

  return [loadedWorkspace === workspaceId ? preferences : defaults, setPreferences] as const
}

// Keep optimistic settings edits local until the host confirms them by push.
export function useEditableInputPreferences() {
  return useLocalPreferences(true)
}

export function useInputPreferences() {
  const shared = useContext(Preferences)
  const [local] = useLocalPreferences(shared === null)
  return shared ?? local
}

export function useHomeDirectory(workspaceId?: string | null) {
  const shared = useContext(Home)
  const [local, setLocal] = useState<{ id?: string | null; dir: string }>()
  const enabled = shared === null
  useEffect(() => {
    const api = window.electronAPI
    if (!enabled || !api?.getHomeDir) return
    let version = 0
    const load = () => {
      const request = ++version
      void api.getHomeDir().then(dir => {
        if (request === version) setLocal({ id: workspaceId, dir: dir ?? '' })
      }).catch(error => console.warn('Failed to load home directory:', error))
    }
    const unsubscribe = api.onReconnected?.(load)
    load()
    return () => { ++version; unsubscribe?.() }
  }, [enabled, workspaceId])
  return shared ?? (local?.id === workspaceId ? local?.dir ?? '' : '')
}

// The shell outlives keyed chat pages. One set of subscriptions serves both
// the composer and its menus, without keeping user data in a module cache.
export function InputPreferencesProvider({ workspaceId, children }: { workspaceId: string | null; children: ReactNode }) {
  const [preferences] = useLocalPreferences(true, workspaceId)
  const home = useHomeDirectory(workspaceId)
  return createElement(Preferences.Provider, { value: preferences },
    createElement(Home.Provider, { value: home }, children))
}
