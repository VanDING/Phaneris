import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ResolvedArtifact } from '@phaneris/shared/artifacts/browser'
import type { ArtifactEventSnapshot } from '@phaneris/shared/artifacts/browser'
import { ArtifactCard } from './ArtifactCard'
import { getPathBasename } from '@/lib/platform'
import type { ReaderOwner } from '@/atoms/reader-follow-ups'
import type { ActivityItem } from '@phaneris/ui'
import { AlertCircle, Loader2 } from '@phaneris/ui/icons'
import { Button } from '@/components/ui/button'

interface ArtifactTurnCardsProps {
  events: readonly ArtifactEventSnapshot[]
  artifacts: readonly ResolvedArtifact[]
  onOpen: (event: ArtifactEventSnapshot, trigger: HTMLButtonElement) => void
  owner?: ReaderOwner
  onReuse?: (params: Record<string, unknown>) => void
  imageActivities: readonly ActivityItem[]
}

function ImageActivity({ item, onReuse }: { item: ActivityItem; onReuse: ArtifactTurnCardsProps['onReuse'] }) {
  const { t } = useTranslation()
  const input = item.toolInput
  if (item.status === 'error') return <li className="flex flex-wrap items-center gap-2 rounded-shape-md bg-muted p-3 text-meta">
    <AlertCircle className="size-4 text-destructive-text" />
    <span className="min-w-0 flex-1">{t('imageFlow.failure')}</span>
    {input?.prompt && onReuse ? <Button size="compact" variant="outline" onClick={() => onReuse(input)}>{t('imageFlow.reuse')}</Button> : null}
  </li>
  const dimensions = String(input?.aspectRatio || input?.size || '').match(/^(\d+)[x:](\d+)$/)
  const ratio = dimensions && Number(dimensions[2]) ? Number(dimensions[1]) / Number(dimensions[2]) : 1.5
  return <li role="status" data-image-progress className="relative flex max-h-[min(45dvh,400px)] min-h-28 w-full items-center justify-center overflow-hidden rounded-shape-lg bg-muted text-label text-text-secondary"
    style={{ aspectRatio: Math.min(3, Math.max(1 / 3, ratio)) }}>
    <span className="absolute inset-0 bg-foreground/5 motion-safe:animate-pulse" />
    <span className="relative flex items-center gap-2"><Loader2 className="size-4 motion-safe:animate-spin" />
      {t(input?.referenceArtifactId ? 'imageFlow.editing' : 'imageFlow.generating')}
    </span>
  </li>
}

export function ArtifactTurnCards({
  events,
  artifacts,
  onOpen,
  owner,
  imageActivities,
  onReuse,
}: ArtifactTurnCardsProps) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  if (!events.length && !imageActivities.length) return null
  const byId = new Map(artifacts.map((artifact) => [artifact.artifact.id, artifact]))
  const names = events.map(event => getPathBasename(event.sourcePath))
  const images = events.filter(event => event.kind === 'image')
  const files = events.filter(event => event.kind !== 'image')
  const visible = expanded ? files : files.slice(0, 3)
  const multiple = images.length + imageActivities.length > 1
  return (
    <section data-artifact-turn-content="true" aria-label={t('contentPanel.files.view.artifacts')} className="@container/gallery">
      {(images.length > 0 || imageActivities.length > 0) && <ul className={multiple ? 'grid grid-cols-1 gap-3 @min-[540px]/gallery:grid-cols-2' : 'grid grid-cols-1'}>
        {images.map(event => <ArtifactCard key={event.artifactId} event={event}
          live={byId.get(event.artifactId)} prominent={!multiple} disambiguate={false} owner={owner} onReuse={onReuse}
          onOpen={trigger => onOpen(event, trigger)} />)}
        {imageActivities.map(item => <ImageActivity key={item.id} item={item} onReuse={onReuse} />)}
      </ul>}
      {visible.length > 0 && <ul className="border-t border-border/60">
      {visible.map(event => (
        <ArtifactCard
          key={event.artifactId}
          event={event}
          live={byId.get(event.artifactId)}
          prominent={events.length === 1}
          disambiguate={names.indexOf(getPathBasename(event.sourcePath)) !== names.lastIndexOf(getPathBasename(event.sourcePath))}
          onOpen={trigger => onOpen(event, trigger)}
        />
      ))}
      </ul>}
      {files.length > 3 && <button type="button" aria-expanded={expanded}
        className="craft-control craft-focus rounded-shape-md px-3 py-2 text-label text-text-secondary hover:bg-foreground/5"
        onClick={() => setExpanded(value => !value)}>
        {expanded ? t('contentPanel.collapse') : t('artifact.showMore', { count: files.length - 3 })}
      </button>}
    </section>
  )
}
