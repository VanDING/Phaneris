import { describe, expect, it } from 'bun:test'
import type { ActivityItem } from '@phaneris/ui'
import { ARTIFACT_EVENT_PREFIX, type ArtifactEventSnapshot } from '@phaneris/shared/artifacts/browser'
import { artifactEventsForTurn, imageActivitiesForTurn } from './artifact-events'

it('shows active and failed image operations once without reviving a spinner from history', () => {
  const base = activity('mcp__session__image_generate', event())
  const running = { ...base, status: 'running' as const }
  const error = { ...base, status: 'error' as const }
  const activities = [base, running, error, { ...error, toolName: 'artifact_inspect' }]
  expect(imageActivitiesForTurn(activities, false)).toEqual([running, error])
  expect(imageActivitiesForTurn(activities, true)).toEqual([error])
})

function event(overrides: Partial<ArtifactEventSnapshot> = {}): ArtifactEventSnapshot {
  return {
    type: 'artifact_event',
    artifactId: 'artifact-1',
    sessionId: 'session-1',
    title: 'Report',
    kind: 'text',
    status: 'draft',
    revision: 'revision-1',
    sourcePath: '/workspace/report.txt',
    timestamp: 1,
    ...overrides,
  }
}

function activity(toolName: string, snapshot: ArtifactEventSnapshot, id = toolName): ActivityItem {
  return {
    id,
    type: 'tool',
    status: 'completed',
    timestamp: snapshot.timestamp,
    toolName,
    content: `${ARTIFACT_EVENT_PREFIX}${JSON.stringify(snapshot)}\nmodel-facing detail`,
  }
}

describe('artifactEventsForTurn', () => {
  it('removes only failures superseded by a later ready image for the same output', () => {
    const ready = { ...activity('mcp__session__image_generate', event({ kind: 'image', status: 'ready' })),
      toolInput: { prompt: 'portrait', aspectRatio: '9:16' } }
    const error = { ...ready, status: 'error' as const, content: 'failed',
      toolInput: { ...ready.toolInput, size: '2K', quality: 'high', outputFormat: 'jpeg' } }
    const other = { ...error, toolInput: { prompt: 'garden' } }
    const edit = { ...error, toolInput: { ...ready.toolInput, referenceArtifactId: 'different' } }
    const landscape = { ...error, toolInput: { ...ready.toolInput, aspectRatio: '16:9' } }
    const later = { ...error, id: 'later' }
    const activities = [error, { ...error, id: 'retry' }, other, edit, landscape, ready, later]
    expect(imageActivitiesForTurn(activities, true)).toEqual([other, edit, landscape, later])
    expect(imageActivitiesForTurn([error, { ...ready, content: 'no receipt' }], true)).toEqual([error])
    expect(activities[0]!.status).toBe('error')
  })

  it('accepts canonical and MCP-prefixed Artifact tools but ignores arbitrary prose', () => {
    const snapshot = event()
    const result = artifactEventsForTurn([
      activity('Write', snapshot, 'ignored'),
      activity('mcp__session__artifact_create', snapshot),
    ])

    expect(result).toEqual([snapshot])
  })

  it('accepts the atomic native image generation workflow', () => {
    const snapshot = event({ kind: 'image', status: 'ready' })
    expect(artifactEventsForTurn([
      activity('mcp__session__image_generate', snapshot),
    ])).toEqual([snapshot])
  })

  it('recognizes the wrapped MCP result without treating a failed tool as a delivery', () => {
    const ready = event({ kind: 'document', status: 'ready' })
    const tool = activity('mcp__session__artifact_submit', ready)
    const content = [{ type: 'text', text: tool.content }]
    expect(artifactEventsForTurn([{ ...tool, content: JSON.stringify({ content }) }])).toEqual([ready])
    expect(artifactEventsForTurn([{ ...tool, content: JSON.stringify({ content, isError: true }) }])).toEqual([])
  })

  it('keeps the latest event and ordering for each artifact in one turn', () => {
    const first = event({ artifactId: 'a', timestamp: 1, status: 'draft' })
    const second = event({ artifactId: 'b', timestamp: 2 })
    const final = event({ artifactId: 'a', timestamp: 3, status: 'ready' })

    expect(artifactEventsForTurn([
      activity('artifact_create', first, '1'),
      activity('artifact_create', second, '2'),
      activity('artifact_submit', final, '3'),
    ])).toEqual([final, second])
  })
})
