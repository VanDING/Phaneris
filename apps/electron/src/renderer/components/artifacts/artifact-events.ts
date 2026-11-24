import { parseArtifactEvent, type ArtifactEventSnapshot } from '@phaneris/shared/artifacts/browser'
import type { ActivityItem } from '@phaneris/ui'

/** Extract structured Artifact events from canonical tool results, never Bash prose. */
export function artifactEventsForTurn(activities: readonly ActivityItem[]): ArtifactEventSnapshot[] {
  const byArtifact = new Map<string, ArtifactEventSnapshot>()
  for (const activity of activities) {
    const canonicalToolName = activity.toolName?.split('__').at(-1)
    if (!(canonicalToolName?.startsWith('artifact_') || canonicalToolName === 'image_generate')) continue
    const event = parseArtifactEvent(activity.content)
    if (!event) continue
    // Keep each row at its first appearance as later events update its content.
    byArtifact.set(event.artifactId, event)
  }
  return [...byArtifact.values()]
}
