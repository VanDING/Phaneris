import { RPC_CHANNELS } from '@phaneris/shared/protocol'
import {
  acceptArtifact,
  accessArtifactDraftRecovery,
  acquireArtifactLease,
  applyArtifactDraft,
  createArtifactDraft,
  discardArtifact,
  getArtifact,
  inspectArtifact,
  listArtifacts,
  releaseArtifactLease,
  registerCurrentArtifact,
  reviseArtifact,
  saveArtifactCopy,
  submitArtifact,
  type ApplyArtifactDraftInput,
  type ArtifactListFilter,
  type ArtifactDescriptor,
  type ArtifactDraftRecovery,
  type ArtifactStorageScope,
  type CreateArtifactDraftInput,
  type RegisterCurrentArtifactInput,
} from '@phaneris/shared/artifacts'
import { getWorkspaceByNameOrId } from '@phaneris/shared/config/workspace-selection';
import { resolveSessionWorkingDirectory } from '@phaneris/shared/sessions'
import { getWorkspaceAllowedDirs } from '@phaneris/server-core/handlers'
import { pushTyped, type RpcServer } from '@phaneris/server-core/transport'
import type { HandlerDeps } from '../handler-deps'
import { tryRenderOfficeArtifactPreview } from '../../services/artifact-preview'

export const HANDLED_CHANNELS = [
  RPC_CHANNELS.artifacts.LIST,
  RPC_CHANNELS.artifacts.GET,
  RPC_CHANNELS.artifacts.REGISTER_CURRENT,
  RPC_CHANNELS.artifacts.CREATE,
  RPC_CHANNELS.artifacts.APPLY,
  RPC_CHANNELS.artifacts.INSPECT,
  RPC_CHANNELS.artifacts.SUBMIT,
  RPC_CHANNELS.artifacts.REVISE,
  RPC_CHANNELS.artifacts.ACCEPT,
  RPC_CHANNELS.artifacts.SAVE_COPY,
  RPC_CHANNELS.artifacts.DISCARD,
  RPC_CHANNELS.artifacts.ACQUIRE_LEASE,
  RPC_CHANNELS.artifacts.DRAFT_RECOVERY,
  RPC_CHANNELS.artifacts.RELEASE_LEASE,
] as const

function workspaceRoot(workspaceId: string): string {
  const workspace = getWorkspaceByNameOrId(workspaceId)
  if (!workspace) throw new Error(`Workspace not found: ${workspaceId}`)
  return workspace.rootPath
}

function scopeForSession(deps: HandlerDeps, workspaceId: string, sessionId: string): ArtifactStorageScope {
  const rootPath = workspaceRoot(workspaceId)
  const session = deps.sessionManager.getSessions(workspaceId).find((candidate) => candidate.id === sessionId)
  if (!session) throw new Error(`Artifact session not found in workspace: ${sessionId}`)
  const contentRootPath = resolveSessionWorkingDirectory(rootPath, sessionId, session.workingDirectory)
  return {
    workspaceRootPath: rootPath,
    workspaceId,
    contentRootPath,
    allowedRoots: [...getWorkspaceAllowedDirs(workspaceId), contentRootPath],
  }
}

function scopeForArtifact(deps: HandlerDeps, workspaceId: string, artifactId: string): ArtifactStorageScope {
  const rootPath = workspaceRoot(workspaceId)
  const existing = getArtifact({ workspaceRootPath: rootPath }, artifactId)
  return scopeForSession(deps, workspaceId, existing.artifact.sessionId)
}

export function registerArtifactHandlers(server: RpcServer, deps: HandlerDeps): void {
  const broadcastChanged = (server: RpcServer, workspaceId: string, artifact: ArtifactDescriptor) => {
    deps.sessionManager.notifyAssistantMaterialChanged?.(workspaceId,artifact.sessionId)
    pushTyped(server,RPC_CHANNELS.artifacts.CHANGED,{to:'workspace',workspaceId},workspaceId,artifact.sessionId,artifact.id)
  }
  server.handle(RPC_CHANNELS.artifacts.LIST, async (_ctx, workspaceId: string, filter?: ArtifactListFilter) => {
    await deps.sessionManager.waitForInit()
    // Some transports preserve an omitted optional positional argument as
    // `null`; normalize at the RPC boundary before the domain filter reads it.
    return listArtifacts({ workspaceRootPath: workspaceRoot(workspaceId) }, filter ?? {})
  })

  server.handle(RPC_CHANNELS.artifacts.GET, async (ctx, workspaceId: string, artifactId: string, revision?: string, sessionId?: string) => {
    if (ctx.workspaceId && ctx.workspaceId !== workspaceId) throw new Error('File revision belongs to another workspace')
    return getArtifact({ workspaceRootPath: workspaceRoot(workspaceId) }, artifactId, revision ?? undefined, sessionId ?? undefined)
  })

  server.handle(RPC_CHANNELS.artifacts.REGISTER_CURRENT, async (
    _ctx,
    workspaceId: string,
    input: RegisterCurrentArtifactInput,
  ) => {
    await deps.sessionManager.waitForInit()
    const scope = scopeForSession(deps, workspaceId, input.sessionId)
    const registered = registerCurrentArtifact(scope, input)
    // Explicitly register an existing deliverable. Readers resolve existing
    // files and revisions without using this producer operation.
    broadcastChanged(server, workspaceId, registered.artifact)
    return registered
  })

  server.handle(RPC_CHANNELS.artifacts.CREATE, async (_ctx, workspaceId: string, input: CreateArtifactDraftInput) => {
    await deps.sessionManager.waitForInit()
    const artifact = createArtifactDraft(scopeForSession(deps, workspaceId, input.sessionId), input)
    broadcastChanged(server, workspaceId, artifact.artifact)
    return artifact
  })

  server.handle(RPC_CHANNELS.artifacts.APPLY, async (
    _ctx,
    workspaceId: string,
    artifactId: string,
    input: ApplyArtifactDraftInput,
  ) => {
    const artifact = applyArtifactDraft(scopeForArtifact(deps, workspaceId, artifactId), artifactId, input)
    broadcastChanged(server, workspaceId, artifact.artifact)
    return artifact
  })

  server.handle(RPC_CHANNELS.artifacts.INSPECT, async (
    _ctx,
    workspaceId: string,
    artifactId: string,
    leaseId?: string,
  ) => {
    const scope = scopeForArtifact(deps, workspaceId, artifactId)
    const inspected = inspectArtifact(scope, artifactId, { leaseId })
    const artifact = await tryRenderOfficeArtifactPreview(scope, inspected)
    broadcastChanged(server, workspaceId, artifact.artifact)
    return artifact
  })

  server.handle(RPC_CHANNELS.artifacts.SUBMIT, async (
    _ctx,
    workspaceId: string,
    artifactId: string,
    expectedRevision?: string,
    leaseId?: string,
  ) => {
    const scope = scopeForArtifact(deps, workspaceId, artifactId)
    const inspected = inspectArtifact(scope, artifactId, { leaseId })
    await tryRenderOfficeArtifactPreview(scope, inspected)
    const artifact = submitArtifact(scope, artifactId, { expectedRevision: expectedRevision ?? inspected.artifact.draftRevision ?? undefined, leaseId })
    broadcastChanged(server, workspaceId, artifact.artifact)
    return artifact
  })

  server.handle(RPC_CHANNELS.artifacts.REVISE, async (_ctx, workspaceId: string, artifactId: string) => {
    const artifact = reviseArtifact(scopeForArtifact(deps, workspaceId, artifactId), artifactId)
    broadcastChanged(server, workspaceId, artifact.artifact)
    return artifact
  })

  server.handle(RPC_CHANNELS.artifacts.ACCEPT, async (_ctx, workspaceId: string, artifactId: string, expectedRevision: string) => {
    if (typeof expectedRevision !== 'string' || !expectedRevision) throw new Error('Reviewed Artifact revision is required')
    const scope = scopeForArtifact(deps, workspaceId, artifactId)
    const result = acceptArtifact(scope, artifactId, undefined, expectedRevision)
    if (result.reason !== 'revision-changed') broadcastChanged(server, workspaceId, result.artifact.artifact)
    return result
  })

  server.handle(RPC_CHANNELS.artifacts.SAVE_COPY, async (_ctx, workspaceId: string, artifactId: string, revision: string, name: string) => {
    if (typeof revision !== 'string' || !revision || typeof name !== 'string') throw new Error('Reviewed revision and file name are required')
    return saveArtifactCopy(scopeForArtifact(deps, workspaceId, artifactId), artifactId, revision, name)
  })

  server.handle(RPC_CHANNELS.artifacts.DISCARD, async (_ctx, workspaceId: string, artifactId: string) => {
    const artifact = discardArtifact(scopeForArtifact(deps, workspaceId, artifactId), artifactId)
    broadcastChanged(server, workspaceId, artifact.artifact)
    return artifact
  })

  server.handle(RPC_CHANNELS.artifacts.ACQUIRE_LEASE, async (
    _ctx,
    workspaceId: string,
    artifactId: string,
    owner: 'agent' | 'user',
    durationMs?: number,
  ) => {
    const scope = scopeForArtifact(deps, workspaceId, artifactId)
    const artifact = acquireArtifactLease(scope, artifactId, owner, durationMs)
    broadcastChanged(server, workspaceId, artifact.artifact)
    return artifact
  })

  server.handle(RPC_CHANNELS.artifacts.RELEASE_LEASE, async (
    _ctx,
    workspaceId: string,
    artifactId: string,
    leaseId: string,
  ) => {
    const scope = scopeForArtifact(deps, workspaceId, artifactId)
    const artifact = releaseArtifactLease(scope, artifactId, leaseId)
    broadcastChanged(server, workspaceId, artifact.artifact)
    return artifact
  })

  server.handle(RPC_CHANNELS.artifacts.DRAFT_RECOVERY, async (
    _ctx, workspaceId: string, sessionId: string, artifactId: string, leaseId: string, update?: ArtifactDraftRecovery | null,
  ) => {
    return accessArtifactDraftRecovery({ workspaceRootPath: workspaceRoot(workspaceId), sessionId }, artifactId, leaseId, update)
  })
}
