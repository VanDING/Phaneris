import { useEffect, useState } from 'react'
import type { Workspace } from '../../shared/types'
import {
  probeConfiguredRemoteWorkspace,
  type RemoteWorkspaceHealth,
  type RemoteWorkspaceTarget,
} from '@/lib/workspace-connections'

export function useRemoteWorkspaceHealth(workspaces: Workspace[], activeWorkspaceId: string | null, open: boolean) {
  const targets = workspaces.flatMap(({ id, remoteServer }) =>
    id !== activeWorkspaceId && remoteServer ? [{
      id,
      url: remoteServer.url,
      remoteWorkspaceId: remoteServer.remoteWorkspaceId,
      allowInsecureTls: remoteServer.allowInsecureTls,
    }] : [],
  )
  const targetKey = JSON.stringify(targets)
  const [health, setHealth] = useState<Map<string, RemoteWorkspaceHealth>>(new Map())

  useEffect(() => {
    if (!open) return

    const abort = new AbortController()
    const checks = JSON.parse(targetKey) as RemoteWorkspaceTarget[]
    setHealth(new Map(checks.map(target => [target.id, 'checking'])))
    for (const target of checks) {
      void probeConfiguredRemoteWorkspace(window.electronAPI, target).then(status => {
        if (!abort.signal.aborted) setHealth(previous => new Map(previous).set(target.id, status))
      })
    }
    return () => abort.abort()
  }, [open, targetKey])

  return health
}
