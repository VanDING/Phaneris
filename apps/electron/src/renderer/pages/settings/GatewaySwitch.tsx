import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@phaneris/ui/ui/toast'
import { SettingsToggle } from '@/components/settings'

export function GatewaySwitch({ workspaceId, children }: { workspaceId: string; children: ReactNode }) {
  const { t } = useTranslation()
  const [enabled, setEnabled] = useState<boolean>()
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let request = 0
    const refresh = async () => {
      const current = ++request
      try {
        const config = await window.electronAPI.getMessagingConfig()
        if (request !== current || !config) return
        // An unconfigured workspace starts with enabled=false. Allow the first
        // connection to enable messaging, as it did before pause was exposed.
        const configured = Object.values(config.platforms ?? {}).some((platform) => platform?.enabled)
        setEnabled(config.enabled || configured ? config.enabled : undefined)
      } catch {
        // The messaging registry is optional on remote servers.
      }
    }
    void refresh()
    const off = window.electronAPI.onMessagingPlatformStatus((id) => {
      if (workspaceId === id) void refresh()
    })
    return () => {
      request++
      off()
    }
  }, [workspaceId, revision])

  const change = async (next: boolean) => {
    if (saving) return
    setSaving(true)
    try {
      await window.electronAPI.updateMessagingConfig({ enabled: next })
      setEnabled(next)
      setRevision((value) => value + 1)
      setConfirming(false)
    } catch {
      toast.error(t('toast.failedToSaveSetting', { setting: t('settings.extra.messaging') }))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {enabled !== undefined && (
        <div className="border-b border-border mb-6">
          <SettingsToggle
            label={t('settings.extra.messaging')}
            description={t('settings.extra.pauseHint')}
            checked={enabled}
            disabled={saving}
            onCheckedChange={(next) => (next ? void change(true) : setConfirming(true))}
          />
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        busy={saving}
        title={t('settings.extra.pauseTitle')}
        description={t('settings.extra.pauseHint')}
        confirmLabel={t('residentAssistant.tasks.pause')}
        onConfirm={() => void change(false)}
      />
      <div key={revision} inert={enabled === false || saving} className={enabled === false ? 'opacity-60' : undefined}>
        {children}
      </div>
    </>
  )
}
