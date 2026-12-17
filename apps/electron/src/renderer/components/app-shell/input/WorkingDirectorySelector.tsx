import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Command, CommandInput, CommandItem, CommandList, CommandEmpty } from '@/components/ui/command'
import { Check, X } from '@phaneris/ui/icons'
import { Icon_Folder } from '@phaneris/ui'

import { ServerDirectoryBrowser } from '@/components/ServerDirectoryBrowser'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { PATH_SEP, getPathBasename } from '@/lib/platform'
import { useWorkingDirectoryState } from './use-working-directory-state'
import type { ComposerPickerControl } from './FreeFormInputContextBadge'

/**
 * Format a path for display with the home directory shortened, e.g.
 * "in Workspace/kanban-view". Returns "" for an empty path.
 */
export function formatPathForDisplay(path: string | undefined, homeDir: string): string {
  if (!path) return ''
  let displayPath = path
  if (homeDir && path.startsWith(homeDir)) {
    const relativePath = path.slice(homeDir.length)
    // Remove leading separator if present, show root separator if empty
    displayPath = relativePath.startsWith(PATH_SEP)
      ? relativePath.slice(1)
      : (relativePath || PATH_SEP)
  }
  return `in ${displayPath}`
}

/** State handed to {@link WorkingDirectorySelectorProps.renderTrigger}. */
export interface WorkingDirectoryTriggerState {
  /** Whether the popover is currently open. */
  open: boolean
  /** A non-session-root folder is selected. */
  hasFolder: boolean
  /** Basename of the selected folder, or undefined when nothing is selected. */
  folderName: string | undefined
  /** The raw selected path (for tooltips / path display). */
  workingDirectory: string | undefined
  /** Home directory, for shortening displayed paths. */
  homeDir: string
  /** Current git branch of the selected folder, or null. */
  gitBranch: string | null
}

export interface WorkingDirectorySelectorProps {
  workingDirectory?: string
  onWorkingDirectoryChange: (path: string) => void
  /** Session root, offered as the "Reset" target. Undefined disables reset. */
  sessionFolderPath?: string
  workspaceId?: string
  /**
   * Renders the popover trigger. The returned element is wrapped in
   * `<PopoverTrigger asChild>`, so it must forward a ref (a DOM element or a
   * ref-forwarding component).
   */
  renderTrigger: (state: WorkingDirectoryTriggerState) => React.ReactElement
  menuControl?: ComposerPickerControl
  /** Popover side/align — defaults match the chat input badge. */
  side?: 'top' | 'bottom' | 'left' | 'right'
  align?: 'start' | 'center' | 'end'
  sideOffset?: number
}

/**
 * WorkingDirectorySelector — trigger-agnostic working-directory picker.
 *
 * Owns the folder state machine ({@link useWorkingDirectoryState}), the Radix
 * popover with its cmdk recent-folders list, and the ServerDirectoryBrowser.
 * The trigger itself is supplied by the consumer via `renderTrigger` so the same
 * picker backs both the chat input badge and the Tasks editor field.
 */
export function WorkingDirectorySelector({
  workingDirectory,
  onWorkingDirectoryChange,
  sessionFolderPath,
  workspaceId,
  renderTrigger,
  menuControl,
  side = 'top',
  align = 'start',
  sideOffset = 8,
}: WorkingDirectorySelectorProps) {
  const { t } = useTranslation()
  const [localOpen, setLocalOpen] = React.useState(false)
  const popoverOpen = menuControl?.open ?? localOpen
  const setPopoverOpen = menuControl?.onOpenChange ?? setLocalOpen
  const inputRef = React.useRef<HTMLInputElement>(null)
  const closePopover = React.useCallback(() => setPopoverOpen(false), [setPopoverOpen])

  const {
    homeDir,
    gitBranch,
    filter,
    setFilter,
    sortedRecent: filteredRecent,
    hasFolder,
    folderName,
    showReset,
    showFilter,
    handleSelectRecent,
    handleReset,
    handleRemoveRecent,
    handleChooseFolder,
    serverBrowser: {
      showServerBrowser,
      serverBrowserMode,
      cancelServerBrowser,
      confirmServerBrowser,
    },
  } = useWorkingDirectoryState({
    workingDirectory,
    onWorkingDirectoryChange,
    sessionFolderPath,
    workspaceId,
    isOpen: popoverOpen,
    onClose: closePopover,
  })

  // Styles matching todo-filter-menu.tsx for consistency
  const MENU_CONTAINER_STYLE = 'min-w-[200px] max-w-[400px] overflow-hidden rounded-shape-lg bg-background text-foreground shadow-modal-small p-0'
  const MENU_LIST_STYLE = 'max-h-[200px] overflow-y-auto p-1 space-y-px'
  const MENU_ITEM_STYLE = 'flex cursor-pointer select-none items-center gap-2 rounded-shape-md px-3 py-1.5 text-body outline-none'

  return (
    <>
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        {!menuControl && (
          <PopoverTrigger asChild>
            {renderTrigger({ open: popoverOpen, hasFolder, folderName, workingDirectory, homeDir, gitBranch })}
          </PopoverTrigger>
        )}
        <PopoverContent side={side} align={align} sideOffset={sideOffset} className={MENU_CONTAINER_STYLE}
          initialFocus={inputRef} anchor={menuControl?.anchorRef} finalFocus={menuControl?.anchorRef}>
          <Command value={filter} onValueChange={value => { if (showFilter) setFilter(value) }} items={filteredRecent}>
            {/* Filter input - only shown when more than 5 recent folders */}
              <div className={showFilter ? "border-b border-border/50 px-3 py-2" : "sr-only"}>
                <CommandInput
                  ref={inputRef}
                  inputMode={showFilter ? undefined : 'none'}
                  aria-label={t('chat.filterFolders')}
                  placeholder={t('chat.filterFolders')}
                  className="w-full bg-transparent text-body outline-none placeholder:text-text-secondary placeholder:select-none"
                />
              </div>

            <CommandList className={MENU_LIST_STYLE}>
              {/* Current Folder Display - shown at top with checkmark */}
              {hasFolder && (
                <CommandItem
                  value={`current-${workingDirectory}`}
                  className={cn(MENU_ITEM_STYLE, 'pointer-events-none bg-foreground/5')}
                  disabled
                >
                  <Icon_Folder className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="flex-1 min-w-0 truncate">
                    <span>{folderName}</span>
                    <span className="text-muted-foreground ml-1.5">{formatPathForDisplay(workingDirectory, homeDir)}</span>
                  </span>
                  <Check className="h-4 w-4 shrink-0" />
                </CommandItem>
              )}

              {/* Separator after current folder */}
              {hasFolder && filteredRecent.length > 0 && (
                <div className="h-px bg-border my-1 mx-1" />
              )}

              {/* Recent Directories - filterable (current directory already filtered out via filteredRecent) */}
              {filteredRecent.map((path) => {
                const recentFolderName = getPathBasename(path) || 'Folder'
                return (
                  <CommandItem
                    key={path}
                    value={path}
                    onClick={() => handleSelectRecent(path)}
                    className={cn(MENU_ITEM_STYLE, 'group/item data-highlighted:bg-foreground/5')}
                  >
                    <Icon_Folder className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="flex-1 min-w-0 truncate">
                      <span>{recentFolderName}</span>
                      <span className="text-muted-foreground ml-1.5">{formatPathForDisplay(path, homeDir)}</span>
                    </span>
                    <button
                      type="button"
                      onClick={(e) => handleRemoveRecent(e, path)}
                      data-touch-reveal="true"
                      className="motion-interactive shrink-0 h-3 w-3 rounded-shape-sm flex items-center justify-center opacity-0 group-hover/item:opacity-100 text-muted-foreground hover:text-foreground hover:bg-foreground/10 transition-[color,background-color,opacity,transform]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </CommandItem>
                )
              })}

              {/* Empty state when filtering */}
              {showFilter && filteredRecent.length === 0 && (
                <CommandEmpty className="py-3 text-center text-body text-muted-foreground">
                  {t('chat.noFoldersFound')}
                </CommandEmpty>
              )}
            </CommandList>

            {/* Bottom actions - always visible, outside scrollable area */}
            <div className="border-t border-border/50 p-1">
              <button
                type="button"
                onClick={handleChooseFolder}
                className={cn(MENU_ITEM_STYLE, 'w-full hover:bg-foreground/5')}
              >
                {t('chat.chooseFolder')}
              </button>
              {showReset && (
                <button
                  type="button"
                  onClick={handleReset}
                  className={cn(MENU_ITEM_STYLE, 'w-full hover:bg-foreground/5')}
                >
                  {t('common.reset')}
                </button>
              )}
            </div>
          </Command>
        </PopoverContent>
      </Popover>
      <ServerDirectoryBrowser
        open={showServerBrowser}
        mode={serverBrowserMode}
        onSelect={confirmServerBrowser}
        onCancel={cancelServerBrowser}
        initialPath={workingDirectory}
      />
    </>
  )
}
