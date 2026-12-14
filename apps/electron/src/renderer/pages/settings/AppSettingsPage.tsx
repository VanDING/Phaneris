import { LANGUAGES, changeAppLanguage, type LanguageCode } from '@phaneris/shared/i18n'
import { FEATURE_FLAGS } from '@phaneris/shared/feature-flags'
import InputSettingsPage from './InputSettingsPage'
import ServerSettingsPage from './ServerSettingsPage'
import { SettingsHeading } from './SettingsHeading'
import { useAtom } from 'jotai'
import { showBackgroundFinishedChipAtom } from '@/atoms/background-finished'
import { useState, useEffect, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Button } from '@/components/ui/button'
import { toast } from '@phaneris/ui/ui/toast'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { routes } from '@/lib/navigate'
import * as storage from '@/lib/local-storage'
import { DocumentFormattedMarkdownOverlay, Spinner } from '@phaneris/ui'
import type { DetailsPageMeta } from '@/lib/navigation-registry'

import {
  SettingsSection,
  SettingsCard,
  SettingsRow,
  SettingsMenuSelectRow,
  SettingsToggle,
} from '@/components/settings'
import { useUpdateChecker } from '@/hooks/useUpdateChecker'
import { getClientPlatform } from '@/platform/client'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'app',
}

export default function AppSettingsPage({ initialSection }: { initialSection?: 'input' | 'shortcuts' | 'server' }) {
  const { t, i18n } = useTranslation()

  // Notifications state
  const [notificationsEnabled, setNotificationsEnabled] = useState(true)

  // Power state
  const [keepAwakeEnabled, setKeepAwakeEnabled] = useState(false)

  const [showBackgroundFinishedChip, setShowBackgroundFinishedChip] = useAtom(showBackgroundFinishedChipAtom)
  // Auto-update state (Check Now / Update Ready only shown in Electron, not WebUI)
  const isElectron = getClientPlatform().kind === 'electron'
  const [dismissed, setDismissed] = useState<string | null>(null)
  useEffect(() => {
    if (!isElectron || !window.electronAPI.clearDismissedUpdateVersion) return
    const refresh = () => {
      window.electronAPI.getDismissedUpdateVersion().then(setDismissed).catch(() => setDismissed(null))
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [isElectron])

  const restoreReminders = async () => {
    if (!dismissed || !window.electronAPI.clearDismissedUpdateVersion) return
    try {
      await window.electronAPI.clearDismissedUpdateVersion(dismissed)
      setDismissed(await window.electronAPI.getDismissedUpdateVersion())
    } catch {
      toast.error(t('toast.failedToSaveSetting', { setting: t('settings.extra.reminders') }))
    }
  }

  const updateChecker = useUpdateChecker()
  const [isCheckingForUpdates, setIsCheckingForUpdates] = useState(false)

  const handleCheckForUpdates = useCallback(async () => {
    setIsCheckingForUpdates(true)
    try {
      await updateChecker.checkForUpdates()
    } finally {
      setIsCheckingForUpdates(false)
    }
  }, [updateChecker])

  // What's New overlay (release notes)
  const [showWhatsNew, setShowWhatsNew] = useState(false)
  const [releaseNotesContent, setReleaseNotesContent] = useState('')
  const [hasUnseenReleaseNotes, setHasUnseenReleaseNotes] = useState(false)

  // Check for unseen release notes on mount
  useEffect(() => {
    window.electronAPI.getLatestReleaseVersion().then((latestVersion) => {
      if (!latestVersion) return
      const lastSeen = storage.get(storage.KEYS.whatsNewLastSeenVersion, '')
      setHasUnseenReleaseNotes(lastSeen !== latestVersion)
    })
  }, [])

  const handleWhatsNewClick = useCallback(async () => {
    const content = await window.electronAPI.getReleaseNotes()
    setReleaseNotesContent(content)
    setShowWhatsNew(true)
    setHasUnseenReleaseNotes(false)
    // Update last seen version
    const latestVersion = await window.electronAPI.getLatestReleaseVersion()
    if (latestVersion) {
      storage.set(storage.KEYS.whatsNewLastSeenVersion, latestVersion)
    }
  }, [])

  // Load settings on mount
  const loadSettings = useCallback(async () => {
    if (!isElectron) return
    try {
      const [notificationsOn, keepAwakeOn] = await Promise.all([
        window.electronAPI.getNotificationsEnabled(),
        window.electronAPI.getKeepAwakeWhileRunning(),
      ])
      setNotificationsEnabled(notificationsOn)
      setKeepAwakeEnabled(keepAwakeOn)
    } catch (error) {
      console.error('Failed to load settings:', error)
    }
  }, [isElectron])

  useEffect(() => {
    void loadSettings()
  }, [loadSettings])

  const handleNotificationsEnabledChange = useCallback(async (enabled: boolean) => {
    setNotificationsEnabled(enabled)
    await window.electronAPI.setNotificationsEnabled(enabled)
    // In-app confirmation, replacing the OS toast the main process used to fire.
    if (enabled) {
      toast.success(t('toast.notificationsEnabled'), {
        description: t('toast.notificationsEnabledDesc'),
      })
    }
  }, [t])

  const handleKeepAwakeEnabledChange = useCallback(async (enabled: boolean) => {
    setKeepAwakeEnabled(enabled)
    await window.electronAPI.setKeepAwakeWhileRunning(enabled)
  }, [])

  return (
    <div className="h-full flex flex-col">
      <PanelHeader actions={<HeaderMenu route={routes.view.settings('app')} helpFeature="app-settings" />} />
      <div className="flex-1 min-h-0">
        <ScrollArea className="h-full" viewportClassName="mask-fade-y">
          <div className="settings-page-body">
            <SettingsHeading initialSection={initialSection} page="app" />
            <div className="space-y-8">

              <SettingsCard>
                  <SettingsMenuSelectRow
                    label={t("settings.appearance.language")}
                    description={t('settings.appearance.languageHint')}
                    value={(i18n.resolvedLanguage ?? i18n.language) as LanguageCode}
                    onValueChange={(value) => {
                      void changeAppLanguage(value)
                      window.electronAPI?.changeLanguage?.(value)
                    }}
                    options={Object.entries(LANGUAGES).map(([code, config]) => ({
                      value: code,
                      label: config.nativeName,
                    }))}
                  />
                  {isElectron && (
                    <SettingsToggle
                      label={t("settings.notifications.desktopNotifications")}
                      checked={notificationsEnabled}
                      onCheckedChange={handleNotificationsEnabledChange}
                    />
                  )}
                  <SettingsToggle
                    label={t("settings.appearance.backgroundFinishedChip")}
                    checked={showBackgroundFinishedChip}
                    onCheckedChange={setShowBackgroundFinishedChip}
                  />
                {isElectron && (
                    <SettingsToggle
                      label={t("settings.power.keepScreenAwake")}
                      checked={keepAwakeEnabled}
                      onCheckedChange={handleKeepAwakeEnabledChange}
                    />
                )}
              </SettingsCard>
              <InputSettingsPage />
              <SettingsSection title={t("settings.general.system")}>
                {(isElectron || FEATURE_FLAGS.embeddedServer) && (
                  <details data-section="server" className="settings-fold">
                    <summary>{t('settings.server.title')}</summary>
                    <ServerSettingsPage />
                  </details>
                )}
                <SettingsCard>
                  <SettingsRow label={t("settings.about.version")}>
                    <div className="flex items-center gap-2">
                      <span className="text-text-secondary">
                        {updateChecker.updateInfo?.currentVersion ?? t("common.loading")}
                      </span>
                      {isElectron && updateChecker.isDownloading && updateChecker.updateInfo?.latestVersion && (
                        <div className="flex items-center gap-2 text-text-secondary text-body">
                          <Spinner className="w-3 h-3" />
                          <span>{t("settings.about.downloading", { version: updateChecker.updateInfo.latestVersion, percent: updateChecker.downloadProgress })}</span>
                        </div>
                      )}
                    </div>
                  </SettingsRow>
                  <SettingsRow label={t("settings.about.whatsNew")}>
                    <Button
                      variant="outline"
                      size="sm"
                      className="relative"
                      onClick={handleWhatsNewClick}
                    >
                      {hasUnseenReleaseNotes && (
                        <span className="absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-accent" />
                      )}
                      {t('common.open')}
                    </Button>
                  </SettingsRow>
                  {isElectron && updateChecker.selfUpdateEnabled && (
                    <SettingsRow label={t("settings.about.checkForUpdates")}>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleCheckForUpdates}
                        disabled={isCheckingForUpdates}
                      >
                        {isCheckingForUpdates ? (
                          <>
                            <Spinner className="mr-1.5" />
                            {t("common.checking")}
                          </>
                        ) : (
                          t("settings.about.checkNow")
                        )}
                      </Button>
                    </SettingsRow>
                  )}
                  {/* No feed configured: say so instead of offering a button that
                      cannot do anything, and instead of reporting success. */}
                  {isElectron && !updateChecker.selfUpdateEnabled && (
                    <SettingsRow label={t("settings.about.checkForUpdates")}>
                      <span className="text-meta text-text-secondary">
                        {t("settings.about.updatesUnavailable")}
                      </span>
                    </SettingsRow>
                  )}
                  {dismissed && (
                    <SettingsRow label={t('settings.extra.reminders')} description={dismissed}>
                      <Button size="sm" variant="outline" onClick={restoreReminders}>{t('settings.extra.restore')}</Button>
                    </SettingsRow>
                  )}
                  {isElectron && updateChecker.isReadyToInstall && updateChecker.updateInfo?.latestVersion && (
                    <SettingsRow label={t("settings.about.updateReady")}>
                      <Button
                        size="sm"
                        onClick={updateChecker.installUpdate}
                      >
                        {t("settings.about.restartToUpdate", { version: updateChecker.updateInfo.latestVersion })}
                      </Button>
                    </SettingsRow>
                  )}
                </SettingsCard>
              </SettingsSection>
            </div>
          </div>
        </ScrollArea>
      </div>
      <DocumentFormattedMarkdownOverlay
        isOpen={showWhatsNew}
        onClose={() => setShowWhatsNew(false)}
        content={releaseNotesContent}
        onOpenUrl={(url) => window.electronAPI.openUrl(url)}
      />
    </div>
  )
}
