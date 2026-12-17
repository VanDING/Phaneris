import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isDeniedMiniModelId, type CallLlmSettings } from '@config/llm-connections'
import { getModelOptionsForConnection } from '@/lib/ai-model-options'
import { SettingsCard, SettingsMenuSelectRow, SettingsSection } from '@/components/settings'
import type { LlmConnectionWithStatus } from '../../../shared/types'

/** Store account and model atomically even when multiple catalogs share IDs. */
export function UtilityModelSettings({ connections }: { connections: LlmConnectionWithStatus[] }) {
  const { t } = useTranslation()
  const [selection, setSelection] = useState<CallLlmSettings>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => {
    let active = true
    window.electronAPI.getCallLlmSettings().then(value => {
      if (active) setSelection(value)
    }).catch(err => { if (active) setError(String(err)) })
    return () => { active = false }
  }, [])
  const options = connections.flatMap(connection => getModelOptionsForConnection(connection)
    .filter(model => !isDeniedMiniModelId(model.value, connection.piAuthProvider))
    .map(model => ({
      value: JSON.stringify([connection.slug, model.value]),
      label: connection.name + ' · ' + model.label,
      selection: { connectionSlug: connection.slug, model: model.value },
    })))
  const current = selection ? JSON.stringify([selection.connectionSlug, selection.model]) : 'automatic'
  const unavailable = selection && !options.some(item => item.value === current)

  const save = async (value: string) => {
    if (saving) return
    const next = value === 'automatic' ? null : options.find(item => item.value === value)?.selection
    if (next === undefined) return
    setSaving(true)
    setError(undefined)
    try {
      setSelection(await window.electronAPI.setCallLlmSettings(next))
    } catch {
      setError(t('settings.ai.utility.saveFailed'))
    } finally { setSaving(false) }
  }

  return (
    <div data-ai-settings-section="utility">
      <SettingsSection title={t('settings.ai.utility.title')}>
        <SettingsCard>
          <SettingsMenuSelectRow
            label={t('settings.ai.utility.model')}
            controlWidth="long"
            description={t('settings.ai.utility.modelDescription')}
            value={current}
            disabled={saving || selection === undefined || (!options.length && !selection)}
            menuWidth={384}
            onValueChange={value => void save(value)}
            options={[
              { value: 'automatic', label: t('settings.ai.utility.automatic') },
              ...(unavailable ? [{ value: current, label: selection.connectionSlug + ' · ' + selection.model }] : []),
              ...options,
            ]}
          />
          {unavailable && <p role="alert" className="px-4 pb-4 text-meta text-destructive">{t('settings.ai.utility.unavailable')}</p>}
          {error && <p role="alert" className="px-4 pb-4 text-meta text-destructive">{error}</p>}
        </SettingsCard>
      </SettingsSection>
    </div>
  )
}
