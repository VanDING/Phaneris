import { revealCurrentFile } from '@/platform/file-actions'
import * as React from 'react'
import { AlertTriangle, ArrowLeft, Check, FolderKanban, FolderOpen, Globe2, KeyRound, MoreHorizontal, Pencil, RefreshCw, Sparkles, Trash2 } from '@phaneris/ui/icons'
import { toast } from '@phaneris/ui/ui/toast'
import { useAtomValue } from 'jotai'
import { useTranslation } from 'react-i18next'
import { useAppShellContext } from '@/context/AppShellContext'
import { useNavigation } from '@/context/NavigationContext'
import { routes } from '@/lib/navigate'
import { pagesAtom } from '@/atoms/pages'
import { LoadingIndicator, useInitialFocus } from '@phaneris/ui'
import { Info_Alert } from '@/components/info'
import {
  DropdownMenu,
  DropdownMenuSub,
  DropdownMenuTrigger,
  StyledDropdownMenuContent,
  StyledDropdownMenuItem,
  StyledDropdownMenuSeparator,
  StyledDropdownMenuSubContent,
  StyledDropdownMenuSubTrigger,
} from '@/components/ui/styled-dropdown'
import { projectsAtom } from '@/atoms/projects'
import type { LoadedPage, PageDataSnapshot, PageRenderLease } from '@phaneris/shared/pages/types'
import { PageFrame } from './PageFrame'
import { PageFreshness, PageKindBadge } from './page-visuals'
import { DeletePageDialog } from './DeletePageDialog'
import { PageGrantsDialog } from './PageGrantsDialog'
import { PageSourceAuthBanner } from './PageSourceAuthBanner'
import { SharePageDialog, usePageShareCapabilities } from './SharePageDialog'

interface PageViewProps {
  pageSlug: string
}

interface LeaseState {
  lease: PageRenderLease
  content: string
  documentUrl?: string
}

/**
 * One page, rendered embedded in the main content area.
 *
 * Owns the render-lease lifecycle: a lease is created per (page, content
 * digest) and released on unmount or when the digest changes — a content
 * change (agent edit, refresh script rewriting index.html) re-leases and
 * remounts the frame with the new exact content. The data snapshot is
 * re-read whenever page.json is stamped (refresh completion), which for
 * live pages flows into the frame as a replacement snapshot.
 */
export function PageView({ pageSlug }: PageViewProps) {
  const { activeWorkspaceId, enabledSources } = useAppShellContext()
  const { t } = useTranslation()
  const initialFocusRef = useInitialFocus<HTMLInputElement>()
  const { navigate } = useNavigation()
  const pages = useAtomValue(pagesAtom)

  // Prefer the live atom copy; fall back to a direct fetch for deep links
  // that land before the initial pages load.
  const pageFromAtom = React.useMemo(
    () => pages.find(p => p.config.slug === pageSlug) ?? null,
    [pages, pageSlug],
  )
  const [fallback, setFallback] = React.useState<{ slug: string; page: LoadedPage | null } | null>(null)
  const page = pageFromAtom ?? (fallback?.slug === pageSlug ? fallback.page : null)
  const fallbackResolved = fallback?.slug === pageSlug

  React.useEffect(() => {
    if (pageFromAtom || !activeWorkspaceId) return
    let stale = false
    window.electronAPI
      .getPage(activeWorkspaceId, pageSlug)
      .then(loaded => { if (!stale) setFallback({ slug: pageSlug, page: loaded }) })
      .catch(() => { if (!stale) setFallback({ slug: pageSlug, page: null }) })
    return () => { stale = true }
  }, [activeWorkspaceId, pageSlug, pageFromAtom])

  // ------------------------------------------------------------------
  // Render lease (keyed by content digest; released on cleanup)
  // ------------------------------------------------------------------
  const contentDigest = page?.config.contentDigest
  const hasContent = Boolean(contentDigest)
  const pageLoaded = Boolean(page)
  const pageKind = page?.config.kind
  const [leaseState, setLeaseState] = React.useState<LeaseState | null>(null)
  const [leaseError, setLeaseError] = React.useState<string | null>(null)
  const [leaseRetry, setLeaseRetry] = React.useState(0)

  React.useEffect(() => {
    if (!activeWorkspaceId || !pageLoaded || !hasContent) return
    let stale = false
    let heldLeaseId: string | null = null
    let heldDocumentUrl: string | null = null
    setLeaseState(null)
    setLeaseError(null)

    window.electronAPI
      .createPageLease(activeWorkspaceId, pageSlug)
      .then(async result => {
        if (stale) {
          void window.electronAPI.releasePageLease(activeWorkspaceId, result.lease.leaseId)
          return
        }
        heldLeaseId = result.lease.leaseId
        if (window.electronAPI.registerPageDocument && pageKind) {
          const documentUrl = await window.electronAPI.registerPageDocument({ ...result, kind: pageKind })
          if (stale) {
            void window.electronAPI.releasePageDocument?.(documentUrl)
            return
          }
          heldDocumentUrl = documentUrl
          setLeaseState({ ...result, documentUrl })
        } else {
          setLeaseState(result)
        }
      })
      .catch(err => {
        if (!stale) setLeaseError(err instanceof Error ? err.message : String(err))
      })

    return () => {
      stale = true
      if (heldDocumentUrl) void window.electronAPI.releasePageDocument?.(heldDocumentUrl)
      if (heldLeaseId) void window.electronAPI.releasePageLease(activeWorkspaceId, heldLeaseId)
    }
  }, [activeWorkspaceId, pageSlug, contentDigest, hasContent, pageLoaded, pageKind, leaseRetry])

  // ------------------------------------------------------------------
  // Data snapshot (re-read when a refresh stamps page.json)
  // ------------------------------------------------------------------
  const refreshStamp = page?.config.lastRefresh?.at ?? 0
  const updatedStamp = page?.config.updatedAt ?? 0
  const [snapshotState, setSnapshotState] = React.useState<{
    slug: string
    loaded: boolean
    data: PageDataSnapshot | null
  }>({ slug: pageSlug, loaded: false, data: null })

  React.useEffect(() => {
    if (!activeWorkspaceId || !pageLoaded) return
    let stale = false
    window.electronAPI
      .getPageData(activeWorkspaceId, pageSlug)
      .then(data => { if (!stale) setSnapshotState({ slug: pageSlug, loaded: true, data }) })
      .catch(() => { if (!stale) setSnapshotState({ slug: pageSlug, loaded: true, data: null }) })
    return () => { stale = true }
  }, [activeWorkspaceId, pageSlug, pageLoaded, refreshStamp, updatedStamp])

  const snapshotReady = snapshotState.slug === pageSlug && snapshotState.loaded

  // ------------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------------
  const [confirmingDelete, setConfirmingDelete] = React.useState(false)
  const [shareOpen, setShareOpen] = React.useState(false)
  const [grantsOpen, setGrantsOpen] = React.useState(false)
  const { sharingEnabled } = usePageShareCapabilities()
  const projects = useAtomValue(projectsAtom)

  // Inline rename: null = display mode, string = the draft being edited.
  const [nameDraft, setNameDraft] = React.useState<string | null>(null)

  const commitRename = React.useCallback(async () => {
    const next = (nameDraft ?? '').trim()
    setNameDraft(null)
    if (!activeWorkspaceId || !page || !next || next === page.config.name) return
    try {
      await window.electronAPI.updatePage(activeWorkspaceId, page.config.slug, { name: next })
    } catch (err) {
      toast.error(t('toast.pageUpdateFailed'), {
        description: err instanceof Error ? err.message : String(err),
      })
    }
  }, [nameDraft, activeWorkspaceId, page, t])

  const moveToProject = React.useCallback(async (projectId: string | null) => {
    if (!activeWorkspaceId || !page) return
    if ((page.config.projectId ?? null) === projectId) return
    try {
      // Explicit null clears the binding (updatePage normalizes null → absent).
      await window.electronAPI.updatePage(activeWorkspaceId, page.config.slug, { projectId })
    } catch (err) {
      toast.error(t('toast.pageUpdateFailed'), {
        description: err instanceof Error ? err.message : String(err),
      })
    }
  }, [activeWorkspaceId, page, t])

  const handleDesignWithAgent = React.useCallback(() => {
    if (!page) return
    navigate(routes.action.newSession({
      input: t('pages.designWithAgentPrompt', { name: page.config.name, slug: page.config.slug }),
    }))
  }, [page, navigate, t])

  const handleBack = React.useCallback(() => navigate(routes.view.pages()), [navigate])

  const handleOpenFolder = React.useCallback(() => {
    if (page) void revealCurrentFile(page.folderPath).catch(error => toast.error(String(error)))
  }, [page])

  const handleRefreshPreview = React.useCallback(() => {
    if (!activeWorkspaceId || !page) return
    void window.electronAPI
      .regeneratePageThumbnail(activeWorkspaceId, page.config.slug)
      .then((queued) => {
        if (queued) toast.success(t('toast.pagePreviewQueued'))
        else toast.error(t('toast.pagePreviewFailed'))
      })
      .catch(() => toast.error(t('toast.pagePreviewFailed')))
  }, [activeWorkspaceId, page, t])

  const handleConfirmDelete = React.useCallback(async () => {
    if (!activeWorkspaceId || !page) return
    setConfirmingDelete(false)
    try {
      const result = await window.electronAPI.deletePage(activeWorkspaceId, page.config.slug)
      if (result?.publicCopyMayRemain) {
        toast.warning(t('toast.pageDeleted', { name: page.config.name }), {
          description: t('toast.pagePublicCopyMayRemain'),
        })
      } else {
        toast.success(t('toast.pageDeleted', { name: page.config.name }))
      }
      navigate(routes.view.pages())
    } catch (err) {
      toast.error(t('toast.pageDeleteFailed'), {
        description: err instanceof Error ? err.message : String(err),
      })
    }
  }, [activeWorkspaceId, page, t, navigate])

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------
  if (!page) {
    return (
      <div className="flex h-full items-center justify-center">
        {fallbackResolved ? (
          <div className="flex flex-col items-center gap-3 text-body text-text-secondary">
            <span>{t('pages.notFound')}</span>
            <button
              onClick={handleBack}
              className="inline-flex h-7 items-center gap-1.5 rounded-shape-lg bg-foreground/[0.02] px-3 text-meta font-medium shadow-minimal transition-colors hover:bg-foreground/[0.04]"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> {t('pages.backToPages')}
            </button>
          </div>
        ) : (
          <LoadingIndicator label={t('common.loading')} />
        )}
      </div>
    )
  }

  const { config } = page
  const refreshFailed = config.lastRefresh && !config.lastRefresh.ok

  return (
    <div className="flex h-full flex-col bg-background">
      {/* Header: back, title, kind, freshness, overflow */}
      <div className="flex items-center gap-2 border-b border-border/50 px-3 py-2">
        <button
          type="button"
          onClick={handleBack}
          aria-label={t('pages.backToPages')}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-foreground/5 hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        {nameDraft !== null ? (
          <input
            ref={initialFocusRef}
            value={nameDraft}
            onChange={e => setNameDraft(e.target.value)}
            onBlur={() => void commitRename()}
            onKeyDown={e => {
              if (e.key === 'Enter') void commitRename()
              else if (e.key === 'Escape') setNameDraft(null)
            }}
            aria-label={t('pages.renamePage')}
            className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-body font-medium outline-none focus:border-ring"
          />
        ) : (
          // The page's own header carries the screen's h1: in pages navigation
          // the navigator is collapsed to 0 width.
          <h1
            className="min-w-0 truncate text-body font-medium"
            title={t('pages.renamePage')}
            onDoubleClick={() => setNameDraft(config.name)}
          >
            {config.name}
          </h1>
        )}
        <PageKindBadge kind={config.kind} />
        <PageFreshness config={config} className="hidden @[28rem]/panel:inline-flex" />
        <div className="ml-auto flex items-center gap-1">
          {(sharingEnabled || config.share) && (
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              aria-label={t('pages.share.title')}
              title={config.share ? t('pages.shared') : t('pages.share.title')}
              className="flex h-7 items-center gap-1.5 rounded-md px-2 text-text-secondary transition-colors hover:bg-foreground/5 hover:text-foreground"
            >
              <Globe2 className={config.share ? 'h-4 w-4 text-accent' : 'h-4 w-4'} />
              {config.share && (
                <span className="hidden text-meta @[28rem]/panel:inline">{t('pages.shared')}</span>
              )}
            </button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={t('common.more')}
                className="craft-icon-button flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-foreground/5 hover:text-foreground data-popup-open:bg-foreground/5"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <StyledDropdownMenuContent align="end">
              <StyledDropdownMenuItem onClick={() => setNameDraft(config.name)}>
                <Pencil />
                {t('pages.renamePage')}
              </StyledDropdownMenuItem>
              {projects.length > 0 && (
                <DropdownMenuSub>
                  <StyledDropdownMenuSubTrigger>
                    <FolderKanban className="h-3.5 w-3.5" />
                    <span className="flex-1">{t('pages.moveToProject')}</span>
                  </StyledDropdownMenuSubTrigger>
                  <StyledDropdownMenuSubContent>
                    <StyledDropdownMenuItem onClick={() => void moveToProject(null)}>
                      {!config.projectId && <Check className="h-3.5 w-3.5" />}
                      <span className={config.projectId ? 'flex-1 ml-[18px]' : 'flex-1'}>
                        {t('sessionMenu.noProject')}
                      </span>
                    </StyledDropdownMenuItem>
                    <StyledDropdownMenuSeparator />
                    {projects.map(p => {
                      const isBound = config.projectId === p.config.id
                      return (
                        <StyledDropdownMenuItem key={p.config.id} onClick={() => void moveToProject(p.config.id)}>
                          {isBound && <Check className="h-3.5 w-3.5" />}
                          <span className={isBound ? 'flex-1' : 'flex-1 ml-[18px]'}>{p.config.name}</span>
                        </StyledDropdownMenuItem>
                      )
                    })}
                  </StyledDropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              <StyledDropdownMenuItem onClick={handleOpenFolder}>
                <FolderOpen />
                {t('pages.openFolder')}
              </StyledDropdownMenuItem>
              <StyledDropdownMenuItem onClick={handleRefreshPreview}>
                <RefreshCw />
                {t('pages.refreshPreview')}
              </StyledDropdownMenuItem>
              {(config.grants?.length ?? 0) > 0 && (
                <StyledDropdownMenuItem onClick={() => setGrantsOpen(true)}>
                  <KeyRound />
                  {t('pages.grants.manage')}
                </StyledDropdownMenuItem>
              )}
              <StyledDropdownMenuItem variant="destructive" onClick={() => setConfirmingDelete(true)}>
                <Trash2 />
                {t('pages.deletePage')}
              </StyledDropdownMenuItem>
            </StyledDropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Granted sources that lost auth get a reconnect row above the frame */}
      {activeWorkspaceId && (
        <PageSourceAuthBanner
          workspaceId={activeWorkspaceId}
          page={page}
          sources={enabledSources ?? []}
          className="mx-3 mt-2"
        />
      )}

      {/* Last-refresh failure surfaces above the frame, not inside it */}
      {refreshFailed && (
        <Info_Alert
          variant="error"
          inline
          icon={<AlertTriangle className="h-4 w-4" />}
          className="mx-3 mt-2"
        >
          <Info_Alert.Title>{t('pages.refreshFailed')}</Info_Alert.Title>
          {config.lastRefresh?.error && (
            <Info_Alert.Description className="break-all">
              {config.lastRefresh.error}
            </Info_Alert.Description>
          )}
        </Info_Alert>
      )}

      {/* Body: edge-to-edge sandboxed frame on a neutral canvas */}
      <div className="relative min-h-0 flex-1 p-3">
        {!hasContent ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <span className="text-body font-medium text-text-secondary">{t('pages.noContentTitle')}</span>
            <span className="max-w-md text-meta text-text-secondary">{t('pages.noContentDescription')}</span>
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={handleDesignWithAgent}
                className="inline-flex h-7 items-center gap-1.5 rounded-shape-lg bg-primary px-3 text-meta font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {t('pages.designWithAgent')}
              </button>
              <button
                type="button"
                onClick={handleOpenFolder}
                className="inline-flex h-7 items-center gap-1.5 rounded-shape-lg bg-foreground/[0.02] px-3 text-meta font-medium shadow-minimal transition-colors hover:bg-foreground/[0.04]"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                {t('pages.openFolder')}
              </button>
            </div>
          </div>
        ) : leaseError ? (
          <div className="mx-auto max-w-xl pt-8">
            <Info_Alert variant="error" icon={<AlertTriangle className="h-4 w-4" />}>
              <Info_Alert.Title>{t('pages.loadFailed')}</Info_Alert.Title>
              <Info_Alert.Description className="break-all">{leaseError}</Info_Alert.Description>
            </Info_Alert>
            <button
              onClick={() => setLeaseRetry(n => n + 1)}
              className="mt-3 inline-flex h-7 items-center rounded-shape-lg bg-foreground/[0.02] px-3 text-meta font-medium shadow-minimal transition-colors hover:bg-foreground/[0.04]"
            >
              {t('common.retry')}
            </button>
          </div>
        ) : !leaseState || !snapshotReady || !activeWorkspaceId ? (
          <div className="flex h-full items-center justify-center">
            <LoadingIndicator label={t('common.loading')} />
          </div>
        ) : (
          <div className="h-full w-full overflow-hidden rounded-lg border border-border/70 shadow-minimal">
            <PageFrame
              key={leaseState.lease.leaseId}
              workspaceId={activeWorkspaceId}
              page={page}
              lease={leaseState.lease}
              content={leaseState.content}
              documentUrl={leaseState.documentUrl}
              snapshot={snapshotState.data}
            />
          </div>
        )}
      </div>

      <DeletePageDialog
        pageName={confirmingDelete ? config.name : null}
        shared={Boolean(config.share)}
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmingDelete(false)}
      />

      {activeWorkspaceId && (
        <SharePageDialog
          workspaceId={activeWorkspaceId}
          page={page}
          hasSnapshot={snapshotState.data !== null}
          sharingEnabled={sharingEnabled}
          open={shareOpen}
          onOpenChange={setShareOpen}
        />
      )}

      {activeWorkspaceId && (
        <PageGrantsDialog
          workspaceId={activeWorkspaceId}
          page={page}
          open={grantsOpen}
          onOpenChange={setGrantsOpen}
        />
      )}
    </div>
  )
}