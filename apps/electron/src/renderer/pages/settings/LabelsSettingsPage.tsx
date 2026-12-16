/**
 * LabelsSettingsPage
 *
 * Displays workspace label configuration in two data tables:
 * 1. Label Hierarchy - tree table with expand/collapse showing all labels
 * 2. Auto-Apply Rules - flat table showing all regex rules across labels
 *
 * Each section has an Edit button that opens an EditPopover for AI-assisted editing
 * of the underlying labels/config.json file.
 *
 * Data is loaded via the useLabels hook which subscribes to live config changes.
 */

import { SettingsHeading } from './SettingsHeading'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { ScrollArea } from '@/components/ui/scroll-area'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { routes } from '@/lib/navigate'
import { useTranslation } from 'react-i18next'

import { EditPopover, EditButton, getEditConfig } from '@/components/ui/EditPopover'
import { Loader2 } from '@phaneris/ui/icons'
import { useAppShellContext, useActiveWorkspace } from '@/context/AppShellContext'
import { useLabels } from '@/hooks/useLabels'
import { LabelsDataTable, AutoRulesDataTable } from '@/components/info'
import { SettingsSection, SettingsCard } from '@/components/settings'

export default function LabelsSettingsPage() {
  const { t } = useTranslation()
  const { activeWorkspaceId } = useAppShellContext()
  const activeWorkspace = useActiveWorkspace()
  const { labels, isLoading } = useLabels(activeWorkspaceId)

  // Resolve edit configs using the workspace root path
  const rootPath = activeWorkspace?.rootPath || ''
  const labelsEditConfig = getEditConfig('edit-labels', rootPath)
  const autoRulesEditConfig = getEditConfig('edit-auto-rules', rootPath)

  // Secondary action: open the labels config file directly in system editor
  const editFileAction = rootPath
    ? {
        label: t('common.editFile'),
        filePath: `${rootPath}/labels/config.json`,
      }
    : undefined

  return (
    <div className="h-full flex flex-col">
      <PanelHeader actions={<HeaderMenu route={routes.view.settings('labels')} helpFeature="workspaces" />} />
      <ScrollArea className="flex-1 min-h-0" viewportClassName="mask-fade-y">
        <div className="settings-page-body">
          <SettingsHeading page="labels" />
          <div className="space-y-8" data-section="labels">
            {!activeWorkspaceId ? (
              t('settings.workspace.noWorkspaceSelected')
            ) : isLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-5 h-5 animate-spin text-text-secondary" />
              </div>
            ) : (
              <>
                {/* Label Hierarchy Section */}
                <SettingsSection
                  title={t('settings.labels.labelHierarchy')}
                  action={
                    <EditPopover
                      embedded
                      trigger={<EditButton />}
                      context={labelsEditConfig.context}
                      example={labelsEditConfig.example}
                      displayLabel={labelsEditConfig.displayLabel}
                      model={labelsEditConfig.model}
                      systemPromptPreset={labelsEditConfig.systemPromptPreset}
                      secondaryAction={editFileAction}
                    />
                  }
                >
                  <SettingsCard className="p-0">
                    {labels.length > 0 ? (
                      <LabelsDataTable
                        data={labels}
                        searchable
                        maxHeight={350}
                        fullscreen
                        fullscreenTitle={t('settings.labels.labelHierarchy')}
                      />
                    ) : (
                      <div className="p-8 text-center text-text-secondary">
                        <p className="text-body">{t('settings.labels.noLabels')}</p>
                        <p className="text-meta mt-1 text-text-secondary">{t('settings.labels.noLabelsDesc')}</p>
                      </div>
                    )}
                  </SettingsCard>
                </SettingsSection>

                {/* Auto-Apply Rules Section */}
                <SettingsSection
                  title={t('settings.labels.autoApplyRules')}
                  action={
                    <EditPopover
                      embedded
                      trigger={<EditButton />}
                      context={autoRulesEditConfig.context}
                      example={autoRulesEditConfig.example}
                      displayLabel={autoRulesEditConfig.displayLabel}
                      model={autoRulesEditConfig.model}
                      systemPromptPreset={autoRulesEditConfig.systemPromptPreset}
                      secondaryAction={editFileAction}
                    />
                  }
                >
                  <SettingsCard className="p-0">
                    <AutoRulesDataTable
                      data={labels}
                      searchable
                      maxHeight={350}
                      fullscreen
                      fullscreenTitle={t('settings.labels.autoApplyRules')}
                    />
                  </SettingsCard>
                </SettingsSection>
              </>
            )}
          </div>
        </div>
      </ScrollArea>
    </div>
  )
}
