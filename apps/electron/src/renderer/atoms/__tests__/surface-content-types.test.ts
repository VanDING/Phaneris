import { describe, expect, it } from 'bun:test'
import { createStore } from 'jotai'
import {
  getSurfacePanelTypeFromRoute,
  hydrateSurfaceStateAtom,
  openWorkbenchItemAtom,
  renderedSurfaceEntriesAtom,
  setPrimarySurfaceRouteAtom,
  workbenchStateAtom,
} from '../workbench'
import { buildRouteFromNavigationState, parseRouteToNavigationState } from '../../../shared/route-parser'
import { surfaceLauncherKindForRoute } from '../../lib/surface-launchers'

describe('Surface content types', () => {
  it('maps every bound route to its Context Workbench type', () => {
    expect(getSurfacePanelTypeFromRoute('files')).toBe('files')
    expect(getSurfacePanelTypeFromRoute('trajectory')).toBe('trajectory')
  })

  it('maps every Primary management family explicitly', () => {
    expect(getSurfacePanelTypeFromRoute('allSessions/session/s1')).toBe('session')
    expect(getSurfacePanelTypeFromRoute('sources/source/github')).toBe('source')
    expect(getSurfacePanelTypeFromRoute('settings/shortcuts')).toBe('settings')
    expect(getSurfacePanelTypeFromRoute('skills/skill/tool')).toBe('skills')
    expect(getSurfacePanelTypeFromRoute('automations')).toBe('automation')
  })

  it('keeps one Project Management surface while exposing direct launchers', () => {
    expect(getSurfacePanelTypeFromRoute('projects')).toBe('projects')
    expect(getSurfacePanelTypeFromRoute('kanban')).toBe('projects')
    expect(getSurfacePanelTypeFromRoute('calendar')).toBe('projects')
    expect(surfaceLauncherKindForRoute('projects')).toBeNull()
    expect(surfaceLauncherKindForRoute('kanban')).toBe('kanban')
    expect(surfaceLauncherKindForRoute('calendar')).toBe('calendar')
  })

  it('round-trips bound navigation states without session identity', () => {
    expect(buildRouteFromNavigationState({ navigator: 'other', panel: 'files' })).toBe('files')
    const boundRoutes = ['files', 'trajectory', 'terminal', 'artifact/example'] as const
    for (const route of boundRoutes) {
      const state = parseRouteToNavigationState(route)
      expect(state?.navigator).toBe('other')
      expect(buildRouteFromNavigationState(state!)).toBe(route)
    }
  })

  it('renders one Primary plus only the active Workbench tab', () => {
    const store = createStore()
    store.set(setPrimarySurfaceRouteAtom, 'allSessions/session/s1')
    store.set(openWorkbenchItemAtom, 'files')
    store.set(openWorkbenchItemAtom, 'files')

    expect(store.get(workbenchStateAtom).items.map((item) => item.kind)).toEqual(['files'])
    expect(store.get(renderedSurfaceEntriesAtom).map((entry) => entry.panelType)).toEqual(['session', 'files'])
  })

  it('preserves Workbench ids across URL hydration', () => {
    const store = createStore()
    store.set(openWorkbenchItemAtom, 'files')
    store.set(openWorkbenchItemAtom, 'trajectory')
    const beforeIds = store.get(workbenchStateAtom).items.map((item) => item.id)

    store.set(hydrateSurfaceStateAtom, {
      primaryRoute: 'allSessions',
      workbenchRoutes: ['files', 'trajectory'],
      activeWorkbenchRoute: 'files',
      workbenchOpen: true,
    })

    expect(store.get(workbenchStateAtom).items.map((item) => item.id)).toEqual(beforeIds)
    expect(store.get(renderedSurfaceEntriesAtom).map((entry) => entry.panelType)).toEqual(['session', 'files'])
  })
})
