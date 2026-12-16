import { settingsEscape } from '@/components/settings/settings-escape'
import { useState, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'

export function InlineRename({
  open,
  children,
  title,
  value,
  placeholder,
  onOpenChange,
  onValueChange,
  onSubmit,
}: {
  open: boolean
  children: ReactNode
  title: string
  value: string
  placeholder: string
  onOpenChange: (open: boolean) => void
  onValueChange: (value: string) => void
  onSubmit: () => void | Promise<void>
}) {
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  const row = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const wasOpen = useRef(false)
  useLayoutEffect(() => {
    if (open) field.current?.focus({ preventScroll: true })
    else if (wasOpen.current) row.current?.querySelector('button')?.focus({ preventScroll: true })
    wasOpen.current = open
  }, [open])

  return (
    <div className="grid min-w-0">
      <div ref={row} inert={open} className={open ? 'invisible col-start-1 row-start-1' : 'min-w-0'}>
        {children}
      </div>
      {open && (
        <form
          className="settings-inline-form col-start-1 row-start-1 min-w-0"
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
            ref={field}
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
      )}
    </div>
  )
}
