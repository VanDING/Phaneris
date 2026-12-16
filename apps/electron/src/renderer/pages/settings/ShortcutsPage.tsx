/**
 * ShortcutsPage
 *
 * Displays keyboard shortcuts reference from the centralized action registry.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'

import { SettingsSection, SettingsCard, SettingsRow } from '@/components/settings'

import { SettingsHeading } from './SettingsHeading'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { ScrollArea } from '@/components/ui/scroll-area'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { routes } from '@/lib/navigate'
import { isMac } from '@/lib/platform'
import { actionsByCategory, ACTION_CATEGORY_LABEL_KEYS, useActionRegistry, type ActionId } from '@/actions'
import type { ActionCategory } from '@/actions'
import type { ActionDefinition } from '@/actions/types'

interface ShortcutItem {
  keys: string[]
  description: string
}

interface ShortcutSection {
  title: string
  shortcuts: ShortcutItem[]
}

// Component-specific shortcuts that aren't in the centralized registry
function useComponentSpecificSections(): ShortcutSection[] {
  const { t } = useTranslation()
  return [
    {
      title: t('shortcuts.listNavigation'),
      shortcuts: [
        { keys: ['↑', '↓'], description: t('shortcuts.navigateItems') },
        { keys: ['Home'], description: t('shortcuts.goToFirst') },
        { keys: ['End'], description: t('shortcuts.goToLast') },
      ],
    },
    {
      title: t('shortcuts.sessionList'),
      shortcuts: [
        { keys: ['Enter'], description: t('shortcuts.focusChatInput') },
        { keys: ['Right-click'], description: t('shortcuts.openContextMenu') },
        { keys: [isMac ? '⌥' : 'Alt', 'Click'], description: t('shortcuts.addFilterExcluded') },
      ],
    },
    {
      title: t('shortcuts.chatInput'),
      shortcuts: [
        { keys: ['Enter'], description: t('shortcuts.sendMessage') },
        { keys: ['Shift', 'Enter'], description: t('shortcuts.newLine') },
        { keys: ['Esc'], description: t('shortcuts.closeDialogBlur') },
      ],
    },
  ]
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 text-meta font-medium font-sans bg-muted border border-border rounded">
      {children}
    </kbd>
  )
}

// Map action IDs to i18n keys for translated labels
const ACTION_LABEL_KEYS: Partial<Record<ActionId, string>> = {
  'app.newChat': 'shortcuts.action.newChat',
  'app.newChatInPanel': 'shortcuts.action.newChatInPanel',
  'app.settings': 'shortcuts.action.settings',
  'app.toggleTheme': 'shortcuts.action.toggleTheme',
  'app.search': 'shortcuts.action.search',
  'app.keyboardShortcuts': 'shortcuts.action.keyboardShortcuts',
  'app.newWindow': 'shortcuts.action.newWindow',
  'app.quit': 'shortcuts.action.quit',
  'nav.focusSidebar': 'shortcuts.action.focusSidebar',
  'nav.focusNavigator': 'shortcuts.action.focusNavigator',
  'nav.focusChat': 'shortcuts.action.focusChat',
  'nav.nextZone': 'shortcuts.action.focusNextZone',
  'nav.previousZone': 'shortcuts.action.focusPreviousZone',
  'nav.goBack': 'shortcuts.action.goBack',
  'nav.goForward': 'shortcuts.action.goForward',
  'nav.goBackAlt': 'shortcuts.action.goBack',
  'nav.goForwardAlt': 'shortcuts.action.goForward',
  'view.toggleSidebar': 'shortcuts.action.toggleSidebar',
  'view.toggleFocusMode': 'shortcuts.action.toggleFocusMode',
  'navigator.selectAll': 'shortcuts.action.selectAll',
  'navigator.clearSelection': 'shortcuts.action.clearSelection',
  'panel.focusNext': 'shortcuts.action.focusNextSurface',
  'panel.focusPrev': 'shortcuts.action.focusPrevSurface',
  'chat.stopProcessing': 'shortcuts.action.stopProcessing',
  'chat.cyclePermissionMode': 'shortcuts.action.cyclePermissionMode',
  'chat.nextSearchMatch': 'shortcuts.action.nextSearchMatch',
  'chat.prevSearchMatch': 'shortcuts.action.prevSearchMatch',
}

function normalizeKeys(text: string) {
  return text
    .toLowerCase()
    .replace(/⌘|command/g, 'cmd')
    .replace(/⇧/g, 'shift')
    .replace(/⌥|option/g, 'alt')
    .replace(/⌃|control/g, 'ctrl')
    .replace(/[\s+]/g, '')
}

export default function ShortcutsPage() {
  const { t } = useTranslation()
  const [query, setQuery] = React.useState('')
  const { getHotkeyDisplay } = useActionRegistry()
  const registry = (Object.entries(actionsByCategory) as [ActionCategory, ActionDefinition[]][]).map(
    ([category, actions]) => ({
      title: t(ACTION_CATEGORY_LABEL_KEYS[category]),
      shortcuts: actions.flatMap((action) => {
        const id = action.id as ActionId
        const hotkey = getHotkeyDisplay(id)
        if (!hotkey) return []
        const label = ACTION_LABEL_KEYS[id]
        const keys = isMac ? (hotkey.match(/[⌘⇧⌥⌃←→]|Tab|Esc|Enter|Space|./g) ?? []) : hotkey.split('+')
        return [{ description: label ? t(label) : action.label, keys }]
      }),
    })
  )
  const needle = normalizeKeys(query)
  const sections = [...registry, ...useComponentSpecificSections()]
    .map(({ title, shortcuts }) => ({
      title,
      shortcuts: shortcuts.filter(({ keys, description }) =>
        [title, description, keys.join('')].some((value) => normalizeKeys(value).includes(needle))
      ),
    }))
    .filter((section) => section.shortcuts.length > 0)

  return (
    <div className="flex h-full flex-col">
      <PanelHeader actions={<HeaderMenu route={routes.view.settings('shortcuts')} />} />
      <ScrollArea className="min-h-0 flex-1" viewportClassName="mask-fade-y">
        <div className="settings-page-body">
          <SettingsHeading
            page="shortcuts"
            action={
              <input
                type="search"
                className="craft-field-surface h-9 w-60 max-w-full px-3 text-body"
                aria-label={t('settings.shortcuts.filter')}
                placeholder={t('settings.shortcuts.filter')}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
                  event.stopPropagation()
                  event.preventDefault()
                  if (query) setQuery('')
                  else event.currentTarget.blur()
                }}
              />
            }
          />
          <div className="space-y-8">
            {!sections.length && (
              <p role="status" className="text-body text-text-secondary">
                {t('chat.noResults')}
              </p>
            )}
            {sections.map(({ title, shortcuts }) => (
              <SettingsSection key={title} title={title}>
                <SettingsCard>
                  {shortcuts.map(({ description, keys }, index) => (
                    <SettingsRow key={index} label={description}>
                      <div className="flex flex-wrap items-center gap-1">
                        {keys.map((key, i) => (
                          <Kbd key={i}>{key}</Kbd>
                        ))}
                      </div>
                    </SettingsRow>
                  ))}
                </SettingsCard>
              </SettingsSection>
            ))}
          </div>
        </div>
      </ScrollArea>
    </div>
  )
}
