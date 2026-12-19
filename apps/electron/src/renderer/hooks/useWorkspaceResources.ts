import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useAtom, type PrimitiveAtom } from 'jotai'
import { sourcesAtom } from '@/atoms/sources'
import { skillsAtom } from '@/atoms/skills'
import { pluginsAtom, pluginLoadErrorsAtom } from '@/atoms/plugins'
import { readAfterReconnect } from '@/lib/read-after-reconnect'
import { invalidateResourceIcons } from '@/lib/icon-cache'
import type { LoadedSource, LoadedSkill, PluginsListResult } from '../../shared/types'

function useWorkspaceResource<T>(
  workspaceId: string | null | undefined,
  target: PrimitiveAtom<T[]>,
  read: (workspaceId: string) => Promise<T[]>,
  subscribe: (callback: (workspaceId: string, items: T[]) => void) => () => void,
  iconKind: 'source' | 'skill',
  rereadOnPush = false,
) {
  const [items, setItems] = useAtom(target)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt(n => n + 1), [])

  useLayoutEffect(() => {
    setItems([])
    setLoaded(false)
    setFailed(false)
    if (!workspaceId) return

    let version = 0
    let active = true
    const refresh = async () => {
      const request = ++version
      try {
        const items = await readAfterReconnect(() => read(workspaceId))
        if (active && request === version) {
          setItems(items)
          setFailed(false)
        }
      } catch (error) {
        if (active && request === version) {
          setFailed(true)
          console.error('[Workspace] Failed to load resource:', iconKind, error)
        }
      } finally {
        if (active && request === version) setLoaded(true)
      }
    }

    const unsubscribe = subscribe((id, next) => {
      if (id !== workspaceId) {
        if (import.meta.env.IS_WEBUI) void refresh()
        return
      }
      invalidateResourceIcons(iconKind)
      if (rereadOnPush) { void refresh(); return }
      ++version
      setItems(next)
      setFailed(false)
      setLoaded(true)
    })
    void refresh()
    return () => {
      active = false
      unsubscribe()
    }
  }, [workspaceId, setItems, read, subscribe, iconKind, rereadOnPush, attempt])

  return { items, loaded, failed, retry }
}

const readSources = (workspaceId: string) => window.electronAPI.getSources(workspaceId)
const subscribeToSources = (callback: (id: string, items: LoadedSource[]) => void) =>
  window.electronAPI.onSourcesChanged(callback)
const subscribeToSkills = (callback: (id: string, items: LoadedSkill[]) => void) =>
  window.electronAPI.onSkillsChanged(callback)

export function useWorkspaceResources(
  workspaceId: string | null | undefined,
  workingDirectory: string | undefined,
) {
  const readSkills = useCallback((id: string) => window.electronAPI.getSkills(id, workingDirectory), [workingDirectory])
  const sources = useWorkspaceResource(workspaceId, sourcesAtom, readSources, subscribeToSources, 'source')
  const skills = useWorkspaceResource(workspaceId, skillsAtom, readSkills, subscribeToSkills, 'skill', Boolean(workingDirectory))
  const [plugins, setPlugins] = useAtom(pluginsAtom)
  const [pluginLoadErrors, setPluginLoadErrors] = useAtom(pluginLoadErrorsAtom)
  const [pluginStatus, setPluginStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const pluginGeneration = useRef(0)
  const active = useRef<string | null | undefined>(undefined)
  const applyPlugins = useCallback((payload: PluginsListResult) => {
    setPlugins(payload.plugins)
    setPluginLoadErrors(payload.errors)
    setPluginStatus('ready')
  }, [setPlugins, setPluginLoadErrors])

  const reloadPlugins = useCallback(async (id: string) => {
    if (id !== active.current) return
    const version = ++pluginGeneration.current
    setPluginStatus('loading')
    try {
      const payload = await readAfterReconnect(() => window.electronAPI.getPlugins(id))
      if (active.current === id && pluginGeneration.current === version) applyPlugins(payload)
    } catch (error) {
      if (active.current === id && pluginGeneration.current === version) {
        setPluginStatus('error')
        console.error('[Plugins] Failed to load plugins:', error)
      }
    }
  }, [applyPlugins])

  useLayoutEffect(() => {
    active.current = workspaceId
    setPlugins([])
    setPluginLoadErrors([])
    setPluginStatus('loading')
    if (!workspaceId) return
    const unsubscribe = window.electronAPI.onPluginsChanged((id, payload) => {
      if (id !== workspaceId) {
        if (import.meta.env.IS_WEBUI) void reloadPlugins(workspaceId)
        return
      }
      ++pluginGeneration.current
      invalidateResourceIcons('plugin')
      applyPlugins(payload)
    })
    void reloadPlugins(workspaceId)
    return () => {
      active.current = undefined
      unsubscribe()
    }
  }, [workspaceId, applyPlugins, reloadPlugins, setPlugins, setPluginLoadErrors])

  return { sources, skills, plugins: { items: plugins, status: pluginStatus }, pluginLoadErrors, reloadPlugins }
}
