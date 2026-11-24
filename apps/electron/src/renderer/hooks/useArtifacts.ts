import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AcceptArtifactResult,
  ApplyArtifactDraftInput,
  ArtifactListFilter,
  ResolvedArtifact,
} from '@phaneris/shared/artifacts/browser'

function upsertArtifact(previous: ResolvedArtifact[], next: ResolvedArtifact): ResolvedArtifact[] {
  const found = previous.some(({ artifact }) => artifact.id === next.artifact.id)
  return (found
    ? previous.map((candidate) => candidate.artifact.id === next.artifact.id ? next : candidate)
    : [next, ...previous]
  ).sort((left, right) => right.artifact.updatedAt - left.artifact.updatedAt)
}

const EMPTY: ResolvedArtifact[] = []

export function useArtifacts(workspaceId: string | null, sessionId?: string, artifactId?: string, revision?: string) {
  const scope = useMemo(() => ({ workspaceId, sessionId, artifactId, revision }), [workspaceId, sessionId, artifactId, revision])
  const request = useRef(0)
  const activeScope = useRef<typeof scope | null>(null)
  const [view, setView] = useState<{ scope: typeof scope; artifacts: ResolvedArtifact[]; error: string | null }>()

  const refresh = useCallback(async () => {
    if (activeScope.current !== scope) return
    const sequence = ++request.current
    if (!workspaceId) {
      setView({ scope, artifacts: EMPTY, error: null })
      return
    }
    try {
      const filter: ArtifactListFilter | undefined = sessionId ? { sessionId } : undefined
      const artifacts = artifactId
        ? [await window.electronAPI.getArtifact(workspaceId, artifactId, revision, sessionId)]
        : await window.electronAPI.listArtifacts(workspaceId, filter)
      if (activeScope.current === scope && request.current === sequence) setView({ scope, artifacts, error: null })
    } catch (cause) {
      if (activeScope.current === scope && request.current === sequence) {
        setView(previous => ({ scope, artifacts: previous?.scope === scope ? previous.artifacts : EMPTY,
          error: cause instanceof Error ? cause.message : 'Failed to load artifacts' }))
      }
    }
  }, [artifactId, revision, scope, sessionId, workspaceId])

  useEffect(() => {
    activeScope.current = scope
    void refresh()
    const off = workspaceId && window.electronAPI.onArtifactsChanged((changedWorkspaceId, changedSessionId, changedArtifactId) => {
      if (changedWorkspaceId !== workspaceId) return
      if (sessionId && changedSessionId && sessionId !== changedSessionId) return
      if (artifactId && changedArtifactId && artifactId !== changedArtifactId) return
      void refresh()
    })
    return () => { activeScope.current = null; if (off) off() }
  }, [artifactId, refresh, scope, sessionId, workspaceId])

  const publish = useCallback((result: ResolvedArtifact) => {
    if (activeScope.current !== scope) return
    if (revision && result.viewedRevision !== revision) {
      void refresh()
      return
    }
    setView(previous => previous?.scope !== scope ? previous
      : { ...previous, artifacts: upsertArtifact(previous.artifacts, result) })
  }, [refresh, revision, scope])

  const run = useCallback(async (
    operation: () => Promise<ResolvedArtifact>,
  ): Promise<ResolvedArtifact> => {
    const result = await operation()
    publish(result)
    return result
  }, [publish])

  const apply = useCallback((artifactId: string, input: ApplyArtifactDraftInput) => {
    if (!workspaceId) return Promise.reject(new Error('No active workspace'))
    return run(() => window.electronAPI.applyArtifact(workspaceId, artifactId, input))
  }, [run, workspaceId])

  const submit = useCallback((artifactId: string, expectedRevision?: string, leaseId?: string) => {
    if (!workspaceId) return Promise.reject(new Error('No active workspace'))
    return run(
      () => window.electronAPI.submitArtifact(workspaceId, artifactId, expectedRevision, leaseId),
    )
  }, [run, workspaceId])

  const revise = useCallback((artifactId: string) => {
    if (!workspaceId) return Promise.reject(new Error('No active workspace'))
    return run(() => window.electronAPI.reviseArtifact(workspaceId, artifactId))
  }, [run, workspaceId])

  const accept = useCallback(async (artifactId: string, expectedRevision: string): Promise<AcceptArtifactResult> => {
    if (!workspaceId) throw new Error('No active workspace')
    const result = await window.electronAPI.acceptArtifact(workspaceId, artifactId, expectedRevision)
    publish(result.artifact)
    return result
  }, [publish, workspaceId])

  const discard = useCallback((artifactId: string) => {
    if (!workspaceId) return Promise.reject(new Error('No active workspace'))
    return run(() => window.electronAPI.discardArtifact(workspaceId, artifactId))
  }, [run, workspaceId])

  const acquireLease = useCallback((artifactId: string, durationMs?: number) => {
    if (!workspaceId) return Promise.reject(new Error('No active workspace'))
    return run(
      () => window.electronAPI.acquireArtifactLease(workspaceId, artifactId, 'user', durationMs),
    )
  }, [run, workspaceId])

  return {
    artifacts: view?.scope === scope ? view.artifacts : EMPTY,
    isLoading: view?.scope !== scope,
    error: view?.scope === scope ? view.error : null,
    refresh,
    apply,
    submit,
    revise,
    accept,
    discard,
    acquireLease,
  }
}
