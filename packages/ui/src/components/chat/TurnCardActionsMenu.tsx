import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { MoreHorizontal, FileDiff, ArrowUpRight } from '@phaneris/ui/icons'
import { Menu, type MenuItemEntry } from '../ui/Menu'
import { cn } from '../../lib/utils'

export interface TurnCardActionsMenuProps {
  /** Callback to open turn details in a new window */
  onOpenDetails?: () => void
  /** Callback to open all edits/writes in multi-file diff view */
  onOpenMultiFileDiff?: () => void
  /** Whether this turn has any Edit or Write activities */
  hasEditOrWriteActivities?: boolean
  /** Additional className for the trigger button */
  className?: string
}

/**
 * TurnCardActionsMenu - Dropdown menu for TurnCard header actions
 *
 * Shows:
 * - "View file changes" when turn has Edit/Write activities
 * - "View turn details" always
 */
export function TurnCardActionsMenu({
  onOpenDetails,
  onOpenMultiFileDiff,
  hasEditOrWriteActivities,
  className,
}: TurnCardActionsMenuProps) {
  const { t } = useTranslation()
  const items: MenuItemEntry[] = []
  if (onOpenMultiFileDiff && hasEditOrWriteActivities) {
    items.push({ label: t('chat.viewFileChanges'), icon: <FileDiff />, onSelect: onOpenMultiFileDiff })
  }
  if (onOpenDetails) {
    items.push({ label: t('chat.viewTurnDetails'), icon: <ArrowUpRight />, onSelect: onOpenDetails })
  }
  if (!items.length) return null

  return (
    <Menu
      items={items}
      trigger={
        <button type="button" aria-label={t('common.moreActions')} className={cn(
          'craft-control craft-row-actions shrink-0 rounded-shape-md bg-background p-1 text-text-secondary opacity-0 shadow-minimal transition-opacity',
          'group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-ring',
          'data-popup-open:text-foreground data-popup-open:opacity-100', className,
        )}>
          <MoreHorizontal className="size-3" />
        </button>
      }
    />
  )
}
