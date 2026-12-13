import { memo, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActivityStatusIcon, CopyButton, Markdown, type ActivityItem } from '@phaneris/ui'
import { CheckCircle2, ChevronRight } from '@phaneris/ui/icons'
import { ToolJsonTree } from '@phaneris/ui/markdown'
import { ShikiCodeViewer } from '@/components/shiki/ShikiCodeViewer'
import type { FilePreviewMode } from './FilePreviewContent'
import { detailMarkdown, detailTextChunks, INLINE_DETAIL_CHARS, type TurnDetail } from './turn-details'

type Links = { onFileClick(path: string): void; onUrlClick(url: string): void }

// One very large pre still blocks Chromium on text layout. Keep the complete text
// searchable but let the browser defer layout and paint for offscreen chunks.
function DeferredText({ text }: { text: string }) {
  return detailTextChunks(text).map((chunk, index) =>
    <span key={index} className="block [content-visibility:auto] [contain-intrinsic-block-size:auto_64lh]">{chunk}</span>)
}

function DetailText({ text, ...links }: Links & { text: string }) {
  return text.length > INLINE_DETAIL_CHARS
    ? <div className="whitespace-pre-wrap break-words"><DeferredText text={text} /></div>
    : <Markdown {...links} hideFirstMermaidExpand={false}>{text}</Markdown>
}

function ToolText({ title, text }: { title: string; text: string }) {
  return <div className="my-2 overflow-hidden rounded-shape-lg border bg-muted/30">
    <div className="flex items-center justify-between border-b px-3 py-1 text-meta text-text-secondary">
      {title}<CopyButton content={text} />
    </div>
    <div className="max-h-96 overflow-auto p-3 text-body">
      <ToolJsonTree text={text} fallback={<pre className="font-mono whitespace-pre-wrap break-all"><DeferredText text={text} /></pre>} />
    </div>
  </div>
}

function activityHint(activity: ActivityItem) {
  if (activity.intent) return activity.intent
  if (activity.type !== 'tool') return activity.content
  // Distinguish repeated calls without serializing nested inputs on the collapsed path.
  return Object.values(activity.toolInput ?? {}).slice(0, 2)
    .map(value => typeof value === 'string' ? value.slice(0, 160) : typeof value === 'number' ? String(value) : '')
    .filter(Boolean).join(' · ') || activity.toolName
}

function ActivityRow({ activity, index, ...links }: Links & { activity: ActivityItem; index: number }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const title = activity.type === 'thinking' ? t('turnCard.thinking')
    : activity.displayName || activity.toolName || t('contentPanel.preview.activity')
  const hint = activityHint(activity)
  return <details className="group/step" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="flex cursor-pointer list-none items-center gap-2 rounded-shape-md px-1 py-2 hover:bg-muted/50 focus-visible:ring-1 focus-visible:ring-ring">
      <ChevronRight className="size-3 shrink-0 text-muted-foreground group-open/step:rotate-90" />
      <span className="w-6 shrink-0 text-right text-meta tabular-nums text-text-secondary">{index + 1}</span>
      {activity.status === 'completed' ? <CheckCircle2 className="size-3 shrink-0 text-success" />
        : <ActivityStatusIcon status={activity.status} />}
      <span className="truncate font-medium">{title}</span>
      {hint && hint !== title && <span className="flex-1 truncate text-text-secondary">{hint.slice(0, 160)}</span>}
    </summary>
    {open && <div className="pb-3 ps-5">
      <TurnDetails detail={activity} mode="preview" {...links} />
    </div>}
  </details>
}

/** Keep the normal document for short turns. Never mount hidden step bodies or highlight a large transcript. */
export const TurnDetails = memo(function TurnDetails({ detail, mode, ...links }: Links & {
  detail: TurnDetail; mode: FilePreviewMode
}) {
  const { t } = useTranslation()
  const markdown = useMemo(() => detailMarkdown(detail, mode), [detail, mode])
  if (markdown !== null) {
    if (mode === 'preview') return <DetailText text={markdown} {...links} />
    return markdown.length > INLINE_DETAIL_CHARS
      ? <div className="relative flex min-h-0 flex-1">
          <CopyButton content={markdown} className="absolute end-4 top-3 z-component-overlay bg-background shadow-minimal" />
          <pre className="min-w-0 flex-1 overflow-auto p-4 pe-14 font-mono text-body whitespace-pre-wrap break-all"><DeferredText text={markdown} /></pre>
        </div>
      : <ShikiCodeViewer code={markdown} filePath="response.md" language="markdown" startLine={1} />
  }

  if (detail.type !== 'assistant') {
    if (detail.type !== 'tool') return <DetailText text={detail.content ?? ''} {...links} />
    return <>
      {detail.toolName && <h3 className="my-2 font-semibold">{detail.toolName}</h3>}
      {detail.intent && <p>{detail.intent}</p>}
      {detail.toolInput && Object.keys(detail.toolInput).length > 0 &&
        <ToolText title={t('activity.inputParams')} text={JSON.stringify(detail.toolInput, null, 2)} />}
      {detail.content && <ToolText title={t('terminal.output')} text={detail.content} />}
      {detail.error && <ToolText title={t('common.error')} text={detail.error} />}
    </>
  }

  const completed = detail.activities.filter(activity => activity.status === 'completed').length
  const errors = detail.activities.filter(activity => activity.status === 'error').length
  return <>
    {detail.intent && <h1 className="mb-3 text-title font-bold">{detail.intent}</h1>}
    <h2 className="mb-3 text-title font-semibold">
      {completed === detail.activities.length ? completed : `${completed} / ${detail.activities.length}`} {t('turnCard.stepsCompleted')}
      {!detail.isComplete && <span className="text-text-secondary"> · {t('turnCard.processing')}</span>}
      {errors > 0 && <span className="text-destructive-text">{t('turnCard.errorCount', { count: errors })}</span>}
    </h2>
    <div className="divide-y divide-border/60">
      {detail.activities.map((activity, index) =>
        <ActivityRow key={activity.id} activity={activity} index={index} {...links} />)}
    </div>
    {detail.response?.text && <section className="mt-4 border-t pt-4">
      <h2 className="mb-3 text-title font-semibold">{t('contentPanel.preview.response')}</h2>
      <DetailText text={detail.response.text} {...links} />
    </section>}
  </>
})
