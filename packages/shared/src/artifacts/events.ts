import type { ArtifactDescriptor, ArtifactEventSnapshot, ResolvedArtifact } from './types.ts';

export const ARTIFACT_EVENT_PREFIX = 'PHANERIS_ARTIFACT_EVENT:';

export function isReadyImageReceipt(text: string | undefined, sessionId: string): boolean {
  const receipt = parseArtifactEvent(text);
  return receipt?.kind === 'image' && receipt.status === 'ready' && receipt.sessionId === sessionId
    && !!receipt.revision && receipt.validation?.valid === true && receipt.validation.revision === receipt.revision;
}

type ImageActivity = {
  toolName?: string; status: string; content?: string; toolInput?: Record<string, unknown>;
};

/** A retry may change its provider, quality, size or encoding. Only suppress
 * earlier failed attempts for the same output within this turn. History is intact. */
export function recoveredImageAttempts<T extends ImageActivity>(activities: readonly T[]): Set<T> {
  const recovered = new Set<T>();
  if (!activities.some(item => item.status === 'error' && item.toolName?.endsWith('image_generate'))) return recovered;
  const delivered = new Set<string>();
  for (let i = activities.length - 1; i >= 0; i--) {
    const item = activities[i]!;
    if (item.toolName?.split('__').at(-1) !== 'image_generate') continue;
    const input = item.toolInput;
    if (typeof input?.prompt !== 'string' || !input.prompt.trim()) continue;
    const region = input.editRegion as Record<string, unknown> | undefined;
    const key = JSON.stringify([input.prompt.trim(), input.outputPath, input.title, input.aspectRatio,
      input.referenceArtifactId, input.referenceRevision, region?.x, region?.y, region?.width, region?.height]);
    if (item.status === 'error' && delivered.has(key)) recovered.add(item);
    if (item.status !== 'completed') continue;
    const event = parseArtifactEvent(item.content);
    if (event?.kind === 'image' && event.status === 'ready' && event.validation?.valid !== false) delivered.add(key);
  }
  return recovered;
}

export function createArtifactEventSnapshot(resolved: ResolvedArtifact): ArtifactEventSnapshot {
  const artifact = resolved.artifact;
  return {
    type: 'artifact_event',
    artifactId: artifact.id,
    sessionId: artifact.sessionId,
    turnId: artifact.turnId,
    title: artifact.title,
    kind: artifact.kind,
    status: artifact.status,
    revision: artifact.draftRevision ?? artifact.currentRevision,
    sourcePath: artifact.sourcePath,
    previewPath: resolved.activePath ?? undefined,
    mimeType: artifact.mimeType,
    validation: artifact.validation,
    provenance: artifact.provenance,
    timestamp: artifact.updatedAt,
  };
}

export function serializeArtifactEvent(resolved: ResolvedArtifact): string {
  return `${ARTIFACT_EVENT_PREFIX}${JSON.stringify(createArtifactEventSnapshot(resolved))}`;
}

type ToolEnvelope = { content: { type: string; text?: string }[]; isError?: boolean };

function toolEnvelope(text: string): ToolEnvelope | undefined {
  if (!text.trimStart().startsWith('{')) return undefined;
  try {
    const envelope = JSON.parse(text) as ToolEnvelope;
    return Array.isArray(envelope?.content) ? envelope : undefined;
  } catch { return undefined; }
}

function artifactTextBlock(item: ToolEnvelope['content'][number]): item is { type: 'text'; text: string } {
  return item?.type === 'text' && typeof item.text === 'string' && item.text.trimStart().startsWith(ARTIFACT_EVENT_PREFIX);
}

export function parseArtifactEvent(text: string | undefined): ArtifactEventSnapshot | null {
  if (!text) return null;
  // MCP may serialize a text content block as a JSON tool-result envelope.
  // Decode only a top-level MCP result, not arbitrary JSON strings containing a marker.
  const envelope = toolEnvelope(text);
  if (envelope) {
    if (envelope.isError) return null;
    for (const item of envelope.content) if (artifactTextBlock(item)) {
      const event = parseArtifactEvent(item.text);
      if (event) return event;
    }
    return null;
  }
  const index = text.indexOf(ARTIFACT_EVENT_PREFIX);
  if (index < 0) return null;
  const payload = text.slice(index + ARTIFACT_EVENT_PREFIX.length).trim().split('\n')[0];
  if (!payload) return null;
  try {
    const parsed = JSON.parse(payload) as ArtifactEventSnapshot;
    if (
      parsed?.type !== 'artifact_event'
      || typeof parsed.artifactId !== 'string'
      || typeof parsed.sessionId !== 'string'
      || typeof parsed.title !== 'string'
      || typeof parsed.sourcePath !== 'string'
      || (parsed.previewPath !== undefined && typeof parsed.previewPath !== 'string')
      || (parsed.mimeType !== undefined && typeof parsed.mimeType !== 'string')
    ) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Only rewrite actual artifact cards; arbitrary user text and other IDs remain untouched. */
export function rebindArtifactEvent(text: string | undefined, identities: ReadonlyMap<string, string>, sessionId: string): string | undefined {
  const envelope = text ? toolEnvelope(text) : undefined;
  if (envelope) {
    if (envelope.isError) return text;
    let changed = false;
    const content = envelope.content.map(item => {
      if (!artifactTextBlock(item)) return item;
      const rebound = rebindArtifactEvent(item.text, identities, sessionId);
      if (!rebound || rebound === item.text) return item;
      changed = true;
      return { ...item, text: rebound };
    });
    return changed ? JSON.stringify({ ...envelope, content }) : text;
  }
  const event = parseArtifactEvent(text);
  const artifactId = event ? identities.get(event.artifactId) : undefined;
  if (!text || !event || !artifactId) return text;
  const start = text.indexOf(ARTIFACT_EVENT_PREFIX);
  const end = text.indexOf('\n', start);
  return text.slice(0, start) + ARTIFACT_EVENT_PREFIX + JSON.stringify({ ...event, artifactId, sessionId })
    + (end < 0 ? '' : text.slice(end));
}

export function artifactRevision(descriptor: Pick<ArtifactDescriptor, 'draftRevision' | 'currentRevision'>): string | null {
  return descriptor.draftRevision ?? descriptor.currentRevision;
}
