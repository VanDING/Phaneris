import { extractLabelId } from '@phaneris/shared/labels'
import type { SessionMeta } from '../atoms/sessions'
import type { SessionActionResult } from '../hooks/useCommitSessionAction'

export function summarizeSelectedSessions(sessions: SessionMeta[]) {
  const first = sessions[0]
  const firstStatus = first?.sessionStatus || 'todo'
  const labelSets = sessions.map(session => new Set((session.labels ?? []).map(extractLabelId)))
  const appliedLabelIds = new Set([...(labelSets[0] ?? [])].filter(id => labelSets.every(labels => labels.has(id))))
  return {
    activeStatusId: first && sessions.every(session => (session.sessionStatus || 'todo') === firstStatus)
      ? firstStatus : null,
    appliedLabelIds,
    allFlagged: Boolean(first && sessions.every(session => session.isFlagged)),
  }
}

export function toggleBatchLabel(sessions: SessionMeta[], labelId: string, remove: boolean) {
  return sessions.flatMap(session => {
    const labels = session.labels ?? []
    const hasLabel = labels.some(label => extractLabelId(label) === labelId)
    if (hasLabel !== remove) return []
    return [{
      id: session.id,
      labels: remove ? labels.filter(label => extractLabelId(label) !== labelId) : [...labels, labelId],
    }]
  })
}

export async function commitBatchSessionChanges<T extends { id: string }>(
  changes: readonly T[],
  apply: (change: T) => SessionActionResult,
): Promise<{ succeeded: string[]; failed: string[] }> {
  const result: { succeeded: string[]; failed: string[] } = { succeeded: [], failed: [] }
  for (let offset = 0; offset < changes.length; offset += 4) {
    const batch = changes.slice(offset, offset + 4)
    const outcomes = await Promise.allSettled(batch.map(async change => apply(change)))
    for (const [index, outcome] of outcomes.entries()) {
      const bucket = outcome.status === 'fulfilled' && outcome.value !== false ? result.succeeded : result.failed
      bucket.push(batch[index]!.id)
    }
  }
  return result
}
