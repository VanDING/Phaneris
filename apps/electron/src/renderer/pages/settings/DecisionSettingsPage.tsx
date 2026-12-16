import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DECISION_MIN_DEADLINE_MS, DECISION_MAX_DEADLINE_MS } from '@phaneris/shared/decisions/types'
import { decisionGroups } from './decision-features'
import { useAppShellContext } from '@/context/AppShellContext'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { ScrollArea } from '@/components/ui/scroll-area'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  SettingsRow,
  SettingsCard,
  SettingsSection,
  SettingsToggle,
  SettingsMenuSelectRow,
  SettingsInput,
  SettingsInputRow,
} from '@/components/settings'
import { routes } from '@/lib/navigate'
import { SettingsHeading } from './SettingsHeading'
import { useDecisionLayerSettings } from './useDecisionLayerSettings'
import { NumberOverride } from './NumberOverride'
import { DecisionModelSetting } from './DecisionModelSetting'

export default function DecisionSettingsPage() {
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
    clearDecisionProbe,
    handleDecisionKeySourceChange,
    commitDecisionField,
    handleSaveDecisionKey,
    handleRemoveDecisionKey,
    handleTestDecision,
  } = useDecisionLayerSettings(llmConnections)

  const decisionPreset = useMemo(
    () => decisionStatus?.presets.find((p) => p.id === decisionStatus.settings.provider),
    [decisionStatus]
  )
  // A remote server on an older version reports fewer features: show and count only what it knows.
  const decisionReportedGroups = decisionStatus
    ? decisionGroups
        .map((group) => ({
          ...group,
          toggles: group.toggles.filter(({ feature }) => feature in decisionStatus.settings.features),
        }))
        .filter((group) => group.toggles.length > 0)
    : []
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

  // Probe whenever a local provider is selected or its base URL changes on disk.
  useEffect(() => {
    if (!decisionUsesLocalProvider) {
      clearDecisionProbe()
      return
    }
    void probeDecisionServer()
  }, [
    decisionUsesLocalProvider,
    decisionStatus?.settings.provider,
    decisionStatus?.settings.baseUrl,
    probeDecisionServer,
    clearDecisionProbe,
  ])

  const decisionProbeDescription =
    decisionProbing || (decisionUsesLocalProvider && !decisionProbe)
      ? t('common.checking')
      : decisionProbe?.reachable && decisionProbe.health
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
  const features = decisionReportedGroups.flatMap((group) => group.toggles)
  const active = features.filter(({ feature }) => settings?.features[feature]).length
  const sourceLabel = decisionKeySourceOptions.find((option) => option.value === decisionKeySourceValue)?.label
  const providerIssue =
    settings?.connectionSlug && !sourceLabel
      ? t('settings.ai.statusUnavailable')
      : !decisionUsesConnection && decisionPreset?.requiresKey && !decisionHasStoredKey
        ? t('settings.ai.decisions.keyRequired')
        : null
  return (
    <div className="flex h-full flex-col">
      <PanelHeader actions={<HeaderMenu route={routes.view.settings('decisions')} />} />
      <ScrollArea className="min-h-0 flex-1" viewportClassName="mask-fade-y">
        <div className="settings-page-body" data-decision-settings>
          <SettingsHeading
            page="decisions"
            subtitle={
              settings && !decisionLoadError
                ? settings.enabled
                  ? t('settings.ai.decisions.activeHint')
                  : t('settings.ai.decisions.pausedHint')
                : undefined
            }
            action={
              settings &&
              !decisionLoadError && (
                <div className="flex items-center gap-3 text-label">
                  <span aria-live="polite" className="tabular-nums text-text-secondary">
                    {settings.enabled
                      ? t('settings.ai.decisions.enabled')
                      : t('settings.ai.decisions.advancedSummaryOff')}
                    {' · '}
                    {active} / {features.length}
                  </span>
                  <Switch
                    aria-label={t('settings.ai.decisions.enable')}
                    checked={settings.enabled}
                    disabled={savingDecisions}
                    onCheckedChange={(enabled) => void updateDecisionSettings({ enabled })}
                  />
                </div>
              )
            }
          />
          {decisionLoadError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 text-body text-destructive-text"
            >
              <span>{decisionLoadError}</span>
              <Button variant="outline" size="sm" onClick={() => void refreshDecisionStatus(true)}>
                {t('common.retry')}
              </Button>
            </div>
          ) : !settings || !decisionStatus ? (
            <p role="status">{t('common.loading')}</p>
          ) : (
            <div className="space-y-8">
              <SettingsSection title={t('settings.ai.decisions.service')}>
                <SettingsCard>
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
                  {decisionUsesLocalProvider &&
                    decisionPreset?.installHint &&
                    decisionProbe &&
                    !decisionProbe.reachable && (
                      <p className="px-4 pb-3 -mt-1 text-meta text-text-secondary">
                        {t('settings.ai.decisions.localServerInstallHint')}{' '}
                        <code className="font-mono text-meta text-text-secondary select-all">
                          {decisionPreset.installHint}
                        </code>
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
                  {decisionStatus.deadlineIsExplicit !== undefined && (
                    <NumberOverride
                      label={t('settings.extra.deadline')}
                      description={t('settings.extra.coldStart')}
                      automatic={t('settings.extra.automatic')}
                      value={decisionStatus.deadlineIsExplicit ? decisionStatus.settings.deadlineMs : undefined}
                      min={DECISION_MIN_DEADLINE_MS}
                      max={DECISION_MAX_DEADLINE_MS}
                      unit="ms"
                      disabled={savingDecisions}
                      onChange={(value) => updateDecisionSettings({ deadlineMs: value ?? null })}
                    />
                  )}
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
                </SettingsCard>
                <p className="text-label text-text-secondary">
                  {t('settings.ai.decisions.privacyNote')} {t('settings.ai.decisions.runHint')}
                </p>
              </SettingsSection>
              {decisionReportedGroups.map((group) => (
                <SettingsSection
                  key={group.title}
                  title={t(group.title)}
                  action={
                    <span className="text-label tabular-nums text-text-secondary">
                      {group.toggles.filter(({ feature }) => settings.features[feature]).length} /{' '}
                      {group.toggles.length}
                    </span>
                  }
                >
                  <SettingsCard>
                    {group.toggles.map(({ feature, label, description }) => (
                      <SettingsToggle
                        key={feature}
                        label={t(label)}
                        description={t(description)}
                        note={
                          feature === 'guardedMode' &&
                          settings.features.guardedMode &&
                          !decisionStatus.guardedMode?.available ? (
                            <span className="text-info-text">{t('settings.ai.guarded.notReadySummary')}</span>
                          ) : undefined
                        }
                        checked={settings.features[feature] ?? false}
                        disabled={savingDecisions}
                        onCheckedChange={(checked) => void updateDecisionSettings({ features: { [feature]: checked } })}
                      />
                    ))}
                  </SettingsCard>
                </SettingsSection>
              ))}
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
            </div>
          )}
        </div>
      </ScrollArea>
    </div>
  )
}
