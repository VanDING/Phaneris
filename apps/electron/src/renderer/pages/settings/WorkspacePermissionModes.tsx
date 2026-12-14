import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { InlineExpand } from '@phaneris/ui'
import { PERMISSION_MODE_ORDER } from '@phaneris/shared/agent/mode-types'
import { useAvailablePermissionModes } from '@/hooks/useAvailablePermissionModes'
import { SettingsSection, SettingsCard, SettingsMenuSelectRow, SettingsToggle } from '@/components/settings'
import type { PermissionMode, WorkspaceSettings } from '../../../shared/types'
import { useWorkspaceSettingWriter } from './WorkspaceSettingsLoader'

export function WorkspacePermissionModes({ workspaceId, settings }: { workspaceId: string; settings: WorkspaceSettings }) {
  const { t } = useTranslation()
  const { pendingSettings, updateWorkspaceSetting } = useWorkspaceSettingWriter(workspaceId)
  const [permissionMode, setPermissionMode] = useState<PermissionMode>(settings.permissionMode ?? 'ask')
  const [enabledModes, setEnabledModes] = useState<PermissionMode[]>(
    settings.cyclablePermissionModes && settings.cyclablePermissionModes.length >= 2
      ? settings.cyclablePermissionModes : ['safe', 'ask', 'allow-all']
  )
  const [modeCyclingError, setModeCyclingError] = useState<string | null>(null)
  // Guarded is offered only while its decision-model feature is on (or already chosen here)
  const defaultModeOptions = useAvailablePermissionModes(permissionMode)
  const cyclingModeOptions = useAvailablePermissionModes(enabledModes.includes('guarded') ? 'guarded' : undefined)
  const handlePermissionModeChange = useCallback(
    async (newMode: PermissionMode) => {
      if (await updateWorkspaceSetting('permissionMode', newMode)) setPermissionMode(newMode)
    },
    [updateWorkspaceSetting]
  )

  const handleModeToggle = useCallback(
    async (mode: PermissionMode, checked: boolean) => {
      if (!window.electronAPI) return

      // Calculate what the new modes would be
      // Keep the cycle in strictness order (Explore → Ask → Guarded → Execute)
      const newModes = PERMISSION_MODE_ORDER.filter((m) => (m === mode ? checked : enabledModes.includes(m)))

      // Validate: at least 2 modes required
      if (newModes.length < 2) {
        setModeCyclingError(t('settings.workspace.atLeast2Modes'))
        // Auto-dismiss after 2 seconds
        setTimeout(() => {
          setModeCyclingError(null)
        }, 2000)
        return
      }

      setModeCyclingError(null)
      if (await updateWorkspaceSetting('cyclablePermissionModes', newModes)) setEnabledModes(newModes)
    },
    [enabledModes, updateWorkspaceSetting, t]
  )

  const modeLabels: Record<PermissionMode, string> = {
    safe: t("mode.explore"), ask: t("mode.ask"), guarded: t("mode.guarded"), 'allow-all': t("mode.execute"),
  }

  return (
    <>
      {/* Permissions */}
      <SettingsSection title={t("settings.workspace.permissionsSection")}>
        <SettingsCard>
          <SettingsMenuSelectRow
            label={t("settings.workspace.defaultMode")}
            value={permissionMode}
            disabled={pendingSettings.has('permissionMode')}
            onValueChange={(v) => handlePermissionModeChange(v as PermissionMode)}
            options={defaultModeOptions.map(value => ({ value, label: modeLabels[value] }))}
          />
        </SettingsCard>
      </SettingsSection>

      {/* Mode Cycling */}
      <SettingsSection
        title={t("settings.workspace.modeCycling")}
        description={t("settings.workspace.modeCyclingDesc")}
      >
        <SettingsCard>
          {cyclingModeOptions.map((m) => {
            const modeTranslations: Record<PermissionMode, { label: string; desc: string }> = {
              'safe': { label: t("mode.explore"), desc: t("mode.exploreFullDesc") },
              'ask': { label: t("mode.askToEdit"), desc: t("mode.askFullDesc") },
              'guarded': { label: t("mode.guarded"), desc: t("mode.guardedFullDesc") },
              'allow-all': { label: t("mode.execute"), desc: t("mode.executeFullDesc") },
            }
            const isEnabled = enabledModes.includes(m)
            return (
              <SettingsToggle
                key={m}
                label={modeTranslations[m].label}
                description={modeTranslations[m].desc}
                checked={isEnabled}
                  disabled={pendingSettings.has('cyclablePermissionModes')}
                onCheckedChange={(checked) => handleModeToggle(m, checked)}
              />
            )
          })}
        </SettingsCard>
        <InlineExpand isOpen={!!modeCyclingError} className="text-meta text-destructive-text mt-1">
          {modeCyclingError}
        </InlineExpand>
      </SettingsSection>
    </>
  )
}
