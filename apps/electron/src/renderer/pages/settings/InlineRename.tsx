import { settingsEscape } from '@/components/settings/settings-escape'
import { useState, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'

export function InlineRename({
  open,
  title,
  value,
  placeholder,
  onOpenChange,
  onValueChange,
  onSubmit,
}: {
  open: boolean
  title: string
  value: string
  placeholder: string
  onOpenChange: (open: boolean) => void
  onValueChange: (value: string) => void
  onSubmit: () => void | Promise<void>
}) {
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  const focus = useCallback((field: HTMLInputElement | null) => field?.focus(), [])
  if (!open) return null
  return (
    <form
      className="settings-inline-form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (saving || !value.trim()) return
        setSaving(true)
        try {
          await onSubmit()
        } finally {
          setSaving(false)
        }
      }}
      {...settingsEscape(() => {
        if (!saving) onOpenChange(false)
      })}
    >
      <input
        ref={focus}
        className="craft-field-surface px-3 py-2 min-w-0 flex-1"
        aria-label={title}
        placeholder={placeholder}
        disabled={saving}
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => onValueChange(e.target.value)}
      />
      <Button type="button" disabled={saving} onClick={() => onOpenChange(false)} variant="ghost">
        {t('common.cancel')}
      </Button>
      <Button type="submit" disabled={saving || !value.trim()}>
        {t('common.save')}
      </Button>
    </form>
  )
}
