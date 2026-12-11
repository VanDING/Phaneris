import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { StoredSession } from '@phaneris/core'
import {
  FileReadingSurface, Markdown, ReadingFrame, ShikiThemeProvider, TooltipProvider, ShikiDiffViewer,
  extractOverlayData, openExternalUrl, type ActivityItem, type PlatformActions,
} from '@phaneris/ui'
import { SessionViewer } from '@phaneris/ui/chat/SessionViewer'

type Reading = { kind: 'activity'; activity: ActivityItem } | { kind: 'file'; path: string }

export function SessionReader({ session, isDark }: { session: StoredSession; isDark: boolean }) {
  const { t } = useTranslation()
  const [pages, setPages] = useState<Reading[]>([])
  const current = pages.at(-1)
  const theme = isDark ? 'dark' : 'light'
  const attachments = useMemo(() => new Map(session.messages.flatMap(message => message.attachments ?? [])
    .map(attachment => [attachment.storedPath, attachment])), [session.messages])
  const platformActions = useMemo<PlatformActions>(() => ({
    onOpenUrl: (url) => { openExternalUrl(url) },
    onCopyToClipboard: text => navigator.clipboard.writeText(text),
    onOpenFile: path => setPages(previous => [...previous, { kind: 'file', path }]),
  }), [])

  let content
  let title
  if (current?.kind === 'file') {
    const attachment = attachments.get(current.path)
    const name = (attachment?.name ?? current.path.split(/[\\/]/).at(-1)) || t('fileReader.title')
    const preview = attachment?.thumbnailBase64
    title = name
    content = <ReadingFrame>
      {preview && <img className="mx-auto mb-3 max-h-[55vh] max-w-full object-contain" alt={name} src={`data:image/png;base64,${preview}`} />}
      <p className="text-center text-text-secondary">{t(preview ? 'fileReader.sharedThumbnail' : 'fileReader.notShared')}</p>
    </ReadingFrame>
  } else if (current?.kind === 'activity') {
    const activity = current.activity
    const overlay = extractOverlayData(activity)
    const input = activity.toolInput as Record<string, unknown> | undefined
    const field = (key: string) => typeof input?.[key] === 'string' ? input[key] as string : ''
    const path = field('file_path') || field('path')
    const edit = activity.toolName === 'Edit' || activity.toolName === 'Write'
    const text = overlay?.type === 'terminal' ? overlay.output
      : overlay?.type === 'json' ? JSON.stringify(overlay.data, null, 2)
      : overlay?.content
    title = path || activity.displayName || activity.toolName || t('fileReader.title')
    content = <ReadingFrame layout={!edit && overlay?.type === 'document' ? 'document' : 'viewer'}>
      {edit ? <ShikiDiffViewer original={field('old_string') || field('oldText')}
        modified={field('new_string') || field('newText') || field('content')} filePath={path || 'file'} diffStyle="unified" />
        : overlay?.type === 'document' ? <Markdown onFileClick={platformActions.onOpenFile} onUrlClick={platformActions.onOpenUrl}>{text ?? ''}</Markdown>
          : <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-body">{text}</pre>}
      {activity.error && <p role="alert" className="shrink-0 p-3 text-destructive-text">{activity.error}</p>}
    </ReadingFrame>
  }

  return <ShikiThemeProvider shikiTheme={isDark ? 'github-dark' : 'github-light'} revision={`viewer-default-v1:${theme}`}>
    <TooltipProvider>
      <SessionViewer session={session} mode="readonly" platformActions={platformActions} defaultExpanded={false}
        className="flex-1 min-h-0" onActivityClick={activity => setPages(previous => [...previous, { kind: 'activity', activity }])} />
      {current && <FileReadingSurface title={title} nested={pages.length > 1} onBack={() => setPages(previous => previous.slice(0, -1))}>
        <div className="min-h-0 flex-1" key={pages.length}>{content}</div>
      </FileReadingSurface>}
    </TooltipProvider>
  </ShikiThemeProvider>
}
