import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, CheckCircle2, AlertTriangle } from '@phaneris/ui/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { SettingsMenuSelect } from '@/components/settings/SettingsMenuSelect'
import type { ImageGenerationStatus } from '../../../shared/types'
import type { ImageSettings } from './useImageSettings'

type Model = ImageGenerationStatus['connections'][number]['models'][number]
type Check = 'idle' | 'checking' | 'listed' | 'notListed' | 'failed'

/** The settings page only shows the saved selection. Drafts live inside the dialog. */
export function ImageGenerationModelSetting(props: ImageSettings) {
  const { t } = useTranslation()
  const { imageStatus: status, imageConfigurationOpen, setImageConfigurationOpen, savingImages, imageSettingsError, setImageRetry } = props
  const saved = status?.settings.connectionSlug
  const effective = status?.effective
  const summary = !status ? (imageSettingsError ? t('settings.ai.statusUnavailable') : t('common.loading'))
    : effective ? `${saved ? '' : `${t('settings.ai.images.automatic')}: `}${effective.connectionName} · ${effective.model}`
    : saved ? t('settings.ai.images.accountUnavailable', { name: status.connections.find(c => c.slug === saved)?.name ?? saved })
    : t('settings.ai.images.notConfigured')

  return (
    <div data-ai-advanced="images" data-image-generation-settings className="border-b border-border">
      <Dialog open={imageConfigurationOpen} onOpenChange={open => { if (!savingImages) setImageConfigurationOpen(open) }}>
        <DialogTrigger
          data-ai-advanced-toggle
          data-layout="settings-row"
          className="craft-settings-row craft-focus craft-row-focus flex w-full items-center justify-between gap-3 px-4 text-left text-body hover:bg-foreground/[0.02]"
        >
          <span className="shrink-0 font-medium">{t('settings.ai.images.title')}</span>
          <span className="flex min-w-0 items-center gap-2 text-meta text-text-secondary">
            <span className="truncate">{summary}</span><ChevronRight className="size-4 shrink-0" />
          </span>
        </DialogTrigger>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>{t('settings.ai.images.title')}</DialogTitle>
            <DialogDescription>{t('settings.ai.images.description')}</DialogDescription>
          </DialogHeader>
          {!status ? (
            imageSettingsError ? (
              <div role="alert" className="space-y-3">
                <p className="text-destructive-text">{imageSettingsError}</p>
                <Button variant="outline" onClick={() => setImageRetry(n => n + 1)}>{t('common.retry')}</Button>
              </div>
            ) : <p>{t('common.loading')}</p>
          ) : !status.connections.length && !saved ? (
            <p className="text-body text-text-secondary">{t('settings.ai.images.setupGuidance')}</p>
          ) : (
            <ImageChoices {...props} status={status} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function ImageChoices({ status, savingImages, saveImageSettings, imageSettingsError, setImageConfigurationOpen }: ImageSettings & { status: ImageGenerationStatus }) {
  const { t } = useTranslation()
  const [slug, setSlug] = useState(status.settings.connectionSlug ?? '')
  const [model, setModel] = useState(status.settings.model ?? '')
  const [catalog, setCatalog] = useState<Model[]>([])
  const [loading, setLoading] = useState(false)
  const [check, setCheck] = useState<Check>('idle')
  const automatic = status.automatic ?? (!status.settings.connectionSlug ? status.effective : undefined)
  const connection = status.connections.find(c => c.slug === (slug || automatic?.connectionSlug))
  const custom = connection?.provider === 'openai-compatible'
  const modelId = model || connection?.defaultModel || (!slug && automatic?.model) || ''
  const busy = savingImages || loading || check === 'checking'
  const valid = !!connection?.available && !!modelId
  const changed = slug !== (status.settings.connectionSlug ?? '') || model !== (status.settings.model ?? '')

  // Custom endpoints are never inferred from chat models or queried by opening Settings.
  useEffect(() => {
    setCatalog([])
    setCheck('idle')
    if (!custom || !connection?.available || !slug) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    window.electronAPI.discoverImageGenerationModels(slug).then(models => {
      if (!cancelled) setCatalog(models)
    }).catch(() => {
      if (!cancelled) setCheck('failed')
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [custom, connection?.available, slug])

  const models = new Map((connection?.models ?? []).map(m => [m.id, m.name]))
  for (const entry of catalog) models.set(entry.id, entry.name)
  if (model && !models.has(model)) models.set(model, model)

  async function verify() {
    if (!connection || !valid || busy) return
    setCheck('checking')
    try {
      const live = await window.electronAPI.discoverImageGenerationModels(connection.slug)
      if (custom) setCatalog(live)
      setCheck(live.some(m => m.id === modelId) ? 'listed' : 'notListed')
    } catch {
      setCheck('failed')
    }
  }

  const help = slug && !connection?.available
    ? t('settings.ai.images.accountUnavailable', { name: connection?.name ?? slug })
    : !connection ? t('settings.ai.images.chooseConnection')
    : custom && !loading && !models.size ? t('settings.ai.images.noModels')
    : slug ? t('settings.ai.images.selectionNote') : t('settings.ai.images.pinModel', { name: connection.name })

  return (
    <>
      <div className="grid min-w-0 gap-2">
        <label htmlFor="image-connection" className="text-body font-medium">{t('settings.ai.connection')}</label>
        <SettingsMenuSelect id="image-connection" className="w-full" value={slug || 'automatic'} disabled={savingImages || check === 'checking'}
          onValueChange={value => {
            setSlug(value === 'automatic' ? '' : value)
            setModel('')
            setCheck('idle')
          }}
          options={[
            { value: 'automatic', label: automatic ? `${t('settings.ai.images.automatic')} · ${automatic.connectionName}` : t('settings.ai.images.automatic') },
            ...(slug && !connection ? [{ value: slug, label: slug }] : []),
            ...status.connections.map(c => ({ value: c.slug, label: c.name })),
          ]}
        />
      </div>
      <div className="grid min-w-0 gap-2">
        <label htmlFor="image-model" className="text-body font-medium">{t('settings.ai.model')}</label>
        <SettingsMenuSelect id="image-model" className="w-full" value={model || 'provider-default'}
          placeholder={loading ? t('common.loading') : t('settings.ai.images.chooseModel')}
          disabled={busy || !connection?.available || !models.size}
          onValueChange={value => {
            if (!connection) return
            setModel(value === 'provider-default' ? '' : value)
            if (!slug && value !== 'provider-default') setSlug(connection.slug)
            setCheck('idle')
          }}
          options={[
            ...(!custom && connection ? [{ value: 'provider-default', label: `${t('settings.ai.useConnectionDefault')} · ${connection.defaultModel ?? models.keys().next().value}` }] : []),
            ...[...models].map(([id, name]) => ({ value: id, label: name })),
          ]}
        />
        <p className="text-label leading-relaxed text-text-secondary">{help}</p>
      </div>
      {imageSettingsError && <p role="alert" className="text-body text-destructive-text">{imageSettingsError}</p>}
      {check !== 'idle' && check !== 'checking' && (
        <p role="status" className="flex items-start gap-2 text-label">
          {check === 'listed' ? <CheckCircle2 className="size-4 shrink-0 text-success-text" /> : <AlertTriangle className="size-4 shrink-0 text-info" />}
          {check === 'listed' ? t('settings.ai.images.listed') : check === 'notListed' ? t('settings.ai.images.notListed') : t('settings.ai.images.discoveryFailed')}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
        <Button variant="outline" className="mr-auto" disabled={busy || !valid} onClick={verify}>
          {check === 'checking' ? t('settings.ai.validating') : t('settings.ai.images.verify')}
        </Button>
        <Button variant="ghost" disabled={savingImages} onClick={() => setImageConfigurationOpen(false)}>{t('common.cancel')}</Button>
        <Button disabled={busy || !changed || (!!slug && !valid)}
          onClick={() => void saveImageSettings(slug ? { connectionSlug: slug, model: model || undefined } : {})}>
          {t('common.save')}
        </Button>
      </div>
    </>
  )
}
