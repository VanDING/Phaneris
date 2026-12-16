import { useSetAtom } from 'jotai'
import { settingsTargetAtom, searchSettings } from './settings-search'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useAppShellContext } from '@/context/AppShellContext'
import { SettingsMenuSelect } from '@/components/settings'
import { FEATURE_FLAGS } from '@phaneris/shared/feature-flags'
import { useTranslation } from 'react-i18next'
import { Search, X } from '@phaneris/ui/icons'
import { settingsDestination } from '../../../shared/settings-registry'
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
  optionId?: string
  onSelect: () => void
}

function SettingsItemRow({ item, isSelected, optionId, onSelect }: SettingsItemRowProps) {
  const Icon = item.icon
  return (
    <div className="settings-item relative" data-selected={isSelected || undefined}>
      <div className="relative group select-none">
        <button
          type="button"
          onClick={onSelect}
          id={optionId}
          role={optionId ? 'option' : undefined}
          aria-selected={optionId ? isSelected : undefined}
          aria-current={!optionId && isSelected ? 'page' : undefined}
          className={cn(
            'settings-nav-row craft-control craft-row-focus flex w-full items-center gap-2 rounded-control text-left text-body',
            // Fast hover transition (75ms vs default 150ms)
            'transition-[background-color] duration-75',
            item.match && 'py-1.5',
            isSelected
              ? 'bg-accent/10 font-medium text-accent hover:bg-accent/15'
              : 'font-normal text-foreground hover:bg-foreground/5'
          )}
        >
          <Icon className="settings-nav-icon shrink-0" />
          <span className="min-w-0 truncate">
            {item.match ? (
              <>
                <span className="block whitespace-normal break-words">{item.match}</span>
                <span className="block text-meta text-text-secondary">{item.label}</span>
              </>
            ) : (
              item.label
            )}
          </span>
        </button>
      </div>
    </div>
  )
}

export default function SettingsNavigator({ selectedSubpage, onSelectSubpage }: SettingsNavigatorProps) {
  const { t } = useTranslation()
  const { activeWorkspaceId, workspaces, onSelectWorkspace } = useAppShellContext()
  const selectTarget = useSetAtom(settingsTargetAtom)
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const listId = useId()
  const [cursor, setCursor] = useState(0)
  const needle = query.trim()
  const items = useMemo(
    () =>
      needle
        ? searchSettings(needle, (key) => t(key), {
            proxy: !isWebUI,
            server: FEATURE_FLAGS.embeddedServer,
          })
        : [],
    [needle, t]
  )
  const active = Math.min(cursor, Math.max(0, items.length - 1))
  const changeQuery = (value: string) => {
    setCursor(0)
    setQuery(value)
  }

  const select = (item: {
    id: SettingsSubpage
    label: string
    key?: string
    section?: SettingsSubpage
    match?: string
  }) => {
    selectTarget({ page: item.id, key: item.key ?? '', section: item.section, label: item.match ?? item.label })
    onSelectSubpage(item.id)
  }

  useEffect(() => {
    if (items.length) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [active, items, listId])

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
            role="combobox"
            aria-expanded={!!needle}
            aria-controls={needle ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={items.length ? `${listId}-${active}` : undefined}
            aria-keyshortcuts="/"
            className="craft-field-input h-9 min-w-0 flex-1 bg-transparent text-body text-foreground"
            placeholder={t('settings.nav.search')}
            aria-label={t('settings.nav.search')}
            value={query}
            onChange={(e) => changeQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Escape') {
                e.stopPropagation()
                if (query) changeQuery('')
                else e.currentTarget.blur()
              } else if (items.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault()
                e.stopPropagation()
                setCursor((active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
              } else if (e.key === 'Enter' && items[active]) {
                e.preventDefault()
                e.stopPropagation()
                select(items[active])
              }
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
              changeQuery('')
              search.current?.focus()
            }}
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      <div className="sidebar-scroll min-h-0 flex-1 overflow-y-auto pb-4">
        {needle && (
          <div
            id={listId}
            role="listbox"
            aria-label={t('settings.nav.search')}
            className="grid gap-y-[var(--sidebar-rail-gap)]"
          >
            {items.map((item, index) => (
              <SettingsItemRow
                key={`${item.id}/${item.key}`}
                optionId={`${listId}-${index}`}
                item={{ ...item, icon: SETTINGS_ICONS[item.id] }}
                isSelected={index === active}
                onSelect={() => {
                  setCursor(index)
                  select(item)
                }}
              />
            ))}
          </div>
        )}
        {!needle &&
          (['personal', 'application', 'workspace'] as const).map((group) => {
            const rows = VISIBLE_SETTINGS_ITEMS.filter((item) => item.group === group).map((item) => ({
              ...item,
              label: t(item.labelKey),
              icon: SETTINGS_ICONS[item.id],
            }))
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
        {needle && !items.length && (
          <p role="status" className="px-2 text-body text-text-secondary">
            {t('chat.noResults')}
          </p>
        )}
      </div>
    </div>
  )
}
