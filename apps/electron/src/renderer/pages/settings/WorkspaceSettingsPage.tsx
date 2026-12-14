import { InlineSettingsFlow } from '@/components/settings/SettingsFlow'
import { useDirectoryPicker } from '@/hooks/useDirectoryPicker'
import { ServerDirectoryBrowser } from '@/components/ServerDirectoryBrowser'
import { NumberOverride } from './NumberOverride'
import { SettingsHeading } from './SettingsHeading'
import { useWorkspaceSettingWriter } from './WorkspaceSettingsLoader'
import * as React from 'react'
import { useState, useEffect, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { WorkspaceMemorySettings } from '@/components/settings/WorkspaceMemorySettings'
import { AssistantBranchSettings } from '@/components/settings/AssistantBranchSettings'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { ScrollArea } from '@/components/ui/scroll-area'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { useAppShellContext } from '@/context/AppShellContext'
import { cn } from '@/lib/utils'
import { routes } from '@/lib/navigate'
import { Button, Spinner, Stack } from '@phaneris/ui'
import { InlineRename } from './InlineRename'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import { toast } from '@phaneris/ui/ui/toast'

import {
  SettingsSection,
  SettingsCard,
  SettingsRow,
  SettingsToggle,
} from '@/components/settings'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'workspace',
}

// ============================================
// Main Component
// ============================================

export default function WorkspaceSettingsPage() {
  const { activeWorkspaceId } = useAppShellContext()
  return <WorkspaceSettings key={activeWorkspaceId} />
}

function WorkspaceSettings() {
  const { t } = useTranslation()
  const { activeWorkspaceId, onRefreshWorkspaces } = useAppShellContext()
  const { updateWorkspaceSetting, pendingSettings } = useWorkspaceSettingWriter(activeWorkspaceId)

  // Workspace settings state
  const [wsName, setWsName] = useState('')
  const [wsNameEditing, setWsNameEditing] = useState('')
  const [renameDialogOpen, setRenameDialogOpen] = useState(false)
  const [wsIconUrl, setWsIconUrl] = useState<string | null>(null)
  const [isUploadingIcon, setIsUploadingIcon] = useState(false)
  const [concurrency, setConcurrency] = useState<number>()
  const [defaultConcurrency, setDefaultConcurrency] = useState<number>()
  const [workingDirectory, setWorkingDirectory] = useState('')
  const handleWorkingDirectorySelected = useCallback(async (selectedPath: string) => {
    const saved = await updateWorkspaceSetting('workingDirectory', selectedPath)
    if (saved) {
      setWorkingDirectory(selectedPath)
    }
  }, [updateWorkspaceSetting])

  const {
    pickDirectory: handleChangeWorkingDirectory,
    showServerBrowser: showWdBrowser,
    serverBrowserMode: wdBrowserMode,
    cancelServerBrowser: cancelWdBrowser,
    confirmServerBrowser: confirmWdBrowser,
  } = useDirectoryPicker(handleWorkingDirectorySelected)

  const handleClearWorkingDirectory = useCallback(async () => {
    if (!window.electronAPI) return

    const saved = await updateWorkspaceSetting('workingDirectory', undefined)
    if (saved) {
      setWorkingDirectory('')
    }
  }, [updateWorkspaceSetting])
  const [localMcpEnabled, setLocalMcpEnabled] = useState(true)
  const [isLoadingWorkspace, setIsLoadingWorkspace] = useState(true)
  const [readFailed, setReadFailed] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)

  // Load workspace settings when active workspace changes
  useEffect(() => {
    let cancelled = false
    const loadWorkspaceSettings = async () => {
      if (!window.electronAPI || !activeWorkspaceId) {
        setIsLoadingWorkspace(false)
        return
      }

      setIsLoadingWorkspace(true)
      setReadFailed(false)
      try {
        const settings = await window.electronAPI.getWorkspaceSettings(activeWorkspaceId)
        if (cancelled) return
        if (!settings) throw new Error('Workspace settings unavailable')
        setWsName(settings.name || '')
        setWorkingDirectory(settings.workingDirectory ?? '')
        setWsNameEditing(settings.name || '')
        setConcurrency(settings.assistantTaskConcurrency)
        setDefaultConcurrency(settings.assistantTaskConcurrencyDefault)
        setLocalMcpEnabled(settings.localMcpEnabled ?? true)

        // Try to load workspace icon (check common extensions)
        const ICON_EXTENSIONS = ['png', 'jpg', 'jpeg', 'svg', 'webp', 'gif']
        let iconFound = false
        for (const ext of ICON_EXTENSIONS) {
          try {
            const iconData = await window.electronAPI.readWorkspaceImage(activeWorkspaceId, `./icon.${ext}`)
            if (cancelled) return
            // IPC returns null for missing files - continue to next extension
            if (!iconData) {
              continue
            }
            // For SVG, wrap in data URL
            if (ext === 'svg' && !iconData.startsWith('data:')) {
              setWsIconUrl(`data:image/svg+xml;base64,${btoa(iconData)}`)
            } else {
              setWsIconUrl(iconData)
            }
            iconFound = true
            break
          } catch {
            // Icon not found with this extension, try next
          }
        }
        if (!iconFound) {
          setWsIconUrl(null)
        }
      } catch (error) {
        if (!cancelled) setReadFailed(true)
        console.error('Failed to load workspace settings:', error)
      } finally {
        if (!cancelled) setIsLoadingWorkspace(false)
      }
    }

    void loadWorkspaceSettings()
    return () => { cancelled = true }
  }, [activeWorkspaceId, loadAttempt])

  // Workspace icon upload handler
  const handleIconUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !activeWorkspaceId || !window.electronAPI) return

    // Validate file type
    const validTypes = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp', 'image/gif']
    if (!validTypes.includes(file.type)) {
      console.error('Invalid file type:', file.type)
      return
    }

    setIsUploadingIcon(true)
    try {
      // Read file as base64
      const buffer = await file.arrayBuffer()
      const base64 = btoa(
        new Uint8Array(buffer).reduce((data, byte) => data + String.fromCharCode(byte), '')
      )

      // Determine extension from mime type
      const extMap: Record<string, string> = {
        'image/png': 'png',
        'image/jpeg': 'jpg',
        'image/svg+xml': 'svg',
        'image/webp': 'webp',
        'image/gif': 'gif',
      }
      const ext = extMap[file.type] || 'png'

      // Upload to workspace
      await window.electronAPI.writeWorkspaceImage(activeWorkspaceId, `./icon.${ext}`, base64, file.type)

      // Reload the icon locally for settings display
      const iconData = await window.electronAPI.readWorkspaceImage(activeWorkspaceId, `./icon.${ext}`)
      if (iconData) {
        if (ext === 'svg' && !iconData.startsWith('data:')) {
          setWsIconUrl(`data:image/svg+xml;base64,${btoa(iconData)}`)
        } else {
          setWsIconUrl(iconData)
        }
      }

      // Refresh workspaces to update sidebar icon
      onRefreshWorkspaces?.()
    } catch (error) {
      console.error('Failed to upload icon:', error)
    } finally {
      setIsUploadingIcon(false)
      // Reset the input so the same file can be selected again
      e.target.value = ''
    }
  }, [activeWorkspaceId, onRefreshWorkspaces])

  // Workspace settings handlers
  const handleLocalMcpEnabledChange = useCallback(
    async (enabled: boolean) => {
      if (await updateWorkspaceSetting('localMcpEnabled', enabled)) setLocalMcpEnabled(enabled)
    },
    [updateWorkspaceSetting]
  )


  // Show empty state if no workspace is active
  if (!activeWorkspaceId) {
    return (
      <div className="h-full flex flex-col">
        <PanelHeader title={t("settings.workspace.workspaceSettings")} actions={<HeaderMenu route={routes.view.settings('workspace')} helpFeature="workspaces" />} />
        <div className="flex-1 flex items-center justify-center">
          <p className="text-body text-text-secondary">{t("settings.workspace.noWorkspaceSelected")}</p>
        </div>
      </div>
    )
  }

  // Show loading state
  if (isLoadingWorkspace) {
    return (
      <div className="h-full flex flex-col">
        <PanelHeader title={t("settings.workspace.workspaceSettings")} actions={<HeaderMenu route={routes.view.settings('workspace')} helpFeature="workspaces" />} />
        <div className="flex-1 flex items-center justify-center">
          <Spinner className="text-text-secondary" />
        </div>
      </div>
    )
  }

  if (readFailed) {
    return (
      <div className="flex h-full flex-col">
        <PanelHeader title={t('settings.workspace.workspaceSettings')} />
        <Stack align="center" className="flex-1 justify-center p-4">
          <p role="alert" className="text-body text-text-secondary">{t('settings.workspace.loadFailed')}</p>
          <Button variant="outline" onClick={() => setLoadAttempt(attempt => attempt + 1)}>{t('common.retry')}</Button>
        </Stack>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col">
      <PanelHeader actions={<HeaderMenu route={routes.view.settings('workspace')} helpFeature="workspaces" />} />
      <div className="flex-1 min-h-0">
        <ScrollArea className="h-full" viewportClassName="mask-fade-y">
          <div className="settings-page-body">
            <SettingsHeading page="workspace" />
            <div className="space-y-8">
              <div data-setting="settings.workspace.workspaceInfo">
                <SettingsCard>
                  {renameDialogOpen ? (
                    <InlineRename
                      open={renameDialogOpen}
                      onOpenChange={setRenameDialogOpen}
                      title={t("settings.workspace.renameWorkspace")}
                      value={wsNameEditing}
                      onValueChange={setWsNameEditing}
                      onSubmit={async () => {
                        const newName = wsNameEditing.trim()
                        if (newName && newName !== wsName) {
                          if (!(await updateWorkspaceSetting('name', newName))) return
                          setWsName(newName)
                          onRefreshWorkspaces?.()
                        }
                        setRenameDialogOpen(false)
                      }}
                      placeholder={t("settings.workspace.enterWorkspaceName")}
                    />
                  ) : (
                  <SettingsRow
                    label={t("common.name")}
                    description={wsName || t("settings.workspace.untitled")}
                    action={
                      <Button variant="outline" size="sm"
                        onClick={() => {
                          setWsNameEditing(wsName)
                          setRenameDialogOpen(true)
                        }}
                      >
                        {t("common.edit")}
                      </Button>
                    }
                  />
                  )}
                  <SettingsRow
                    label={t("settings.workspace.icon")}
                    action={
                      <Button asChild variant="outline" size="sm" className={cn('cursor-pointer focus-within:outline-2 focus-within:outline-ring', isUploadingIcon && 'opacity-50')}>
                        <label>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif"
                            onChange={handleIconUpload}
                            className="sr-only"
                            disabled={isUploadingIcon}
                          />
                          {isUploadingIcon ? t("common.uploading") : t("common.change")}
                        </label>
                      </Button>
                    }
                  >
                    <div
                      className={cn(
                        'w-6 h-6 rounded-full overflow-hidden bg-foreground/5 flex items-center justify-center',
                        'ring-1 ring-border/50'
                      )}
                    >
                      {isUploadingIcon ? (
                        <Spinner className="text-text-secondary text-micro" />
                      ) : wsIconUrl ? (
                        <img src={wsIconUrl} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-meta font-medium text-text-secondary">
                          {wsName?.charAt(0)?.toUpperCase() || 'W'}
                        </span>
                      )}
                    </div>
                  </SettingsRow>
                  <SettingsRow
                    label={t("settings.workspace.defaultWorkingDir")}
                    description={workingDirectory ? <span className="select-text">{workingDirectory}</span> : t("settings.workspace.defaultWorkingDirDesc")}
                    action={
                      <div className="flex items-center gap-2">
                        {workingDirectory && (
                          <Button variant="outline" size="sm"
                            onClick={handleClearWorkingDirectory}
                            disabled={pendingSettings.has('workingDirectory')}
                          >
                            {t("common.clear")}
                          </Button>
                        )}
                        <Button variant="outline" size="sm"
                          onClick={handleChangeWorkingDirectory}
                          disabled={pendingSettings.has('workingDirectory')}
                        >
                          {t('settings.general.chooseDirectory')}
                        </Button>
                      </div>
                    }
                  />
                </SettingsCard>
                <InlineSettingsFlow.Provider value={true}>
                <ServerDirectoryBrowser
                  open={showWdBrowser}
                  mode={wdBrowserMode}
                  onSelect={confirmWdBrowser}
                  onCancel={cancelWdBrowser}
                  initialPath={workingDirectory || undefined}
                />
                </InlineSettingsFlow.Provider>
              </div>
              <WorkspaceMemorySettings key={`memory:${activeWorkspaceId}`} workspaceId={activeWorkspaceId}>
                {defaultConcurrency !== undefined && (
                  <NumberOverride
                    label={t('settings.extra.concurrency')}
                    description={t('settings.extra.queue')}
                    min={1}
                    value={concurrency}
                    automatic={t('settings.extra.defaultLimit', { limit: defaultConcurrency })}
                    disabled={pendingSettings.has('assistantTaskConcurrency')}
                    onChange={async value => {
                      const saved = await updateWorkspaceSetting('assistantTaskConcurrency', value)
                      if (saved) setConcurrency(value)
                      return saved
                    }}
                  />
                )}
                <AssistantBranchSettings key={activeWorkspaceId} workspaceId={activeWorkspaceId} />
              </WorkspaceMemorySettings>

              {/* Advanced */}
              <SettingsSection title={t("settings.workspace.advanced")}>
                <SettingsCard>
                  <SettingsToggle
                    label={t("settings.workspace.localMcpServers")}
                    description={t("settings.workspace.localMcpServersDesc")}
                    checked={localMcpEnabled}
                    disabled={pendingSettings.has('localMcpEnabled')}
                    onCheckedChange={handleLocalMcpEnabledChange}
                  />
                </SettingsCard>
              </SettingsSection>
            </div>
          </div>
        </ScrollArea>
      </div>
    </div>
  )
}
