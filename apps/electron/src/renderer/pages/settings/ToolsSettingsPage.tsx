import { RemoteScriptPermission, RtkExceptions } from './ToolPreferences'
import { useState, useEffect, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Button } from '@/components/ui/button'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { routes } from '@/lib/navigate'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import { getClientPlatform } from '@/platform/client'
import { isWindows } from '@/lib/platform'
import { RefreshCcw } from '@phaneris/ui/icons'
import { SettingsCard, SettingsSection, SettingsRow, SettingsToggle } from '@/components/settings'
import { useAppShellContext } from '@/context/AppShellContext'
import { SettingsHeading } from './SettingsHeading'
import { RtkUpdateDialog } from '@/components/RtkUpdateDialog'
import { useRtkSettings } from './useRtkSettings'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'tools',
}

/**
 * Compact token count: 1234 → "1.2K", 1234567 → "1.2M". Used by the RTK
 * efficiency meter. Locale-agnostic — the suffix is universal across the
 * 7 supported locales.
 */
function formatTokenCount(n: number): string {
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}K`
  return `${(n / 1_000_000).toFixed(1)}M`
}

export default function ToolsSettingsPage() {
  const { t } = useTranslation()
  const { activeWorkspaceId } = useAppShellContext()
  const isElectron = getClientPlatform().kind === 'electron'
  const [browserToolEnabled, setBrowserToolEnabled] = useState<boolean | null>(null)
  useEffect(() => {
    if (isElectron) void window.electronAPI.getBrowserToolEnabled().then(setBrowserToolEnabled)
  }, [isElectron])
  const handleBrowserToolEnabledChange = useCallback(async (enabled: boolean) => {
    setBrowserToolEnabled(enabled)
    await window.electronAPI.setBrowserToolEnabled(enabled)
  }, [])

  // Rich tool descriptions toggle (persisted in config.json, read by SDK subprocess)
  const [richToolDescriptions, setRichToolDescriptions] = useState(true)
  useEffect(() => {
    window.electronAPI?.getRichToolDescriptions?.().then(setRichToolDescriptions)
  }, [])
  const handleRichToolDescriptionsChange = useCallback(async (checked: boolean) => {
    setRichToolDescriptions(checked)
    await window.electronAPI?.setRichToolDescriptions?.(checked)
  }, [])

  const {
    rtkEnabled,
    savingRtk,
    rtkStatus,
    setRtkStatus,
    rtkRechecking,
    rtkUpdateOpen,
    setRtkUpdateOpen,
    rtkGain,
    refreshRtkGain,
    handleRtkToggle,
    handleRecheckRtk,
    handleGetRtk,
  } = useRtkSettings(activeWorkspaceId)

  return (
    <div className="h-full flex flex-col">
      <PanelHeader actions={<HeaderMenu route={routes.view.settings('tools')} />} />
      <div className="flex-1 min-h-0">
        <ScrollArea className="h-full" viewportClassName="mask-fade-y">
          <div className="settings-page-body">
            <SettingsHeading page="tools" />
            <div className="space-y-8">
              <SettingsSection title={t("settings.tools.title")}>
                <SettingsCard>
                  {isElectron && (
                    <SettingsToggle
                      label={t("settings.tools.builtInBrowser")}
                      description={t("settings.tools.builtInBrowserDesc")}
                      disabled={browserToolEnabled === null}
                      checked={browserToolEnabled ?? false}
                      onCheckedChange={handleBrowserToolEnabledChange}
                    />
                  )}
                  {isElectron && !!window.electronAPI.getAllowRemoteEvaluate && <RemoteScriptPermission />}
                  <SettingsToggle
                    label={t("settings.appearance.richToolDescriptions")}
                    checked={richToolDescriptions}
                    onCheckedChange={handleRichToolDescriptionsChange}
                  />
                </SettingsCard>
              </SettingsSection>
              {isElectron && isWindows && <GitBashSection />}
              <div data-rtk-unavailable={rtkStatus && (!rtkStatus.installed || rtkStatus.outdated) ? true : undefined}>
              <SettingsSection title="RTK">
                <SettingsCard>
                  {rtkStatus?.installed ? (
                    <>
                      <SettingsToggle
                        label={t("settings.ai.rtk.title")}
                        description={t("settings.ai.rtk.description")}
                        checked={rtkEnabled && !rtkStatus.outdated}
                        disabled={rtkStatus.outdated || savingRtk}
                        onCheckedChange={handleRtkToggle}
                      />
                      {rtkStatus.outdated && (
                        <SettingsRow
                          label={t('settings.ai.rtk.outdated')}
                          description={t('settings.ai.rtk.outdatedDesc', { version: rtkStatus.version ?? '?', min: rtkStatus.minSafeVersion })}
                        >
                          <Button variant="outline" size="sm" aria-haspopup="dialog" onClick={() => setRtkUpdateOpen(true)}>
                            {t('settings.ai.rtk.update')}
                          </Button>
                        </SettingsRow>
                      )}
                      <RtkUpdateDialog open={rtkUpdateOpen} onOpenChange={setRtkUpdateOpen} status={rtkStatus} onStatusChange={setRtkStatus} />
                      {!rtkStatus.outdated && rtkGain && rtkGain.totalCommands > 0 && (
                        <div className="px-4 pb-4 -mt-1">
                          <div className="flex items-center justify-between text-meta text-text-secondary">
                            <span>
                              {t("settings.ai.rtk.gainSummary", {
                                saved: formatTokenCount(rtkGain.totalSaved),
                                count: rtkGain.totalCommands,
                                pct: rtkGain.avgSavingsPct.toFixed(1),
                              })}
                            </span>
                            <button
                              type="button"
                              onClick={refreshRtkGain}
                              className="craft-control text-text-secondary hover:text-foreground transition-colors"
                              aria-label={t("settings.ai.rtk.gainRefresh")}
                            >
                              <RefreshCcw className="size-3" />
                            </button>
                          </div>
                          <div className="mt-2 h-1.5 rounded-full bg-foreground/10 overflow-hidden">
                            <div
                              className="motion-content h-full origin-left bg-foreground/60 transition-transform"
                              style={{ transform: `scaleX(${Math.min(100, Math.max(0, rtkGain.avgSavingsPct)) / 100})` }}
                            />
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <SettingsRow
                      label={t("settings.ai.rtk.title")}
                      description={rtkStatus === null ? t("common.checking") : t("settings.ai.rtk.notInstalledDesc")}
                    >
                      <Button
                        size="sm"
                        onClick={handleGetRtk}
                        className="bg-background shadow-minimal text-foreground hover:bg-foreground/5 rounded-lg"
                      >
                        {t("settings.ai.rtk.getRtk")}
                      </Button>
                      <Button
                        size="sm"
                        onClick={handleRecheckRtk}
                        disabled={rtkRechecking || rtkStatus === null}
                        className="bg-background shadow-minimal text-foreground hover:bg-foreground/5 rounded-lg"
                      >
                        {rtkRechecking ? t("common.checking") : t("settings.ai.rtk.recheck")}
                      </Button>
                    </SettingsRow>
                  )}
                  {rtkStatus?.installed && !rtkStatus.outdated && <RtkExceptions disabled={!rtkEnabled || savingRtk} />}
                </SettingsCard>
              </SettingsSection>
              </div>
            </div>
          </div>
        </ScrollArea>
      </div>
    </div>
  )
}

function GitBashSection() {
  const { t } = useTranslation()
  const [path, setPath] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let stale = false
    setBusy(true)
    setError('')
    window.electronAPI.checkGitBash().then(result => {
      if (!stale) setPath(result.path)
    }).catch(reason => {
      if (!stale) setError(String(reason))
    }).finally(() => {
      if (!stale) setBusy(false)
    })
    return () => { stale = true }
  }, [attempt])

  async function browse() {
    setBusy(true)
    setError('')
    try {
      const file = await window.electronAPI.browseForGitBash()
      if (!file) return
      const result = await window.electronAPI.setGitBashPath(file)
      if (!result.success) throw new Error(result.error ?? t('settings.workspace.failedToSave', { setting: 'Git Bash' }))
      setPath(file)
    } catch (reason) {
      setError(String(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsSection title="Git Bash">
      <SettingsCard>
        <SettingsRow label="bash.exe" description={path || t('onboarding.gitBash.customPath')}>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setAttempt(n => n + 1)}>
            {t('onboarding.gitBash.recheck')}
          </Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={browse}>
            {t('onboarding.gitBash.browse')}
          </Button>
        </SettingsRow>
      </SettingsCard>
      {error && <p role="alert" className="text-destructive-text">{error}</p>}
    </SettingsSection>
  )
}
