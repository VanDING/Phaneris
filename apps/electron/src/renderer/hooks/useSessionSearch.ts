import { useState, useCallback, useEffect, useRef, useMemo } from "react"
import { isToday, isYesterday, format, startOfDay } from "date-fns"

import { buildSessionFamilies, sessionDescendants, type SessionFamilies } from '@/utils/session-families'
import { projectGroupKey } from '@/utils/project-session-groups'
import { searchLog } from "@/lib/logger"
import { fuzzyScore } from "@phaneris/shared/search"
import { getSessionTitle, getSessionStatus } from "@/utils/session"
import type { SessionMeta } from "@/atoms/sessions"
import type { SessionFilter } from "@/context/NavigationContext"
import type { ChatGroupingMode } from "@/lib/session-filter-model"

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const INITIAL_DISPLAY_LIMIT = 50
const BATCH_SIZE = 50
const MAX_SEARCH_RESULTS = 100

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DateGroup {
  date: Date
  label: string
  sessions: SessionMeta[]
}

export interface ContentSearchResult {
  matchCount: number
  snippet: string
}

/** Metadata for a collapsed group — emitted by the data pipeline so the renderer can show header-only groups */
export interface CollapsedGroupMeta {
  key: string
  count: number
}

export interface UseSessionSearchOptions {
  items: SessionMeta[]
  searchActive: boolean
  searchQuery: string
  workspaceId?: string
  currentFilter?: SessionFilter
  searchItems?: SessionMeta[]
  viewFilters?: object
  /** Collapsed group keys — collapsed items are excluded from pagination and flatItems */
  collapsedGroups?: Set<string>
  /** Grouping mode — needed to compute group keys for collapse-aware pagination */
  groupingMode?: ChatGroupingMode
  projectIds?: ReadonlySet<string>
  /** Ref to the ScrollArea viewport element — used for scroll-based pagination */
  scrollViewportRef?: React.RefObject<HTMLDivElement | null>
}

export interface UseSessionSearchResult {
  families: SessionFamilies
  searchResultCount: number
  // Search state
  isSearchMode: boolean
  highlightQuery: string | undefined
  isSearchingContent: boolean
  /** Whether the search service is unavailable (e.g. ripgrep not found on remote server) */
  isSearchUnavailable: boolean
  /** Raw content search results — needed by SessionItem for `chatMatchCount` */
  contentSearchResults: Map<string, ContentSearchResult>

  // Filtered + grouped results
  matchingFilterItems: SessionMeta[]
  otherResultItems: SessionMeta[]
  exceededSearchLimit: boolean

  // Render-ready outputs
  flatItems: SessionMeta[]
  dateGroups: DateGroup[]
  sessionIndexMap: Map<string, number>

  // Pagination
  hasMore: boolean
  /** Metadata for collapsed groups (key + item count) — used to build header-only placeholder groups */
  collapsedGroupsMeta: CollapsedGroupMeta[]

  // Refs
  searchInputRef: React.RefObject<HTMLInputElement | null>
}

// ---------------------------------------------------------------------------
// Pure helpers (moved from SessionList)
// ---------------------------------------------------------------------------

function formatDateHeader(date: Date): string {
  if (isToday(date)) return "Today"
  if (isYesterday(date)) return "Yesterday"
  return format(date, "MMM d")
}

function groupSessionsByDate(sessions: SessionMeta[]): DateGroup[] {
  const groups = new Map<string, { date: Date; sessions: SessionMeta[] }>()

  for (const session of sessions) {
    const timestamp = session.lastMessageAt || 0
    const date = startOfDay(new Date(timestamp))
    const key = date.toISOString()

    if (!groups.has(key)) {
      groups.set(key, { date, sessions: [] })
    }
    groups.get(key)!.sessions.push(session)
  }

  return Array.from(groups.values())
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .map(group => ({
      ...group,
      label: formatDateHeader(group.date),
    }))
}

export function getCollapseGroupKey(item: SessionMeta, groupingMode?: ChatGroupingMode, projectIds?: ReadonlySet<string>): string {
  if (groupingMode === 'status') return `status-${getSessionStatus(item)}`
  if (groupingMode === 'unread') return item.hasUnread ? 'unread-yes' : 'unread-no'
  if (groupingMode === 'project') return projectGroupKey(item.projectId, projectIds)
  return startOfDay(new Date(item.lastMessageAt || 0)).toISOString()
}

export interface CollapsedPaginationResult {
  paginatedItems: SessionMeta[]
  hasMore: boolean
  collapsedGroupsMeta: CollapsedGroupMeta[]
}

export function computeCollapsedPagination(
  items: SessionMeta[],
  displayLimit: number,
  collapsedGroups?: Set<string>,
  groupingMode?: ChatGroupingMode,
  projectIds?: ReadonlySet<string>,
): CollapsedPaginationResult {
  const perGroup = groupingMode === 'status' || groupingMode === 'unread' || groupingMode === 'project'
  if (!perGroup && !collapsedGroups?.size) {
    return { paginatedItems: items.slice(0, displayLimit), hasMore: displayLimit < items.length, collapsedGroupsMeta: [] }
  }
  // Project headers remain interactive even for a single group or an empty project.
  // Other modes suppress their disclosure button when only one group remains.
  const canCollapse = !!collapsedGroups?.size && (groupingMode === 'project'
    || new Set(items.map(item => getCollapseGroupKey(item, groupingMode))).size > 1)
  const paginatedItems: SessionMeta[] = []
  const shownPerGroup = new Map<string, number>()
  const collapsedCounts = new Map<string, number>()
  let hasMore = false

  for (const item of items) {
    const groupKey = getCollapseGroupKey(item, groupingMode, projectIds)
    if (canCollapse && collapsedGroups?.has(groupKey)) {
      collapsedCounts.set(groupKey, (collapsedCounts.get(groupKey) || 0) + 1)
      continue
    }
    const shown = perGroup ? (shownPerGroup.get(groupKey) ?? 0) : paginatedItems.length
    if (shown >= displayLimit) {
      hasMore = true
      continue
    }
    paginatedItems.push(item)
    if (perGroup) shownPerGroup.set(groupKey, shown + 1)
  }

  return {
    paginatedItems,
    hasMore,
    collapsedGroupsMeta: Array.from(collapsedCounts, ([key, count]) => ({ key, count })),
  }
}

export function useSessionSearch({
  items,
  searchActive,
  searchQuery,
  workspaceId,
  currentFilter,
  searchItems,
  viewFilters,
  collapsedGroups,
  groupingMode,
  projectIds,
  scrollViewportRef,
}: UseSessionSearchOptions): UseSessionSearchResult {

  const [contentSearchResults, setContentSearchResults] = useState<Map<string, ContentSearchResult>>(new Map())
  const [isSearchingContent, setIsSearchingContent] = useState(false)
  const [isSearchUnavailable, setIsSearchUnavailable] = useState(false)
  const [displayLimit, setDisplayLimit] = useState(INITIAL_DISPLAY_LIMIT)
  const searchInputRef = useRef<HTMLInputElement>(null)

  // Search mode is active when search is open AND query has 2+ characters
  const isSearchMode = searchActive && searchQuery.length >= 2
  const highlightQuery = isSearchMode ? searchQuery : undefined

  // --- Content search (ripgrep IPC with debounce + cancellation) ---

  useEffect(() => {
    if (!workspaceId || !isSearchMode) {
      setContentSearchResults(new Map())
      return
    }

    const searchId = Date.now().toString(36)
    searchLog.info('query:change', { searchId, query: searchQuery })

    let cancelled = false
    setIsSearchingContent(true)
    setIsSearchUnavailable(false)

    const timer = setTimeout(async () => {
      try {
        searchLog.info('ipc:call', { searchId })
        const ipcStart = performance.now()

        const results = await window.electronAPI.searchSessionContent(workspaceId, searchQuery, searchId)

        if (cancelled) return

        searchLog.info('ipc:received', {
          searchId,
          durationMs: Math.round(performance.now() - ipcStart),
          resultCount: results.length,
        })

        const resultMap = new Map<string, ContentSearchResult>()
        for (const result of results) {
          resultMap.set(result.sessionId, {
            matchCount: result.matchCount,
            snippet: result.matches[0]?.snippet || '',
          })
        }
        setContentSearchResults(resultMap)

        requestAnimationFrame(() => {
          searchLog.info('render:complete', { searchId, sessionsDisplayed: resultMap.size })
        })
      } catch (error) {
        if (cancelled) return
        // Detect search unavailable (ripgrep not found) vs transient errors
        const message = error instanceof Error ? error.message : String(error)
        if (message.includes('SearchUnavailableError') || message.includes('ripgrep')) {
          console.warn('[useSessionSearch] Search unavailable:', message)
          setIsSearchUnavailable(true)
        } else {
          console.error('[useSessionSearch] Content search error:', error)
        }
        setContentSearchResults(new Map())
      } finally {
        if (!cancelled) {
          setIsSearchingContent(false)
        }
      }
    }, 100)

    return () => {
      cancelled = true
      clearTimeout(timer)
      setIsSearchingContent(false)
    }
  }, [workspaceId, isSearchMode, searchQuery])

  // --- Focus search input when search activates ---

  useEffect(() => {
    if (searchActive) {
      searchInputRef.current?.focus()
    }
  }, [searchActive])

  // --- Data pipeline ---

  // Without a query, show the exact same rows as the normal navigator. Search
  // can look beyond the view, but its "in current view" group must use that
  // same membership, including nested labels, projects and archive scope.
  const candidates = isSearchMode && searchItems ? searchItems : items
  const visibleItems = useMemo(() => candidates.filter(item => !item.hidden), [candidates])

  // Sort by most recent activity first
  const sortedItems = useMemo(() =>
    [...visibleItems].sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0)),
    [visibleItems]
  )

  // Filter items by search query or current filter
  const searchFilteredItems = useMemo(() => {
    if (!isSearchMode) return sortedItems

    return sortedItems
      .filter(item => contentSearchResults.has(item.id))
      .sort((a, b) => {
        const aScore = fuzzyScore(getSessionTitle(a), searchQuery)
        const bScore = fuzzyScore(getSessionTitle(b), searchQuery)

        if (aScore > 0 && bScore === 0) return -1
        if (aScore === 0 && bScore > 0) return 1
        if (aScore !== bScore) return bScore - aScore

        const countA = contentSearchResults.get(a.id)?.matchCount || 0
        const countB = contentSearchResults.get(b.id)?.matchCount || 0
        return countB - countA
      })
  }, [sortedItems, isSearchMode, searchQuery, contentSearchResults])

  const families = useMemo(() => buildSessionFamilies(
    isSearchMode ? searchFilteredItems.slice(0, MAX_SEARCH_RESULTS) : searchFilteredItems,
    visibleItems,
    isSearchMode,
  ), [searchFilteredItems, visibleItems, isSearchMode])

  // A family belongs to one search bucket even if hits span different statuses.
  const { matchingFilterItems, otherResultItems } = useMemo(() => {
    if (!isSearchMode) return { matchingFilterItems: families.roots, otherResultItems: [] }
    const matchIds = new Set(items.filter(item => contentSearchResults.has(item.id)).map(item => item.id))
    const matching: SessionMeta[] = []
    const others: SessionMeta[] = []
    for (const root of families.roots) {
      const actualRoot = families.itemsById.get(root.id)!
      const hasMatchingHit = [actualRoot, ...sessionDescendants(root.id, families)].some(item =>
        matchIds.has(item.id))
      ;(hasMatchingHit ? matching : others).push(root)
    }
    return { matchingFilterItems: matching, otherResultItems: others }
  }, [families, items, isSearchMode, contentSearchResults])
  const exceededSearchLimit = isSearchMode && searchFilteredItems.length > MAX_SEARCH_RESULTS
  const searchResultCount = Math.min(searchFilteredItems.length, MAX_SEARCH_RESULTS)

  // --- Pagination ---

  useEffect(() => {
    setDisplayLimit(INITIAL_DISPLAY_LIMIT)
  }, [searchQuery, workspaceId, currentFilter, viewFilters])

  // Collapse-aware pagination: collapsed items are excluded entirely from
  // paginatedItems (and therefore flatItems / keyboard nav). Their counts are
  // returned as collapsedGroupsMeta so the renderer can show header-only groups.
  const { paginatedItems, hasMore, collapsedGroupsMeta } = useMemo(() => {
    return computeCollapsedPagination(families.roots, displayLimit, collapsedGroups, groupingMode, projectIds)
  }, [families, displayLimit, collapsedGroups, groupingMode, projectIds])

  const loadMore = useCallback(() => {
    setDisplayLimit(prev => Math.min(prev + BATCH_SIZE, families.roots.length))
  }, [families.roots.length])

  // Scroll-based pagination: listen for scroll on the actual ScrollArea viewport
  // (IntersectionObserver with root=null doesn't detect scroll inside Radix ScrollArea)
  useEffect(() => {
    if (!hasMore) return
    const viewport = scrollViewportRef?.current
    if (!viewport) return

    const check = () => {
      const { scrollTop, scrollHeight, clientHeight } = viewport
      if (scrollHeight - scrollTop - clientHeight < 200) {
        loadMore()
      }
    }

    check() // fill viewport on mount / after group expand
    viewport.addEventListener('scroll', check, { passive: true })
    return () => viewport.removeEventListener('scroll', check)
  }, [hasMore, loadMore, displayLimit, scrollViewportRef])

  // --- Derived render data ---

  const dateGroups = useMemo(() => groupSessionsByDate(paginatedItems), [paginatedItems])

  const flatItems = useMemo(() => {
    if (isSearchMode) {
      return [...matchingFilterItems, ...otherResultItems]
    }
    return dateGroups.flatMap(group => group.sessions)
  }, [isSearchMode, matchingFilterItems, otherResultItems, dateGroups])

  const sessionIndexMap = useMemo(() => {
    const map = new Map<string, number>()
    flatItems.forEach((item, index) => map.set(item.id, index))
    return map
  }, [flatItems])

  return {
    families,
    searchResultCount,
    isSearchMode,
    highlightQuery,
    isSearchingContent,
    isSearchUnavailable,
    contentSearchResults,
    matchingFilterItems,
    otherResultItems,
    exceededSearchLimit,
    flatItems,
    dateGroups,
    sessionIndexMap,
    hasMore,
    collapsedGroupsMeta,
    searchInputRef,
  }
}
