import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@phaneris/ui/ui/toast'
import { SettingsInputRow, SettingsRow, SettingsToggle } from '@/components/settings'
import { Button } from '@/components/ui/button'

export function RemoteScriptPermission() {
  const { t } = useTranslation()
  const [allowed, setAllowed] = useState<boolean>()
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let disposed = false
    setFailed(false)
    window.electronAPI
      .getAllowRemoteEvaluate?.()
      .then((value) => {
        if (!disposed) setAllowed(value)
      })
      .catch(() => {
        if (!disposed) setFailed(true)
      })
    return () => {
      disposed = true
    }
  }, [attempt])

  const save = async (value: boolean) => {
    if (!window.electronAPI.setAllowRemoteEvaluate || saving) return
    setSaving(true)
    try {
      setAllowed(await window.electronAPI.setAllowRemoteEvaluate(value))
      setConfirming(false)
    } catch {
      toast.error(t('toast.failedToSaveSetting', { setting: t('settings.extra.remoteScripts') }))
    } finally {
      setSaving(false)
    }
  }

  if (failed)
    return (
      <SettingsRow label={t('settings.extra.remoteScripts')}>
        <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
          {t('common.retry')}
        </Button>
      </SettingsRow>
    )
  return (
    <>
      <SettingsToggle
        label={t('settings.extra.remoteScripts')}
        description={t('settings.extra.remoteWarning')}
        checked={allowed ?? false}
        disabled={allowed === undefined || saving}
        onCheckedChange={(value) => (value ? setConfirming(true) : void save(false))}
      />
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        busy={saving}
        title={t('settings.extra.remoteScripts')}
        description={t('settings.extra.remoteWarning')}
        confirmLabel={t('settings.extra.allow')}
        onConfirm={() => void save(true)}
      />
    </>
  )
}

export function RtkExceptions({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation()
  const [saved, setSaved] = useState<string>()
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    setFailed(false)
    let disposed = false
    window.electronAPI
      .getRtkExcludeCommands()
      .then((commands) => {
        if (disposed) return
        const value = commands.join(', ')
        setDraft(value)
        setSaved(value)
      })
      .catch(() => {
        if (!disposed) setFailed(true)
      })
    return () => {
      disposed = true
    }
  }, [attempt])

  const save = async () => {
    if (disabled || saving || saved === draft) return
    const names = draft
      .split(/[,，]/)
      .map((name) => name.trim())
      .filter(Boolean)
    if (names.some((name) => /\s/.test(name))) {
      toast.error(t('settings.extra.commandHint'))
      return
    }
    setSaving(true)
    try {
      const commands = await window.electronAPI.setRtkExcludeCommands(names)
      const value = commands.join(', ')
      setSaved(value)
      setDraft(value)
    } catch {
      toast.error(t('toast.failedToSaveSetting', { setting: t('settings.extra.fullOutput') }))
    } finally {
      setSaving(false)
    }
  }

  if (failed) return (
    <SettingsRow label={t('settings.extra.fullOutput')}>
      <Button variant="outline" onClick={() => setAttempt(n => n + 1)}>{t('common.retry')}</Button>
    </SettingsRow>
  )
  if (saved === undefined) return null
  return (
    <div data-setting="settings.extra.fullOutput">
      <SettingsInputRow
        label={t('settings.extra.fullOutput')}
        description={t('settings.extra.commandHint')}
        value={draft}
        onChange={setDraft}
        disabled={disabled || saving}
        controlWidth="long"
        placeholder="git, npm"
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') {
            e.preventDefault()
            void save()
          }
          if (e.key === 'Escape') {
            e.stopPropagation()
            e.preventDefault()
            setDraft(saved)
          }
        }}
      />
      <div className="flex justify-end gap-2 pb-3">
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled || saving || draft === saved}
          onClick={() => setDraft(saved)}
        >
          {t('common.cancel')}
        </Button>
        <Button size="sm" disabled={disabled || saving || draft === saved} onClick={save}>
          {t('common.save')}
        </Button>
      </div>
    </div>
  )
}
