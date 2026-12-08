import { describe, expect, it, mock } from 'bun:test'
import type { TransportConnectionState } from '../../../shared/types'
import { probeConfiguredRemoteWorkspace, reconnectRemoteWorkspace } from '../workspace-connections'

describe('configured remote workspaces', () => {
  const target = { id: 'saved', url: 'wss://remote.example.test', remoteWorkspaceId: 'remote-id' }

  it('shares pending probes and checks access to the specific saved workspace', async () => {
    const api = { testRemoteConnection: mock(async () => ({ ok: true, remoteWorkspaces: [{ id: 'different', name: 'Different' }] })) }
    const first = probeConfiguredRemoteWorkspace(api, target)
    const second = probeConfiguredRemoteWorkspace(api, target)
    expect(first).toBe(second)
    expect(await second).toBe('error')
    expect(api.testRemoteConnection).toHaveBeenCalledTimes(1)
    expect(api.testRemoteConnection).toHaveBeenCalledWith(target.url, undefined, undefined, target.id)
    expect(await probeConfiguredRemoteWorkspace(api, { ...target, remoteWorkspaceId: 'different' })).toBe('ok')
  })

  it('reports a failed reconnect when the window stays on the previous workspace', async () => {
    const api = {
      updateWorkspaceRemoteServer: mock(async () => ({ success: true })),
      getWindowWorkspace: mock(async () => 'current'),
      getTransportConnectionState: mock(async (): Promise<TransportConnectionState> => ({
        mode: 'remote', status: 'connected', url: target.url, attempt: 0, updatedAt: 1,
      })),
      onTransportConnectionStateChanged: mock(() => () => {}),
      reconnectTransport: mock(async () => undefined),
    }
    const select = mock(async () => {})
    await expect(reconnectRemoteWorkspace(api, target.id, target, select, 'Could not switch'))
      .rejects.toThrow('Could not switch')
    expect(select).toHaveBeenCalledWith(target.id)
    expect(api.getTransportConnectionState).not.toHaveBeenCalled()
  })
})
