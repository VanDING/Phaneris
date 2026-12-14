import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { SettingsInlineChoice } from './SettingsInlineChoice'
import { Field, FieldHeader, FieldError, useField } from '@/components/ui/field'
import { cn } from '@/lib/utils'
import { settingsControlWidths, settingsUI, type SettingsControlWidth } from './SettingsUIConstants'
export interface SettingsSelectOption { value: string; label: string; disabled?: boolean; group?: string }
export interface SettingsSelectProps extends React.AriaAttributes {
  id?: string
  label?: string
  description?: string
  value: string
  onValueChange: (value: string) => void
  options: SettingsSelectOption[]
  placeholder?: string
  disabled?: boolean
  loading?: boolean
  error?: string
  className?: string
  inCard?: boolean
  controlWidth?: SettingsControlWidth
}
function SettingsSelectField({ label, description, value, onValueChange, options, placeholder = 'Select...', disabled, loading, error, className, inCard = false, inline, controlWidth = inline || inCard ? 'medium' : undefined, ...aria }: SettingsSelectProps & { inline?: boolean }) {
  const field = useField({ ...aria, description, error })
  const { t } = useTranslation()
  return <Field invalid={error ? true : undefined} data-layout={inline ? 'settings-row' : undefined} className={cn(inline ? 'craft-settings-row flex items-center justify-between' : 'craft-field', inCard ? 'craft-settings-padding' : inline && 'craft-settings-plain', className)}>
    <div className="craft-field-header min-w-0 flex-1"><FieldHeader {...field} label={label} description={description} /><FieldError id={field.errorId}>{error}</FieldError></div>
    <div data-layout={inline ? 'settings-control' : undefined} className={cn('min-w-0 max-w-full', inline && ['settings-choice', settingsUI.controlColumn], controlWidth && settingsControlWidths[controlWidth])}>
      <SettingsInlineChoice {...aria} {...field.controlProps} aria-busy={loading || undefined} className={settingsUI.selectTrigger}
        options={options} value={value} placeholder={placeholder} onValueChange={onValueChange} disabled={disabled || loading} />
      {loading && <p role="status" className="craft-field-description mt-1">{t('common.loading')}</p>}
    </div>
  </Field>
}
export function SettingsSelect(props: SettingsSelectProps) { return <SettingsSelectField {...props} /> }
export interface SettingsSelectRowProps extends SettingsSelectProps { label: string }
export function SettingsSelectRow({ inCard = true, ...props }: SettingsSelectRowProps) { return <SettingsSelectField {...props} inCard={inCard} inline /> }
