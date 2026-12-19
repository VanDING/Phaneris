import type { ViewRoute } from '../../shared/routes'
import {
  isPrimarySurfaceRoute,
  type PrimarySurfaceState,
  type SurfaceRestoreState,
  type WorkbenchBinding,
  type WorkbenchState,
} from '@/atoms/workbench'

export const SURFACE_URL_VERSION = '2'

export interface ParsedSurfaceUrl {
  restore: SurfaceRestoreState
  source: 'v2'
}

/** Translate the public deep link sidebar parameter to a tab. */
export function sidebarToWorkbenchRoute(value?: string | null): ViewRoute | null {
  if (value === 'files' || value?.startsWith('files/')) return 'files'
  if (value === 'history') return 'trajectory'
  return null
}

interface ParseSurfaceUrlOptions {
  fallbackPrimaryRoute: ViewRoute
  normalizeRoute: (route: string) => ViewRoute
}

function parseWorkbenchBindings(value: string | null): Record<string, WorkbenchBinding> | undefined {
  if (!value) return undefined
  try {
    const entries: unknown = JSON.parse(value)
    if (!Array.isArray(entries)) return undefined
    const bindings: Record<string, WorkbenchBinding> = {}
    for (const entry of entries) {
      if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string') continue
      const binding = entry[1]
      if (!binding || typeof binding !== 'object') continue
      const type = (binding as { type?: unknown }).type
      if (type === 'workspace') bindings[entry[0]] = { type: 'workspace' }
      if (type === 'follow-primary') bindings[entry[0]] = { type: 'follow-primary' }
      if (type === 'session') {
        const sessionId = (binding as { sessionId?: unknown }).sessionId
        if (typeof sessionId === 'string' && sessionId.length > 0) {
          bindings[entry[0]] = { type: 'session', sessionId }
        }
      }
    }
    return Object.keys(bindings).length > 0 ? bindings : undefined
  } catch {
    return undefined
  }
}

export function parseSurfaceUrlParams(
  params: URLSearchParams,
  { fallbackPrimaryRoute, normalizeRoute }: ParseSurfaceUrlOptions,
): ParsedSurfaceUrl | null {
  const initialRoute = params.get('route')
  if (params.get('sv') !== SURFACE_URL_VERSION) return null
  const rawPrimary = initialRoute ? normalizeRoute(initialRoute) : fallbackPrimaryRoute
  const primary = isPrimarySurfaceRoute(rawPrimary) ? rawPrimary : fallbackPrimaryRoute
  const workbenchRoutes = (params.get('workbench') ?? '')
    .split('|')
    .filter(Boolean)
    .map(normalizeRoute)
  const foregroundSessionIds = (params.get('fg') ?? '').split('|').filter(Boolean)
  const workbenchBindings = parseWorkbenchBindings(params.get('wb'))
  const sessionDock = params.has('sdo') ? {
    open: params.get('sdo') === '1',
    activeRoute: params.get('sda') ? normalizeRoute(params.get('sda')!) : null,
  } : undefined
  return {
    source: 'v2',
    restore: {
      primaryRoute: primary,
      ...(foregroundSessionIds.length > 0 ? { foregroundSessionIds } : {}),
      workbenchRoutes,
      activeWorkbenchRoute: params.get('wa')
        ? normalizeRoute(params.get('wa')!)
        : workbenchRoutes.at(-1) ?? null,
      workbenchOpen: params.get('wo') !== '0' && workbenchRoutes.length > 0,
      ...(params.get('we') === '1' ? { workbenchExpanded: true } : {}),
      companionPrimaryWidth: params.get('pw') ? Number(params.get('pw')) : undefined,
      ...(workbenchBindings ? { workbenchBindings } : {}),
      ...(sessionDock ? { sessionDock } : {}),
    },
  }
}

/** Mutates the provided params while preserving unrelated window parameters. */
export function writeSurfaceUrlParams(
  params: URLSearchParams,
  primary: PrimarySurfaceState,
  workbench: WorkbenchState,
  foregroundSessionIds: readonly string[] = [],
  sessionDock?: Pick<WorkbenchState, 'open' | 'activeItemId'> | null,
): void {
  // A local, one-turn viewer has no restorable URL or binding.
  if (workbench.items.some(item => item.kind === 'computer')) {
    const items = workbench.items.filter(item => item.kind !== 'computer')
    workbench = { ...workbench, items, expandedItemId: items.some(item => item.id === workbench.expandedItemId) ? workbench.expandedItemId : null }
  }
  if (primary.kind !== 'session' && sessionDock) {
    params.set('sdo', sessionDock.open ? '1' : '0')
    const sessionActive = workbench.items.find(item => item.id === sessionDock.activeItemId)
    if (sessionActive) params.set('sda', sessionActive.route)
    else params.delete('sda')
  } else {
    params.delete('sdo')
    params.delete('sda')
  }
  params.set('sv', SURFACE_URL_VERSION)
  params.set('route', primary.route)
  if (workbench.primaryWidth === undefined) params.delete('pw')
  else params.set('pw', String(workbench.primaryWidth))
  if (workbench.open && workbench.expandedItemId) params.set('we', '1')
  else params.delete('we')
  if (foregroundSessionIds.length > 1) params.set('fg', foregroundSessionIds.join('|'))
  else params.delete('fg')

  if (workbench.items.length > 0) {
    params.set('workbench', workbench.items.map((item) => item.route).join('|'))
    const active = workbench.items.find((item) => item.id === workbench.activeItemId)
    if (active) params.set('wa', active.route)
    else params.delete('wa')
    if (workbench.open) params.delete('wo')
    else params.set('wo', '0')
    const bindings = workbench.items
      .filter((item) => item.binding.type !== 'follow-primary')
      .map((item) => [item.route, item.binding] as const)
    if (bindings.length > 0) params.set('wb', JSON.stringify(bindings))
    else params.delete('wb')
  } else {
    params.delete('workbench')
    params.delete('wa')
    params.delete('wo')
    params.delete('wb')
  }

  params.delete('panels')
  params.delete('fi')
  params.delete('ww')
}
