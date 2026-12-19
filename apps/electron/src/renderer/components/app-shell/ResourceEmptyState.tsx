import { useTranslation } from 'react-i18next'
import { Button, Cluster } from '@phaneris/ui'
import { DatabaseZap, FolderKanban, Shapes, Webhook, Zap } from '@phaneris/ui/icons'
import { getDocSlug } from '@phaneris/shared/docs/doc-links'
import { openDocs } from '@/atoms/docs'
import { PanelEmptyState } from '@/components/content-panels/PanelEmptyState'
import { EditPopover, getEditConfig, type EditContextKey } from '@/components/ui/EditPopover'
import { useActiveWorkspace, useAppShellContext } from '@/context/AppShellContext'
import type { ResourceSection } from '@/lib/nav-helpers'
import type { SourceFilter } from '../../../shared/types'

const sourceLabels = {
  api: 'sourcesList.filterApi',
  mcp: 'sourcesList.filterMcp',
  local: 'sourcesList.filterLocalFolder',
} as const

/** The same invitation is shown in the primary pane or the compact navigator. */
export function ResourceEmptyState({ resource, sourceType }: {
  resource: ResourceSection
  sourceType?: SourceFilter['sourceType']
}) {
  const { t } = useTranslation()
  const workspace = useActiveWorkspace()
  const { onAddProject } = useAppShellContext()
  const add = (key: EditContextKey, label: string) => workspace && (
    <EditPopover
      align="center"
      trigger={<Button>{label}</Button>}
      {...getEditConfig(key, workspace.rootPath)}
    />
  )

  function content() {
    switch (resource) {
      case 'sources':
        return {
          Icon: DatabaseZap,
          title: sourceType
            ? t('sourcesList.noSourcesOfType', { type: t(sourceLabels[sourceType]) })
            : t('sourcesList.noSourcesConfigured'),
          hint: t('sourcesList.emptyDescription'),
          action: add(sourceType ? `add-source-${sourceType}` : 'add-source', t('sourcesList.addSource')),
        }
      case 'plugins':
        return {
          Icon: Shapes,
          title: t('pluginsList.noPluginsConfigured'),
          hint: t('pluginsList.emptyDescription'),
          action: null,
        }
      case 'skills':
        return {
          Icon: Zap,
          title: t('skillsList.noSkillsConfigured'),
          hint: t('skillsList.emptyDescription'),
          action: add('add-skill', t('skillsList.addSkill')),
        }
      case 'projects':
        return {
          Icon: FolderKanban,
          title: t('projectsList.empty'),
          hint: t('projectsList.emptyDescription'),
          action: onAddProject && <Button onClick={onAddProject}>{t('projectsList.addProject')}</Button>,
        }
      case 'automations':
        return {
          Icon: Webhook,
          title: t('automations.noAutomationsConfigured'),
          hint: t('automations.emptyDescription'),
          action: add('automation-config', t('automations.addAutomation')),
        }
    }
  }

  const { Icon, title, hint, action } = content()
  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-resource-empty={resource}>
      <PanelEmptyState
        contentClassName="min-w-0 px-4 py-2"
        icon={<Icon className="size-6" aria-hidden />}
        title={title}
        hint={hint}
        action={
          <Cluster justify="center">
            {action}
            <Button variant="link" onClick={() => openDocs(getDocSlug(resource))}>
              {t('common.learnMore')}
            </Button>
          </Cluster>
        }
      />
    </div>
  )
}
