/**
 * BatchSessionMenu - Context menu content for batch operations on multi-selected sessions.
 *
 * Self-contained component that uses hooks to access selection state, session metadata,
 * and mutation callbacks. Renders polymorphic menu items via useMenuComponents() so it
 * works in both DropdownMenu and ContextMenu scenarios.
 *
 * Mirrors the actions from MultiSelectPanel (Status, Labels, Archive) with additions
 * for Flag and Delete that make sense in a context menu.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { useCallback } from 'react'
import { useSetAtom } from 'jotai'
import { Archive, Flag, FlagOff, Trash2, Tag, Send } from '@phaneris/ui/icons'
import { useMenuComponents } from '@/components/ui/menu-context'
import { sendToWorkspaceAtom } from '@/atoms/sessions'
import { useAppShellContext } from '@/context/AppShellContext'
import { getStateColor, getStateIcon } from '@/config/session-status-config'
import { useSessionBatchActions } from '@/hooks/useSessionBatchActions'
import { LabelMenuItems, StatusMenuItems } from './SessionMenuParts'
import { hasTransferTargets } from './transfer-targets'

export interface BatchSessionMenuProps {
  /** Callback to open Send to Workspace dialog for the selected sessions */
  onSendToWorkspace?: () => void
}

export function BatchSessionMenu({ onSendToWorkspace }: BatchSessionMenuProps = {}) {
  const { t } = useTranslation()
  const { MenuItem, Separator, Sub, SubTrigger, SubContent } = useMenuComponents()

  const setSendToWorkspace = useSetAtom(sendToWorkspaceAtom)
  const { workspaces, sessionStatuses = [], labels = [] } = useAppShellContext()
  const {
    selectedIds, activeStatusId, appliedLabelIds, allFlagged, handleBatchSetStatus, handleBatchToggleLabel,
    handleBatchFlag, handleBatchArchive, handleBatchDelete,
  } = useSessionBatchActions()
  const canSendToWorkspace = hasTransferTargets(workspaces)

  // Batch send to workspace
  const handleSendToWorkspace = useCallback(() => {
    if (onSendToWorkspace) {
      onSendToWorkspace()
    } else {
      setSendToWorkspace([...selectedIds])
    }
  }, [onSendToWorkspace, selectedIds, setSendToWorkspace])

  // Resolve current status icon for the submenu trigger
  const statusIcon = activeStatusId
    ? (() => {
        const icon = getStateIcon(activeStatusId, sessionStatuses)
        return React.isValidElement(icon)
          ? React.cloneElement(icon as React.ReactElement<{ bare?: boolean }>, { bare: true })
          : icon
      })()
    : null

  const count = selectedIds.size

  return (
    <>
      {/* Header showing selection count */}
      <div className="px-2 py-1.5 text-meta text-muted-foreground font-medium">
        {t('multiSelect.selected.session', { count })}
      </div>
      <Separator />

      {/* Status submenu */}
      <Sub>
        <SubTrigger className="pr-2">
          {statusIcon ? (
            <span style={{ color: getStateColor(activeStatusId!, sessionStatuses) ?? 'var(--foreground)' }}>
              {statusIcon}
            </span>
          ) : (
            <span className="h-3.5 w-3.5" />
          )}
          <span className="flex-1">{t("sessionMenu.status")}</span>
        </SubTrigger>
        <SubContent>
          <StatusMenuItems
            sessionStatuses={sessionStatuses}
            activeStateId={activeStatusId ?? undefined}
            onSelect={handleBatchSetStatus}
            menu={{ MenuItem }}
          />
        </SubContent>
      </Sub>

      {/* Labels submenu */}
      {labels.length > 0 && (
        <Sub>
          <SubTrigger className="pr-2">
            <Tag className="h-3.5 w-3.5" />
            <span className="flex-1">{t("sidebar.labels")}</span>
          </SubTrigger>
          <SubContent>
            <LabelMenuItems
              labels={labels}
              appliedLabelIds={appliedLabelIds}
              onToggle={handleBatchToggleLabel}
              menu={{ MenuItem, Separator, Sub, SubTrigger, SubContent }}
            />
          </SubContent>
        </Sub>
      )}

      {/* Flag/Unflag */}
      {allFlagged ? (
        <MenuItem onClick={() => handleBatchFlag(false)}>
          <FlagOff className="h-3.5 w-3.5" />
          <span className="flex-1">{t("sessionMenu.unflagAll")}</span>
        </MenuItem>
      ) : (
        <MenuItem onClick={() => handleBatchFlag(true)}>
          <Flag className="h-3.5 w-3.5 text-info" />
          <span className="flex-1">{t("sessionMenu.flagAll")}</span>
        </MenuItem>
      )}

      {/* Archive */}
      <MenuItem onClick={handleBatchArchive}>
        <Archive className="h-3.5 w-3.5" />
        <span className="flex-1">{t("sessionMenu.archive")}</span>
      </MenuItem>

      {/* Send to Workspace */}
      {canSendToWorkspace && (
        <MenuItem onClick={handleSendToWorkspace}>
          <Send className="h-3.5 w-3.5" />
          <span className="flex-1">{t("sessionMenu.sendToWorkspace")}</span>
        </MenuItem>
      )}

      <Separator />

      {/* Delete */}
      <MenuItem onClick={handleBatchDelete} variant="destructive">
        <Trash2 className="h-3.5 w-3.5" />
        <span className="flex-1">{t("common.delete")}</span>
      </MenuItem>
    </>
  )
}
