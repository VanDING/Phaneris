import type { ElectronAPI, Workspace } from '../../shared/types'
import { waitForTransportConnected } from './transport-wait'

export type RemoteWorkspaceTarget = {
  id: string
  url: string
  remoteWorkspaceId: string
  allowInsecureTls?: boolean
}

export type RemoteWorkspaceHealth = 'checking' | 'ok' | 'error'
export type WorkspaceRemoteSettings = NonNullable<Workspace['remoteServer']>

type Prober = Pick<ElectronAPI, 'testRemoteConnection'>
const probes = new WeakMap<Prober, Map<string, Promise<'ok' | 'error'>>>()

export function probeConfiguredRemoteWorkspace(api: Prober, target: RemoteWorkspaceTarget): Promise<'ok' | 'error'> {
  let pending = probes.get(api)
  if (!pending) {
    pending = new Map()
    probes.set(api, pending)
  }
  const key = JSON.stringify([target.id, target.url, target.remoteWorkspaceId, target.allowInsecureTls])
  const existing = pending.get(key)
  if (existing) return existing

  const requests = pending
  const request = Promise.resolve()
    .then(() => api.testRemoteConnection(target.url, undefined, target.allowInsecureTls, target.id))
    .then<'ok' | 'error', 'error'>(result => {
      if (!result.ok || result.needsWorkspace) return 'error'
      if (result.remoteWorkspaces && !result.remoteWorkspaces.some(workspace => workspace.id === target.remoteWorkspaceId)) {
        return 'error'
      }
      return 'ok'
    }, () => 'error')
    .finally(() => requests.delete(key))
  requests.set(key, request)
  return request
}

export async function reconnectRemoteWorkspace(
  api: Pick<ElectronAPI, 'updateWorkspaceRemoteServer' | 'reconnectTransport' | 'getWindowWorkspace'
    | 'getTransportConnectionState' | 'onTransportConnectionStateChanged'>,
  workspaceId: string,
  settings: WorkspaceRemoteSettings,
  selectWorkspace: (workspaceId: string) => void | Promise<void>,
  switchError: string,
): Promise<void> {
  const result = await api.updateWorkspaceRemoteServer(workspaceId, settings)
  if (!result.success) throw new Error(switchError)

  if (await api.getWindowWorkspace() === workspaceId) {
    await api.reconnectTransport()
  } else {
    await selectWorkspace(workspaceId)
    if (await api.getWindowWorkspace() !== workspaceId) throw new Error(switchError)
  }
  const connection = await waitForTransportConnected(api)
  if (connection.mode !== 'remote') throw new Error(switchError)
}
