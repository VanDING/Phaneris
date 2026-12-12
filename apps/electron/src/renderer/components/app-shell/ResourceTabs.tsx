import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'jotai'
import { Blocks, Bot, Clock, FolderOpen, Globe, Radio, Zap } from '@phaneris/ui/icons'
import type { AutomationFilter, LoadedSource, NavigationState, SourceFilter } from '../../../shared/types'
import { sourceSelection, automationSelection, skillSelection, pluginSelection } from '@/hooks/useEntitySelection'
import { navigate, routes } from '@/lib/navigate'
import { SegmentedTabs, type SegmentedTabItem } from '@/components/ui/segmented-tabs'
import { getAutomationType, type AutomationListItem } from '../automations/types'
import { McpIcon } from '../icons/McpIcon'

type SourceTab = SourceFilter['sourceType']
type ExtensionTab = 'plugins' | 'skills'
type AutomationTab = AutomationFilter['automationType']
type ResourceTab = SourceTab | ExtensionTab | AutomationTab

// Legacy detail links can omit their category. Derive it from the resource so
// opening a link from a plugin or history keeps the selected row in view.
export function getResourceTab(
  state: NavigationState,
  sources: LoadedSource[],
  automations: AutomationListItem[],
): ResourceTab | null {
  switch (state.navigator) {
    case 'sources':
      return state.filter?.sourceType
        ?? sources.find(source => source.config.slug === state.details?.sourceSlug)?.config.type
        ?? 'api'
    case 'skills':
    case 'plugins':
      return state.navigator
    case 'automations': {
      if (state.filter) return state.filter.automationType
      const item = automations.find(automation => automation.id === state.details?.automationId)
      return item ? getAutomationType(item.event) : 'scheduled'
    }
    default:
      return null
  }
}

function sectionOf(tab: ResourceTab) {
  switch (tab) {
    case 'api': case 'mcp': case 'local': return 'sources'
    case 'skills': case 'plugins': return 'extensions'
    case 'scheduled': case 'event': case 'agentic': return 'automations'
  }
}

function tabRoute(tab: ResourceTab) {
  switch (tab) {
    case 'api': case 'mcp': case 'local': return routes.view.sources({ type: tab })
    case 'plugins': return routes.view.plugins()
    case 'skills': return routes.view.skills()
    case 'scheduled': case 'event': case 'agentic': return routes.view.automations({ type: tab })
  }
}

const initialTabs = { sources: 'api', extensions: 'plugins', automations: 'scheduled' } as const
type Section = keyof typeof initialTabs

export function useResourceTabs(
  workspaceId: string | null,
  state: NavigationState,
  sources: LoadedSource[],
  automations: AutomationListItem[],
  isCompact: boolean,
) {
  const store = useStore()
  const active = getResourceTab(state, sources, automations)
  const lastTabs = React.useRef<Record<Section, ResourceTab>>({ ...initialTabs })
  React.useEffect(() => {
    lastTabs.current = { ...initialTabs }
  }, [workspaceId])

  React.useEffect(() => {
    if (!active) return
    lastTabs.current[sectionOf(active)] = active
    // Range anchors and batch actions are scoped to the visible category.
    const selection = active === 'plugins' ? pluginSelection : active === 'skills' ? skillSelection
      : sectionOf(active) === 'sources' ? sourceSelection : automationSelection
    store.set(selection.resetSelectionAtom)
  }, [workspaceId, active, store])

  const select = React.useCallback((tab: ResourceTab) => {
    navigate(tabRoute(tab), { skipAutoSelect: isCompact })
  }, [isCompact])
  const openSection = React.useCallback((section: Section) => {
    select(lastTabs.current[section])
  }, [select])

  const sourceFilter = React.useMemo<SourceFilter | null>(() =>
    active === 'api' || active === 'mcp' || active === 'local'
      ? { kind: 'type', sourceType: active } : null, [active])
  const automationType = active === 'scheduled' || active === 'event' || active === 'agentic' ? active : undefined
  return { active, sourceFilter, automationType, openSection, select }
}

export function ResourceTabs({ value, onChange, ariaLabel }: {
  ariaLabel: string
  value: ResourceTab
  onChange: (value: ResourceTab) => void
}) {
  const { t } = useTranslation()
  const section = sectionOf(value)
  const items: SegmentedTabItem<ResourceTab>[] = section === 'sources' ? [
    { id: 'api', tooltip: t('sourcesList.typeApi'), label: <Globe className="size-5" /> },
    { id: 'mcp', tooltip: t('sourcesList.typeMcp'), label: <McpIcon className="size-5" /> },
    { id: 'local', tooltip: t('sidebar.localFolders'), label: <FolderOpen className="size-5" /> },
  ] : section === 'extensions' ? [
    { id: 'plugins', tooltip: t('sidebar.plugins'), label: <Blocks className="size-5" /> },
    { id: 'skills', tooltip: t('sidebar.skills'), label: <Zap className="size-5" /> },
  ] : [
    { id: 'scheduled', tooltip: t('sidebar.scheduled'), label: <Clock className="size-5" /> },
    { id: 'event', tooltip: t('sidebar.eventBased'), label: <Radio className="size-5 [&_path]:[stroke-opacity:1]" /> },
    { id: 'agentic', tooltip: t('sidebar.agentic'), label: <Bot className="size-5" /> },
  ]

  return (
    <div className="shrink-0 border-b border-border/50 px-2 pb-1.5 pt-0.5">
      <SegmentedTabs
        key={section}
        ariaLabel={ariaLabel}
        appearance="segment"
        className="gap-0.5 rounded-shape-lg bg-secondary p-0.5"
        items={items}
        value={value}
        onChange={onChange}
      />
    </div>
  )
}
