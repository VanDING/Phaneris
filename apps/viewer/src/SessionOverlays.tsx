import { FileText } from 'lucide-react'
import {
  GenericOverlay,
  CodePreviewOverlay,
  MultiDiffPreviewOverlay,
  TerminalPreviewOverlay,
  JSONPreviewOverlay,
  DocumentFormattedMarkdownOverlay,
  extractOverlayData,
  detectLanguage,
  type PlatformActions,
  type ActivityItem,
  type FileChange,
} from '@phaneris/ui'

function readEdit(activity: ActivityItem): { changes: FileChange[] } | null {
  if (activity.toolName === 'Edit' || activity.toolName === 'Write') {
    const input = activity.toolInput as Record<string, unknown> | undefined
    // Claude fields are primary; PI fields are additive fallbacks.
    const filePath = (input?.file_path as string) || (input?.path as string) || 'unknown'
    const change: FileChange = {
      id: activity.id,
      filePath,
      toolType: activity.toolName,
      original: activity.toolName === 'Edit'
        ? ((input?.old_string as string) || (input?.oldText as string) || '')
        : '',
      modified: activity.toolName === 'Edit'
        ? ((input?.new_string as string) || (input?.newText as string) || '')
        : ((input?.content as string) || ''),
      error: activity.error || undefined,
    }
    return { changes: [change] }
  }
  return null
}

export function SessionOverlays({
  activity, onClose, theme, onOpenUrl,
}: {
  activity: ActivityItem
  onClose: () => void
  theme: 'light' | 'dark'
  onOpenUrl: PlatformActions['onOpenUrl']
}) {
  const multiDiffState = readEdit(activity)
  const overlayData = multiDiffState ? null : extractOverlayData(activity)
  return (
    <>
      {/* Code preview overlay for Read/Write tools */}
      {overlayData?.type === 'code' && (
        <CodePreviewOverlay
          isOpen={true}
          onClose={onClose}
          content={overlayData.content}
          filePath={overlayData.filePath}
          mode={overlayData.mode}
          startLine={overlayData.startLine}
          totalLines={overlayData.totalLines}
          numLines={overlayData.numLines}
          theme={theme}
          error={overlayData.error}
          command={overlayData.command}
        />
      )}

      {/* Multi-diff preview overlay for Edit/Write tools */}
      {multiDiffState && (
        <MultiDiffPreviewOverlay
          isOpen={true}
          onClose={onClose}
          changes={multiDiffState.changes}
          consolidated={false}
          theme={theme}
        />
      )}

      {/* Terminal preview overlay for Bash/Grep/Glob tools */}
      {overlayData?.type === 'terminal' && (
        <TerminalPreviewOverlay
          isOpen={true}
          onClose={onClose}
          command={overlayData.command}
          output={overlayData.output}
          exitCode={overlayData.exitCode}
          toolType={overlayData.toolType}
          description={overlayData.description}
          theme={theme}
        />
      )}

      {/* JSON preview overlay for tools returning JSON data */}
      {overlayData?.type === 'json' && (
        <JSONPreviewOverlay
          isOpen={true}
          onClose={onClose}
          data={overlayData.data}
          title={overlayData.title}
          theme={theme}
          error={overlayData.error}
        />
      )}

      {/* Document overlay for formatted markdown content (Write tool on .md/.txt, WebSearch results) */}
      {overlayData?.type === 'document' && (
        <DocumentFormattedMarkdownOverlay
          isOpen={true}
          onClose={onClose}
          content={overlayData.content}
          filePath={overlayData.filePath}
          typeBadge={{ icon: FileText, label: overlayData.toolName, variant: 'default' }}
          onOpenUrl={onOpenUrl}
          error={overlayData.error}
        />
      )}

      {/* Generic overlay for unknown tools - route markdown to fullscreen viewer */}
      {overlayData?.type === 'generic' && (
        detectLanguage(overlayData.content) === 'markdown' ? (
          <DocumentFormattedMarkdownOverlay
            isOpen={true}
            onClose={onClose}
            content={overlayData.content}
            onOpenUrl={onOpenUrl}
            error={overlayData.error}
          />
        ) : (
          <GenericOverlay
            isOpen={true}
            onClose={onClose}
            content={overlayData.content}
            title={overlayData.title}
            theme={theme}
          />
        )
      )}
    </>
  )
}
