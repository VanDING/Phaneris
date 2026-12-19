import { describe, expect, it } from 'bun:test'
import { buildNavigatorRootRoute, fitNavigatorWidth, hasNavigator, isDetailNavState, mainEmptyResource, shouldRevealNavigator } from '../nav-helpers'
import { parseRouteToNavigationState } from '../../../shared/route-parser'

describe('navigator visibility intent', () => {
  it('reveals all list launchers, including management details', () => {
    for (const route of ['allSessions', 'flagged', 'archived', 'state/todo', 'label/research', 'view/custom', 'settings', 'settings/shortcuts', 'projects', 'sources', 'sources/local', 'skills', 'plugins', 'automations', 'automations/event']) {
      const state = parseRouteToNavigationState(route)
      expect(state).not.toBeNull()
      expect(shouldRevealNavigator(state)).toBe(true)
    }
  })
  it('returns compact detail pages to their own resource lists', () => {
    for (const [detail, list] of [
      ['sources/mcp/source/docs', 'sources/mcp'],
      ['plugins/plugin/design', 'plugins'],
      ['skills/skill/outline', 'skills'],
      ['automations/agentic/automation/helper', 'automations/agentic'],
    ] as const) {
      const state = parseRouteToNavigationState(detail)!
      expect(isDetailNavState(state)).toBe(true)
      expect(buildNavigatorRootRoute(state)).toBe(list)
      expect(isDetailNavState(parseRouteToNavigationState(list))).toBe(false)
    }
  })

  it('preserves the session list preference when a session is opened directly', () => {
    expect(shouldRevealNavigator(parseRouteToNavigationState('allSessions/session/s1'))).toBe(false)
  })
  it('does not reveal a nonexistent navigator for full-width pages or tools', () => {
    for (const route of ['kanban', 'calendar', 'projects/board', 'projects/calendar', 'pages', 'files', 'terminal']) {
      expect(hasNavigator(parseRouteToNavigationState(route))).toBe(false)
    }
  })
})

describe('resource empty states', () => {
  const empty = { sources: true, plugins: true, skills: true, projects: true, automations: true }

  it('keeps first-use guidance in the visible pane, including default and remembered type tabs', () => {
    for (const [route, section] of [
      ['sources', 'sources'], ['sources/api', 'sources'], ['sources/mcp', 'sources'], ['sources/local', 'sources'],
      ['plugins', 'plugins'], ['skills', 'skills'], ['projects', 'projects'],
      ['automations', 'automations'], ['automations/scheduled', 'automations'],
      ['automations/event', 'automations'], ['automations/agentic', 'automations'],
    ] as const) {
      const state = parseRouteToNavigationState(route)!
      expect(mainEmptyResource(state, false, empty)).toBe(section)
      expect(mainEmptyResource(state, true, empty)).toBeNull()
      expect(mainEmptyResource(state, false, { ...empty, [section]: false })).toBeNull()
    }
  })

  it('preserves detail links, project projections and other sections', () => {
    for (const route of [
      'sources/api/source/test', 'plugins/plugin/test', 'skills/skill/test', 'projects/project/test',
      'automations/scheduled/automation/test', 'kanban', 'calendar', 'gantt', 'pages', 'allSessions', 'settings',
    ]) {
      const state = parseRouteToNavigationState(route)!
      expect(mainEmptyResource(state, false, empty)).toBeNull()
    }
  })
})

describe('fixed navigation rail', () => {
  it('reserves only the rail width and constrains the list before the content', () => {
    expect(fitNavigatorWidth(1200, 48, 300)).toBe(300)
    expect(fitNavigatorWidth(800, 48, 300)).toBe(260)
    expect(fitNavigatorWidth(800, 60, 300)).toBe(248)
    expect(fitNavigatorWidth(800, 0, 300)).toBe(300)
    expect(fitNavigatorWidth(700, 48, 300)).toBe(0)
  })
})
