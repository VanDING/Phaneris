import DisplaySettingsPage from './DisplaySettingsPage'
import { SettingsHeading } from './SettingsHeading'
/**
 * AppearanceSettingsPage
 *
 * Visual customization settings: theme mode, color theme, font,
 * workspace avatar colors, and CLI tool icon mappings.
 */

import { useState, useEffect, useMemo, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { DATA_DIR_NAME } from '@phaneris/shared/identity.generated'
import type { ColumnDef } from '@/components/ui/data-table-features'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { ScrollArea } from '@/components/ui/scroll-area'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { EditPopover, EditButton, getEditConfig } from '@/components/ui/EditPopover'
import { useTheme } from '@/context/ThemeContext'
import { useAppShellContext } from '@/context/AppShellContext'
import { routes } from '@/lib/navigate'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import type { ToolIconMapping } from '../../../shared/types'

import {
  SettingsSection,
  SettingsCard,
  SettingsRow,
  SettingsSegmentedControl,
  SettingsMenuSelectRow,
  SettingsToggle,
} from '@/components/settings'
import { useAtom } from 'jotai'
import * as storage from '@/lib/local-storage'
import { useWorkspaceIcons } from '@/hooks/useWorkspaceIcon'
import { WorkspaceAvatar } from '@/components/ui/workspace-avatar'
import { ColorPicker } from '@/components/ui/color-picker'
import { workspaceAvatarColorsAtom } from '@/atoms/workspace-avatar-colors'
import { kanbanColumnColorsAtom, kanbanColumnStatusAtom, kanbanLivePulseAtom } from '@/atoms/kanban'
import { KANBAN_COLUMNS } from '@/components/app-shell/kanban/status-column'
import { DEFAULT_KANBAN_COLUMN_COLORS } from '@/components/app-shell/kanban/kanban-colors'
import type { KanbanColumnId } from '@/components/app-shell/kanban/types'
import { setProjectColorTreatment, useProjectColorTreatment } from '@/hooks/useProjectColorTreatment'
import { PROJECT_COLOR_PALETTE, type ProjectColorTreatment } from '@/utils/project-colors'
import { Info_DataTable, SortableHeader } from '@/components/info/Info_DataTable'
import { Info_Badge } from '@/components/info/Info_Badge'
import { BUILTIN_THEMES } from '@config/theme'

const builtinOptions = Object.entries(BUILTIN_THEMES).map(([value, theme]) => ({ value, label: theme.name }))

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'appearance',
}

// ============================================
// Tool Icons Table
// ============================================

/**
 * Column definitions for the tool icon mappings table.
 * Shows a preview icon, tool name, and the CLI commands that trigger it.
 */
const getToolIconColumns = (t: (key: string) => string): ColumnDef<ToolIconMapping>[] => [
  {
    accessorKey: 'iconDataUrl',
    header: () => <span className="p-1.5 pl-2.5">{t("settings.appearance.iconHeader")}</span>,
    cell: ({ row }) => (
      <div className="p-1.5 pl-2.5">
        <img
          src={row.original.iconDataUrl}
          alt={row.original.displayName}
          className="w-5 h-5 object-contain"
        />
      </div>
    ),
    size: 60,
    enableSorting: false,
  },
  {
    accessorKey: 'displayName',
    header: ({ column }) => <SortableHeader column={column} title={t("settings.appearance.toolHeader")} />,
    cell: ({ row }) => (
      <div className="p-1.5 pl-2.5 font-medium">
        {row.original.displayName}
      </div>
    ),
    size: 150,
  },
  {
    accessorKey: 'commands',
    header: () => <span className="p-1.5 pl-2.5">{t("settings.appearance.commandsHeader")}</span>,
    cell: ({ row }) => (
      <div className="p-1.5 pl-2.5 flex flex-wrap gap-1">
        {row.original.commands.map(cmd => (
          <Info_Badge key={cmd} color="muted" className="font-mono">
            {cmd}
          </Info_Badge>
        ))}
      </div>
    ),
    meta: { fillWidth: true },
    enableSorting: false,
  },
]

// ============================================
// Main Component
// ============================================

export default function AppearanceSettingsPage({ initialSection }: { initialSection?: 'display' }) {
  const { t } = useTranslation()
  const toolIconColumns = useMemo(() => getToolIconColumns(t), [t])

  const {
    mode,
    setMode,
    colorTheme,
    setColorTheme,
    font,
    setFont,
    themeLoadError,
    themePreferenceError,
    snapshot,
  } = useTheme()
  const { workspaces, sessionStatuses } = useAppShellContext()

  const [themeOptions, setThemeOptions] = useState(builtinOptions)
  useEffect(() => {
    const api = window.electronAPI
    if (!api?.loadPresetThemes) return
    let generation = 0
    const refresh = async () => {
      const request = ++generation
      try {
        const themes = await api.loadPresetThemes()
        if (request === generation) setThemeOptions(themes.map(({ id, name }) => ({ value: id, label: name })))
      } catch (error) {
        console.warn('Failed to load theme choices:', error)
      }
    }
    void refresh()
    const unsubscribe = api.onUserThemesChanged?.(refresh)
    const unsubscribeConnection = api.onTransportConnectionStateChanged?.(state => {
      if (state.status === 'connected') void refresh()
    })
    return () => {
      generation++
      unsubscribe?.()
      unsubscribeConnection?.()
    }
  }, [])

  // Fetch workspace icons as data URLs (file:// URLs don't work in renderer)
  const workspaceIconMap = useWorkspaceIcons(workspaces)

  // Tool icon mappings loaded from main process
  const [toolIcons, setToolIcons] = useState<ToolIconMapping[]>([])

  // Resolved path to tool-icons.json (needed for EditPopover and "Edit File" action)
  const [toolIconsJsonPath, setToolIconsJsonPath] = useState<string | null>(null)

  // Connection icon visibility toggle
  const [showConnectionIcons, setShowConnectionIcons] = useState(() =>
    storage.get(storage.KEYS.showConnectionIcons, true)
  )
  const handleConnectionIconsChange = useCallback((checked: boolean) => {
    setShowConnectionIcons(checked)
    storage.set(storage.KEYS.showConnectionIcons, checked)
  }, [])

  // Project color treatment in the SessionList
  const projectColorTreatment = useProjectColorTreatment()
  const handleProjectColorTreatmentChange = useCallback((value: string) => {
    setProjectColorTreatment(value as ProjectColorTreatment)
  }, [])

  // Per-workspace avatar color overrides (persisted in localStorage)
  const [workspaceAvatarColors, setWorkspaceAvatarColors] = useAtom(workspaceAvatarColorsAtom)
  const setWorkspaceAvatarColor = useCallback((workspaceId: string, hex: string) => {
    setWorkspaceAvatarColors(prev => ({ ...prev, [workspaceId]: hex }))
  }, [setWorkspaceAvatarColors])
  const clearWorkspaceAvatarColor = useCallback((workspaceId: string) => {
    setWorkspaceAvatarColors(prev => {
      const next = { ...prev }
      delete next[workspaceId]
      return next
    })
  }, [setWorkspaceAvatarColors])

  // Kanban board appearance (persisted in localStorage via atomWithStorage).
  const [kanbanColumnColors, setKanbanColumnColors] = useAtom(kanbanColumnColorsAtom)
  const setKanbanColumnColor = useCallback((column: KanbanColumnId, hex: string) => {
    setKanbanColumnColors(prev => ({ ...prev, [column]: hex }))
  }, [setKanbanColumnColors])
  const resetKanbanColumnColor = useCallback((column: KanbanColumnId) => {
    setKanbanColumnColors(prev => {
      const next = { ...prev }
      delete next[column]
      return next
    })
  }, [setKanbanColumnColors])
  const [kanbanLivePulse, setKanbanLivePulse] = useAtom(kanbanLivePulseAtom)

  // Per-column status applied when a task is dragged into that column. Empty
  // selection ('') removes the mapping → status left unchanged on move.
  const [kanbanColumnStatus, setKanbanColumnStatus] = useAtom(kanbanColumnStatusAtom)
  const setColumnStatus = useCallback((column: KanbanColumnId, statusId: string) => {
    setKanbanColumnStatus(prev => {
      const next = { ...prev }
      if (statusId) next[column] = statusId
      else delete next[column]
      return next
    })
  }, [setKanbanColumnStatus])
  const columnStatusOptions = useMemo(
    () => [
      { value: '', label: t("settings.appearance.kanbanColumnStatusNone") },
      ...(sessionStatuses ?? []).map(s => ({ value: s.id, label: s.label })),
    ],
    [sessionStatuses, t]
  )

  // Load tool icon mappings and resolve the config file path on mount
  useEffect(() => {
    const load = async () => {
      if (!window.electronAPI) return
      try {
        const [mappings, homeDir] = await Promise.all([
          window.electronAPI.getToolIconMappings(),
          window.electronAPI.getHomeDir(),
        ])
        setToolIcons(mappings)
        setToolIconsJsonPath(`${homeDir}/${DATA_DIR_NAME}/tool-icons/tool-icons.json`)
      } catch (error) {
        console.error('Failed to load tool icon mappings:', error)
      }
    }
    load()
  }, [])

  return (
    <div className="h-full flex flex-col">
      <PanelHeader actions={<HeaderMenu route={routes.view.settings('appearance')} helpFeature="themes" />}
      />
      <div className="flex-1 min-h-0">
        <ScrollArea className="h-full" viewportClassName="mask-fade-y">
          <div className="settings-page-body">
            <SettingsHeading initialSection={initialSection} page="appearance" />
            <div className="space-y-8">

              <div>
                <SettingsCard>
                  <SettingsRow label={t("settings.appearance.mode")}>
                    <SettingsSegmentedControl
                      className="mode-picker"
                      aria-label={t("settings.appearance.mode")}
                      value={mode}
                      onValueChange={setMode}
                      options={(['light', 'dark', 'system'] as const).map(value => ({
                        value,
                        label: t(`settings.appearance.${value}`),
                        icon: <span aria-hidden="true" className={'mode-art mode-art-' + value}><span className="mode-window" /></span>,
                      }))}
                    />
                  </SettingsRow>
                  <SettingsMenuSelectRow
                    label={t("settings.appearance.colorTheme")}
                    value={colorTheme}
                    placeholder={colorTheme}
                    onValueChange={setColorTheme}
                    options={themeOptions}
                  />
                  <SettingsMenuSelectRow
                    label={t("settings.appearance.font")}
                    value={font}
                    onValueChange={value => setFont(value as typeof font)}
                    options={[
                      { value: 'theme', label: t("settings.appearance.fontTheme") },
                      { value: 'inter', label: t("settings.appearance.fontInter") },
                      { value: 'system', label: t("settings.appearance.fontSystem") },
                    ]}
                  />
                </SettingsCard>
                {themeLoadError && (
                  <p className="mt-2 text-meta text-info-text">
                    {t("settings.appearance.themeWarning")} {themeLoadError} ({t("settings.appearance.usingDefaultTheme")})
                  </p>
                )}
                {themePreferenceError && (
                  <p className="mt-2 text-meta text-destructive-text">
                    {themePreferenceError}
                  </p>
                )}
                {!themeLoadError && snapshot.diagnostics.some(item => item.severity === 'warning') && (
                  <ul role="status" className="mt-2 text-meta text-text-secondary space-y-1">
                    {snapshot.diagnostics.filter(item => item.severity === 'warning').map((item, index) => <li key={`${item.path}:${index}`}>
                      {t('settings.appearance.themeWarning')} {item.path}: {item.message}
                    </li>)}
                  </ul>
                )}
              </div>
              <SettingsSection title={t("settings.appearance.interface")}>
                <SettingsCard>
                  <SettingsToggle
                    label={t("settings.appearance.connectionIcons")}
                    checked={showConnectionIcons}
                    onCheckedChange={handleConnectionIconsChange}
                  />
                  <SettingsMenuSelectRow
                    label={t("settings.appearance.projectColorTreatment")}
                    value={projectColorTreatment}
                    onValueChange={handleProjectColorTreatmentChange}
                    options={[
                      { value: 'stripe', label: t("settings.appearance.projectColorStripe") },
                      { value: 'stripe-tint', label: t("settings.appearance.projectColorStripeTint") },
                    ]}
                  />
                </SettingsCard>
              </SettingsSection>
              <DisplaySettingsPage />
              <details className="settings-fold">
                <summary>{t('settings.general.colors')}</summary>
                <div className="space-y-8">
              {/* Workspace identity */}
              {workspaces.length > 0 && (
                <SettingsSection title={t("settings.appearance.workspaceAvatarColor")}>
                  <SettingsCard>
                    {workspaces.map(workspace => {
                      const color = workspaceAvatarColors[workspace.id] || ''
                      const label = t('settings.appearance.workspaceAvatarColorFor', { name: workspace.name })
                      return (
                        <SettingsRow key={workspace.id} label={
                          <div className="flex min-w-0 items-center gap-2">
                            <WorkspaceAvatar
                              workspaceId={workspace.id}
                              workspaceName={workspace.name}
                              src={workspaceIconMap.get(workspace.id)}
                              className="size-4 shrink-0 rounded"
                            />
                            <span className="truncate" title={workspace.name}>{workspace.name}</span>
                          </div>
                        }>
                          <ColorPicker inline
                            value={color}
                            onChange={hex => setWorkspaceAvatarColor(workspace.id, hex)}
                            onClear={color ? () => clearWorkspaceAvatarColor(workspace.id) : undefined}
                            clearLabel={t('settings.appearance.workspaceAvatarReset')}
                            presets={PROJECT_COLOR_PALETTE}
                            ariaLabel={label}
                            align="end"
                            trigger={
                              <button type="button" className="craft-control flex min-h-6 items-center gap-2 rounded-sm px-2 text-label text-text-secondary hover:bg-foreground/5">
                                <span className="sr-only">{label} · </span>
                                {color && <span aria-hidden="true" className="size-3 rounded-sm border border-border" style={{ backgroundColor: color }} />}
                                {color || t('settings.appearance.workspaceAvatarDefault')}
                              </button>
                            }
                          />
                        </SettingsRow>
                      )
                    })}
                  </SettingsCard>
                </SettingsSection>
              )}
              {/* Kanban board — column colors + live-pulse toggle */}
              <SettingsSection title={t("settings.appearance.kanbanBoard")}>
                <SettingsCard>
                  {KANBAN_COLUMNS.map(column => {
                    const merged = kanbanColumnColors[column.id] ?? DEFAULT_KANBAN_COLUMN_COLORS[column.id]
                    return (
                      <SettingsRow key={column.id} label={t(column.labelKey)}>
                        <ColorPicker inline
                          value={merged}
                          onChange={(hex) => setKanbanColumnColor(column.id, hex)}
                          onClear={kanbanColumnColors[column.id] ? () => resetKanbanColumnColor(column.id) : undefined}
                          clearLabel={t("settings.appearance.kanbanColumnColorReset")}
                          presets={PROJECT_COLOR_PALETTE}
                          ariaLabel={t("settings.appearance.kanbanColumnColor", { column: t(column.labelKey) })}
                          align="end"
                        />
                      </SettingsRow>
                    )
                  })}
                  <SettingsToggle
                    label={t("settings.appearance.kanbanLivePulse")}
                    checked={kanbanLivePulse}
                    onCheckedChange={setKanbanLivePulse}
                  />
                </SettingsCard>
              </SettingsSection>

              {/* Kanban status automation — status applied on drag into a column */}
              <SettingsSection
                title={t("settings.appearance.kanbanColumnStatus")}
                description={t("settings.appearance.kanbanColumnStatusDesc")}
              >
                <SettingsCard>
                  {KANBAN_COLUMNS.map(column => (
                    <SettingsMenuSelectRow
                      key={column.id}
                      controlWidth="short"
                      label={t(column.labelKey)}
                      ariaLabel={t(column.labelKey) + ' · ' + (columnStatusOptions.find(option => option.value === (kanbanColumnStatus[column.id] ?? ''))?.label ?? '')}
                      value={kanbanColumnStatus[column.id] ?? ''}
                      onValueChange={(value) => setColumnStatus(column.id, value)}
                      options={columnStatusOptions}
                    />
                  ))}
                </SettingsCard>
              </SettingsSection>
                </div>
              </details>
              <details className="settings-fold">
                <summary>{t('settings.appearance.toolIcons')}</summary>
              <SettingsSection
                title={t("settings.appearance.toolIcons")}
                description={t("settings.appearance.toolIconsDesc")}
                action={
                  toolIconsJsonPath ? (
                    <EditPopover embedded
                      trigger={<EditButton />}
                      {...getEditConfig('edit-tool-icons', toolIconsJsonPath)}
                      secondaryAction={{
                        label: t("settings.appearance.editFile"),
                        filePath: toolIconsJsonPath,
                      }}
                    />
                  ) : undefined
                }
              >
                <SettingsCard>
                  <Info_DataTable
                    columns={toolIconColumns}
                    data={toolIcons}
                    searchable={{ placeholder: t("settings.appearance.searchTools") }}
                    maxHeight={480}
                    emptyContent={t("settings.appearance.noToolIcons")}
                  />
                </SettingsCard>
              </SettingsSection>
              </details>
            </div>
          </div>
        </ScrollArea>
      </div>
    </div>
  )
}
