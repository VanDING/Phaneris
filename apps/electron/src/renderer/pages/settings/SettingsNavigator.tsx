/**
 * SettingsNavigator
 *
 * Navigator panel content for settings. Displays a list of settings sections
 * (App, Workspace, Shortcuts, Preferences) that can be selected to show in the details panel.
 *
 * Shares row geometry with the primary sidebar.
 */

import { useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { MoreHorizontal, AppWindow } from '@phaneris/ui/icons'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  StyledDropdownMenuContent,
  StyledDropdownMenuItem,
} from '@/components/ui/styled-dropdown'
import { DropdownMenuProvider } from '@/components/ui/menu-context'
import { cn } from '@/lib/utils'
import { Separator } from '@/components/ui/separator'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import type { SettingsSubpage } from '../../../shared/types'
import { SETTINGS_ITEMS } from '../../../shared/menu-schema'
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
  icon: React.ComponentType<{ className?: string }>
}

interface SettingsItemRowProps {
  item: SettingsItem
  isSelected: boolean
  isFirst: boolean
  onSelect: () => void
}

/**
 * SettingsItemRow - Individual settings item with dropdown menu
 * Tracks menu open state to keep "..." button visible when menu is open
 */
function SettingsItemRow({ item, isSelected, isFirst, onSelect }: SettingsItemRowProps) {
  const { t } = useTranslation()
  const [menuOpen, setMenuOpen] = useState(false)
  const Icon = item.icon

  // Open settings page in a new window via deep link
  const handleOpenInNewWindow = () => {
    window.electronAPI.openUrl(`phaneris://settings/${item.id}?window=focused`)
  }

  return (
    <div className="settings-item relative" data-selected={isSelected || undefined}>
      {!isFirst && <Separator className="settings-separator absolute w-auto" />}
      <div className="settings-content relative group select-none">
        <button
          type="button"
          onClick={onSelect}
          aria-current={isSelected ? 'page' : undefined}
          className={cn(
            'settings-nav-row craft-control craft-row-focus flex w-full items-center gap-2 rounded-control text-left text-body',
            // Fast hover transition (75ms vs default 150ms)
            'transition-[background-color] duration-75',
            isSelected
              ? 'bg-foreground/5 font-medium text-foreground hover:bg-foreground/7'
              : 'font-normal text-text-secondary hover:bg-foreground/2'
          )}
        >
          <Icon className="settings-nav-icon shrink-0" />
          <span className="min-w-0 break-words">{item.label}</span>
        </button>
        <DropdownMenu modal={true} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={t('common.moreActions')}
              data-touch-reveal="true"
              className={cn(
                'settings-nav-action craft-icon-button craft-row-actions absolute top-1/2 z-component-chrome inline-flex -translate-y-1/2 items-center justify-center hover:bg-foreground/10 data-popup-open:bg-foreground/10',
                menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
              )}
            >
              <MoreHorizontal className="size-4 text-text-secondary" />
            </button>
          </DropdownMenuTrigger>
          <StyledDropdownMenuContent align="end">
            <DropdownMenuProvider>
              <StyledDropdownMenuItem onClick={handleOpenInNewWindow}>
                <AppWindow className="h-3.5 w-3.5" />
                <span className="flex-1">{t("sessionMenu.openInNewWindow")}</span>
              </StyledDropdownMenuItem>
            </DropdownMenuProvider>
          </StyledDropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}

export default function SettingsNavigator({
  selectedSubpage,
  onSelectSubpage,
}: SettingsNavigatorProps) {
  const { t } = useTranslation()

  const settingsItems: SettingsItem[] = useMemo(() =>
    SETTINGS_ITEMS.map((item) => ({
      id: item.id,
      label: t(item.labelKey),
      icon: SETTINGS_ICONS[item.id],
    })),
    [t]
  )

  return (
    <div className="settings-navigator sidebar-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="grid grid-cols-1 gap-y-[var(--sidebar-rail-gap)] py-1">
        {settingsItems.map((item, index) => (
          <SettingsItemRow
            key={item.id}
            item={item}
            isSelected={selectedSubpage === item.id}
            isFirst={index === 0}
            onSelect={() => onSelectSubpage(item.id)}
          />
        ))}
      </div>
    </div>
  )
}
