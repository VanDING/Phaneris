import { useMemo, useState } from 'react'
import { SelectTriggerButton } from '@/components/ui/select'
import { useTranslation } from 'react-i18next'
import { useAppShellContext } from '@/context/AppShellContext'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  SettingsRow,
  SettingsToggle,
  SettingsMenuSelectRow,
  SettingsInput,
  SettingsInputRow,
} from '@/components/settings'
import { useDecideModelSettings } from './useDecideModelSettings'
import { DecisionModelSetting } from './DecisionModelSetting'

export function DecideModelOption() {
  const { t } = useTranslation()
  const { llmConnections } = useAppShellContext()
  const [removingKey, setRemovingKey] = useState(false)
  const {
    decisionLoadError,
    savingDecisions,
    decisionStatus,
    decisionKeyDraft,
    setDecisionKeyDraft,
    decisionModelDraft,
    setDecisionModelDraft,
    decisionBaseUrlDraft,
    setDecisionBaseUrlDraft,
    decisionTesting,
    decisionTestResult,
    decisionProbe,
    decisionProbing,
    refreshDecisionStatus,
    updateDecisionSettings,
    probeDecisionServer,
    handleDecisionKeySourceChange,
    commitDecisionField,
    handleSaveDecisionKey,
    handleRemoveDecisionKey,
    handleTestDecision,
  } = useDecideModelSettings(llmConnections)

  const decisionPreset = useMemo(
    () => decisionStatus?.presets.find((p) => p.id === decisionStatus.settings.provider),
    [decisionStatus],
  )
  const decisionKeySourceValue = decisionStatus?.settings.connectionSlug
    ? `connection:${decisionStatus.settings.connectionSlug}`
    : `provider:${decisionStatus?.settings.provider ?? 'typesafe'}`
  const decisionKeySourceOptions = useMemo(() => {
    if (!decisionStatus) return []
    return [
      ...decisionStatus.presets
        .filter((p) => p.id !== 'github-copilot')
        .map((p) => ({
          value: `provider:${p.id}`,
          label: p.label,
        })),
      ...decisionStatus.reusableConnections.map((c) => ({
        value: `connection:${c.slug}`,
        label: t('settings.ai.decisions.reuseConnection', { name: c.name }),
      })),
    ]
  }, [decisionStatus, t])
  const decisionHasStoredKey =
    !!decisionStatus && decisionStatus.providersWithKey.includes(decisionStatus.settings.provider)
  const decisionApiKeyLabel =
    decisionPreset?.requiresKey === false
      ? t('settings.ai.decisions.apiKeyOptional')
      : t('settings.ai.decisions.apiKey')
  const decisionKeyHelpUrl = decisionPreset?.dashboardUrl ?? decisionPreset?.docsUrl
  const decisionUsesConnection = !!decisionStatus?.settings.connectionSlug
  // Local presets (Laya, custom) expose the base URL and a probe alongside optional authentication.
  const decisionUsesLocalProvider = !!decisionPreset?.local && !decisionUsesConnection
  const decisionUsesCustomProvider = decisionStatus?.settings.provider === 'custom' && !decisionUsesConnection

  const decisionProbeDescription = decisionProbing
    ? t('common.checking')
    : !decisionProbe
      ? decisionPreset?.label
      : decisionProbe.reachable && decisionProbe.health
        ? t('settings.ai.decisions.localServerRunning', {
            url: decisionProbe.baseUrl,
            models: decisionProbe.health.loaded?.length ? decisionProbe.health.loaded.join(', ') : '—',
          })
        : decisionProbe?.reachable
          ? t('settings.ai.decisions.localServerReachable', { url: decisionProbe.baseUrl })
          : t('settings.ai.decisions.localServerUnreachable', { url: decisionProbe?.baseUrl ?? '' })

  const decisionTestDescription = decisionTestResult
    ? decisionTestResult.ok
      ? t('settings.ai.decisions.testSuccess', {
          model: decisionTestResult.model,
          latency: decisionTestResult.latencyMs,
        })
      : t('settings.ai.decisions.testFailed', { message: decisionTestResult.failure.message })
    : t('settings.ai.decisions.testDesc')

  const settings = decisionStatus?.settings
  const sourceLabel = decisionKeySourceOptions.find((option) => option.value === decisionKeySourceValue)?.label
  const providerIssue =
    settings?.connectionSlug && !sourceLabel
      ? t('settings.ai.statusUnavailable')
      : !decisionUsesConnection && decisionPreset?.requiresKey && !decisionHasStoredKey
        ? t('settings.ai.decisions.keyRequired')
        : null

  const [expanded, setExpanded] = useState(false)
  const model = settings?.model || decisionPreset?.defaultModel
  const label = t('settings.ai.decisions.title')
  if (decisionLoadError) {
    return (
      <SettingsRow
        label={label}
        description={
          <span role="alert" className="text-destructive-text">
            {decisionLoadError}
          </span>
        }
      >
        <Button variant="outline" size="sm" onClick={() => void refreshDecisionStatus(true)}>
          {t('common.retry')}
        </Button>
      </SettingsRow>
    )
  }
  if (!settings || !decisionStatus) {
    return (
      <SettingsRow label={label}>
        <span role="status">{t('common.loading')}</span>
      </SettingsRow>
    )
  }
  return (
    <>
      <SettingsRow label={label} description={t('settings.ai.decisions.desc')}>
        <div className="settings-choice w-48 max-w-full min-w-0 @max-[480px]/settings-page:w-full">
          <SelectTriggerButton
            aria-label={label}
            aria-expanded={expanded}
            aria-controls="decide-model-options"
            onClick={() => {
              if (expanded) setDecisionKeyDraft('')
              setExpanded((value) => !value)
            }}
            className="h-control-md py-0 aria-expanded:[&>svg]:rotate-180"
          >
            <span className="truncate">
              {settings.enabled
                ? model || sourceLabel || t('settings.ai.decisions.chooseModel')
                : t('settings.ai.decisions.off')}
            </span>
          </SelectTriggerButton>
        </div>
      </SettingsRow>
      <div id="decide-model-options" hidden={!expanded} className="divide-y divide-border/50 border-t border-border/50">
        {expanded && (
          <>
            <SettingsToggle
              label={t('settings.ai.decisions.enable')}
              description={t('settings.ai.decisions.privacyNote')}
              checked={settings.enabled}
              disabled={savingDecisions}
              onCheckedChange={(enabled) => void updateDecisionSettings({ enabled })}
            />
            <SettingsMenuSelectRow
              label={t('settings.ai.decisions.keySource')}
              description={
                providerIssue ? (
                  <span className="text-info-text">{providerIssue}</span>
                ) : (
                  t('settings.ai.decisions.keySourceDesc')
                )
              }
              controlWidth="long"
              value={decisionKeySourceValue}
              disabled={savingDecisions}
              onValueChange={handleDecisionKeySourceChange}
              options={decisionKeySourceOptions}
              menuWidth={340}
            />
            {(decisionUsesLocalProvider || decisionPreset?.id === 'cloudflare-workers-ai') && (
              <SettingsInputRow
                controlWidth="long"
                type="url"
                label={t('settings.ai.decisions.baseUrl')}
                description={
                  decisionPreset?.id === 'cloudflare-workers-ai'
                    ? decisionPreset.baseUrl
                    : decisionUsesCustomProvider
                      ? t('settings.ai.decisions.baseUrlDesc')
                      : t('settings.ai.decisions.baseUrlLocalDesc')
                }
                value={decisionBaseUrlDraft}
                disabled={savingDecisions}
                onChange={setDecisionBaseUrlDraft}
                onBlur={() => commitDecisionField('baseUrl', decisionBaseUrlDraft)}
                placeholder={decisionPreset?.baseUrl || 'http://localhost:8080'}
              />
            )}
            {decisionUsesLocalProvider && (
              <SettingsRow label={t('settings.ai.decisions.localServer')} description={decisionProbeDescription}>
                {decisionPreset?.docsUrl && (
                  <Button
                    size="sm"
                    onClick={() => window.electronAPI?.openUrl(decisionPreset.docsUrl!)}
                    className="bg-background shadow-minimal text-foreground hover:bg-foreground/5 rounded-lg"
                  >
                    {t('settings.ai.decisions.localServerDocs')}
                  </Button>
                )}
                <Button
                  size="sm"
                  onClick={() => {
                    void probeDecisionServer(decisionBaseUrlDraft.trim() || undefined)
                  }}
                  disabled={decisionProbing}
                  className="bg-background shadow-minimal text-foreground hover:bg-foreground/5 rounded-lg"
                >
                  {decisionProbing ? t('common.checking') : t('settings.ai.decisions.recheck')}
                </Button>
              </SettingsRow>
            )}
            {decisionUsesLocalProvider && decisionPreset?.installHint && decisionProbe && !decisionProbe.reachable && (
              <p className="px-4 pb-3 -mt-1 text-meta text-text-secondary">
                {t('settings.ai.decisions.localServerInstallHint')}{' '}
                <code className="font-mono text-meta text-text-secondary select-all">{decisionPreset.installHint}</code>
              </p>
            )}
            {!decisionUsesConnection &&
              (decisionHasStoredKey ? (
                <SettingsRow label={decisionApiKeyLabel} description={t('settings.ai.decisions.apiKeySaved')}>
                  <Button
                    size="sm"
                    onClick={() => setRemovingKey(true)}
                    className="bg-background shadow-minimal text-foreground hover:bg-foreground/5 rounded-lg"
                  >
                    {t('settings.ai.decisions.removeKey')}
                  </Button>
                </SettingsRow>
              ) : (
                <SettingsRow
                  label={decisionApiKeyLabel}
                  description={
                    decisionKeyHelpUrl && decisionPreset?.requiresKey !== false
                      ? t('settings.ai.decisions.apiKeyDesc', { url: decisionKeyHelpUrl })
                      : t('settings.ai.decisions.apiKeyDescGeneric')
                  }
                >
                  <SettingsInput
                    key={decisionKeySourceValue}
                    type="password"
                    className="min-w-0"
                    disabled={savingDecisions}
                    aria-label={decisionApiKeyLabel}
                    autoComplete="off"
                    value={decisionKeyDraft}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing) return
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        void handleSaveDecisionKey()
                      }
                      if (event.key === 'Escape') {
                        event.stopPropagation()
                        setDecisionKeyDraft('')
                      }
                    }}
                    onChange={setDecisionKeyDraft}
                    placeholder={decisionPreset?.keyPlaceholder}
                    action={
                      <Button
                        size="sm"
                        onClick={handleSaveDecisionKey}
                        disabled={savingDecisions || !decisionKeyDraft.trim()}
                        className="bg-background shadow-minimal text-foreground hover:bg-foreground/5 rounded-lg"
                      >
                        {t('settings.ai.decisions.saveKey')}
                      </Button>
                    }
                  />
                </SettingsRow>
              ))}
            <DecisionModelSetting
              preset={decisionPreset}
              savedModel={decisionStatus.settings.model}
              draft={decisionModelDraft}
              onChange={setDecisionModelDraft}
              onCommit={(value) => commitDecisionField('model', value)}
              disabled={savingDecisions}
            />
            <SettingsRow
              label={t('settings.ai.decisions.test')}
              description={<span role="status">{decisionTestDescription}</span>}
            >
              <Button
                size="sm"
                onClick={handleTestDecision}
                disabled={decisionTesting || savingDecisions}
                className="bg-background shadow-minimal text-foreground hover:bg-foreground/5 rounded-lg"
              >
                {decisionTesting ? t('common.checking') : t('settings.ai.decisions.testRun')}
              </Button>
            </SettingsRow>
          </>
        )}
      </div>
      <ConfirmDialog
        open={removingKey}
        busy={savingDecisions}
        onOpenChange={setRemovingKey}
        title={t('settings.ai.decisions.removeKey')}
        description={decisionPreset?.label}
        confirmLabel={t('settings.ai.decisions.removeKey')}
        variant="destructive"
        onConfirm={() => {
          void handleRemoveDecisionKey().then(() => setRemovingKey(false))
        }}
      />
    </>
  )
}
