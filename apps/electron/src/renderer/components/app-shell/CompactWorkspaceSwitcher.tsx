import { useTranslation } from "react-i18next"
import { useState } from "react"
import { Check, FolderPlus, ExternalLink, ChevronDown, Cloud, CloudOff, Trash2 } from "@phaneris/ui/icons"
import { AnimatePresence } from "motion/react"

import { cn } from "@/lib/utils"
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerClose,
} from "@/components/ui/drawer"
import { WorkspaceAvatar } from "@/components/ui/workspace-avatar"
import { WorkspaceCreationScreen } from "@/components/workspace"
import { useWorkspaceSwitcher, type WorkspaceSwitcherOptions } from "@/hooks/useWorkspaceSwitcher"


/**
 * CompactWorkspaceSwitcher — bottom-sheet workspace picker for compact/touch mode.
 *
 * Mirrors the topbar trigger from `WorkspaceSwitcher` (avatar pill with chevron)
 * but opens a Drawer instead of a Radix DropdownMenu so the picker is
 * touch-friendly and avoids the awkward popover anchoring on narrow viewports.
 */
export function CompactWorkspaceSwitcher(options: WorkspaceSwitcherOptions) {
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

      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerTrigger asChild>
          <button
            type="button"
            data-workspace-switcher="topbar"
            className="craft-control titlebar-no-drag ml-1 h-9 flex-1 min-w-0 flex items-center justify-start gap-1 px-3 rounded-shape-lg border border-foreground/6 text-body text-text-secondary hover:bg-foreground/5 hover:text-foreground transition-colors cursor-pointer data-popup-open:bg-foreground/5 data-popup-open:text-foreground"
            aria-label={t('workspace.selectWorkspace')}
          >
            <WorkspaceAvatar
              workspaceId={selectedWorkspace?.id}
              workspaceName={selectedWorkspace?.name}
              src={selectedWorkspace ? workspaceIconMap.get(selectedWorkspace.id) : undefined}
              className="h-5 w-5 mr-1.5 rounded-full ring-1 ring-border/50"
              fallbackClassName="rounded-full text-meta"
            />
            <span className="truncate min-w-0 flex-1 text-left">{selectedWorkspace?.name || 'Workspace'}</span>
            {selectedWorkspace?.remoteServer && (
              isRemoteDisconnected(selectedWorkspace.id)
                ? <CloudOff className="h-3 w-3 text-destructive shrink-0" />
                : <Cloud className="h-3 w-3 opacity-60 shrink-0" />
            )}
            <ChevronDown data-slot="chevron" className="h-3 w-3 opacity-60 shrink-0" />
            {hasUnreadInOtherWorkspaces && <span className="h-2 w-2 rounded-full bg-accent shrink-0" />}
          </button>
        </DrawerTrigger>

        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>{t('workspace.selectWorkspace')}</DrawerTitle>
          </DrawerHeader>

          <div className="px-2 pb-2 flex flex-col gap-0.5 max-h-[60vh] overflow-y-auto">
            {workspaces.map((workspace) => {
              const disconnected = isRemoteDisconnected(workspace.id)
              const isActive = activeWorkspaceId === workspace.id
              const handleSelect = () => {
                setOpen(false)
                selectWorkspace(workspace)
              }
              return (
                <div
                  key={workspace.id}
                  className={cn(
                    "flex items-center gap-3 px-3 py-3 rounded-shape-xl transition-colors",
                    isActive ? "bg-foreground/5" : "hover:bg-foreground/5",
                    disconnected && "opacity-60",
                  )}
                >
                  <button
                    type="button"
                    onClick={handleSelect}
                    className="flex-1 min-w-0 flex items-center gap-3 text-left outline-none"
                  >
                    <WorkspaceAvatar
                      workspaceId={workspace.id}
                      workspaceName={workspace.name}
                      src={workspaceIconMap.get(workspace.id)}
                      className="h-7 w-7 rounded-full ring-1 ring-border/50 shrink-0"
                      fallbackClassName="rounded-full text-body"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="truncate text-body font-medium">{workspace.name}</span>
                        {workspaceUnreadMap?.[workspace.id] && <span className="h-2 w-2 rounded-full bg-accent shrink-0" />}
                      </div>
                      {workspace.remoteServer && (
                        <div className="flex items-center gap-1 text-meta text-text-secondary mt-0.5">
                          {disconnected
                            ? <><CloudOff className="h-3 w-3 text-destructive shrink-0" /><span title={getDisconnectTooltip(workspace.id)}>{t('toast.disconnected')}</span></>
                            : <><Cloud className="h-3 w-3 shrink-0" /><span className="truncate">{workspace.remoteServer.url}</span></>
                          }
                        </div>
                      )}
                    </div>
                  </button>
                  {!isActive && (
                    <button
                      type="button"
                      onClick={() => handleRemoveWorkspace(workspace)}
                      className="craft-control shrink-0 h-9 w-9 rounded-shape-lg flex items-center justify-center text-text-secondary hover:text-destructive hover:bg-destructive/10 transition-colors"
                      aria-label={t("workspace.removeWorkspace")}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                  {!isActive && !disconnected && (
                    <button
                      type="button"
                      onClick={() => { setOpen(false); selectWorkspace(workspace, true) }}
                      className="craft-control shrink-0 h-9 w-9 rounded-shape-lg flex items-center justify-center text-text-secondary hover:text-foreground hover:bg-foreground/10 transition-colors"
                      aria-label={t("sidebarMenu.openInNewWindow")}
                    >
                      <ExternalLink className="h-4 w-4" />
                    </button>
                  )}
                  {isActive && (
                    <Check className="h-4 w-4 shrink-0 text-text-secondary mr-2" />
                  )}
                </div>
              )
            })}

            <DrawerClose asChild>
              <button
                type="button"
                onClick={() => { setOpen(false); showCreation() }}
                className="craft-control mt-1 flex items-center gap-3 px-3 py-3 rounded-shape-xl hover:bg-foreground/5 transition-colors text-left"
              >
                <div className="h-7 w-7 rounded-full bg-foreground/5 flex items-center justify-center shrink-0">
                  <FolderPlus className="h-4 w-4 text-text-secondary" />
                </div>
                <span className="text-body font-medium">{t("workspace.addWorkspace")}</span>
              </button>
            </DrawerClose>
          </div>
        </DrawerContent>
      </Drawer>
    </>
  )
}
