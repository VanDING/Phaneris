import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Spinner } from '@phaneris/ui'
import { toast } from '@phaneris/ui/ui/toast'
import type { WorkspaceSettings } from '../../../shared/types'

export function useWorkspaceSettingWriter(activeWorkspaceId: string | null) {
  const { t } = useTranslation()
  const pending = useRef(new Set<keyof WorkspaceSettings>())
  const [pendingSettings, setPendingSettings] = useState(new Set<keyof WorkspaceSettings>())

  // Save workspace setting
  const updateWorkspaceSetting = useCallback(
    async <K extends keyof WorkspaceSettings>(key: K, value: WorkspaceSettings[K]) => {
      if (!activeWorkspaceId || pending.current.has(key)) return false
      pending.current.add(key)
      setPendingSettings(new Set(pending.current))

      try {
        await window.electronAPI.updateWorkspaceSetting(activeWorkspaceId, key, value)
        return true
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error'
        console.error(`Failed to save ${String(key)}:`, error)
        toast.error(t("settings.workspace.failedToSave", { setting: String(key) }), {
          description: message,
        })
        return false
      } finally {
        pending.current.delete(key)
        setPendingSettings(new Set(pending.current))
      }
    },
    [activeWorkspaceId, t]
  )
  return { updateWorkspaceSetting, pendingSettings }
}

export function WorkspaceSettingsLoader({ workspaceId, children }: {
  workspaceId: string
  children: (settings: WorkspaceSettings) => ReactNode
}) {
  const { t } = useTranslation()
  const [attempt, setAttempt] = useState(0)
  const [settings, setSettings] = useState<WorkspaceSettings | null | undefined>()
  useEffect(() => {
    let stale = false
    setSettings(undefined)
    window.electronAPI.getWorkspaceSettings(workspaceId).then(result => {
      if (!stale) setSettings(result ?? null)
    }).catch(() => {
      if (!stale) setSettings(null)
    })
    return () => { stale = true }
  }, [workspaceId, attempt])
  if (settings === undefined) return <Spinner className="mx-auto my-8" />
  if (!settings) return (
    <div role="alert" className="flex gap-3 items-center">
      {t('settings.workspace.loadFailed')}
      <Button variant="outline" onClick={() => setAttempt(n => n + 1)}>{t('common.retry')}</Button>
    </div>
  )
  return children(settings)
}
