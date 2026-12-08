import { useState } from 'react'
import { useSetAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { toast } from '@phaneris/ui/ui/toast'
import { fullscreenOverlayOpenAtom } from '@/atoms/overlay'
import { reconnectRemoteWorkspace, type WorkspaceRemoteSettings } from '@/lib/workspace-connections'
import type { Workspace } from '../../shared/types'
import { useRemoteWorkspaceHealth } from './useRemoteWorkspaceHealth'
import { useTransportConnectionState } from './useTransportConnectionState'
import { useWorkspaceIcons } from './useWorkspaceIcon'

export interface WorkspaceSwitcherOptions {
  workspaces: Workspace[]
  activeWorkspaceId: string | null
  onSelect: (workspaceId: string, openInNewWindow?: boolean) => void | Promise<void>
  onWorkspaceCreated?: (workspace: Workspace) => void
  onWorkspaceRemoved?: () => void
  workspaceUnreadMap?: Record<string, boolean>
}

export function useWorkspaceSwitcher(options: WorkspaceSwitcherOptions, open: boolean) {
  const { workspaces, activeWorkspaceId, onSelect, onWorkspaceCreated, onWorkspaceRemoved, workspaceUnreadMap } = options
  const { t } = useTranslation()
  const [creation, setCreation] = useState<{ reconnectTarget?: Workspace } | null>(null)
  const setFullscreenOverlayOpen = useSetAtom(fullscreenOverlayOpenAtom)
  const connectionState = useTransportConnectionState()
  const workspaceIconMap = useWorkspaceIcons(workspaces)
  const health = useRemoteWorkspaceHealth(workspaces, activeWorkspaceId, open)

  function showCreation(reconnectTarget?: Workspace) {
    setCreation({ reconnectTarget })
    setFullscreenOverlayOpen(true)
  }
  function closeCreation() {
    setCreation(null)
    setFullscreenOverlayOpen(false)
  }

  function isRemoteDisconnected(workspaceId: string): boolean {
    if (workspaceId !== activeWorkspaceId) return health.get(workspaceId) === 'error'
    if (connectionState?.mode !== 'remote') return false
    return !['connected', 'connecting', 'idle'].includes(connectionState.status)
  }

  function getDisconnectTooltip(workspaceId: string): string {
    const kind = workspaceId === activeWorkspaceId ? connectionState?.lastError?.kind : undefined
    if (kind === 'auth') return t('toast.authenticationFailed')
    if (kind === 'timeout' || kind === 'network') return t('toast.serverUnreachable')
    return t('toast.disconnected')
  }

  function selectWorkspace(workspace: Workspace, newWindow = false) {
    if (isRemoteDisconnected(workspace.id)) {
      if (workspace.remoteServer) showCreation(workspace)
      return
    }
    void onSelect(workspace.id, newWindow)
  }

  return {
    creation,
    showCreation,
    closeCreation,
    selectedWorkspace: workspaces.find(workspace => workspace.id === activeWorkspaceId),
    hasUnreadInOtherWorkspaces: Boolean(activeWorkspaceId && workspaces.some(
      workspace => workspace.id !== activeWorkspaceId && workspaceUnreadMap?.[workspace.id],
    )),
    workspaceIconMap,
    isRemoteDisconnected,
    getDisconnectTooltip,
    selectWorkspace,
    handleWorkspaceCreated: (workspace: Workspace) => {
      closeCreation()
      toast.success(t('toast.createdWorkspace', { name: workspace.name }))
      onWorkspaceCreated?.(workspace)
      void onSelect(workspace.id)
    },
    handleRemoveWorkspace: async (workspace: Workspace) => {
      if (workspace.id === activeWorkspaceId) {
        toast.error(t('toast.cannotRemoveActiveWorkspace'))
        return
      }
      if (await window.electronAPI.removeWorkspace(workspace.id)) {
        toast.success(t('toast.removedWorkspace', { name: workspace.name }))
        onWorkspaceRemoved?.()
      }
    },
    handleReconnectWorkspace: async (workspaceId: string, remoteServer: WorkspaceRemoteSettings) => {
      await reconnectRemoteWorkspace(window.electronAPI, workspaceId, remoteServer, onSelect, t('toast.failedToSwitchWorkspace'))
      closeCreation()
      toast.success(t('toast.workspaceReconnected'))
    },
  }
}
