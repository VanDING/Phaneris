import { useSetAtom } from 'jotai'
import { settingsTargetAtom } from './settings-search'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppShellContext } from '@/context/AppShellContext'
import { SettingsMenuSelect } from '@/components/settings'
import { FEATURE_FLAGS } from '@phaneris/shared/feature-flags'
import { useTranslation } from 'react-i18next'
import { Search, X } from '@phaneris/ui/icons'
import { SETTINGS_PAGES, settingsDestination } from '../../../shared/settings-registry'
import { isWebUI } from '@/lib/platform'
import { cn } from '@/lib/utils'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import type { SettingsSubpage } from '../../../shared/types'
import { VISIBLE_SETTINGS_ITEMS } from '@/lib/settings-menu'
import { SETTINGS_ICONS } from '@/components/icons/SettingsIcons'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'navigator',
}

interface SettingsNavigatorProps {
  /**
   * Currently selected settings subpage. `null` means the bare `settings`
   * route (no row highlighted) — happens in compact mode where the navigator
   * stands alone before the user drills into a subpage.
   */
  selectedSubpage: SettingsSubpage | null
  /** Called when a subpage is selected */
  onSelectSubpage: (subpage: SettingsSubpage) => void
}

interface SettingsItem {
  id: SettingsSubpage
  label: string
  match?: string
  icon: React.ComponentType<{ className?: string }>
}

interface SettingsItemRowProps {
  item: SettingsItem
  isSelected: boolean
  onSelect: () => void
}

function SettingsItemRow({ item, isSelected, onSelect }: SettingsItemRowProps) {
  const Icon = item.icon
  return (
    <div className="settings-item relative" data-selected={isSelected || undefined}>
      <div className="relative group select-none">
        <button
          type="button"
          onClick={onSelect}
          aria-current={isSelected ? 'page' : undefined}
          className={cn(
            'settings-nav-row craft-control craft-row-focus flex w-full items-center gap-2 rounded-control text-left text-body',
            // Fast hover transition (75ms vs default 150ms)
            'transition-[background-color] duration-75',
            isSelected
              ? 'bg-accent/10 font-medium text-accent hover:bg-accent/15'
              : 'font-normal text-foreground hover:bg-foreground/5'
          )}
        >
          <Icon className="settings-nav-icon shrink-0" />
          <span className="min-w-0 truncate">
            {item.label}
            {item.match && <span className="block text-meta text-text-secondary">{item.match}</span>}
          </span>
        </button>
      </div>
    </div>
  )
}

const searchTerms: Partial<Record<SettingsSubpage, string[]>> = {
  preferences: [
    'settings.preferences.activity',
    'settings.profile.edit',
    'settings.profile.callMe',
    'settings.profile.bio',
    'settings.preferences.name',
    'settings.preferences.notes',
    'settings.profile.avatar',
    'settings.preferences.timezone',
    'settings.preferences.location',
    'settings.preferences.city',
    'settings.preferences.region',
    'settings.preferences.country',
    'settings.profile.notes',
    'settings.profile.language',
  ],
  usage: [
    'settings.usage.trend',
    'settings.usage.requests',
    'run.metric.cost',
    'settings.preferences.totalSessions',
    'settings.preferences.lifetimeTokens',
  ],
  app: [
    'settings.notifications.title',
    'settings.power.title',
    'settings.appearance.language',
    'settings.extra.reminders',
    'settings.notifications.desktopNotifications',
    'settings.power.keepScreenAwake',
    'settings.appearance.backgroundFinishedChip',
    'settings.about.versionAndUpdates',
  ],
  appearance: [
    'settings.appearance.mode',
    'settings.general.colors',
    'settings.appearance.workspaceAvatarColor',
    'settings.appearance.colorTheme',
    'settings.appearance.font',
    'settings.appearance.kanbanBoard',
    'settings.appearance.dark',
    'settings.appearance.light',
    'settings.appearance.connectionIcons',
    'settings.appearance.projectColorTreatment',
    'settings.appearance.toolIcons',
  ],
  display: [
    'settings.display.layout',
    'settings.display.nextView',
    'settings.display.diff',
    'diff.enableBackground',
    'trajectory.views.trajectory',
    'trajectory.views.context',
    'trajectory.toolbar.duration',
  ],
  input: [
    'settings.input.sendMessageWith',
    'settings.input.typing',
    'settings.input.autoCapitalisation',
    'settings.input.spellCheck',
    'settings.shortcuts.title',
  ],
  ai: [
    'settings.ai.connections',
    'settings.ai.thinking',
    'settings.ai.context.threshold',
    'settings.ai.images.title',
    'settings.extra.deadline',
    'settings.ai.promptCacheWarming',
    'settings.ai.extendedPromptCache',
  ],
  tools: [
    'settings.tools.builtInBrowser',
    'settings.appearance.richToolDescriptions',
    'settings.ai.rtk.title',
    'settings.extra.remoteScripts',
    'settings.extra.fullOutput',
    'Git Bash',
    'RTK',
  ],
  server: [
    'settings.network.httpProxy',
    'settings.network.bypassRules',
    ...(FEATURE_FLAGS.embeddedServer ? ['settings.server.remoteAccess', 'settings.server.port'] : []),
  ],
  workspace: [
    'settings.workspace.workspaceInfo',
    'settings.workspace.defaultWorkingDir',
    'settings.memory.title',
    'settings.memory.learning',
    'settings.memory.use',
    'settings.assistant.branches',
    'settings.extra.assistantTasks',
    'settings.extra.concurrency',
    'settings.workspace.localMcpServers',
    'settings.workspace.icon',
  ],
  defaults: [
    'settings.workspace.defaultSources',
    'settings.workspace.chatStartersTitle',
    'settings.ai.workspaceModels',
  ],
  permissions: [
    'settings.workspace.defaultMode',
    'settings.workspace.modeCycling',
    'settings.permissions.defaultPermissions',
  ],
  labels: ['settings.labels.autoApplyRules', 'settings.labels.labelHierarchy'],
  messaging: ['settings.extra.messaging', 'Telegram', 'WhatsApp', 'WeCom', 'Lark', 'WeChat'],
}

export default function SettingsNavigator({ selectedSubpage, onSelectSubpage }: SettingsNavigatorProps) {
  const { t } = useTranslation()
  const { activeWorkspaceId, workspaces, onSelectWorkspace } = useAppShellContext()
  const selectTarget = useSetAtom(settingsTargetAtom)
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const needle = query.trim().toLocaleLowerCase()
  const items = useMemo(
    () =>
      VISIBLE_SETTINGS_ITEMS.flatMap((page) => {
        const label = t(page.labelKey)
        const titleMatch = label.toLocaleLowerCase().includes(needle)
        const terms = SETTINGS_PAGES.filter((entry) => settingsDestination(entry.id) === page.id)
          .filter((entry) => entry.id !== 'server' || !isWebUI || FEATURE_FLAGS.embeddedServer)
          .flatMap((entry) => [...(searchTerms[entry.id] ?? []), entry.alias ?? entry.labelKey, entry.id])
        const key = terms.find((term) => {
          const translated = term.includes('.') ? t(term) : term
          return translated.toLocaleLowerCase().includes(needle)
        })
        if (!titleMatch && !key && !page.id.includes(needle)) return []
        const match = key && needle ? (key.includes('.') ? t(key) : key) : undefined
        const section = SETTINGS_PAGES.find(
          (item) => item.id !== page.id && (key === item.labelKey || key === item.id)
        )?.id
        return [{ ...page, label, key, match, section, icon: SETTINGS_ICONS[page.id] }]
      }),
    [needle, t]
  )

  const select = (item: (typeof items)[number]) => {
    selectTarget(
      item.match && item.key
        ? { page: item.id, key: item.key, section: item.section, label: item.match }
        : null
    )
    onSelectSubpage(item.id)
  }

  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if (
        event.key !== '/' ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.isComposing ||
        event.defaultPrevented
      )
        return
      if (
        event.target instanceof Element &&
        event.target.closest('input, textarea, [contenteditable], [role="dialog"]')
      )
        return
      if (!search.current?.getClientRects().length || document.querySelector('[aria-modal="true"]')) return
      event.preventDefault()
      search.current.focus()
    }
    window.addEventListener('keydown', focus)
    return () => window.removeEventListener('keydown', focus)
  }, [])

  return (
    <div className="settings-navigator flex min-h-0 flex-1 flex-col">
      <div className="craft-field-surface craft-field-shell mx-2 mt-1 mb-3 flex shrink-0 items-center text-text-secondary">
        <label className="flex min-w-0 flex-1 cursor-text items-center gap-2 px-2">
          <Search aria-hidden="true" className="size-4 shrink-0" />
          <input
            ref={search}
            aria-keyshortcuts="/"
            className="craft-field-input h-9 min-w-0 flex-1 bg-transparent text-body text-foreground"
            placeholder={t('settings.nav.search')}
            aria-label={t('settings.nav.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Escape') {
                e.stopPropagation()
                if (query) setQuery('')
                else e.currentTarget.blur()
              } else if (e.key === 'Enter' && items[0]) select(items[0])
            }}
          />
          {!query && (
            <kbd aria-hidden="true" className="rounded border border-border px-1 text-meta">
              /
            </kbd>
          )}
        </label>
        {query && (
          <button
            type="button"
            className="craft-icon-button mr-1 grid size-6 shrink-0 place-items-center hover:bg-foreground/5"
            aria-label={t('common.clear')}
            onClick={() => {
              setQuery('')
              search.current?.focus()
            }}
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      <div className="sidebar-scroll min-h-0 flex-1 overflow-y-auto pb-4">
        {(['personal', 'application', 'workspace'] as const).map((group) => {
          const rows = items.filter((item) => item.group === group)
          if (!rows.length) return null
          return (
            <section key={group} className="mb-4">
              <div className="flex min-h-8 items-center justify-between gap-1 px-2 text-meta text-text-secondary">
                <h2>{t(`settings.nav.${group}`)}</h2>
                {group === 'workspace' && activeWorkspaceId && (
                  <SettingsMenuSelect
                    ariaLabel={t('settings.workspace.title')}
                    className="h-7 min-w-0 max-w-[60%] border-0 bg-transparent px-1 text-meta not-focus-visible:shadow-none"
                    value={activeWorkspaceId}
                    options={workspaces.map((ws) => ({ value: ws.id, label: ws.name }))}
                    onValueChange={(id) => void onSelectWorkspace(id)}
                  />
                )}
              </div>
              <div className="grid grid-cols-1 gap-y-[var(--sidebar-rail-gap)]">
                {rows.map((item) => (
                  <SettingsItemRow
                    key={item.id}
                    item={item}
                    isSelected={selectedSubpage !== null && settingsDestination(selectedSubpage) === item.id}
                    onSelect={() => select(item)}
                  />
                ))}
              </div>
            </section>
          )
        })}
        {!items.length && (
          <p role="status" className="px-2 text-body text-text-secondary">
            {t('chat.noResults')}
          </p>
        )}
      </div>
    </div>
  )
}
