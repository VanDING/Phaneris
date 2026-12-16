import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, AlertTriangle } from '@phaneris/ui/icons'
import { Button } from '@/components/ui/button'
import { SettingsCard, SettingsMenuSelectRow, SettingsSection } from '@/components/settings'
import type { ImageGenerationStatus } from '../../../shared/types'
import type { ImageSettings } from './useImageSettings'

type Connection = ImageGenerationStatus['connections'][number]
type Check = 'idle' | 'checking' | 'listed' | 'notListed' | 'failed'

/** Automatic follows the active chat. An override always identifies both the model and its account. */
export function ImageGenerationModelSetting(props: ImageSettings) {
  const { t } = useTranslation()
  const { imageStatus: status, imageSettingsError, setImageRetry } = props
  return (
    <div data-ai-settings-section="images" data-image-generation-settings>
      <SettingsSection title={t('settings.ai.images.title')}>
        {!status ? (
            imageSettingsError ? (
              <div role="alert" className="flex items-center justify-between gap-3 px-4 py-3 text-body text-destructive-text">
                {imageSettingsError}
                <Button variant="outline" size="sm" onClick={() => setImageRetry(n => n + 1)}>{t('common.retry')}</Button>
              </div>
            ) : <p className="px-4 py-3 text-body">{t('common.loading')}</p>
          ) : !status.connections.length && !status.settings.connectionSlug ? (
            <div className="space-y-1 px-4 py-3">
              <p className="text-body">{t('settings.ai.images.notConfigured')}</p>
              <p className="text-meta text-text-secondary">{t('settings.ai.images.setupGuidance')}</p>
            </div>
          ) : <ImageChoices {...props} status={status} />}
      </SettingsSection>
    </div>
  )
}

function ImageChoices({ status, savingImages, saveImageSettings, imageSettingsError }: ImageSettings & { status: ImageGenerationStatus }) {
  const { t } = useTranslation()
  // A gateway without a default needs a model choice before anything is persisted.
  const [pending, setPending] = useState<string>()
  const [catalog, setCatalog] = useState<{ slug: string; models: Connection['models'] }>()
  const [check, setCheck] = useState<Check>('idle')
  const slug = pending ?? status.settings.connectionSlug
  const automatic = status.automatic ?? (!status.settings.connectionSlug ? status.effective : undefined)
  const connection = status.connections.find(c => c.slug === (slug || automatic?.connectionSlug))
  const model = pending ? undefined : status.settings.model
  const modelId = model || connection?.defaultModel
  const busy = savingImages || check === 'checking'
  const custom = connection?.provider === 'openai-compatible'

  const choices = new Map<string, { label: string; connectionSlug: string; model: string }>()
  // A user can directly pick a model across accounts without choosing the connection first.
  for (const account of status.connections) {
    if (slug ? account.slug !== slug : !account.available) continue
    const models = new Map(account.models.map(m => [m.id, m.name]))
    if (account.slug === catalog?.slug) for (const m of catalog.models) models.set(m.id, m.name)
    if (slug && model && !models.has(model)) models.set(model, model)
    for (const [id, name] of models) {
      choices.set(JSON.stringify([account.slug, id]), {
        label: slug ? name : `${name} · ${account.name}`, connectionSlug: account.slug, model: id,
      })
    }
  }

  // Read a custom catalog only on explicit interaction. Never probe a provider by generating an image.
  async function discover(account: Connection, verifyId?: string) {
    setCheck('checking')
    try {
      const models = await window.electronAPI.discoverImageGenerationModels(account.slug)
      if (account.provider === 'openai-compatible') setCatalog({ slug: account.slug, models })
      setCheck(!verifyId ? 'idle' : models.some(m => m.id === verifyId) ? 'listed' : 'notListed')
    } catch { setCheck('failed') }
  }

  function chooseConnection(value: string) {
    setCheck('idle')
    setPending(undefined)
    if (value === 'automatic') {
      void saveImageSettings({})
      return
    }
    const account = status.connections.find(c => c.slug === value)
    if (!account) return
    if (!account.available || !account.defaultModel) {
      setPending(value)
      if (account.available) void discover(account)
      return
    }
    void saveImageSettings({ connectionSlug: value })
  }

  const help = slug && !connection?.available
    ? t('settings.ai.images.accountUnavailable', { name: connection?.name ?? slug })
    : !connection ? t('settings.ai.images.chooseConnection')
    : custom && !busy && !choices.size ? t('settings.ai.images.noModels')
    : pending ? t('settings.ai.images.pinModel', { name: connection.name })
    : slug ? t('settings.ai.images.selectionNote') : t('settings.ai.images.description')
  const canVerify = slug && connection?.available && connection.provider !== 'agnes'
  return (
    <SettingsCard>
      <SettingsMenuSelectRow
        id="image-connection" label={t('settings.ai.connection')}
        value={slug || 'automatic'} disabled={busy} onValueChange={chooseConnection}
        options={[
          { value: 'automatic', label: t('settings.ai.images.followChat') },
          ...(slug && !connection ? [{ value: slug, label: slug }] : []),
          ...status.connections.map(c => ({ value: c.slug, label: c.name })),
        ]}
      />
      <SettingsMenuSelectRow
        id="image-model" label={t('settings.ai.images.defaultModel')} controlWidth="long"
        description={<>{help}{canVerify && <> <button type="button" className="craft-control craft-focus text-foreground underline-offset-2 hover:underline"
          disabled={busy} onClick={() => void discover(connection, modelId)}>
          {check === 'checking' ? t('settings.ai.validating') : t('settings.ai.images.verify')}
        </button></>}</>}
        value={model ? JSON.stringify([slug, model]) : 'provider-default'}
        placeholder={busy ? t('common.loading') : t('settings.ai.images.chooseModel')}
        disabled={busy || (!!slug && !connection?.available) || !choices.size}
        onValueChange={value => {
          const choice = choices.get(value)
          if (!choice && value !== 'provider-default') return
          setCheck('idle')
          setPending(undefined)
          void saveImageSettings(choice ? { connectionSlug: choice.connectionSlug, model: choice.model } : { connectionSlug: slug })
        }}
        options={[
          ...(!slug ? [{ value: 'provider-default', label: t('settings.ai.images.automatic') }]
            : connection?.defaultModel ? [{ value: 'provider-default', label: t('settings.ai.useConnectionDefault') + ' · ' +
              (connection.models.find(m => m.id === connection.defaultModel)?.name ?? connection.defaultModel) }] : []),
          ...[...choices].map(([value, item]) => ({ value, label: item.label })),
        ]}
      />
      {imageSettingsError && <p role="alert" className="px-4 py-2 text-body text-destructive-text">{imageSettingsError}</p>}
      {canVerify && check !== 'idle' && check !== 'checking' && (
          <p role="status" className="flex items-start gap-2 px-4 py-2 text-label">
            {check === 'listed' ? <CheckCircle2 className="size-4 shrink-0 text-success-text" /> : <AlertTriangle className="size-4 shrink-0 text-info" />}
            {check === 'listed' ? t('settings.ai.images.listed') : check === 'notListed' ? t('settings.ai.images.notListed') : t('settings.ai.images.discoveryFailed')}
          </p>
      )}
    </SettingsCard>
  )
}
