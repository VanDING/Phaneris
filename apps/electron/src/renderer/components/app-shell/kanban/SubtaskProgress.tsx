import { Progress } from '@base-ui/react/progress'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import type { KanbanSubtask } from './types'

interface SubtaskProgressProps {
  subtasks: KanbanSubtask[]
  /**
   * Total expected subtasks (the denominator). Defaults to `subtasks.length`. When larger — e.g. a
   * Conductor run whose child sessions spawn lazily — the extra slots render as pending filler so the
   * count and bar stay stable instead of growing as children appear.
   */
  total?: number
  /** Accent color for done/running segments (the tile's column color). */
  accent?: string
  className?: string
}

const PENDING_TRACK = 'color-mix(in srgb, currentColor 12%, transparent)'

/**
 * One segment per subtask: done/running segments fill with the accent (running
 * ones pulse), pending segments stay a faint track. A trailing `done/total`
 * count gives the exact tally. Renders nothing when there are no subtasks.
 */
export function SubtaskProgress({ subtasks, total: totalProp, accent = 'var(--primary)', className }: SubtaskProgressProps) {
  const { t } = useTranslation()
  const revealed = subtasks.length
  // Never let the denominator drop below what's already revealed (guards a stale/low total).
  const total = Math.max(totalProp ?? revealed, revealed)
  if (total === 0) return null
  const done = subtasks.filter(s => s.runState === 'done').length
  const unrevealed = total - revealed

  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Progress.Root className="flex flex-1 gap-0.5" aria-label={t('kanban.subtasks')} value={done} max={total}>
        {subtasks.map(subtask => (
          <span
            key={subtask.id}
            className={cn('h-1 flex-1 rounded-full', subtask.runState === 'running' && 'animate-pulse')}
            style={{
              backgroundColor:
                subtask.runState === 'failed'
                  ? '#ef4444' // red-500, matches the failed glyph in SubtaskRow
                  : subtask.runState === 'pending'
                    ? PENDING_TRACK
                    : accent,
            }}
          />
        ))}
        {Array.from({ length: unrevealed }, (_, i) => (
          <span
            key={`pending-${i}`}
            className="h-1 flex-1 rounded-full"
            style={{ backgroundColor: PENDING_TRACK }}
          />
        ))}
      </Progress.Root>
      <span className="shrink-0 text-meta font-medium tabular-nums text-text-secondary">
        {done}/{total}
      </span>
    </div>
  )
}
