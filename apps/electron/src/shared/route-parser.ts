/**
 * Route Parser
 *
 * Parses route strings back into structured navigation objects.
 * Used by both the navigate() function and deep link handler.
 *
 * Supports route formats:
 * - Action: action/{name}[/{id}] - Trigger side effects
 * - Compound: {filter}[/session/{sessionId}] - View routes for full navigation state
 */

import type {
  NavigationState,
  SessionFilter,
  SourceFilter,
  AutomationFilter,
  BoundPanelType,
  ProjectManagementView,
} from './types'
import { projectViewRoutes, isCompoundRoute } from '@phaneris/shared/navigation'
export { isCompoundRoute } from '@phaneris/shared/navigation'
import { isValidSettingsSubpage, type SettingsSubpage } from './settings-registry'

// =============================================================================
// Route Types
// =============================================================================

export interface ParsedActionRoute {
  name: string
  id?: string
  params: Record<string, string>
}

// =============================================================================
// Compound Route Types (new format)
// =============================================================================

export type NavigatorType = 'sessions' | 'sources' | 'skills' | 'plugins' | 'automations' | 'projects' | 'pages' | 'settings' | 'other'

export interface ParsedCompoundRoute {
  /** The navigator type */
  navigator: NavigatorType
  /** Session filter (only for sessions navigator) */
  sessionFilter?: SessionFilter
  /** Source filter (only for sources navigator) */
  sourceFilter?: SourceFilter
  /** Automation filter (only for automations navigator) */
  automationFilter?: AutomationFilter
  /** Active projection inside the Project Management surface. */
  projectView?: ProjectManagementView
  /** Bound workbench panel kind (only for 'other' navigator) */
  panel?: BoundPanelType | 'artifact'
  artifactRevision?: string
  artifactSessionId?: string
  /** Details page info (null for empty state) */
  details: {
    type: string
    id: string
  } | null
}

// =============================================================================
// Compound Route Parsing
// =============================================================================

const directProjectViews = {
  [projectViewRoutes.board]: 'board',
  [projectViewRoutes.calendar]: 'calendar',
  [projectViewRoutes.gantt]: 'gantt',
} as const

/**
 * Parse a compound route into structured navigation
 *
 * Examples:
 *   'allSessions' -> { navigator: 'sessions', sessionFilter: { kind: 'allSessions' }, details: null }
 *   'allSessions/session/abc123' -> { navigator: 'sessions', sessionFilter: { kind: 'allSessions' }, details: { type: 'session', id: 'abc123' } }
 *   'flagged/session/abc123' -> { navigator: 'sessions', sessionFilter: { kind: 'flagged' }, details: { type: 'session', id: 'abc123' } }
 *   'sources' -> { navigator: 'sources', details: null }
 *   'sources/api' -> { navigator: 'sources', sourceFilter: { kind: 'type', sourceType: 'api' }, details: null }
 *   'sources/mcp' -> { navigator: 'sources', sourceFilter: { kind: 'type', sourceType: 'mcp' }, details: null }
 *   'sources/local' -> { navigator: 'sources', sourceFilter: { kind: 'type', sourceType: 'local' }, details: null }
 *   'sources/source/github' -> { navigator: 'sources', details: { type: 'source', id: 'github' } }
 *   'sources/api/source/gmail' -> { navigator: 'sources', sourceFilter: { kind: 'type', sourceType: 'api' }, details: { type: 'source', id: 'gmail' } }
 *   'settings' -> { navigator: 'settings', details: null }  // navigator-only view
 *   'settings/shortcuts' -> { navigator: 'settings', details: { type: 'shortcuts', id: 'shortcuts' } }
 */
export function parseCompoundRoute(route: string): ParsedCompoundRoute | null {
  // Compound routes are pure slash-segment paths; defensively strip any query tail
  // so a stray `?x=y` never leaks into segment parsing (e.g. into a labelId).
  const [pathPart] = route.split('?')
  const segments = pathPart.split('/').filter(Boolean)
  if (segments.length === 0) return null

  const first = segments[0]

  if (Object.hasOwn(directProjectViews, first)) {
    if (segments.length !== 1) return null
    return { navigator: 'projects', projectView: directProjectViews[first as keyof typeof directProjectViews], details: null }
  }

  // Bound content-workbench panels — standalone single-segment routes that
  // carry no session id (content follows the active session).
  if (first === 'files' || first === 'trajectory' || first === 'terminal' || first === 'computer') {
    if (segments.length !== 1) return null
    return {
      navigator: 'other',
      panel: first as BoundPanelType,
      details: null,
    }
  }

  if (first === 'artifact') {
    const artifactId = segments[1] ? decodeURIComponent(segments[1]) : undefined
    if (!artifactId || segments.length > 4) return null
    return {
      navigator: 'other',
      panel: 'artifact',
      details: { type: 'artifact', id: artifactId },
      ...(segments[2] && { artifactRevision: decodeURIComponent(segments[2]) }),
      ...(segments[3] && { artifactSessionId: decodeURIComponent(segments[3]) }),
    }
  }

  // Settings navigator
  if (first === 'settings') {
    const subpage = segments[1]
    if (subpage === undefined) {
      // Bare `settings` route — navigator-only view (compact) / App fallback (desktop).
      return { navigator: 'settings', details: null }
    }
    if (!isValidSettingsSubpage(subpage)) return null
    return {
      navigator: 'settings',
      details: { type: subpage, id: subpage },
    }
  }

  // Sources navigator - supports type filters (api, mcp, local)
  if (first === 'sources') {
    if (segments.length === 1) {
      return { navigator: 'sources', details: null }
    }

    // Check for type filter: sources/api, sources/mcp, sources/local
    const validSourceTypes = ['api', 'mcp', 'local']
    if (validSourceTypes.includes(segments[1])) {
      const sourceType = segments[1] as 'api' | 'mcp' | 'local'
      const sourceFilter: SourceFilter = { kind: 'type', sourceType }

      // Check for source selection within filtered view: sources/api/source/{sourceSlug}
      if (segments[2] === 'source' && segments[3]) {
        return {
          navigator: 'sources',
          sourceFilter,
          details: { type: 'source', id: segments[3] },
        }
      }

      // Just the filter, no selection
      return { navigator: 'sources', sourceFilter, details: null }
    }

    // Unfiltered source selection: sources/source/{sourceSlug}
    if (segments[1] === 'source' && segments[2]) {
      return {
        navigator: 'sources',
        details: { type: 'source', id: segments[2] },
      }
    }

    return null
  }

  // Skills navigator
  if (first === 'skills') {
    if (segments.length === 1) {
      return { navigator: 'skills', details: null }
    }

    // skills/skill/{skillSlug}
    if (segments[1] === 'skill' && segments[2]) {
      return {
        navigator: 'skills',
        details: { type: 'skill', id: segments[2] },
      }
    }

    return null
  }

  // Plugins navigator — two levels, mirroring skills: the bundle list, and a
  // bundle's own page at `plugins/plugin/<name>`.
  if (first === 'plugins') {
    if (segments.length === 1) {
      return { navigator: 'plugins', details: null }
    }

    if (segments.length === 3 && segments[1] === 'plugin') {
      // The route layer names details `{ type, id }`; the navigation state names
      // the plugin explicitly, so the mapping happens here and in
      // `routeToNavigationState` rather than leaking `id` into the UI.
      return {
        navigator: 'plugins',
        details: { type: 'plugin', id: segments[2] },
      }
    }

    return null
  }

  // Projects navigator
  if (first === 'projects') {
    if (segments.length === 1) {
      return { navigator: 'projects', projectView: 'overview', details: null }
    }
    if (segments.length === 2 && segments[1] === 'list') {
      return {
        navigator: 'projects',
        projectView: segments[1],
        details: null,
      }
    }
    if (segments[1] === 'project' && segments[2]) {
      return {
        navigator: 'projects',
        projectView: 'overview',
        details: { type: 'project', id: segments[2] },
      }
    }
    return null
  }

  // Pages navigator
  if (first === 'pages') {
    if (segments.length === 1) {
      return { navigator: 'pages', details: null }
    }
    if (segments[1] === 'page' && segments[2]) {
      return {
        navigator: 'pages',
        details: { type: 'page', id: segments[2] },
      }
    }
    return null
  }

  // Automations navigator - supports type filters (scheduled, event, agentic)
  if (first === 'automations') {
    if (segments.length === 1) {
      return { navigator: 'automations', details: null }
    }

    // Check for type filter: automations/scheduled, automations/event, automations/agentic
    const validAutomationTypes = ['scheduled', 'event', 'agentic']
    if (validAutomationTypes.includes(segments[1])) {
      const automationType = segments[1] as 'scheduled' | 'event' | 'agentic'
      const automationFilter: AutomationFilter = { kind: 'type', automationType }

      // Check for automation selection within filtered view: automations/scheduled/automation/{automationId}
      if (segments[2] === 'automation' && segments[3]) {
        return {
          navigator: 'automations',
          automationFilter,
          details: { type: 'automation', id: segments[3] },
        }
      }

      // Just the filter, no selection
      return { navigator: 'automations', automationFilter, details: null }
    }

    // Unfiltered automation selection: automations/automation/{automationId}
    if (segments[1] === 'automation' && segments[2]) {
      return {
        navigator: 'automations',
        details: { type: 'automation', id: segments[2] },
      }
    }

    return null
  }

  // Sessions navigator (allSessions, flagged, state)
  let sessionFilter: SessionFilter
  let detailsStartIndex: number

  switch (first) {
    case 'allSessions':
      sessionFilter = { kind: 'allSessions' }
      detailsStartIndex = 1
      break
    case 'flagged':
      sessionFilter = { kind: 'flagged' }
      detailsStartIndex = 1
      break
    case 'archived':
      sessionFilter = { kind: 'archived' }
      detailsStartIndex = 1
      break
    case 'state':
      if (!segments[1]) return null
      // Cast is safe because we're constructing from URL
      sessionFilter = { kind: 'state', stateId: segments[1] as SessionFilter & { kind: 'state' } extends { stateId: infer T } ? T : never }
      detailsStartIndex = 2
      break
    case 'label':
      if (!segments[1]) return null
      // Label IDs are URL-decoded (simple slugs, no special characters expected)
      sessionFilter = { kind: 'label', labelId: decodeURIComponent(segments[1]) }
      detailsStartIndex = 2
      break
    case 'view':
      if (!segments[1]) return null
      sessionFilter = { kind: 'view', viewId: decodeURIComponent(segments[1]) }
      detailsStartIndex = 2
      break
    default:
      return null
  }

  // Check for details
  if (segments.length > detailsStartIndex) {
    const detailsType = segments[detailsStartIndex]
    const detailsId = segments[detailsStartIndex + 1]
    if (detailsType === 'session' && detailsId) {
      return {
        navigator: 'sessions',
        sessionFilter,
        details: { type: 'session', id: detailsId },
      }
    }
  }

  return {
    navigator: 'sessions',
    sessionFilter,
    details: null,
  }
}

/**
 * Build a compound route string from parsed state
 */
export function buildCompoundRoute(parsed: ParsedCompoundRoute): string {
  if (parsed.navigator === 'other') {
    if (parsed.panel === 'artifact' && parsed.details?.type === 'artifact') {
      return ['artifact', ...[parsed.details.id, parsed.artifactRevision, parsed.artifactSessionId].filter(Boolean).map(value => encodeURIComponent(value!))].join('/')
    }
    return parsed.panel ?? 'files'
  }

  if (parsed.navigator === 'settings') {
    if (!parsed.details) return 'settings'
    return `settings/${parsed.details.type}`
  }

  if (parsed.navigator === 'sources') {
    // Build base from filter (sources, sources/api, sources/mcp, sources/local)
    let base = 'sources'
    if (parsed.sourceFilter?.kind === 'type') {
      base = `sources/${parsed.sourceFilter.sourceType}`
    }
    if (!parsed.details) return base
    return `${base}/source/${parsed.details.id}`
  }

  if (parsed.navigator === 'skills') {
    if (!parsed.details) return 'skills'
    return `skills/skill/${parsed.details.id}`
  }

  if (parsed.navigator === 'plugins') {
    if (!parsed.details) return 'plugins'
    return `plugins/plugin/${parsed.details.id}`
  }

  if (parsed.navigator === 'automations') {
    // Build base from filter (automations, automations/scheduled, automations/event, automations/agentic)
    let base = 'automations'
    if (parsed.automationFilter?.kind === 'type') {
      base = `automations/${parsed.automationFilter.automationType}`
    }
    if (!parsed.details) return base
    return `${base}/automation/${parsed.details.id}`
  }

  if (parsed.navigator === 'projects') {
    if (!parsed.details) {
      return projectViewRoutes[parsed.projectView ?? 'overview']
    }
    return `projects/project/${parsed.details.id}`
  }

  if (parsed.navigator === 'pages') {
    if (!parsed.details) return 'pages'
    return `pages/page/${parsed.details.id}`
  }

  // Sessions navigator
  let base: string
  const filter = parsed.sessionFilter
  if (!filter) return 'allSessions'

  switch (filter.kind) {
    case 'allSessions':
      base = 'allSessions'
      break
    case 'flagged':
      base = 'flagged'
      break
    case 'archived':
      base = 'archived'
      break
    case 'state':
      base = `state/${filter.stateId}`
      break
    case 'label':
      base = `label/${encodeURIComponent(filter.labelId)}`
      break
    case 'view':
      base = `view/${encodeURIComponent(filter.viewId)}`
      break
    default:
      base = 'allSessions'
  }

  if (!parsed.details) return base
  return `${base}/session/${parsed.details.id}`
}

// =============================================================================
// Route Parsing
// =============================================================================

export function parseActionRoute(route: string): ParsedActionRoute | null {
  if (!route.startsWith('action/')) return null
  const [path, query] = route.split('?')
  const [, name, id, extra] = path.split('/')
  if (!name || extra !== undefined) return null
  return { name, id, params: Object.fromEntries(new URLSearchParams(query)) }
}

/**
 * Parse a route string directly to NavigationState (the unified state)
 *
 * This is the preferred way to parse routes: it returns the structural state
 * for the one Primary Surface or a typed Context Workbench target.
 *
 * Supports:
 * - Compound routes: allSessions, allSessions/session/abc, sources, sources/source/github, settings/shortcuts
 * Returns null for action routes (they don't map to a navigation state) and invalid routes.
 */
export function parseRouteToNavigationState(route: string): NavigationState | null {
  if (!isCompoundRoute(route)) return null
  const compound = parseCompoundRoute(route)
  return compound ? convertCompoundToNavigationState(compound) : null
}

/**
 * Convert a ParsedCompoundRoute to NavigationState
 */
function convertCompoundToNavigationState(compound: ParsedCompoundRoute): NavigationState {
  // Bound workbench panels
  if (compound.navigator === 'other') {
    const panel = compound.panel ?? 'files'
    return panel === 'artifact'
      ? { navigator: 'other', panel, artifactId: compound.details?.id,
          ...(compound.artifactRevision && { artifactRevision: compound.artifactRevision }),
          ...(compound.artifactSessionId && { artifactSessionId: compound.artifactSessionId }) }
      : { navigator: 'other', panel }
  }

  // Settings
  if (compound.navigator === 'settings') {
    if (!compound.details) {
      return { navigator: 'settings', subpage: null }
    }
    return { navigator: 'settings', subpage: compound.details.type as SettingsSubpage }
  }

  // Sources - include filter if present
  if (compound.navigator === 'sources') {
    if (!compound.details) {
      return {
        navigator: 'sources',
        filter: compound.sourceFilter,
        details: null,
      }
    }
    return {
      navigator: 'sources',
      filter: compound.sourceFilter,
      details: { type: 'source', sourceSlug: compound.details.id },
    }
  }

  // Skills
  if (compound.navigator === 'skills') {
    if (!compound.details) {
      return { navigator: 'skills', details: null }
    }
    return {
      navigator: 'skills',
      details: { type: 'skill', skillSlug: compound.details.id },
    }
  }

  // Plugins
  if (compound.navigator === 'plugins') {
    if (!compound.details) {
      return { navigator: 'plugins', details: null }
    }
    return {
      navigator: 'plugins',
      details: { type: 'plugin', pluginName: compound.details.id },
    }
  }

  // Automations - include filter if present
  if (compound.navigator === 'automations') {
    if (!compound.details) {
      return {
        navigator: 'automations',
        filter: compound.automationFilter,
        details: null,
      }
    }
    return {
      navigator: 'automations',
      filter: compound.automationFilter,
      details: { type: 'automation', automationId: compound.details.id },
    }
  }

  // Projects
  if (compound.navigator === 'projects') {
    if (!compound.details) {
      return { navigator: 'projects', view: compound.projectView ?? 'overview', details: null }
    }
    // Only a project page remains addressable inside the surface.
    return {
      navigator: 'projects',
      view: 'overview',
      details: { type: 'project', projectSlug: compound.details.id },
    }
  }

  // Pages
  if (compound.navigator === 'pages') {
    if (!compound.details) {
      return { navigator: 'pages', details: null }
    }
    return {
      navigator: 'pages',
      details: { type: 'page', pageSlug: compound.details.id },
    }
  }

  // Sessions
  const filter = compound.sessionFilter || { kind: 'allSessions' as const }
  if (compound.details) {
    return {
      navigator: 'sessions',
      filter,
      details: { type: 'session', sessionId: compound.details.id },
    }
  }
  return {
    navigator: 'sessions',
    filter,
    details: null,
  }
}

/**
 * Convert NavigationState to ParsedCompoundRoute
 */
function navigationStateToCompoundRoute(state: NavigationState): ParsedCompoundRoute {
  if (state.navigator === 'other') {
    return {
      navigator: 'other',
      panel: state.panel,
      details: state.panel === 'artifact' && state.artifactId
        ? { type: 'artifact', id: state.artifactId }
        : null,
      artifactRevision: state.artifactRevision,
      artifactSessionId: state.artifactSessionId,
    }
  }

  if (state.navigator === 'settings') {
    if (state.subpage === null) {
      return { navigator: 'settings', details: null }
    }
    return {
      navigator: 'settings',
      details: { type: state.subpage, id: state.subpage },
    }
  }

  if (state.navigator === 'sources') {
    return {
      navigator: 'sources',
      sourceFilter: state.filter ?? undefined,
      details: state.details ? { type: 'source', id: state.details.sourceSlug } : null,
    }
  }

  if (state.navigator === 'skills') {
    return {
      navigator: 'skills',
      details: state.details?.type === 'skill' ? { type: 'skill', id: state.details.skillSlug } : null,
    }
  }

  if (state.navigator === 'plugins') {
    return {
      navigator: 'plugins',
      details: state.details?.type === 'plugin' ? { type: 'plugin', id: state.details.pluginName } : null,
    }
  }

  if (state.navigator === 'automations') {
    return {
      navigator: 'automations',
      automationFilter: state.filter ?? undefined,
      details: state.details ? { type: 'automation', id: state.details.automationId } : null,
    }
  }

  if (state.navigator === 'projects') {
    return {
      navigator: 'projects',
      projectView: state.view,
      details: state.details ? { type: 'project', id: state.details.projectSlug } : null,
    }
  }

  if (state.navigator === 'pages') {
    return {
      navigator: 'pages',
      details: state.details ? { type: 'page', id: state.details.pageSlug } : null,
    }
  }

  // Sessions
  return {
    navigator: 'sessions',
    sessionFilter: state.filter,
    details: state.details ? { type: 'session', id: state.details.sessionId } : null,
  }
}

/**
 * Build a route string from NavigationState
 */
export function buildRouteFromNavigationState(state: NavigationState): string {
  return buildCompoundRoute(navigationStateToCompoundRoute(state))
}
