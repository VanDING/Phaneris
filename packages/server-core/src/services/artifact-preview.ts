import {
  putArtifactTextPreview,
  listArtifacts,
  resolveFileFormat,
  type ArtifactStorageScope,
  type ResolvedArtifact,
} from '@phaneris/shared/artifacts'
import { existsSync } from 'node:fs'
import { extractOfficeMarkdown } from './office-text'

/** Current product projection; the store remains the sole artifact owner. */
export function sessionArtifactContext(workspaceRootPath: string, sessionId: string) {
  return listArtifacts({ workspaceRootPath }, { sessionId }).map(current => {
    const artifact = current.artifact
    return { id: artifact.id, title: artifact.title, status: artifact.status,
      revision: artifact.draftRevision ?? artifact.currentRevision, path: current.editablePath ?? current.activePath ?? undefined }
  })
}

/** Extract text locally from the artifact revision and cache its Markdown preview. */
export async function renderOfficeArtifactPreview(
  scope: ArtifactStorageScope,
  resolved: ResolvedArtifact,
): Promise<ResolvedArtifact> {
  const isOfficeBinary = resolveFileFormat(resolved.artifact.sourcePath, resolved.artifact.mimeType).preview === 'office-markdown'
  if (!isOfficeBinary) return resolved
  const revision = resolved.artifact.draftRevision ?? resolved.artifact.currentRevision
  if (!revision || !resolved.activePath) {
    throw new Error(`Office artifact ${resolved.artifact.id} has no renderable revision`)
  }
  if (resolved.artifact.previews.some(preview => preview.revision === revision && preview.kind === 'markdown' && preview.path && existsSync(preview.path))) return resolved
  const markdown = await extractOfficeMarkdown(resolved.activePath) || '_No previewable text content._'
  return putArtifactTextPreview(scope, resolved.artifact.id, {
    revision,
    text: `${markdown}\n`,
    kind: 'markdown',
  })
}

/** Structural validation and semantic extraction have different failure modes. */
export async function tryRenderOfficeArtifactPreview(scope: ArtifactStorageScope, inspected: ResolvedArtifact): Promise<ResolvedArtifact> {
  if (!inspected.artifact.validation?.valid) return inspected
  return renderOfficeArtifactPreview(scope, inspected).catch((cause: unknown) => {
    console.warn('[artifacts] Could not extract Office preview', cause)
    return inspected
  })
}
