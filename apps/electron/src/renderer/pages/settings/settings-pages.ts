/**
 * Settings Page Components Registry
 *
 * Maps settings subpage IDs to their React components.
 * TypeScript enforces that all pages defined in settings-registry have a component here.
 *
 * To add a new settings page:
 * 1. Add to SETTINGS_PAGES in shared/settings-registry.ts
 * 2. Create the page component (e.g., NewSettingsPage.tsx)
 * 3. Add to SETTINGS_PAGE_COMPONENTS below
 * 4. Add icon to SETTINGS_ICONS in components/icons/SettingsIcons.tsx
 */

import { createElement, lazy, type ComponentType } from 'react'
import type { SettingsSubpage } from '../../../shared/settings-registry'

const UsageSettingsPage = lazy(() => import('./UsageSettingsPage'))
const DefaultsSettingsPage = lazy(() => import('./DefaultsSettingsPage'))
const ToolsSettingsPage = lazy(() => import('./ToolsSettingsPage'))
const AppSettingsPage = lazy(() => import('./AppSettingsPage'))
const DecisionSettingsPage = lazy(() => import('./DecisionSettingsPage'))
const ShortcutsPage = lazy(() => import('./ShortcutsPage'))
const LabelsSettingsPage = lazy(() => import('./LabelsSettingsPage'))
const AiSettingsPage = lazy(() => import('./AiSettingsPage'))
const AppearanceSettingsPage = lazy(() => import('./AppearanceSettingsPage'))
const WorkspaceSettingsPage = lazy(() => import('./WorkspaceSettingsPage'))
const PermissionsSettingsPage = lazy(() => import('./PermissionsSettingsPage'))
const MessagingSettingsPage = lazy(() => import('./MessagingSettingsPage'))
const PreferencesPage = lazy(() => import('./PreferencesPage'))

/**
 * Map of settings subpage IDs to their page components.
 * TypeScript will error if a page from SETTINGS_PAGES is missing here.
 */
export const SETTINGS_PAGE_COMPONENTS: Record<SettingsSubpage, ComponentType> = {
  usage: UsageSettingsPage,
  display: () => createElement(AppearanceSettingsPage, { initialSection: 'display' }),
  defaults: DefaultsSettingsPage,
  tools: ToolsSettingsPage,
  app: AppSettingsPage,
  ai: AiSettingsPage,
  decisions: DecisionSettingsPage,
  appearance: AppearanceSettingsPage,
  input: () => createElement(AppSettingsPage, { initialSection: 'input' }),
  workspace: WorkspaceSettingsPage,
  permissions: PermissionsSettingsPage,
  labels: LabelsSettingsPage,
  messaging: MessagingSettingsPage,
  server: () => createElement(AppSettingsPage, { initialSection: 'server' }),
  shortcuts: ShortcutsPage,
  preferences: PreferencesPage,
}

/**
 * Get the component for a settings subpage
 */
export function getSettingsPageComponent(subpage: SettingsSubpage): ComponentType {
  return SETTINGS_PAGE_COMPONENTS[subpage]
}
