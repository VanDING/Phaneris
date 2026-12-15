import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useTheme } from '@/context/ThemeContext'
import { isWebUI } from '@/lib/platform'
import { SplashScreen } from './SplashScreen'

/** Shared by the Electron and browser shells; survives App's loading branches. */
export function StartupBoundary({ children }: { children: (onReady: () => void) => ReactNode }) {
  const { isDark } = useTheme()
  const [requested, setRequested] = useState(false)
  const [ready, setReady] = useState(false)
  const [hidden, setHidden] = useState(!!window.electronAPI.startupManaged)
  const markReady = useCallback(() => setRequested(true), [])
  const hideStartup = useCallback(() => setHidden(true), [])
  useEffect(() => {
    if (!requested) return
    let cancelled = false
    void (async () => {
      const native = await window.electronAPI.completeStartup?.()
      if (cancelled) return
      // If the sandbox failed after preload, don't replay the logo over the live workspace.
      if (native || window.electronAPI.startupManaged) setHidden(true)
      else { setHidden(false); setReady(true) }
    })()
    return () => { cancelled = true }
  }, [requested])
  return <>
    {children(markReady)}
    {!hidden && <SplashScreen mode={isDark ? 'dark' : 'light'} ready={ready} onExitComplete={hideStartup} skipReveal={isWebUI} />}
  </>
}
