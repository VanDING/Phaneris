import { describe, expect, it } from 'bun:test'
import { createPrimarySurfaceState, createWorkbenchItem, hydrateSurfaceStateAtom, workbenchStateAtom, primarySurfaceAtom, openWorkbenchItemAtom, setPrimarySurfaceRouteAtom, sessionWorkbenchPresentationAtom, type WorkbenchState } from '../../atoms/workbench'
import { createStore } from 'jotai'
import { filesPanelViewAtom } from '../../atoms/content-panel-ui'
import { normalizePanelRouteForReconcile } from '../navigation-reconcile'
import {
  legacySidebarToWorkbenchRoute,
  parseSurfaceUrlParams,
  writeSurfaceUrlParams,
} from '../surface-url'
import type { ViewRoute } from '../../../shared/routes'

const normalizeRoute = (route: string) => normalizePanelRouteForReconcile(route as ViewRoute, state => state)

describe('v2 Surface URL', () => {
  it('opens the local computer viewer without saving it or its session binding to history', () => {
    const store = createStore()
    store.set(openWorkbenchItemAtom, 'files')
    const id = store.set(openWorkbenchItemAtom, 'computer')
    expect(id).toBeTruthy()
    const state = store.get(workbenchStateAtom)
    expect(state.activeItemId).toBe(id)
    const params = new URLSearchParams()
    writeSurfaceUrlParams(params, store.get(primarySurfaceAtom), {
      ...state,
      items: state.items.map(item => item.id === id
        ? { ...item, binding: { type: 'session', sessionId: 'private-session' } }
        : item),
      expandedItemId: id,
    })
    expect(params.get('workbench')).toBe('files')
    expect(params.has('we')).toBe(false)
    expect(params.toString()).not.toMatch(/computer|private-session/)
  })

  it('round-trips Primary and collapsed Workbench tabs independently', () => {
    const files = createWorkbenchItem('diff')!
    files.binding = { type: 'session', sessionId: 's1' }
    const state: WorkbenchState = {
      open: false,
      activeItemId: files.id,
      items: [files],
      primaryWidth: 432,
      expandedItemId: null,
    }
    const params = new URLSearchParams('ws=demo&panels=stale&fi=2')

    writeSurfaceUrlParams(params, createPrimarySurfaceState('projects/calendar'), state, ['s1', 's2'])
    const parsed = parseSurfaceUrlParams(params, {
      fallbackPrimaryRoute: 'allSessions',
      normalizeRoute,
    })

    expect(params.get('sv')).toBe('2')
    expect(params.has('panels')).toBe(false)
    expect(params.has('fi')).toBe(false)
    expect(parsed).toEqual({
      source: 'v2',
      restore: {
        primaryRoute: 'calendar',
        foregroundSessionIds: ['s1', 's2'],
        workbenchRoutes: ['files'],
        activeWorkbenchRoute: 'files',
        workbenchOpen: false,
        companionPrimaryWidth: 432,
        workbenchBindings: {
          files: { type: 'session', sessionId: 's1' },
        },
      },
    })
  })

  it('marks an empty Workbench as v2 so legacy state is not resurrected', () => {
    const params = new URLSearchParams()
    writeSurfaceUrlParams(params, createPrimarySurfaceState('settings'), {
      open: false,
      activeItemId: null,
      items: [],
      primaryWidth: 420,
      expandedItemId: null,
    })

    expect(params.toString()).toContain('sv=2')
    expect(params.has('ww')).toBe(false)
    expect(params.has('wb')).toBe(false)
    expect(params.get('pw')).toBe('420')
    const parsed = parseSurfaceUrlParams(params, {
      fallbackPrimaryRoute: 'allSessions',
      normalizeRoute,
    })
    expect(parsed?.source).toBe('v2')
    expect(parsed?.restore.companionPrimaryWidth).toBe(420)
  })

  it('restores the automatic split even after a manual width was set', () => {
    const store = createStore()
    store.set(openWorkbenchItemAtom, 'files')
    const params = new URLSearchParams('pw=380')
    writeSurfaceUrlParams(params, store.get(primarySurfaceAtom), store.get(workbenchStateAtom))
    expect(params.has('pw')).toBe(false)

    const parsed = parseSurfaceUrlParams(params, { fallbackPrimaryRoute: 'allSessions', normalizeRoute })!
    store.set(hydrateSurfaceStateAtom, { ...parsed.restore, companionPrimaryWidth: 480 })
    expect(store.get(workbenchStateAtom).primaryWidth).toBe(480)
    store.set(hydrateSurfaceStateAtom, parsed.restore)
    expect(store.get(workbenchStateAtom).primaryWidth).toBeUndefined()
  })

  it('ignores malformed Workbench bindings without rejecting the surface URL', () => {
    const params = new URLSearchParams('sv=2&route=allSessions&workbench=diff&wb=not-json')
    const parsed = parseSurfaceUrlParams(params, {
      fallbackPrimaryRoute: 'allSessions',
      normalizeRoute,
    })

    expect(parsed?.restore.workbenchRoutes).toEqual(['diff'])
    expect(parsed?.restore.workbenchBindings).toBeUndefined()
  })

  it('round-trips foreground conversation presentation independently of Session data', () => {
    const params = new URLSearchParams()
    writeSurfaceUrlParams(params, createPrimarySurfaceState('allSessions/session/s2'), {
      open: false,
      activeItemId: null,
      items: [],
      primaryWidth: 420,
      expandedItemId: null,
    }, ['s1', 's2', 's3'])

    const parsed = parseSurfaceUrlParams(params, {
      fallbackPrimaryRoute: 'allSessions',
      normalizeRoute,
    })
    expect(params.get('fg')).toBe('s1|s2|s3')
    expect(parsed?.restore.foregroundSessionIds).toEqual(['s1', 's2', 's3'])
  })
})

describe('legacy panel URL migration', () => {
  // `view` is undefined for aliases that do not address the Files subviews.
  for (const [alias, kind, view] of [
    ['context', 'trajectory', undefined],
    ['preview', 'files', 'browse'],
    ['diff', 'files', 'changed'],
  ] as const) {
    it(`preserves ${alias} intent through URL normalization and hydration`, () => {
      for (const query of [
        `route=${alias}`,
        `panels=allSessions,${alias}&fi=1`,
        `sv=2&route=allSessions&workbench=${alias}&wa=${alias}&wo=1`,
      ]) {
        const parsed = parseSurfaceUrlParams(new URLSearchParams(query), {
          fallbackPrimaryRoute: 'allSessions', normalizeRoute,
        })
        expect(parsed).not.toBeNull()
        const store = createStore()
        store.set(hydrateSurfaceStateAtom, parsed!.restore)
        expect(store.get(workbenchStateAtom).items.map(item => item.kind)).toEqual([kind])
        if (view) expect(store.get(filesPanelViewAtom)).toBe(view)
      }
    })
  }

  it('selects the focused legacy Primary and converts bound routes to tabs', () => {
    const params = new URLSearchParams()
    params.set('panels', 'allSessions/session/s1:0.4000,diff:0.3000,projects/board:0.3000')
    params.set('fi', '2')

    const parsed = parseSurfaceUrlParams(params, {
      fallbackPrimaryRoute: 'allSessions',
      normalizeRoute,
    })

    expect(parsed).toEqual({
      source: 'legacy-panels',
      restore: {
        primaryRoute: 'kanban',
        workbenchRoutes: ['files'],
        activeWorkbenchRoute: 'files',
        workbenchOpen: true,
        filesView: 'changed',
      },
    })
  })

  it('keeps the fallback Primary when an old single route is bound', () => {
    const parsed = parseSurfaceUrlParams(new URLSearchParams('route=preview'), {
      fallbackPrimaryRoute: 'allSessions/session/s1',
      normalizeRoute,
    })

    expect(parsed?.restore.primaryRoute).toBe('allSessions/session/s1')
    expect(parsed?.restore.workbenchRoutes).toEqual(['files'])
    expect(parsed?.restore.activeWorkbenchRoute).toBe('files')
  })
})

describe('legacy right-sidebar migration', () => {
  it('maps supported sidebars to typed Workbench routes', () => {
    expect(legacySidebarToWorkbenchRoute('files/path/to/report.md')).toBe('files')
    expect(legacySidebarToWorkbenchRoute('history')).toBe('trajectory')
  })

  it('ignores absent, closed, and unknown sidebar values', () => {
    expect(legacySidebarToWorkbenchRoute()).toBeNull()
    expect(legacySidebarToWorkbenchRoute('none')).toBeNull()
    expect(legacySidebarToWorkbenchRoute('unknown')).toBeNull()
    expect(legacySidebarToWorkbenchRoute('files-unknown')).toBeNull()
  })
})

it('round-trips explicit content-area expansion for management history', () => {
  const files = createWorkbenchItem('files')!
  const params = new URLSearchParams()
  writeSurfaceUrlParams(params, createPrimarySurfaceState('calendar'), {
    open: true, activeItemId: files.id, items: [files], primaryWidth: 480, expandedItemId: files.id,
  })
  const parsed = parseSurfaceUrlParams(params, { fallbackPrimaryRoute: 'allSessions', normalizeRoute })!
  expect(parsed.restore.workbenchExpanded).toBe(true)
  const store = createStore()
  store.set(hydrateSurfaceStateAtom, parsed.restore)
  expect(store.get(workbenchStateAtom).expandedItemId).toBe(store.get(workbenchStateAtom).activeItemId)
  writeSurfaceUrlParams(params, createPrimarySurfaceState('calendar'), { ...store.get(workbenchStateAtom), open: false, expandedItemId: null })
  expect(params.has('we')).toBe(false)
})

it('preserves the suspended session dock across management history hydration', () => {
  const store = createStore()
  const files = store.set(openWorkbenchItemAtom, 'files')!
  store.set(setPrimarySurfaceRouteAtom, 'kanban')
  store.set(openWorkbenchItemAtom, 'trajectory')
  const params = new URLSearchParams()
  writeSurfaceUrlParams(params, store.get(primarySurfaceAtom), store.get(workbenchStateAtom), [], store.get(sessionWorkbenchPresentationAtom))
  const parsed = parseSurfaceUrlParams(params, { fallbackPrimaryRoute: 'allSessions', normalizeRoute })!
  store.set(hydrateSurfaceStateAtom, parsed.restore)
  store.set(setPrimarySurfaceRouteAtom, 'allSessions')
  expect(store.get(workbenchStateAtom)).toMatchObject({ open: true, activeItemId: files, expandedItemId: null })
})
