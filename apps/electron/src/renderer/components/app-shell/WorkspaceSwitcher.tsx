import { useTranslation } from "react-i18next"
import { useState } from "react"
import { Check, FolderPlus, ExternalLink, ChevronDown, Cloud, CloudOff, Trash2 } from "@phaneris/ui/icons"
import { AnimatePresence } from "motion/react"

import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  StyledDropdownMenuContent,
  StyledDropdownMenuItem,
  StyledDropdownMenuSeparator,
} from "@/components/ui/styled-dropdown"
import { WorkspaceAvatar } from "@/components/ui/workspace-avatar"
import { FadingText } from "@/components/ui/fading-text"
import { WorkspaceCreationScreen } from "@/components/workspace"
import { useWorkspaceSwitcher, type WorkspaceSwitcherOptions } from "@/hooks/useWorkspaceSwitcher"

interface WorkspaceSwitcherProps extends WorkspaceSwitcherOptions {
  variant?: 'sidebar' | 'topbar'
  isCollapsed?: boolean
}

/**
 * WorkspaceSwitcher - Dropdown to select active workspace.
 *
 * Supports two trigger variants:
 * - sidebar: bottom-left selector trigger
 * - topbar: center top-bar selector trigger
 */
export function WorkspaceSwitcher({ variant = 'sidebar', isCollapsed = false, ...options }: WorkspaceSwitcherProps) {
  const { workspaces, activeWorkspaceId, workspaceUnreadMap } = options
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const {
    creation, showCreation, closeCreation, selectedWorkspace, isRemoteDisconnected, getDisconnectTooltip,
    workspaceIconMap, hasUnreadInOtherWorkspaces, handleWorkspaceCreated, handleRemoveWorkspace,
    handleReconnectWorkspace, selectWorkspace,
  } = useWorkspaceSwitcher(options, open)

  return (
    <>
      {/* Full-screen workspace creation overlay */}
      <AnimatePresence>
        {creation && (
          <WorkspaceCreationScreen
            onWorkspaceCreated={handleWorkspaceCreated}
            onClose={closeCreation}
            reconnectWorkspace={creation.reconnectTarget}
            onReconnectWorkspace={handleReconnectWorkspace}
          />
        )}
      </AnimatePresence>

      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          {variant === 'topbar' ? (
            <button
              type="button"
              data-workspace-switcher="topbar"
              className="craft-control header-icon-btn titlebar-no-drag ml-1 flex-1 min-w-0 flex items-center justify-start gap-0.5 h-control-md px-3 rounded-shape-lg border border-foreground/6 text-body text-text-secondary hover:bg-foreground/5 hover:text-foreground transition-colors cursor-pointer data-popup-open:bg-foreground/5 data-popup-open:text-foreground"
              // The visible text is the workspace name, so a name of just
              // "选择 Workspace" hid which workspace you were in — the one thing
              // this control exists to tell you (label-content-name-mismatch, 29x).
              aria-label={selectedWorkspace?.name
                ? `${t('workspace.selectWorkspace')}: ${selectedWorkspace.name}`
                : t('workspace.selectWorkspace')}
            >
              {/* Decorative: the name is spelled out beside it. The fallback letter
                  is otherwise text content the accessible name has to contain. */}
              <span aria-hidden="true" className="inline-flex shrink-0">
                <WorkspaceAvatar
                  workspaceId={selectedWorkspace?.id}
                  workspaceName={selectedWorkspace?.name}
                  src={selectedWorkspace ? workspaceIconMap.get(selectedWorkspace.id) : undefined}
                  className="h-4 w-4 mr-1.5 rounded-full ring-1 ring-border/50"
                  fallbackClassName="rounded-full"
                />
              </span>
              <span className="truncate min-w-0 flex-1 text-left">{selectedWorkspace?.name || 'Workspace'}</span>
              {selectedWorkspace?.remoteServer && (
                isRemoteDisconnected(selectedWorkspace.id)
                  ? <CloudOff className="h-3 w-3 text-destructive shrink-0" />
                  : <Cloud className="h-3 w-3 opacity-60 shrink-0" />
              )}
              <ChevronDown data-slot="chevron" className="h-3 w-3 opacity-60 shrink-0" />
              {hasUnreadInOtherWorkspaces && <span className="h-2 w-2 rounded-full bg-accent shrink-0" />}
            </button>
          ) : (
            <button
              className={cn(
                "craft-control flex items-center gap-1 w-full min-w-0 justify-start px-2 py-1.5 rounded-md",
                "text-foreground hover:bg-foreground/5 data-popup-open:bg-foreground/5 transition-colors duration-150",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                isCollapsed && "h-9 w-9 shrink-0 justify-center p-0"
              )}
              // The visible text is the workspace name, so a name of just
              // "选择 Workspace" hid which workspace you were in — the one thing
              // this control exists to tell you (label-content-name-mismatch, 29x).
              aria-label={selectedWorkspace?.name
                ? `${t('workspace.selectWorkspace')}: ${selectedWorkspace.name}`
                : t('workspace.selectWorkspace')}
            >
              {/* Decorative: the name is spelled out beside it. The fallback letter
                  is otherwise text content the accessible name has to contain. */}
              <span aria-hidden="true" className="inline-flex shrink-0">
                <WorkspaceAvatar
                  workspaceId={selectedWorkspace?.id}
                  workspaceName={selectedWorkspace?.name}
                  src={selectedWorkspace ? workspaceIconMap.get(selectedWorkspace.id) : undefined}
                  className="h-4 w-4 rounded-full ring-1 ring-border/50"
                  fallbackClassName="rounded-full"
                />
              </span>
              {!isCollapsed && (
                <>
                  <FadingText className="ml-1 font-sans min-w-0 text-body" fadeWidth={36}>
                    {selectedWorkspace?.name || 'Select workspace'}
                  </FadingText>
                  {selectedWorkspace?.remoteServer && (
                    isRemoteDisconnected(selectedWorkspace.id)
                      ? <CloudOff className="h-3 w-3 text-destructive shrink-0" />
                      : <Cloud className="h-3 w-3 text-muted-foreground shrink-0" />
                  )}
                  <ChevronDown className="h-3 w-3 opacity-50 shrink-0" />
                </>
              )}
            </button>
          )}
        </DropdownMenuTrigger>

        <StyledDropdownMenuContent
          align={variant === 'topbar' ? 'center' : 'start'}
          sideOffset={variant === 'topbar' ? 6 : 4}
          minWidth={variant === 'topbar' ? 'min-w-64' : undefined}
        >
          {workspaces.map((workspace) => {
            const disconnected = isRemoteDisconnected(workspace.id)
            return (
              <StyledDropdownMenuItem
                key={workspace.id}
                onClick={(e) => selectWorkspace(workspace, e.metaKey || e.ctrlKey)}
                className={cn(
                  "justify-between group",
                  activeWorkspaceId === workspace.id && "bg-foreground/10",
                  disconnected && "opacity-60",
                )}
              >
                <div className="flex items-center gap-3 font-sans min-w-0 flex-1">
                  <WorkspaceAvatar
                    workspaceId={workspace.id}
                    workspaceName={workspace.name}
                    src={workspaceIconMap.get(workspace.id)}
                    className="h-5 w-5 rounded-full ring-1 ring-border/50"
                    fallbackClassName="rounded-full text-meta"
                  />
                  <span className="truncate">{workspace.name}</span>
                  {workspace.remoteServer && (
                    disconnected
                      ? <span title={getDisconnectTooltip(workspace.id)} className="shrink-0"><CloudOff className="h-3.5 w-3.5 text-destructive" /></span>
                      : <Cloud className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  )}
                  {workspaceUnreadMap?.[workspace.id] && <span className="h-2 w-2 rounded-full bg-accent shrink-0" />}
                </div>
                <div className="flex items-center gap-1">
                  {/* Action buttons - only visible on hover for non-active workspaces */}
                  {activeWorkspaceId !== workspace.id && (
                    <button
                      data-touch-reveal="true"
                      className="craft-row-actions opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-destructive/20 hover:text-destructive transition-opacity"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleRemoveWorkspace(workspace)
                      }}
                      title={t("workspace.removeWorkspace")}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {activeWorkspaceId !== workspace.id && !disconnected && (
                    <button
                      data-touch-reveal="true"
                      className="craft-row-actions opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-foreground/10 transition-opacity"
                      onClick={(e) => {
                        e.stopPropagation()
                        selectWorkspace(workspace, true)
                      }}
                      title={t("sidebarMenu.openInNewWindow")}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {activeWorkspaceId === workspace.id && (
                    <Check className="h-3.5 w-3.5" />
                  )}
                </div>
              </StyledDropdownMenuItem>
            )
          })}

          {/* Separator and New Workspace option */}
          <StyledDropdownMenuSeparator />
          <StyledDropdownMenuItem
            onClick={() => showCreation()}
            className="font-sans"
          >
            <FolderPlus className="h-4 w-4" />
            {t("workspace.addWorkspace")}
          </StyledDropdownMenuItem>
        </StyledDropdownMenuContent>
      </DropdownMenu>
    </>
  )
}
