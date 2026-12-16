/**
 * Settings Registry - Single Source of Truth
 *
 * This file defines all settings pages in one place. All other files that need
 * settings page information should import from here.
 *
 * To add a new settings page:
 * 1. Add an entry to SETTINGS_PAGES below
 * 2. Create the page component in renderer/pages/settings/
 * 3. Add to SETTINGS_PAGE_COMPONENTS in renderer/pages/settings/settings-pages.ts
 * 4. Add icon to SETTINGS_ICONS in renderer/components/icons/SettingsIcons.tsx
 *
 * That's it - types, routes, and validation are derived automatically.
 */

/**
 * Settings page definition
 */
export interface SettingsPageDefinition {
  /** Unique identifier used in routes and navigation */
  id: string
  /** i18n key for display label in settings navigator */
  labelKey: string
  alias?: string
  group: 'personal' | 'application' | 'workspace'
}

/**
 * The canonical list of all settings pages.
 * Order here determines display order in the settings navigator.
 *
 * ADD NEW PAGES HERE - everything else derives from this list.
 *
 * NOTE: labelKey is an i18n translation key, resolved at render
 * time via t(). Do NOT call i18n.t() here — this module loads before i18n init.
 */
export const SETTINGS_PAGES = [
  { id: 'preferences' as const, labelKey: 'settings.nav.preferences', alias: 'settings.preferences.title', group: 'personal' as const },
  { id: 'usage' as const, labelKey: 'settings.nav.usage', alias: 'settings.pages.usage', group: 'personal' as const },
  { id: 'app' as const, labelKey: 'settings.nav.app', alias: 'settings.app.title', group: 'application' as const },
  { id: 'appearance' as const, labelKey: 'settings.nav.appearance', alias: 'settings.appearance.title', group: 'application' as const },
  { id: 'display' as const, labelKey: 'settings.pages.display', group: 'application' as const },
  { id: 'input' as const, labelKey: 'settings.input.title', group: 'application' as const },
  { id: 'ai' as const, labelKey: 'settings.nav.ai', alias: 'settings.ai.title', group: 'application' as const },
  { id: 'decisions' as const, labelKey: 'settings.nav.decisions', alias: 'settings.ai.decisions.title', group: 'application' as const },
  { id: 'tools' as const, labelKey: 'settings.nav.tools', alias: 'settings.pages.tools', group: 'application' as const },
  { id: 'shortcuts' as const, labelKey: 'settings.shortcuts.title', group: 'application' as const },
  { id: 'server' as const, labelKey: 'settings.server.title', group: 'application' as const },
  { id: 'workspace' as const, labelKey: 'settings.nav.overview', alias: 'settings.pages.workspace', group: 'workspace' as const },
  { id: 'defaults' as const, labelKey: 'settings.nav.defaults', alias: 'settings.pages.defaults', group: 'workspace' as const },
  { id: 'permissions' as const, labelKey: 'settings.nav.permissions', alias: 'settings.permissions.title', group: 'workspace' as const },
  { id: 'labels' as const, labelKey: 'settings.labels.title', group: 'workspace' as const },
  { id: 'messaging' as const, labelKey: 'settings.nav.messaging', alias: 'settings.messaging.title', group: 'workspace' as const },
] satisfies readonly SettingsPageDefinition[]

/**
 * Settings subpage type - derived from SETTINGS_PAGES
 * This replaces the manual union type in types.ts
 */
export type SettingsSubpage = (typeof SETTINGS_PAGES)[number]['id']

/**
 * Array of valid settings subpage IDs - for runtime validation
 */
export const VALID_SETTINGS_SUBPAGES: readonly SettingsSubpage[] = SETTINGS_PAGES.map(p => p.id)

/**
 * Type guard to check if a string is a valid settings subpage
 */
export function isValidSettingsSubpage(value: string): value is SettingsSubpage {
  return VALID_SETTINGS_SUBPAGES.includes(value as SettingsSubpage)
}

/**
 * Get settings page definition by ID
 */
export function getSettingsPage(id: SettingsSubpage): SettingsPageDefinition {
  const page = SETTINGS_PAGES.find(p => p.id === id)
  if (!page) throw new Error(`Unknown settings page: ${id}`)
  return page
}

/** Old URLs and command links still address a specific section. */
export function settingsDestination(page: SettingsSubpage): SettingsSubpage {
  switch (page) {
    case 'input':
    case 'server':
      return 'app'
    case 'display':
      return 'appearance'
    default:
      return page
  }
}
