import { lazy, Suspense, useState } from 'react'
import type { StoredSession } from '@phaneris/core'
import { ShikiThemeProvider, TooltipProvider, openExternalUrl, type ActivityItem, type PlatformActions } from '@phaneris/ui'
import { SessionViewer } from '@phaneris/ui/chat/SessionViewer'

const SessionOverlays = lazy(() => import('./SessionOverlays').then(module => ({ default: module.SessionOverlays })))

const platformActions: PlatformActions = {
  onOpenUrl: (url) => {
    const result = openExternalUrl(url)
    if (!result.opened) {
      const detail = result.reason === 'dangerous' ? result.detail : result.reason
      console.warn('[viewer:onOpenUrl] blocked URL:', detail, url)
    }
  },
  onCopyToClipboard: async (text) => {
    await navigator.clipboard.writeText(text)
  },
}

export function SessionReader({ session, isDark }: { session: StoredSession; isDark: boolean }) {
  const [activity, setActivity] = useState<ActivityItem | null>(null)
  const theme = isDark ? 'dark' : 'light'

  return (
    <ShikiThemeProvider shikiTheme={isDark ? 'github-dark' : 'github-light'} revision={`viewer-default-v1:${theme}`}>
      <TooltipProvider>
        <SessionViewer
          session={session}
          mode="readonly"
          platformActions={platformActions}
          defaultExpanded={false}
          className="flex-1 min-h-0"
          onActivityClick={setActivity}
        />
        {activity && (
          <Suspense>
            <SessionOverlays activity={activity} onClose={() => setActivity(null)} theme={theme} onOpenUrl={platformActions.onOpenUrl} />
          </Suspense>
        )}
      </TooltipProvider>
    </ShikiThemeProvider>
  )
}
