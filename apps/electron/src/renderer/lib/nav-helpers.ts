/**
 * Navigation helpers
 *
 * Small pure helpers over `NavigationState`. Keep these stateless and free of
 * React/Jotai imports — they're consumed both inside hooks (SurfaceContainer)
 * and in synchronous callbacks (CompactBackButton).
 */

import { buildRouteFromNavigationState } from '../../shared/route-parser'
import type { ViewRoute } from '../../shared/routes'
import type { NavigationState } from '../../shared/types'

export type ResourceSection = 'sources' | 'skills' | 'plugins' | 'projects' | 'automations'

/** A type tab is also the default route into Sources and Automations. Only a
 * detail or project projection needs the main pane for something else. */
export function mainEmptyResource(
  state: NavigationState,
  compact: boolean,
  confirmedEmpty: Record<ResourceSection, boolean>,
): ResourceSection | null {
  if (compact || isDetailNavState(state)) return null
  switch (state.navigator) {
    case 'sources':
    case 'skills':
    case 'plugins':
    case 'projects':
    case 'automations':
      return confirmedEmpty[state.navigator] ? state.navigator : null
    default:
      return null
  }
}

/**
 * Returns true when the focused panel's nav state is in "detail" mode —
 * i.e. the user has drilled past the navigator into a specific item.
 *
 * Used by compact-mode logic to flip the layout from navigator-only to
 * content-only with a back-button overlay.
 *
 * Per-navigator semantics:
 * - sessions: a session is selected
 * - settings: a subpage is selected (bare `settings` route → false)
 * - sources / skills / plugins / automations: a detail item is selected
 * - pages: always — both the library grid and a page render in the content
 *   panel (pages has no navigator list to fall back to)
 */
export function isDetailNavState(navState: NavigationState | null): boolean {
  if (!navState) return false
  switch (navState.navigator) {
    case 'sessions':
      return navState.details !== null
    case 'settings':
      return navState.subpage !== null
    case 'sources':
    case 'skills':
    case 'automations':
    case 'plugins':
      return navState.details !== null
    case 'projects':
      return navState.details !== null || navState.view !== 'overview'
    case 'pages':
      return true
    case 'other':
      // Bound workbench panels are standalone — never "detail" mode.
      return false
  }
}

/**
 * Route used by compact mode when returning from a Primary detail/projection
 * to its navigator. Project projections return to Project overview; bound
 * workbench routes are handled by the dock and therefore have no root route.
 */
export function buildNavigatorRootRoute(navState: NavigationState): ViewRoute | null {
  switch (navState.navigator) {
    case 'sessions':
    case 'sources':
    case 'skills':
    case 'plugins':
    case 'automations':
      return buildRouteFromNavigationState({ ...navState, details: null }) as ViewRoute
    case 'settings':
      return buildRouteFromNavigationState({ ...navState, subpage: null }) as ViewRoute
    case 'projects':
      return buildRouteFromNavigationState({ ...navState, view: 'overview', details: null }) as ViewRoute
    case 'pages':
      return buildRouteFromNavigationState({ ...navState, details: null }) as ViewRoute
    case 'other':
      return null
  }
}

/** Full-width libraries/projections have no middle navigation column. */
export function hasNavigator(navState: NavigationState | null): boolean {
  if (!navState || navState.navigator === 'other' || navState.navigator === 'pages') return false
  return navState.navigator !== 'projects' || navState.view === 'overview'
}

/** Opening a list is explicit intent; opening a session preserves its list preference. */
export function shouldRevealNavigator(navState: NavigationState | null): boolean {
  return hasNavigator(navState) && (navState?.navigator !== 'sessions' || !navState.details)
}

/** Keep the reading surface usable as the window narrows. */
export const CONTENT_FLOOR = 480
export const NAVIGATOR_FLOOR = 220
/** Panel sashes and the shell inset: width the panels do not get to use. */
const CHROME_GUTTER = 12

/** The fixed icon rail reserves its width first. Zero hides an unreadable list. */
export function fitNavigatorWidth(windowWidth: number, railWidth: number, preferredWidth: number): number {
  if (windowWidth <= 0) return preferredWidth
  const available = windowWidth - CONTENT_FLOOR - CHROME_GUTTER - railWidth
  return available < NAVIGATOR_FLOOR ? 0 : Math.min(available, preferredWidth)
}
