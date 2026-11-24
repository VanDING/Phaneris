/**
 * Phaneris Session Viewer
 *
 * A minimal web app for viewing Phaneris session transcripts.
 * Users can upload session JSON files or view shared sessions via URL.
 *
 * Routes:
 * - / - Upload interface
 * - /s/{id} - View shared session
 */

import { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { StoredSession } from '@phaneris/core'
import { SessionUpload } from './components/SessionUpload'
import { Header } from './components/Header'
import { decodePublicSession } from './decode-session'

let readerModule: Promise<typeof import('./SessionReader')> | undefined
function loadReader() {
  return readerModule ??= import('./SessionReader').catch(error => {
    readerModule = undefined
    throw error
  })
}

function prepareReader() {
  void loadReader().catch(() => {})
}

/** Default session ID for development */
const DEV_SESSION_ID = 'tz5-13I84pwK_he'
const MODE_KEY = 'phaneris.viewer.theme-mode'
function readMode(): 'light' | 'dark' | 'system' {
  try { const value = localStorage.getItem(MODE_KEY); return value === 'light' || value === 'dark' ? value : 'system' } catch { return 'system' }
}

/** Extract session ID from URL path /s/{id} */
function getSessionIdFromUrl(): string | null {
  const path = window.location.pathname
  const match = path.match(/^\/s\/([a-zA-Z0-9_-]+)$/)
  if (match) return match[1]

  // In development, redirect root to default session
  if (import.meta.env.DEV && path === '/') {
    window.history.replaceState({}, '', `/s/${DEV_SESSION_ID}`)
    return DEV_SESSION_ID
  }

  return null
}

export function App() {
  const { t } = useTranslation()
  const [transcript, setTranscript] = useState<{
    session: StoredSession
    Reader: typeof import('./SessionReader').SessionReader
  } | null>(null)
  const session = transcript?.session ?? null
  const loadGeneration = useRef(0)
  const [isLoading, setIsLoading] = useState(() => /^\/s\/[a-zA-Z0-9_-]+$/.test(window.location.pathname))
  const [error, setError] = useState<string | null>(null)
  const [sessionId, setSessionId] = useState<string | null>(() => getSessionIdFromUrl())
  const [mode, setMode] = useState(readMode)
  const [systemDark, setSystemDark] = useState(() => {
    // Check system preference on mount
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  })
  const isDark = mode === 'system' ? systemDark : mode === 'dark'
  useEffect(() => { try { localStorage.setItem(MODE_KEY, mode) } catch {} }, [mode])

  // Fetch session from API when we have a session ID
  useEffect(() => {
    if (!sessionId) {
      setIsLoading(false)
      return
    }
    const controller = new AbortController()

    const fetchSession = async () => {
      setIsLoading(true)
      setError(null)
      setTranscript(null)

      try {
        const response = await fetch(`/s/api/${sessionId}`, { signal: controller.signal })
        if (controller.signal.aborted) return
        if (!response.ok) {
          if (response.status === 404) {
            setError(t('errors.sessionNotFound'))
          } else {
            setError(t('errors.failedToLoadSession'))
          }
          return
        }

        const [raw, { SessionReader }] = await Promise.all([response.json(), loadReader()])
        const data = decodePublicSession(raw)
        if (!data) throw new Error('Invalid session format')
        if (!controller.signal.aborted) setTranscript({ session: data, Reader: SessionReader })
      } catch (err) {
        if (controller.signal.aborted) return
        console.error('Failed to fetch session:', err)
        setError(t('errors.failedToLoadSession'))
      } finally {
        if (!controller.signal.aborted) setIsLoading(false)
      }
    }

    fetchSession()
    return () => controller.abort()
  }, [sessionId])

  // Handle browser navigation
  useEffect(() => {
    const handlePopState = () => {
      const newId = getSessionIdFromUrl()
      setSessionId(newId)
      if (!newId) {
        setTranscript(null)
        setError(null)
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  // Apply dark mode class to html element
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', isDark)
    document.documentElement.dataset.themeRevision = `viewer-default-v1:${isDark ? 'dark' : 'light'}`
    document.documentElement.dataset.themeHostPolicy = 'viewer-default'
    document.documentElement.dataset.themeStatus = 'ready'
  }, [isDark])

  // Listen for system theme changes
  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mediaQuery.addEventListener('change', handler)
    return () => mediaQuery.removeEventListener('change', handler)
  }, [])

  const handleSessionLoad = useCallback(async (loadedSession: StoredSession) => {
    const generation = ++loadGeneration.current
    setIsLoading(true)
    try {
      const { SessionReader } = await loadReader()
      if (generation === loadGeneration.current) setTranscript({ session: loadedSession, Reader: SessionReader })
    } catch (error) {
      console.error('Failed to initialize session reader:', error)
      if (generation === loadGeneration.current) setError(t('errors.failedToLoadSession'))
    } finally {
      if (generation === loadGeneration.current) setIsLoading(false)
    }
  }, [t])

  const handleClear = useCallback(() => {
    ++loadGeneration.current
    setTranscript(null)
    setSessionId(null)
    setError(null)
    // Update URL to root
    window.history.pushState({}, '', '/')
  }, [])

  const toggleTheme = useCallback(() => {
    setMode(isDark ? 'light' : 'dark')
  }, [isDark])

  return (
    <div className="h-full flex flex-col bg-foreground-2 text-foreground">
      <Header
        hasSession={!!session}
        sessionTitle={session?.name}
        isDark={isDark}
        onToggleTheme={toggleTheme}
        onClear={handleClear}
      />

      {isLoading ? (
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="text-center text-muted-foreground">
            <div role="status" className="animate-pulse">{t('common.loading')}</div>
          </div>
        </div>
      ) : error ? (
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="text-center">
            <div className="text-destructive mb-4">{error}</div>
            <button
              onClick={handleClear}
              className="px-4 py-2 rounded-md bg-background text-foreground shadow-sm border border-border hover:bg-foreground/5 transition-colors"
            >
              {t('common.back')}
            </button>
          </div>
        </div>
      ) : transcript ? (
        <transcript.Reader key={transcript.session.id} session={transcript.session} isDark={isDark} />
      ) : (
        <div className="flex-1 flex items-center justify-center p-8">
          <SessionUpload onSessionLoad={handleSessionLoad} onPrepare={prepareReader} />
        </div>
      )}

    </div>
  )
}
