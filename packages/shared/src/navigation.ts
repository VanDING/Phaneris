import { DEEPLINK_PROTOCOL } from './identity'

export const projectViewRoutes = {
  overview: 'projects',
  list: 'projects/list',
  board: 'kanban',
  calendar: 'calendar',
  gantt: 'gantt',
} as const

const viewAccess: Record<string, 'external' | 'internal'> = {
  allSessions: 'external',
  flagged: 'external',
  state: 'external',
  sources: 'external',
  settings: 'external',
  skills: 'external',
  automations: 'external',
  [projectViewRoutes.overview]: 'external',
  [projectViewRoutes.board]: 'external',
  [projectViewRoutes.calendar]: 'external',
  [projectViewRoutes.gantt]: 'external',
  artifact: 'external',
  archived: 'internal',
  label: 'internal',
  view: 'internal',
  plugins: 'internal',
  pages: 'internal',
  files: 'internal',
  trajectory: 'internal',
  computer: 'internal',
  terminal: 'internal',
}

function routePrefix(route: string): string {
  return route.split(/[/?]/, 1)[0]!
}

export function isCompoundRoute(route: string): boolean {
  return Object.hasOwn(viewAccess, routePrefix(route))
}

interface DeepLinkNavigation {
  view?: string
  action?: string
  actionParams?: Record<string, string>
  rightSidebar?: string
}

type AppDeepLink =
  | { kind: 'auth-callback' }
  | {
      kind: 'navigation'
      workspaceId?: string
      windowMode?: 'focused' | 'full'
      navigation: DeepLinkNavigation
    }

/** Parse the protocol envelope before the renderer resolves a view or action. */
export function parseAppDeepLink(url: string, source: 'app' | 'system'): AppDeepLink | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== DEEPLINK_PROTOCOL) return null

  const host = parsed.hostname
  if (host === 'auth-callback') return { kind: 'auth-callback' }

  const path = parsed.pathname.split('/').filter(Boolean)
  const workspaceId = host === 'workspace' ? path.shift() : undefined
  if (host === 'workspace' && !workspaceId) return null
  const parts = workspaceId ? path : [host, ...path]
  const prefix = parts[0]
  const requestedWindow = parsed.searchParams.get('window')
  const windowMode = requestedWindow === 'focused' || requestedWindow === 'full' ? requestedWindow : undefined
  const rightSidebar = parsed.searchParams.get('sidebar') || undefined
  const navigation: DeepLinkNavigation = rightSidebar ? { rightSidebar } : {}

  if (prefix === 'action') {
    const [, action, id] = parts
    if (!action) return null
    navigation.action = action === 'new-chat' ? 'new-session' : action
    // OS protocol invocations retain the bounded desktop query allowlist.
    // The app's own openUrl calls can supply their normal navigation options.
    const params = [...parsed.searchParams].filter(([key, value]) =>
      key !== 'window' && key !== 'sidebar' && key !== 'id'
      && (source === 'app' || (key === 'send' && value.length <= 500)),
    )
    if (id) params.push(['id', id])
    if (params.length) navigation.actionParams = Object.fromEntries(params)
  } else if (prefix === 'docs' || prefix === 'board' || (prefix && viewAccess[prefix] === 'external')) {
    // Resolve published project links only at the OS/app URL boundary.
    const path = parts.join('/')
    if (path === 'board') navigation.view = projectViewRoutes.board
    else if (prefix === 'projects' && parts.length === 2 && Object.hasOwn(projectViewRoutes, parts[1]!)) {
      navigation.view = projectViewRoutes[parts[1] as keyof typeof projectViewRoutes]
    } else navigation.view = path
  } else if (prefix || !workspaceId) {
    return null
  }

  return { kind: 'navigation', workspaceId, windowMode, navigation }
}
