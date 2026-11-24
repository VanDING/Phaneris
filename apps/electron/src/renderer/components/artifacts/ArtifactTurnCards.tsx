import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ResolvedArtifact } from '@phaneris/shared/artifacts/browser'
import type { ArtifactEventSnapshot } from '@phaneris/shared/artifacts/browser'
import { ArtifactCard } from './ArtifactCard'
import { getPathBasename } from '@/lib/platform'

interface ArtifactTurnCardsProps {
  events: readonly ArtifactEventSnapshot[]
  artifacts: readonly ResolvedArtifact[]
  onOpen: (event: ArtifactEventSnapshot, trigger: HTMLButtonElement) => void
}

export function ArtifactTurnCards({
  events,
  artifacts,
  onOpen,
}: ArtifactTurnCardsProps) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  if (events.length === 0) return null
  const byId = new Map(artifacts.map((artifact) => [artifact.artifact.id, artifact]))
  const names = events.map(event => getPathBasename(event.sourcePath))
  const visible = expanded ? events : events.slice(0, 3)
  return (
    <section data-artifact-turn-content="true" aria-label={t('contentPanel.files.view.artifacts')} className="mt-3 border-t border-border/60">
      <ul>
      {visible.map((event, index) => (
        <ArtifactCard
          key={event.artifactId}
          event={event}
          live={byId.get(event.artifactId)}
          prominent={events.length === 1}
          disambiguate={names.indexOf(names[index]!) !== names.lastIndexOf(names[index]!)}
          onOpen={trigger => onOpen(event, trigger)}
        />
      ))}
      </ul>
      {events.length > 3 && <button type="button" aria-expanded={expanded}
        className="craft-control craft-focus rounded-shape-md px-3 py-2 text-label text-text-secondary hover:bg-foreground/5"
        onClick={() => setExpanded(value => !value)}>
        {expanded ? t('contentPanel.collapse') : t('artifact.showMore', { count: events.length - 3 })}
      </button>}
    </section>
  )
}
