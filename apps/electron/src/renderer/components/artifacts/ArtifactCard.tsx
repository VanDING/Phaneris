import { ImageArtifact } from './ImageArtifact'
import type { ReaderOwner } from '@/atoms/reader-follow-ups'
import { AlertCircle, Check, ChevronRight } from '@phaneris/ui/icons'
import { useTranslation } from 'react-i18next'
import { artifactRevision, getRegisteredExtension, type ArtifactEventSnapshot, type ResolvedArtifact } from '@phaneris/shared/artifacts/browser'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { getPathBasename } from '@/lib/platform'
import { cn } from '@/lib/utils'

export function ArtifactCard({ event, live, prominent, disambiguate, onOpen, owner, onReuse }: {
  owner?: ReaderOwner
  onReuse?: (params: Record<string, unknown>) => void
  event: ArtifactEventSnapshot
  live?: ResolvedArtifact
  prominent: boolean
  disambiguate: boolean
  onOpen: (trigger: HTMLButtonElement) => void
}) {
  const { t } = useTranslation()
  const current = live?.artifact
  const latest = current && artifactRevision(current)
  const historical = Boolean(event.revision && latest && latest !== event.revision)
  const isLive = current && current.updatedAt >= event.timestamp && !historical
  const status = isLive ? current.status : event.status
  const validation = isLive ? current.validation : event.validation
  const name = getPathBasename(event.sourcePath)
  const extension = getRegisteredExtension(name).toUpperCase()
  const parent = getPathBasename(event.sourcePath.slice(0, -name.length).replace(/[\\/]+$/, ''))
  const oldWithoutVersion = !event.revision
  const warning = Boolean(validation?.errors.length || validation?.warnings.length)
  const label = historical ? t('artifact.newerAvailable')
    : oldWithoutVersion ? t('artifact.currentOnly')
    : status === 'draft' && current?.lease?.owner === 'agent' && current.lease.expiresAt > Date.now()
      ? t('artifact.agentEditing') : t(`artifact.status.${status}`)
  const action = historical ? t('artifact.viewVersion')
    : status === 'conflict' ? t('artifact.resolveConflict')
    : status === 'ready' ? t('artifact.review') : t('artifact.view')
  // Use the path from this event for history and the matching immutable projection
  // for current and copied sessions, whose on-disk path may have changed.
  const imagePath = event.kind === 'image' && event.revision
    ? (isLive ? live?.activePath ?? event.previewPath : event.previewPath) : undefined
  if (imagePath && status !== 'discarded') {
    return <ImageArtifact key={imagePath} event={event} path={imagePath} multiple={!prominent} label={label} action={action} warning={warning}
      owner={owner} onOpen={onOpen} provenance={isLive ? current.provenance : undefined} onReuse={onReuse} />
  }

  return <li data-artifact-id={event.artifactId} className="min-w-0 border-b border-border/60 last:border-b-0">
    <button type="button" onClick={e => onOpen(e.currentTarget)}
      className="craft-control craft-focus flex w-full min-w-0 flex-col gap-2 rounded-shape-md px-3 py-2 text-left hover:bg-foreground/5 active:bg-foreground/10">
      <span className="flex min-h-control-xl w-full min-w-0 items-center gap-2">
        <FileTypeIcon name={name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-semibold" title={event.title}>{event.title}</span>
          {(name !== event.title || extension || disambiguate) && <span className="block truncate text-meta text-text-secondary">
            {[disambiguate && parent, name !== event.title ? name : extension].filter(Boolean).join(' / ')}
          </span>}
        </span>
        <span className={cn('flex max-w-[32%] shrink-0 items-center gap-1 text-right text-meta text-text-secondary',
          !historical && status === 'ready' && 'text-info-text',
          !historical && status === 'conflict' && 'text-destructive-text',
          !historical && status === 'accepted' && 'text-success-text')}>
          {warning ? <AlertCircle className="size-3.5 shrink-0 text-info" aria-label={t('artifact.validationWarnings')} />
            : !historical && status === 'accepted' && <Check className="size-3.5 shrink-0" aria-hidden="true" />}
          {label}
        </span>
        <span className="flex max-w-[30%] shrink-0 items-center gap-0.5 text-right text-label text-foreground">
          {action}<ChevronRight className="size-3.5" aria-hidden="true" />
        </span>
      </span>
    </button>
  </li>
}
