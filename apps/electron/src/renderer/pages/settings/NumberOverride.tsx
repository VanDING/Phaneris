import { settingsEscape } from '@/components/settings/settings-escape'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { SettingsRow } from '@/components/settings'

type NumberOverrideProps = {
  label: string
  description: string
  value?: number
  automatic: string
  min: number
  max?: number
  unit?: string
  disabled?: boolean
  onChange: (value?: number) => Promise<boolean>
}

/** An absent value must remain distinct from entering today's default as a hard limit. */
export function NumberOverride({
  label,
  description,
  value,
  automatic,
  min,
  max = Number.MAX_SAFE_INTEGER,
  unit,
  disabled,
  onChange,
}: NumberOverrideProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<string | null>(null)
  const valid = draft !== null && /^\d+$/.test(draft) && Number(draft) >= min && Number(draft) <= max
  const save = async (next?: number) => {
    if (!disabled && (await onChange(next))) setDraft(null)
  }
  return (
    <>
      <SettingsRow label={label} description={description}>
        <Button
          variant="outline"
          aria-expanded={draft !== null}
          disabled={disabled}
          aria-label={label}
          onClick={() => setDraft(value === undefined ? '' : String(value))}
        >
          {value === undefined ? automatic : [value, unit].filter(Boolean).join(' ')}
        </Button>
      </SettingsRow>
      {draft !== null && (
        <form
          className="settings-inline-form"
          {...settingsEscape(() => {
            if (!disabled) setDraft(null)
          })}
          onSubmit={(e) => {
            e.preventDefault()
            if (valid) void save(Number(draft))
          }}
        >
          <label className="flex items-center gap-3">
            <input
              aria-label={label}
              type="number"
              min={min}
              max={max}
              step={1}
              required
              placeholder={max === Number.MAX_SAFE_INTEGER ? '≥ ' + min : min + '–' + max}
              className="craft-field-surface w-40 px-3 py-2"
              value={draft ?? ''}
              disabled={disabled}
              onChange={(e) => setDraft(e.currentTarget.value)}
            />
            {unit}
          </label>
          <Button type="button" variant="ghost" disabled={disabled} onClick={() => setDraft(null)}>
            {t('common.cancel')}
          </Button>
          <Button type="button" variant="ghost" disabled={disabled || value == null} onClick={() => void save()}>
            {t('common.reset')}
          </Button>
          <Button type="submit" disabled={!valid || disabled}>
            {t('common.save')}
          </Button>
        </form>
      )}
    </>
  )
}
