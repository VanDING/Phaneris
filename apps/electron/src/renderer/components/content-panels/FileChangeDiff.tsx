import { useTranslation } from 'react-i18next'
import { ShikiDiffViewer, UnifiedDiffViewer, type FileChange } from '@phaneris/ui'
import { useTheme } from '@/hooks/useTheme'
import { SegmentedTabs } from '@/components/ui/segmented-tabs'
import type { ResolvedDiffViewerSettings } from '@/lib/use-diff-viewer-settings'

export function DiffStyleSwitch({ value, onChange }: {
  value: 'unified' | 'split'; onChange(style: 'unified' | 'split'): void
}) {
  const { t } = useTranslation()
  return <SegmentedTabs<'unified' | 'split'> value={value} onChange={onChange} appearance="segment"
    ariaLabel={t('filePreview.viewMode')} className="rounded-shape-md bg-muted p-0.5"
    items={[{ id: 'unified', label: t('fileReader.unifiedDiff') }, { id: 'split', label: t('fileReader.splitDiff') }]} />
}

export function FileChangeDiff({ change, settings }: { change: FileChange; settings: ResolvedDiffViewerSettings }) {
  const { isDark, shikiTheme } = useTheme()
  if (change.error) return <p role="alert" className="whitespace-pre-wrap break-words p-3 text-body text-destructive-text">{change.error}</p>
  const props = { ...settings, filePath: change.filePath, theme: isDark ? 'dark' as const : 'light' as const, shikiTheme }
  return change.unifiedDiff ? <UnifiedDiffViewer {...props} unifiedDiff={change.unifiedDiff} />
    : <ShikiDiffViewer {...props} original={change.original} modified={change.modified} />
}
