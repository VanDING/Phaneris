/**
 * Route Registry
 *
 * Type-safe route definitions for navigation throughout the app.
 * All navigation should use these route builders instead of hardcoded strings.
 *
 * Route Formats:
 * - action/{name}[/{id}] - Trigger side effects
 * - {filter}[/session/{sessionId}] - Compound view routes for full navigation state
 *
 * Usage:
 *   import { routes } from '@/shared/routes'
 *   navigate(routes.action.newSession())
 *   navigate(routes.view.allSessions())
 *   navigate(routes.view.settings('shortcuts'))
 */

import type { SettingsSubpage } from './settings-registry'
import type { PermissionMode } from '@phaneris/shared/agent/mode-types'
import type { ProjectManagementView } from './types'

// Helper to build query strings from params
function toQueryString(params?: Record<string, string | undefined>): string {
  if (!params) return ''
  const filtered = Object.entries(params).filter(([, v]) => v !== undefined)
  if (filtered.length === 0) return ''
  const searchParams = new URLSearchParams(
    filtered as [string, string][]
  )
  return `?${searchParams.toString()}`
}

/**
 * Route definitions with type-safe builders
 */
export const routes = {
  // ============================================
  // Action Routes - Trigger actions
  // ============================================
  action: {
    /**
     * Create a new session
     * @param input - Optional initial message to pre-fill or send
     * @param name - Optional session name
     * @param send - If true and input is provided, immediately sends the message
     * @param status - Optional status/todo-state ID to apply to the new session
     * @param label - Optional label ID to apply to the new session
     * @param project - Optional project id to bind the new session to
     */
    newSession: (params?: { input?: string; name?: string; send?: boolean; status?: string; label?: string; project?: string }) =>
      `action/new-session${toQueryString(params ? { ...params, send: params.send ? 'true' : undefined } : undefined)}` as const,

    /** Rename a session */
    renameSession: (sessionId: string, name: string) =>
      `action/rename-session/${sessionId}?name=${encodeURIComponent(name)}` as const,

    /** Delete a session (with confirmation) */
    deleteSession: (sessionId: string) =>
      `action/delete-session/${sessionId}` as const,

    /** Toggle flag on a session */
    flagSession: (sessionId: string) =>
      `action/flag-session/${sessionId}` as const,

    /** Unflag a session */
    unflagSession: (sessionId: string) =>
      `action/unflag-session/${sessionId}` as const,

    /** Start OAuth flow for a source */
    oauth: (sourceSlug: string) => `action/oauth/${sourceSlug}` as const,

    /** Open add source UI */
    addSource: () => 'action/add-source' as const,

    // Note: test-source route can be added when API support is available
    // testSource: (sourceSlug: string) => `action/test-source/${sourceSlug}` as const,

    /** Delete a source */
    deleteSource: (sourceSlug: string) =>
      `action/delete-source/${sourceSlug}` as const,

    /** Set permission mode for a session */
    setPermissionMode: (
      sessionId: string,
      mode: PermissionMode
    ) => `action/set-mode/${sessionId}?mode=${mode}` as const,

    /** Copy text to clipboard */
    copyToClipboard: (text: string) =>
      `action/copy?text=${encodeURIComponent(text)}` as const,
  },

  // ============================================
  // View Routes - Compound sidebar/navigator/details routes
  // ============================================
  view: {
    /** All sessions view (sessions navigator, allSessions filter) */
    allSessions: (sessionId?: string) =>
      sessionId ? `allSessions/session/${sessionId}` as const : 'allSessions' as const,

    /** Flagged view (sessions navigator, flagged filter) */
    flagged: (sessionId?: string) =>
      sessionId ? `flagged/session/${sessionId}` as const : 'flagged' as const,

    /** Archived view (sessions navigator, archived filter) */
    archived: (sessionId?: string) =>
      sessionId ? `archived/session/${sessionId}` as const : 'archived' as const,

    /** Todo state filter view (sessions navigator, state filter) */
    state: (stateId: string, sessionId?: string) =>
      sessionId
        ? `state/${stateId}/session/${sessionId}` as const
        : `state/${stateId}` as const,

    /** Label filter view (sessions navigator, label filter — includes descendants via tree hierarchy) */
    label: (labelId: string, sessionId?: string) =>
      sessionId
        ? `label/${encodeURIComponent(labelId)}/session/${sessionId}` as const
        : `label/${encodeURIComponent(labelId)}` as const,

    /** View filter (sessions navigator, view filter — evaluated dynamically) */
    view: (viewId: string, sessionId?: string) =>
      sessionId
        ? `view/${encodeURIComponent(viewId)}/session/${sessionId}` as const
        : `view/${encodeURIComponent(viewId)}` as const,

    /** Sources view (sources navigator) - supports type filtering */
    sources: (params?: { sourceSlug?: string; type?: 'api' | 'mcp' | 'local' }) => {
      const { sourceSlug, type } = params ?? {}
      // Build base from filter type
      const base = type ? `sources/${type}` : 'sources'
      if (sourceSlug) {
        return `${base}/source/${sourceSlug}` as const
      }
      return base as 'sources' | `sources/${'api' | 'mcp' | 'local'}`
    },

    /** API sources view (sources navigator, api filter) */
    sourcesApi: (sourceSlug?: string) =>
      sourceSlug
        ? `sources/api/source/${sourceSlug}` as const
        : 'sources/api' as const,

    /** MCP sources view (sources navigator, mcp filter) */
    sourcesMcp: (sourceSlug?: string) =>
      sourceSlug
        ? `sources/mcp/source/${sourceSlug}` as const
        : 'sources/mcp' as const,

    /** Local folder sources view (sources navigator, local filter) */
    sourcesLocal: (sourceSlug?: string) =>
      sourceSlug
        ? `sources/local/source/${sourceSlug}` as const
        : 'sources/local' as const,

    /** Skills view (skills navigator). Pass a slug string for a local skill detail view. */
    skills: (skillSlug?: string) => {
      if (!skillSlug) return 'skills' as const
      return `skills/skill/${skillSlug}` as const
    },

    /**
     * Plugins view (plugins navigator). Pass a name for a bundle's own page,
     * mirroring `skills(slug)` and `sources/source/slug`.
     */
    plugins: (pluginName?: string) => {
      if (!pluginName) return 'plugins' as const
      return `plugins/plugin/${pluginName}` as const
    },

    /** Automations view (automations navigator) - supports type filtering */
    automations: (params?: { automationId?: string; type?: 'scheduled' | 'event' | 'agentic' }) => {
      const { automationId, type } = params ?? {}
      const base = type ? `automations/${type}` : 'automations'
      if (automationId) return `${base}/automation/${automationId}` as const
      return base as 'automations' | `automations/${'scheduled' | 'event' | 'agentic'}`
    },

    /** Scheduled automations view (automations navigator, scheduled filter) */
    automationsScheduled: (automationId?: string) =>
      automationId ? `automations/scheduled/automation/${automationId}` as const : 'automations/scheduled' as const,

    /** Event-based automations view (automations navigator, event filter) */
    automationsEvent: (automationId?: string) =>
      automationId ? `automations/event/automation/${automationId}` as const : 'automations/event' as const,

    /** Agentic automations view (automations navigator, agentic filter) */
    automationsAgentic: (automationId?: string) =>
      automationId ? `automations/agentic/automation/${automationId}` as const : 'automations/agentic' as const,

    /** Settings view (settings navigator) - uses SettingsSubpage from registry */
    settings: (subpage?: SettingsSubpage) =>
      subpage
        ? `settings/${subpage}` as const
        : 'settings' as const,

    /** Projects view (projects navigator) */
    projects: (projectSlug?: string) =>
      projectSlug
        ? `projects/project/${projectSlug}` as const
        : 'projects' as const,

    /** Project Management surface projection (workspace scope). */
    projectManagement: (view: ProjectManagementView = 'overview') =>
      view === 'overview'
        ? 'projects' as const
        : view === 'board'
          ? 'kanban' as const
          : view === 'calendar'
            ? 'calendar' as const
            : view === 'gantt'
              ? 'gantt' as const
            : 'projects/list' as const,

    /*
     * The `kanban|calendar|gantt/work-item/:id` and `calendar/schedule/:id` routes are
     * gone with the pages they addressed: creating and editing project work happens in
     * the shared Task Definition overlay, which is component state and not a route.
     * Row selection therefore travels through `kanbanEditorTargetAtom`, not the URL.
     */

    /** Direct Kanban application surface. */
    kanban: () => 'kanban' as const,

    /** @deprecated Compatibility builder. Use kanban(). */
    board: () => 'kanban' as const,

    /** Direct Calendar application surface. */
    calendar: () => 'calendar' as const,

    // ─────────────────────────────────────────────
    // Bound content-workbench panels
    //
    // These routes are single-segment constants that carry NO session id —
    // the panel content follows the active session.
    // ─────────────────────────────────────────────

    /** @deprecated Legacy alias; normalized to Files > Changed. */
    diff: () => 'diff' as const,
    terminal: () => 'terminal' as const,

    /** Files tree panel (bound to the active session) */
    files: () => 'files' as const,

    /** Context panel (workspace sources/skills + active session metadata) */
    context: () => 'context' as const,

    /** Preview panel (opened files + document pop-outs, bound to the active session) */
    preview: () => 'preview' as const,

    /** Revisioned Artifact workbench. Artifact id is part of the durable route. */
    artifact: (artifactId: string, revision?: string, sessionId?: string) => (
      revision
        ? `artifact/${[artifactId, revision, ...(sessionId ? [sessionId] : [])].map(encodeURIComponent).join('/')}` as const
        : `artifact/${encodeURIComponent(artifactId)}` as const
    ),

    /** Trajectory panel (turn-aware event ledger, bound to the active session) */
    trajectory: () => 'trajectory' as const,

    /** Pages view (full-width library grid, or one page's embedded render) */
    pages: (pageSlug?: string) =>
      pageSlug
        ? `pages/page/${pageSlug}` as const
        : 'pages' as const,

  },
} as const

/**
 * Type representing any valid route string
 */
export type ActionRoute = ReturnType<(typeof routes.action)[keyof typeof routes.action]>
/** Legacy persisted/deep-link aliases accepted for one migration window. */
export type LegacyViewRoute = 'board' | 'projects/board' | 'projects/calendar'
export type ViewRoute = ReturnType<(typeof routes.view)[keyof typeof routes.view]> | LegacyViewRoute
export type Route = ActionRoute | ViewRoute
