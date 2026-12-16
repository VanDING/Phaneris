import { settingsEscape } from '@/components/settings/settings-escape'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CompactionThreshold } from '@phaneris/shared/agent/compaction-threshold'
import { SettingsRow } from './SettingsRow'
import { SettingsMenuSelectRow } from './SettingsMenuSelect'
import { Button } from '@/components/ui/button'

/** Percentages follow the active model; legacy token limits remain readable. */
export function CompactionThresholdSetting({ disabled = false }: { disabled?: boolean }) {
  const { t } = useTranslation()
  const [saved, setSaved] = useState<CompactionThreshold>(null)
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<'load' | 'save' | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [custom, setCustom] = useState<string | null>(null)
  const pending = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const editing = useRef(false)
  useEffect(() => {
    if (!editing.current && custom !== null) input.current?.focus({ preventScroll: true })
    if (editing.current && custom === null)
      document.getElementById('compaction-threshold-select')?.focus({ preventScroll: true })
    editing.current = custom !== null
  }, [custom])
  useEffect(() => {
    let cancelled = false
    window.electronAPI
      .getCompactionThreshold()
      .then((value) => {
        if (!cancelled) {
          setSaved(value)
          setLoaded(true)
        }
      })
      .catch(() => {
        if (!cancelled) setError('load')
      })
    return () => {
      cancelled = true
    }
  }, [loadAttempt])
  const value = saved === null ? 'default' : typeof saved === 'number' ? 'legacy' : String(saved.percent)
  const percentages = [50, 60, 70, 75, 80, 85, 90, 95]
  if (saved && typeof saved !== 'number' && !percentages.includes(saved.percent)) percentages.push(saved.percent)
  const cancel = () => {
    if (pending.current) return
    setError(null)
    setCustom(null)
  }
  const commit = async (selection: string) => {
    if (!loaded || pending.current || disabled || selection === 'legacy') return
    if (selection === 'custom') {
      setCustom(typeof saved === 'object' && saved ? String(saved.percent) : '')
      return
    }
    if (selection !== 'default' && !/^[1-9]\d?$/.test(selection)) return
    const threshold = selection === 'default' ? null : { percent: Number(selection) }
    pending.current = true
    setSaving(true)
    setError(null)
    await window.electronAPI
      .setCompactionThreshold(threshold)
      .then(() => {
        setSaved(threshold)
        setCustom(null)
      })
      .catch(() => setError('save'))
    pending.current = false
    setSaving(false)
  }
  return (
    <>
      {custom === null ? (
        <SettingsMenuSelectRow
          id="compaction-threshold-select"
          label={t('settings.ai.context.threshold')}
          description={t('settings.ai.context.thresholdDesc')}
          controlWidth={typeof saved === 'number' ? 'long' : 'short'}
          value={value}
          onValueChange={(selection) => void commit(selection)}
          disabled={disabled || !loaded || saving}
          options={[
            {
              value: 'default',
              label: t('settings.ai.context.thresholdDefault'),
            },
            ...percentages.sort((a, b) => a - b).map((percent) => ({ value: String(percent), label: `${percent}%` })),
            { value: 'custom', label: t('settings.display.customPercent') },
            ...(typeof saved === 'number'
              ? [{ value: 'legacy', label: t('settings.ai.context.thresholdLegacy', { tokens: saved }) }]
              : []),
          ]}
        />
      ) : (
        <SettingsRow label={t('settings.ai.context.threshold')} description={t('settings.ai.context.thresholdDesc')}>
          <form
            className="flex max-w-full flex-wrap items-center justify-end gap-2"
            {...settingsEscape(cancel)}
            onSubmit={(event) => {
              event.preventDefault()
              if (custom) void commit(custom)
            }}
          >
            <label className="flex items-center gap-3">
              <input
                ref={input}
                aria-label={t('settings.display.customPercent')}
                type="number"
                className="craft-field-surface w-28 px-3 py-2"
                min={1}
                max={99}
                step={1}
                placeholder="1–99"
                required
                value={custom ?? ''}
                disabled={disabled || saving}
                onChange={(event) => setCustom(event.target.value)}
              />
              %
            </label>
            {error === 'save' && <p role="alert">{t('settings.ai.context.thresholdSaveFailed')}</p>}
            <Button type="button" variant="outline" disabled={saving} onClick={cancel}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={saving || disabled || !/^[1-9]\d?$/.test(custom ?? '')}>
              {t('common.save')}
            </Button>
          </form>
        </SettingsRow>
      )}
      {error && custom === null && (
        <div role="alert" className="px-4 pb-4 text-meta text-destructive">
          {t(error === 'load' ? 'settings.ai.context.thresholdLoadFailed' : 'settings.ai.context.thresholdSaveFailed')}
          {error === 'load' && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setError(null)
                setLoadAttempt((attempt) => attempt + 1)
              }}
            >
              {t('common.retry')}
            </Button>
          )}
        </div>
      )}
    </>
  )
}
