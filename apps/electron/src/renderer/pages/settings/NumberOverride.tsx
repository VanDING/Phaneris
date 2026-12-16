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
  const [saving, setSaving] = useState(false)
  const current = value === undefined ? '' : String(value)
  const dirty = draft !== null && draft !== current
  const locked = disabled || saving
  const save = async (next?: number) => {
    if (locked) return
    setSaving(true)
    try {
      if (await onChange(next)) setDraft(null)
    } finally {
      setSaving(false)
    }
  }
  return (
    <SettingsRow label={label} description={description}>
      <form
        className="flex max-w-full flex-wrap items-center gap-2"
        {...settingsEscape(() => {
          if (!locked) setDraft(null)
        })}
        onSubmit={(event) => {
          event.preventDefault()
          if (dirty) void save(draft === '' ? undefined : Number(draft))
        }}
      >
        <label className="flex min-w-0 items-center gap-2 text-label text-text-secondary">
          <input
            aria-label={label}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            step={1}
            placeholder={automatic}
            className="craft-field-surface h-9 w-32 min-w-0 px-2 text-body tabular-nums text-foreground invalid:border-destructive"
            value={draft ?? current}
            disabled={locked}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
          {unit}
        </label>
        <Button size="sm" type="submit" disabled={!dirty || locked}>
          {t('common.save')}
        </Button>
        <Button
          size="sm"
          type="button"
          variant="ghost"
          disabled={locked || (value == null && !dirty)}
          onClick={() => (value == null ? setDraft(null) : void save())}
        >
          {t('common.reset')}
        </Button>
      </form>
    </SettingsRow>
  )
}
