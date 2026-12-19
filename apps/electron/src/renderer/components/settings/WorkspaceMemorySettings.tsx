import * as React from 'react'
import { useTranslation } from 'react-i18next'
import type { AssistantMemoryPolicy } from '@phaneris/shared/workspaces'
import { SettingsCard, SettingsSection, SettingsToggle } from './index'
import { Button } from '@/components/ui/button'
import { announceWorkspaceSettingsChanged } from '@/lib/workspace-settings-events'

/** One mounted workspace owns requests; mode changes do not delete records. */
export function WorkspaceMemorySettings({ workspaceId, children }: { workspaceId: string; children?: React.ReactNode }) {
  const { t } = useTranslation()
  const [policy, setPolicy] = React.useState<AssistantMemoryPolicy>()
  const [reset, setReset] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string>()
  const [retry, setRetry] = React.useState(0)
  const generation = React.useRef(0)
  const invalidate = React.useCallback(() => { generation.current++ }, [])
  React.useEffect(() => {
    const token = ++generation.current
    setBusy(true); setError(undefined); setPolicy(undefined)
    void Promise.allSettled([window.electronAPI.getWorkspaceSettings(workspaceId)]).then(results => {
      if (token !== generation.current) return
      if (results[0].status === 'fulfilled' && results[0].value?.assistantMemory) setPolicy(results[0].value.assistantMemory)
      else setError(results[0].status === 'rejected' ? String(results[0].reason) : t('settings.memory.unavailable'))
      setBusy(false)
    })
    return invalidate
  }, [workspaceId, retry, t, invalidate])
  const update = async (patch: Partial<AssistantMemoryPolicy>) => {
    if (!policy || busy) return
    const token = generation.current, next = { ...policy, ...patch }
    setBusy(true); setError(undefined)
    const result = await Promise.allSettled([window.electronAPI.updateWorkspaceSetting(workspaceId, 'assistantMemory', next)])
    if (token !== generation.current) return
    if (result[0].status === 'fulfilled') { setPolicy(next); announceWorkspaceSettingsChanged(workspaceId) }
    else setError(String(result[0].reason))
    setBusy(false)
  }
  return <div data-testid="workspace-memory-settings">
    <SettingsSection title={t('settings.general.assistant')}>
      <SettingsCard>
        <div className="flex items-center gap-4 p-4">
          <div className="flex-1 text-body text-muted-foreground">{t('settings.memory.resetHint')}</div>
          <Button variant="outline" disabled={busy} onClick={async () => {
            setBusy(true)
            setError(undefined)
            try {
              await window.electronAPI.residentAssistantContext(workspaceId, { action: 'reset' })
              setReset(true)
            } catch (reason) { setError(String(reason)) }
            finally { setBusy(false) }
          }}>{t('settings.memory.reset')}</Button>
        </div>
        {reset && <div role="status" className="px-4 pb-3 text-body">{t('settings.memory.resetDone')}</div>}
        <SettingsToggle label={t('settings.memory.use')} description={t('settings.memory.useHint')} checked={policy?.use ?? false} disabled={!policy || busy} onCheckedChange={use => void update({ use })} />
        {children}
      </SettingsCard>
      {error && <div role="alert" className="mt-2 text-label text-destructive-text break-words">{error}<Button variant="ghost" size="sm" disabled={busy} onClick={() => setRetry(value => value + 1)}>{t('common.retry')}</Button></div>}
    </SettingsSection>
  </div>
}
