/**
 * Files panel — the session's file workbench.
 *
 * Three views, one job each:
 * - Browse: find and open a file (working directory + this session's folder)
 * - Artifacts: review and accept what the agent produced
 * - Changed: see exactly what this session modified
 */

import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import { FolderTree, Search } from '@phaneris/ui/icons'
import { Spinner } from '@phaneris/ui'
import type { Session, StoredAttachment } from '../../../shared/types'
import { Input } from '@/components/ui/input'
import { SegmentedTabs } from '@/components/ui/segmented-tabs'
import { PanelEmptyState } from './PanelEmptyState'
import { ChangedFilesView } from './ChangedFilesView'
import { BrowseTree } from './BrowseTree'
import { ArtifactsPanel } from './ArtifactsPanel'
import { activeSessionIdAtom } from '@/atoms/active-session'
import { ensureSessionMessagesLoadedAtom, loadedSessionsAtom, sessionAtomFamily, sessionMetaMapAtom } from '@/atoms/sessions'
import { useSessionCacheReader } from '@/hooks/useSessionCacheReader'
import { filesPanelFocusRequestAtom, filesPanelViewAtom, type FilesPanelView } from '@/atoms/content-panel-ui'
import { useSessionActivities } from '@/lib/use-session-activities'
import { collectFileChangesFromActivities } from '@/lib/file-changes'
import { useAppShellContext } from '@/context/AppShellContext'
import type { SessionFileNetChanges } from '@phaneris/shared/durable-runtime/file-change-evidence'

const FILE_VIEWS: ReadonlyArray<{ id: FilesPanelView; key: string }> = [
  { id: 'browse', key: 'contentPanel.files.view.browse' },
  { id: 'artifacts', key: 'contentPanel.files.view.artifacts' },
  { id: 'changed', key: 'contentPanel.files.view.changed' },
]

export function FilesPanel({ sessionId, viewAtom = filesPanelViewAtom }: { sessionId?: string; viewAtom?: typeof filesPanelViewAtom }) {
  const { t } = useTranslation()
  const currentActiveSessionId = useAtomValue(activeSessionIdAtom)
  const activeSessionId = sessionId ?? currentActiveSessionId
  const sessionMetaMap = useAtomValue(sessionMetaMapAtom)
  const loadedSessions = useAtomValue(loadedSessionsAtom)
  const session = useAtomValue(sessionAtomFamily(activeSessionId ?? 'missing'))
  const ensureMessagesLoaded = useSetAtom(ensureSessionMessagesLoadedAtom)
  const [view, setView] = useAtom(viewAtom)
  useSessionCacheReader(view === 'artifacts' ? null : activeSessionId)
  const [query, setQuery] = useState('')
  const [loadError, setLoadError] = useState(false)
  const focusRequest = useAtomValue(filesPanelFocusRequestAtom)
  const setFilesFocusRequest = useSetAtom(filesPanelFocusRequestAtom)
  // Stable item identity: the shared tab strip derives its roving ids from it.
  const tabs = useMemo(() => FILE_VIEWS.map(item => ({ id: item.id, label: t(item.key) })), [t])

  const meta = activeSessionId ? sessionMetaMap.get(activeSessionId) : undefined
  const workingDirectory = meta?.workingDirectory
  const messagesLoaded = activeSessionId ? loadedSessions.has(activeSessionId) : false
  // Browse reads its pinned attachments straight from the transcript, and
  // Changed derives its diffs from tool activities — both need the messages.
  // A restored session starts with an empty message list, so ask for them
  // rather than rendering an attachment-less tree until something else loads.
  const needsMessages = view !== 'artifacts' && !messagesLoaded

  useEffect(() => {
    if (focusRequest?.sessionId !== activeSessionId) return
    if (focusRequest.view && focusRequest.view !== view) setView(focusRequest.view)
    if (!focusRequest.changeId) setFilesFocusRequest(null)
  }, [activeSessionId, focusRequest, setFilesFocusRequest, setView, view])

  useEffect(() => {
    if (!activeSessionId || !needsMessages) return
    let cancelled = false
    setLoadError(false)
    void ensureMessagesLoaded(activeSessionId).catch(() => {
      if (!cancelled) setLoadError(true)
    })
    return () => { cancelled = true }
  }, [activeSessionId, ensureMessagesLoaded, needsMessages])

  if (!activeSessionId) {
    return <PanelEmptyState title={t('contentPanel.noActiveSession')} icon={<FolderTree className="h-6 w-6" />} />
  }

  return (
    <div className="flex h-full min-h-0 flex-col @container/files">
      {/* One chrome row, not two. The filter used to be its own 42px band under
          the view tabs (plus the 40px workbench strip above them = 112.5px of
          chrome over an empty panel). Tabs and filter now share a single
          `h-control-lg` row: 34px, so the panel spends ≤68px on chrome. */}
      <div
        data-chrome-row="files"
        className="flex h-control-lg shrink-0 items-stretch gap-2 border-b border-border/50 bg-background px-3"
      >
        <SegmentedTabs
          items={tabs}
          value={view}
          onChange={setView}
          ariaLabel={t('contentPanel.files.views')}
          className="gap-5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        />
        {view === 'browse' && (
          <div className="relative ml-auto flex w-40 shrink-0 items-center @max-[420px]/files:w-24">
            <Search aria-hidden className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-text-secondary" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('contentPanel.files.filterPlaceholder')}
              className="h-control-sm rounded-md border-border/70 bg-foreground/[0.02] pl-7 text-body shadow-none focus-visible:bg-background"
              aria-label={t('contentPanel.files.filterPlaceholder')}
            />
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1">
        {needsMessages && !messagesLoaded && !loadError && (
          <div className="flex h-full items-center justify-center"><Spinner /></div>
        )}
        {needsMessages && loadError && (
          <PanelEmptyState title={t('errors.failedToLoadSession')} hint={t('errors.pleaseReload')} />
        )}

        {view === 'browse' && (
          <div className="flex h-full min-h-0 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto bg-foreground/[0.02] pt-1">
              <SessionBrowse sessionId={activeSessionId} session={session} workingDirectory={workingDirectory} query={query} />
            </div>
          </div>
        )}

        {view === 'artifacts' && <ArtifactsPanel sessionId={activeSessionId} />}

        {view === 'changed' && messagesLoaded && <SessionChanges key={activeSessionId} sessionId={activeSessionId} session={session} />}
      </div>
    </div>
  )
}

function SessionChanges({ sessionId, session }: { sessionId: string; session: Session | null }) {
  const [netChanges, setNetChanges] = useState<SessionFileNetChanges | 'unavailable'>()
  const activities = useSessionActivities(session)
  const changes = useMemo(() => collectFileChangesFromActivities(activities), [activities])
  const lastToolMessageId = session?.messages?.findLast(message => message.role === 'tool')?.id
  const isProcessing = session?.isProcessing
  useEffect(() => {
    let cancelled = false
    setNetChanges(undefined)
    void window.electronAPI.getFileNetChanges(sessionId).then(result => {
      if (!cancelled) setNetChanges(result)
    }).catch(() => {
      if (!cancelled) setNetChanges('unavailable')
    })
    return () => { cancelled = true }
  }, [sessionId, lastToolMessageId, isProcessing])

  return <ChangedFilesView sessionId={sessionId} changes={changes} netChanges={netChanges} />
}

function SessionBrowse({ sessionId, session, workingDirectory, query }: {
  sessionId: string; session: Session | null; workingDirectory?: string; query: string
}) {
  const { onOpenFile } = useAppShellContext()
  const messages = session?.messages
  const attachments = useMemo(() => {
    const seen = new Set<string>()
    return (messages ?? []).flatMap(message => message.attachments ?? []).filter(attachment => {
      if (seen.has(attachment.id)) return false
      seen.add(attachment.id)
      return true
    })
  }, [messages]) as StoredAttachment[]
  return <BrowseTree sessionId={sessionId} workingDirectory={workingDirectory} attachments={attachments}
    filterQuery={query} onOpenFile={path => onOpenFile(path, sessionId)} />
}
