import * as React from 'react'
import { useTranslation } from "react-i18next"
import { Command, CommandInput, CommandItem, CommandList, CommandEmpty } from '@/components/ui/command'
import { Archive, ArchiveRestore, Ban } from '@phaneris/ui/icons'
import { cn } from '@/lib/utils'
import {
  type SessionStatusId,
  type SessionStatus,
  getStateIcon,
  getStateColor,
  getStatusIconStyle,
} from '@/config/session-status-config'

// Re-export types for backwards compatibility
export { type SessionStatusId, type SessionStatus, getStateIcon, getStateColor }

// ============================================================================
// Shared Styles (matching slash-command-menu)
// ============================================================================

const MENU_CONTAINER_STYLE = 'min-w-[180px] overflow-hidden rounded-shape-lg bg-background text-foreground shadow-modal-small'
const MENU_LIST_STYLE = 'max-h-[240px] overflow-y-auto p-1 space-y-px'
const MENU_ITEM_STYLE = 'flex cursor-pointer select-none items-center gap-3 rounded-shape-md px-3 py-1.5 text-body'

// ============================================================================
// StateItemContent - Shared item rendering
// ============================================================================

export const DEFAULT_STATUS_IDS = new Set(['backlog', 'todo', 'needs-review', 'done', 'cancelled'])

function StateItemContent({ state }: { state: SessionStatus }) {
  const { t } = useTranslation()
  const label = DEFAULT_STATUS_IDS.has(state.id) ? t(`status.${state.id}`, state.label) : state.label
  return (
    <>
      <span className="shrink-0 flex items-center" style={getStatusIconStyle(state)}>
        {state.icon}
      </span>
      <div className="flex-1 min-w-0">{label}</div>
    </>
  )
}

// ============================================================================
// SessionStatusMenu Component - For selecting/changing a session's state
// ============================================================================

export interface SessionStatusMenuProps {
  states?: SessionStatus[]
  activeState: SessionStatusId
  onSelect: (stateId: SessionStatusId) => void
  /** Whether the session is currently archived */
  isArchived?: boolean
  /** Archive action - shows Archive item at bottom when provided and not archived */
  onArchive?: () => void
  /** Unarchive action - shows Unarchive item at bottom when provided and archived */
  onUnarchive?: () => void
  /** Clear action - shows a "clear" item at bottom (e.g. "No status change") when provided */
  onClear?: () => void
  /** Label for the clear item. Defaults to "Clear". */
  clearLabel?: string
  className?: string
}

export function SessionStatusMenu({
  states = [],
  activeState,
  onSelect,
  isArchived,
  onArchive,
  onUnarchive,
  onClear,
  clearLabel,
  className,
}: SessionStatusMenuProps) {
  const { t } = useTranslation()
  const [filter, setFilter] = React.useState('')
  const inputRef = React.useRef<HTMLInputElement>(null)

  // Focus input when menu opens
  React.useEffect(() => {
    const timer = setTimeout(() => {
      inputRef.current?.focus()
    }, 0)
    return () => clearTimeout(timer)
  }, [])

  const matchingStates = states.filter(state => state.label.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()))
  const canClear = !filter && !!onClear
  const canChangeArchive = !filter && !!(isArchived ? onUnarchive : onArchive)
  const archiveCommand = isArchived ? 'unarchive' : 'archive'
  const items = [
    ...matchingStates.map(state => state.id),
    ...(canClear ? ['clear-status'] : []),
    ...(canChangeArchive ? [archiveCommand] : []),
  ]

  return (
    <Command value={filter} onValueChange={setFilter} items={items} className={cn(MENU_CONTAINER_STYLE, className)}>
      <div className="border-b border-border/50 px-3 py-2">
        <CommandInput
          ref={inputRef}
          placeholder={t("status.filterStatuses")}
          className="w-full bg-transparent text-body outline-none placeholder:text-text-secondary"
        />
      </div>
      <CommandList className={MENU_LIST_STYLE}>
        {items.length === 0 && <CommandEmpty className="py-3 text-center text-body text-muted-foreground">
          No status found
        </CommandEmpty>}
        {matchingStates.map((state) => {
          const isActive = activeState === state.id
          return (
            <CommandItem
              key={state.id}
              value={state.id}
              onClick={() => onSelect(state.id)}
              className={cn(
                MENU_ITEM_STYLE,
                'outline-none',
                isActive ? 'bg-foreground/7' : 'data-highlighted:bg-foreground/3'
              )}
            >
              <StateItemContent state={state} />
            </CommandItem>
          )
        })}
        {/* Clear item - only shown when handler provided and no filter active */}
        {canClear && (
          <>
            <div className="border-t border-border/50 mx-2 my-1" />
            <CommandItem
              value="clear-status"
              onClick={onClear}
              className={cn(
                MENU_ITEM_STYLE,
                'outline-none',
                !activeState ? 'bg-foreground/7' : 'data-highlighted:bg-foreground/3'
              )}
            >
              <span className="shrink-0 flex items-center opacity-60">
                <Ban className="w-3.5 h-3.5" />
              </span>
              <div className="flex-1 min-w-0">{clearLabel ?? 'Clear'}</div>
            </CommandItem>
          </>
        )}
        {/* Archive/Unarchive item - only shown when handler provided and no filter active */}
        {canChangeArchive && (
          <>
            <div className="border-t border-border/50 mx-2 my-1" />
            <CommandItem
              value={archiveCommand}
              onClick={() => isArchived ? onUnarchive?.() : onArchive?.()}
              className={cn(
                MENU_ITEM_STYLE,
                'outline-none',
                'data-highlighted:bg-foreground/3'
              )}
            >
              <span className="shrink-0 flex items-center opacity-60">
                {isArchived ? <ArchiveRestore className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
              </span>
              <div className="flex-1 min-w-0">{isArchived ? 'Unarchive' : 'Archive'}</div>
            </CommandItem>
          </>
        )}
      </CommandList>
    </Command>
  )
}
