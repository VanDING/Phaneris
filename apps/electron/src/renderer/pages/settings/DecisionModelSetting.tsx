import { useTranslation } from 'react-i18next'
import { SettingsInput, SettingsMenuSelectRow } from '@/components/settings'
import type { DecisionLayerStatus } from '../../../shared/types'

interface DecisionModelSettingProps {
  preset?: DecisionLayerStatus['presets'][number]
  savedModel?: string
  draft: string
  disabled: boolean
  onChange: (value: string) => void
  onCommit: (value: string) => void
}

export function DecisionModelSetting({ preset, savedModel, draft, disabled, onChange, onCommit }: DecisionModelSettingProps) {
  const { t } = useTranslation()
  const label = t('settings.ai.decisions.model')
  if (preset?.models?.length) {
    return (
      <SettingsMenuSelectRow
        label={label}
        controlWidth="long"
        value={savedModel || preset.defaultModel}
        placeholder={t('settings.ai.decisions.chooseModel')}
        disabled={disabled}
        options={preset.models.map(model => ({ value: model.id, label: model.name, description: model.id }))}
        onValueChange={value => onCommit(value === preset.defaultModel ? '' : value)}
      />
    )
  }
  return (
    <SettingsInput
      inCard
      label={label}
      description={t('settings.ai.decisions.modelDesc')}
      value={draft}
      disabled={disabled}
      onChange={onChange}
      onBlur={() => onCommit(draft)}
      placeholder={preset?.defaultModel}
    />
  )
}
