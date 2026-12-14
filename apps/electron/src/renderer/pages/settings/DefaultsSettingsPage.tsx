import LabelsSettingsPage from './LabelsSettingsPage'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@phaneris/ui'
import { WorkspaceConversationSettings } from '@/components/settings/WorkspaceConversationSettings'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { ScrollArea } from '@/components/ui/scroll-area'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { useAppShellContext } from '@/context/AppShellContext'
import { routes } from '@/lib/navigate'
import type { LoadedSource, WorkspaceSettings } from '../../../shared/types'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import { SourceAvatar } from '@/components/ui/source-avatar'
import { SettingsSection, SettingsCard, SettingsToggle } from '@/components/settings'
import { ChatStartersSection } from './ChatStartersSection'
import { announceWorkspaceSettingsChanged } from '@/lib/workspace-settings-events'
import { SettingsHeading } from './SettingsHeading'
import { WorkspaceSettingsLoader, useWorkspaceSettingWriter } from './WorkspaceSettingsLoader'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'defaults',
}

export default function DefaultsSettingsPage({ initialSection }: { initialSection?: 'labels' }) {
  const { t } = useTranslation()
  const { activeWorkspaceId } = useAppShellContext()
  return (
    <div className="h-full flex flex-col">
      <PanelHeader actions={<HeaderMenu route={routes.view.settings('defaults')} helpFeature="workspaces" />} />
      <div className="flex-1 min-h-0">
        <ScrollArea className="h-full" viewportClassName="mask-fade-y">
          <div className="settings-page-body">
            <SettingsHeading initialSection={initialSection} page="defaults" />
            {activeWorkspaceId ? (
              <WorkspaceSettingsLoader key={activeWorkspaceId} workspaceId={activeWorkspaceId}>
                {(settings) => <ConversationDefaults activeWorkspaceId={activeWorkspaceId} settings={settings} />}
              </WorkspaceSettingsLoader>
            ) : (
              t('settings.workspace.noWorkspaceSelected')
            )}
          </div>
        </ScrollArea>
      </div>
    </div>
  )
}

function ConversationDefaults({
  activeWorkspaceId,
  settings,
}: {
  activeWorkspaceId: string
  settings: WorkspaceSettings
}) {
  const { t } = useTranslation()
  const { pendingSettings, updateWorkspaceSetting } = useWorkspaceSettingWriter(activeWorkspaceId)
  const [availableSources, setAvailableSources] = useState<LoadedSource[] | null>(null)
  const [sourceError, setSourceError] = useState(false)
  const [enabledSourceSlugs, setEnabledSourceSlugs] = useState(settings.enabledSourceSlugs ?? [])
  useEffect(() => {
    let stale = false
    const apply = (sources: LoadedSource[]) => {
      setAvailableSources(sources)
      setSourceError(false)
      const valid = new Set(sources.map((source) => source.config.slug))
      setEnabledSourceSlugs((current) => current.filter((slug) => valid.has(slug)))
    }
    window.electronAPI
      .getSources(activeWorkspaceId)
      .then((sources) => {
        if (!stale) apply(sources)
      })
      .catch(() => {
        if (!stale) setSourceError(true)
      })
    const unsubscribe = window.electronAPI.onSourcesChanged((id, sources) => {
      if (id !== activeWorkspaceId) return
      stale = true
      apply(sources)
    })
    return () => {
      stale = true
      unsubscribe()
    }
  }, [activeWorkspaceId])

  const handleSourceToggle = useCallback(
    async (slug: string, checked: boolean) => {
      const newSlugs = checked ? [...enabledSourceSlugs, slug] : enabledSourceSlugs.filter((s) => s !== slug)
      if (await updateWorkspaceSetting('enabledSourceSlugs', newSlugs)) setEnabledSourceSlugs(newSlugs)
    },
    [enabledSourceSlugs, updateWorkspaceSetting]
  )

  return (
    <div className="space-y-8">
      <WorkspaceConversationSettings key={activeWorkspaceId} workspaceId={activeWorkspaceId} />
      {/* Chat starters — new-chat prompt chips (max 3) */}
      <SettingsSection title={t('settings.workspace.chatStartersTitle')}>
        <SettingsCard>
          <div className="py-3">
            <ChatStartersSection
              key={`starters-${activeWorkspaceId}`}
              workspaceId={activeWorkspaceId}
              onSaved={() => announceWorkspaceSettingsChanged(activeWorkspaceId)}
            />
          </div>
        </SettingsCard>
      </SettingsSection>
      {/* Default Sources */}
      <SettingsSection title={t('settings.workspace.defaultSources')}>
        {sourceError ? (
          <p role="alert">{t('settings.workspace.loadFailed')}</p>
        ) : !availableSources ? (
          t('common.loading')
        ) : availableSources.length > 0 ? (
          <SettingsCard>
            {availableSources.map((source) => (
              <SettingsToggle
                key={source.config.slug}
                label={
                  <span className="inline-flex items-center gap-2">
                    <SourceAvatar source={source} size="xs" />
                    {source.config.name}
                  </span>
                }
                description={source.config.tagline}
                checked={enabledSourceSlugs.includes(source.config.slug)}
                disabled={pendingSettings.has('enabledSourceSlugs')}
                onCheckedChange={(checked) => handleSourceToggle(source.config.slug, checked)}
              />
            ))}
          </SettingsCard>
        ) : (
          <p className="text-body text-text-secondary">{t('settings.workspace.noSourcesConfigured')}</p>
        )}
      </SettingsSection>

      <LabelsSettingsPage />
    </div>
  )
}
