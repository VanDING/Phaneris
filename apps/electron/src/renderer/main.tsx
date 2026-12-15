import React, { useEffect } from 'react'
import ReactDOM from 'react-dom/client'
import { init as sentryInit, type ErrorEvent } from '@sentry/electron/renderer'
import * as Sentry from '@sentry/react'
import { captureConsoleIntegration } from '@sentry/react'
import { Provider as JotaiProvider, useAtomValue, getDefaultStore } from 'jotai'
import { MotionConfig } from 'motion/react'
import { createClientPlatform, initializeClient } from './platform/client'
import { ThemeProvider } from './context/ThemeContext'
import { windowWorkspaceIdAtom } from './atoms/sessions'
import { Toaster } from '@phaneris/ui/ui/toast'
import { setupI18n, i18n, whenI18nReady } from '@phaneris/shared/i18n'
import { redactSensitiveHeadersInPlace, redactSensitiveKeysInPlace } from '@phaneris/shared/utils/redaction'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import './index.css'
import { StartupBoundary } from './components/StartupBoundary'

// Initialize i18n before any React rendering
setupI18n([LanguageDetector, initReactI18next])
const App = React.lazy(() => import('./App'))
const clientReady = initializeClient(createClientPlatform('electron', window.electronAPI), window.electronAPI)

// One-shot bootstrap: ensure the main process's i18n + preferences.json learn
// the language we just restored from localStorage. The main-process IPC handler
// validates the code and persists idempotently, so this is safe to run on every
// renderer startup. Without this push, a freshly-installed (or freshly-upgraded)
// app would still generate titles in English until the user manually re-picks
// the language in Appearance.
void Promise.all([whenI18nReady(), clientReady]).then(() => {
  const resolvedLanguage = i18n.resolvedLanguage
  if (resolvedLanguage) return window.electronAPI?.changeLanguage?.(resolvedLanguage)
}).catch(error => console.error('[i18n] startup language could not be loaded', error))

// Known-harmless console messages that should NOT be sent to Sentry.
// These are dev-mode noise or expected warnings that aren't actionable.
const IGNORED_CONSOLE_PATTERNS = [
  // React StrictMode dev warnings about non-boolean DOM attributes
  'Received `true` for a non-boolean attribute',
  'Received `false` for a non-boolean attribute',
  // Duplicate Shiki theme registration (expected on HMR reload)
  'theme name already registered',
]

// Initialize Sentry in the renderer process using the dual-init pattern.
// Combines Electron IPC transport (sentryInit) with React error boundary support (sentryReactInit).
// DSN and config are inherited from the main process init.
//
// captureConsoleIntegration promotes console.error calls into Sentry events,
// giving Sentry the same rich context visible in DevTools without needing sourcemaps.
//
// NOTE: Source map upload is intentionally disabled — see main/index.ts for details.
sentryInit(
  {
    integrations: [captureConsoleIntegration({ levels: ['error'] })],


    beforeSend(event: ErrorEvent) {
      const message = event.message || event.exception?.values?.[0]?.value || ''
      if (IGNORED_CONSOLE_PATTERNS.some((pattern) => message.includes(pattern))) {
        return null
      }
      // Scrub sensitive data (shared logic with the main process hook).
      // The header scrub was previously missing here — renderer drift, fixed
      // by moving both hooks onto @phaneris/shared/utils redaction.ts.
      if (event.request?.headers) {
        redactSensitiveHeadersInPlace(event.request.headers)
      }
      if (event.breadcrumbs) {
        for (const breadcrumb of event.breadcrumbs) {
          if (breadcrumb.data) {
            redactSensitiveKeysInPlace(breadcrumb.data)
          }
        }
      }
      return event
    },
  },
  Sentry.init,
)

/**
 * Minimal fallback UI shown when the entire React tree crashes.
 * Sentry.ErrorBoundary captures the error and sends it to Sentry automatically.
 */
function CrashFallback() {
  useEffect(() => { void window.electronAPI?.completeStartup?.() }, [])
  return (
    <div className="flex flex-col items-center justify-center h-screen font-sans text-text-secondary gap-3">
      <p className="text-reading font-medium">{i18n.t('crash.somethingWentWrong')}</p>
      <p className="text-body">{i18n.t('crash.restartPrompt')}</p>
      <button
        onClick={() => window.location.reload()}
        className="mt-2 px-4 py-1.5 rounded-md bg-background shadow-minimal text-body text-text-secondary cursor-pointer"
      >
        {i18n.t('crash.reload')}
      </button>
    </div>
  )
}

/**
 * Root component - loads workspace ID for theme context and renders App
 * App.tsx handles window mode detection internally (main vs tab-content)
 */
function Root() {
  // Shared atom — written by App on init & workspace switch, read here for ThemeProvider
  const workspaceId = useAtomValue(windowWorkspaceIdAtom)

  return (
    <ThemeProvider activeWorkspaceId={workspaceId}>
      <StartupBoundary>{onReady => <React.Suspense fallback={null}><App onReady={onReady} /></React.Suspense>}</StartupBoundary>
      <Toaster />
    </ThemeProvider>
  )
}

const root = ReactDOM.createRoot(document.getElementById('root')!)
void clientReady.then(() => root.render(
  <React.StrictMode>
    <Sentry.ErrorBoundary fallback={<CrashFallback />}>
      {/*
        `store={getDefaultStore()}` is load-bearing, not decoration. A Jotai
        `<Provider>` with no `store` prop creates a store of its own; the default
        store is only what you get when there is NO provider. Code outside the
        React tree that needs to drive shared state — the docs overlay opener,
        the deep-link listener — can only reach the default store, so leaving
        this implicit meant those writes landed somewhere nothing was reading.
      */}
      <JotaiProvider store={getDefaultStore()}>
        <MotionConfig reducedMotion="user">
          <Root />
        </MotionConfig>
      </JotaiProvider>
    </Sentry.ErrorBoundary>
  </React.StrictMode>
)).catch(error => {
  console.error('Client platform initialization failed', error)
  root.render(<CrashFallback />)
})
