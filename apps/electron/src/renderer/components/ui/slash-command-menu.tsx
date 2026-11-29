import { ComposerSuggestions, type SuggestionEditorRef } from './ComposerSuggestions'
import * as React from 'react'
import { useTranslation } from "react-i18next"
import { Command, CommandInput, CommandItem, CommandList, CommandEmpty } from '@/components/ui/command'
import { Check, Minimize2, Shapes } from 'lucide-react'
import { Icon_Folder } from '@phaneris/ui'
import { cn } from '@/lib/utils'
import { DEFAULT_PERMISSION_MODES, PERMISSION_MODE_CONFIG, PERMISSION_MODE_ORDER, isPermissionMode, type PermissionMode } from '@phaneris/shared/agent/modes'

// ============================================================================
// Types
// ============================================================================

export type SlashCommandId = PermissionMode | 'compact'

/** Union type for all item types in the slash menu */
export type SlashItemType = 'command' | 'folder' | 'plugin'

export interface SlashCommand {
  id: SlashCommandId
  label: string
  description: string
  icon: React.ReactNode
  shortcut?: string
  /** Optional color for the command (hex color string) */
  color?: string
}

/** Folder item for the slash menu */
export interface SlashFolderItem {
  id: string
  type: 'folder'
  label: string
  description: string
  path: string
}

/**
 * Plugin bundle item for the slash menu (`/name`).
 *
 * Slash-invoked like a command, resident like a working directory: selecting it
 * writes the session's active-plugin slot rather than inserting text (D7, D12).
 */
export interface SlashPluginItem {
  id: string
  type: 'plugin'
  label: string
  description: string
  /** Plugin directory name — what gets written to the session's slot. */
  pluginName: string
}

/** Any selectable item in the slash menu. */
export type SlashMenuItem = SlashCommand | SlashFolderItem | SlashPluginItem

/** Section with header for the inline slash menu */
export interface SlashSection {
  id: string
  label: string
  items: SlashMenuItem[]
}

export interface CommandGroup {
  id: string
  commands: SlashCommand[]
}

// ============================================================================
// Permission Mode Icon Component
// ============================================================================

interface PermissionModeIconProps {
  mode: PermissionMode
  className?: string
}

function PermissionModeIcon({ mode, className }: PermissionModeIconProps) {
  const config = PERMISSION_MODE_CONFIG[mode] ?? PERMISSION_MODE_CONFIG.ask
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"

      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d={config.svgPath} />
    </svg>
  )
}

// ============================================================================
// Default Commands
// ============================================================================

// Icon size constant
const MENU_ICON_SIZE = 'h-3.5 w-3.5'

// Permission mode commands from centralized config, one per mode
const PERMISSION_MODE_COMMANDS = new Map<PermissionMode, SlashCommand>(PERMISSION_MODE_ORDER.map(mode => {
  const config = PERMISSION_MODE_CONFIG[mode] ?? PERMISSION_MODE_CONFIG.ask
  return [mode, {
    id: mode,
    label: config.displayName,
    description: config.description,
    icon: <PermissionModeIcon mode={mode} className={MENU_ICON_SIZE} />,
  }]
}))

/** Commands for the modes a picker offers (see `useAvailablePermissionModes`), in the given order. */
export function permissionModeCommandsFor(modes: readonly PermissionMode[]): SlashCommand[] {
  return modes.flatMap(mode => PERMISSION_MODE_COMMANDS.get(mode) ?? [])
}

const permissionModeCommands = permissionModeCommandsFor(DEFAULT_PERMISSION_MODES)

const compactCommand: SlashCommand = {
  id: 'compact',
  label: 'Compact Context',
  description: 'Summarize conversation context to free up token budget',
  icon: <Minimize2 className={MENU_ICON_SIZE} />,
}

export const DEFAULT_SLASH_COMMANDS: SlashCommand[] = [
  ...permissionModeCommands,
  compactCommand,
]

export const DEFAULT_SLASH_COMMAND_GROUPS: CommandGroup[] = [
  { id: 'modes', commands: permissionModeCommands },
]

// ============================================================================
// Shared Styles
// ============================================================================

const MENU_CONTAINER_STYLE = 'min-w-[200px] overflow-hidden rounded-shape-lg bg-background text-foreground shadow-modal-small'
const MENU_LIST_STYLE = 'max-h-[260px] overflow-y-auto py-1'
const MENU_ITEM_STYLE = 'flex cursor-pointer select-none items-center gap-2 rounded-shape-md mx-1 px-2 py-1.5 text-body'

// ============================================================================
// Shared: Filter utilities
// ============================================================================

function filterCommands(commands: SlashCommand[], filter: string): SlashCommand[] {
  if (!filter) return commands
  const lowerFilter = filter.toLowerCase()
  return commands.filter(
    cmd =>
      cmd.label.toLowerCase().includes(lowerFilter) ||
      cmd.id.toLowerCase().includes(lowerFilter)
  )
}

/** Check if an item is a folder */
function isFolder(item: SlashMenuItem): item is SlashFolderItem {
  return 'type' in item && item.type === 'folder'
}

/** Check if an item is a plugin bundle */
function isPlugin(item: SlashMenuItem): item is SlashPluginItem {
  return 'type' in item && item.type === 'plugin'
}

/** Filter sections by label/id, keeping sections grouped */
function filterSections(sections: SlashSection[], filter: string): SlashSection[] {
  if (!filter) return sections
  const lowerFilter = filter.toLowerCase()

  // Filter items within each section, keeping section structure
  return sections
    .map(section => ({
      ...section,
      items: section.items.filter(item =>
        item.label.toLowerCase().includes(lowerFilter) ||
        item.id.toLowerCase().includes(lowerFilter) ||
        item.description?.toLowerCase().includes(lowerFilter)
      ),
    }))
    .filter(section => section.items.length > 0)
}

// ============================================================================
// Shared: Command Item Content
// ============================================================================

function CommandItemContent({ command, isActive }: { command: SlashCommand; isActive: boolean }) {
  const { t } = useTranslation()
  const label = isPermissionMode(command.id) ? t(`mode.${command.id}`, command.label) : command.label
  return (
    <>
      <div className="shrink-0 text-muted-foreground">{command.icon}</div>
      <div className="flex-1 min-w-0">{label}</div>
      {isActive && (
        <div className="shrink-0 h-4 w-4 rounded-full bg-current flex items-center justify-center">
          <Check className="h-2.5 w-2.5 text-white dark:text-black" />
        </div>
      )}
    </>
  )
}

// ============================================================================
// SlashCommandMenu Component (Button-triggered popup)
// ============================================================================

export interface SlashCommandMenuProps {
  /** Flat list of commands (use this OR commandGroups, not both) */
  commands?: SlashCommand[]
  /** Grouped commands with separators between groups */
  commandGroups?: CommandGroup[]
  activeCommands?: SlashCommandId[]
  onSelect: (commandId: SlashCommandId) => void
  showFilter?: boolean
  filterPlaceholder?: string
  className?: string
}

export function SlashCommandMenu({
  commands,
  commandGroups,
  activeCommands = [],
  onSelect,
  showFilter = false,
  filterPlaceholder,
  className,
}: SlashCommandMenuProps) {
  const { t } = useTranslation()
  const effectiveFilterPlaceholder = filterPlaceholder ?? t("commands.searchCommands")
  const [filter, setFilter] = React.useState('')
  const inputRef = React.useRef<HTMLInputElement>(null)

  // If groups provided, filter within each group; otherwise use flat commands
  const filteredGroups = React.useMemo(() => {
    if (commandGroups) {
      return commandGroups.map(group => ({
        ...group,
        commands: filterCommands(group.commands, filter),
      })).filter(group => group.commands.length > 0)
    }
    return null
  }, [commandGroups, filter])

  const filteredCommands = React.useMemo(() => {
    if (commands && !commandGroups) {
      return filterCommands(commands, filter)
    }
    return null
  }, [commands, commandGroups, filter])

  // Flatten results for keyboard navigation
  const allFilteredCommands = filteredGroups
    ? filteredGroups.flatMap(g => g.commands)
    : (filteredCommands ?? [])

  React.useEffect(() => {
    // Don't auto-focus the filter on touch devices — it pulls up the virtual keyboard
    const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0
    if (inputRef.current && !isTouchDevice) {
      inputRef.current.focus()
    }
  }, [showFilter])

  if (allFilteredCommands.length === 0 && !showFilter) return null

  // Render a single command item
  const renderCommandItem = (cmd: SlashCommand) => {
    const isActive = activeCommands.includes(cmd.id)
    return (
      <CommandItem
        key={cmd.id}
        value={cmd.id}
        onClick={() => onSelect(cmd.id)}
        data-tutorial={`permission-mode-${cmd.id}`}
        className={cn(
          MENU_ITEM_STYLE,
          'outline-none',
          'data-highlighted:bg-foreground/5'
        )}
      >
        <CommandItemContent command={cmd} isActive={isActive} />
      </CommandItem>
    )
  }

  return (
    <Command value={filter} onValueChange={value => { if (showFilter) setFilter(value) }} items={allFilteredCommands.map(command => command.id)}
      className={cn(MENU_CONTAINER_STYLE, className)}
    >
        <div className={showFilter ? "border-b border-border/50 px-3 py-2" : "sr-only"}>
          <CommandInput
            ref={inputRef}
            inputMode={showFilter ? undefined : 'none'}
            aria-label={effectiveFilterPlaceholder}
            placeholder={effectiveFilterPlaceholder}
            className="w-full bg-transparent text-body outline-none placeholder:text-muted-foreground"
          />
        </div>
      <CommandList className={MENU_LIST_STYLE}>
        {allFilteredCommands.length === 0 ? (
          <CommandEmpty className="py-4 text-center text-body text-muted-foreground">
            No commands found
          </CommandEmpty>
        ) : filteredGroups ? (
          // Group-based rendering with smart separators
          filteredGroups.map((group, groupIndex) => (
            <React.Fragment key={group.id}>
              {group.commands.map(renderCommandItem)}
              {/* Separator: only show if there's another group after this one */}
              {groupIndex < filteredGroups.length - 1 && (
                <div className="h-px bg-border/50 my-1 mx-2" />
              )}
            </React.Fragment>
          ))
        ) : (
          // Flat list rendering
          filteredCommands?.map(renderCommandItem)
        )}
      </CommandList>
    </Command>
  )
}

// ============================================================================
// InlineSlashCommand - Autocomplete that follows cursor
// ============================================================================

export interface InlineSlashCommandProps {
  editorRef: SuggestionEditorRef
  open: boolean
  onOpenChange: (open: boolean) => void
  sections: SlashSection[]
  activeCommands?: SlashCommandId[]
  onSelectCommand: (commandId: SlashCommandId) => void
  onSelectFolder: (path: string) => void
  onSelectPlugin: (pluginName: string) => void
  /** Plugin name currently active for the session, marked in the list (D12). */
  activePlugin?: string | null
  filter?: string
  position: { x: number; y: number }
  className?: string
}

export function InlineSlashCommand({
  editorRef,
  open,
  onOpenChange,
  sections,
  activeCommands = [],
  onSelectCommand,
  onSelectFolder,
  onSelectPlugin,
  activePlugin,
  filter = '',
  position,
  className,
}: InlineSlashCommandProps) {
  const { t } = useTranslation()
  if (!open) return null
  const options = filterSections(sections, filter).flatMap(section => section.items.map(item => ({
    key: `${section.id}-${item.id}`, group: section.label,
    select: () => {
      if (isFolder(item)) onSelectFolder(item.path)
      else if (isPlugin(item)) onSelectPlugin(item.pluginName)
      else onSelectCommand(item.id)
    },
    content: isFolder(item) || isPlugin(item) ? <>
      {isFolder(item) ? <Icon_Folder className={MENU_ICON_SIZE} /> : <Shapes className={MENU_ICON_SIZE} />}
      <span className="min-w-0 flex-1 truncate">{item.label}
        {item.description && <span className="ml-1.5 text-muted-foreground">{item.description}</span>}
      </span>
      {isPlugin(item) && activePlugin === item.pluginName && <Check className="size-4 shrink-0" />}
    </> : <CommandItemContent command={item} isActive={activeCommands.includes(item.id)} />,
  })))
  if (!options.length) return null
  return <ComposerSuggestions editorRef={editorRef} options={options} query={filter} position={position}
    label={t('commands.searchCommands')} className={className} style={{ minWidth: 220, maxWidth: 260 }}
    footer={<div className="border-t border-border/50 px-3 py-2.5 text-meta text-muted-foreground">{t('chatInput.placeholder.mention')}</div>}
    onClose={() => onOpenChange(false)} />
}

// ============================================================================
// Hook for managing inline slash command state
// ============================================================================

/** Interface for elements that can be used with useInlineSlashCommand */
export interface SlashCommandInputElement {
  getBoundingClientRect: () => DOMRect
  getCaretRect?: () => DOMRect | null
  value: string
  selectionStart: number
}

/**
 * Format path for display, shortening home directory
 */
function formatPathForDisplay(path: string, homeDir?: string): string {
  if (homeDir && path.startsWith(homeDir)) {
    return '~' + path.slice(homeDir.length)
  }
  return path
}

/**
 * Get folder name from path
 */
function getFolderName(path: string): string {
  return path.split('/').pop() || path
}

export interface UseInlineSlashCommandOptions {
  modes?: readonly PermissionMode[]
  /** Ref to input element (textarea or RichTextInput handle) */
  inputRef: React.RefObject<SlashCommandInputElement | null>
  onSelectCommand: (commandId: SlashCommandId) => void
  onSelectFolder: (path: string) => void
  /** Activate a plugin bundle by directory name (D12); null clears the slot. */
  onSelectPlugin: (pluginName: string | null) => void
  activeCommands?: SlashCommandId[]
  recentFolders?: string[]
  /**
   * Installed plugin bundles for the current workspace. Empty for workspaces
   * with none, in which case the Plugins section is omitted entirely rather
   * than rendering an empty header.
   */
  plugins?: SlashPluginItem[]
  homeDir?: string
}

export interface UseInlineSlashCommandReturn {
  isOpen: boolean
  filter: string
  position: { x: number; y: number }
  sections: SlashSection[]
  handleInputChange: (value: string, cursorPosition: number) => void
  close: () => void
  activeCommands: SlashCommandId[]
  handleSelectCommand: (commandId: SlashCommandId) => string
  handleSelectFolder: (path: string) => string
  handleSelectPlugin: (pluginName: string) => string
}

export function useInlineSlashCommand({
  inputRef,
  modes = DEFAULT_PERMISSION_MODES,
  onSelectCommand,
  onSelectFolder,
  onSelectPlugin,
  activeCommands = [],
  recentFolders = [],
  plugins = [],
  homeDir,
}: UseInlineSlashCommandOptions): UseInlineSlashCommandReturn {
  const [isOpen, setIsOpen] = React.useState(false)
  const [filter, setFilter] = React.useState('')
  const [position, setPosition] = React.useState({ x: 0, y: 0 })
  const [slashStart, setSlashStart] = React.useState(-1)
  // Store current input state for handleSelect
  const currentInputRef = React.useRef({ value: '', cursorPosition: 0 })

  // Build sections from commands and folders
  const sections = React.useMemo((): SlashSection[] => {
    const result: SlashSection[] = []

    // Modes section
    result.push({
      id: 'modes',
      label: 'Modes',
      items: permissionModeCommandsFor(modes),
    })

    // Commands section
    result.push({
      id: 'commands',
      label: 'Commands',
      items: [compactCommand],
    })

    // Recent folders section - sorted alphabetically by folder name, show all
    if (recentFolders.length > 0) {
      const sortedFolders = [...recentFolders]
        .sort((a, b) => {
          const nameA = getFolderName(a).toLowerCase()
          const nameB = getFolderName(b).toLowerCase()
          return nameA.localeCompare(nameB)
        })

      result.push({
        id: 'folders',
        label: 'Recent Working Directories',
        items: sortedFolders.map(path => ({
          id: path,
          type: 'folder' as const,
          label: getFolderName(path),
          description: formatPathForDisplay(path, homeDir),
          path,
        })),
      })
    }

    // Plugins section — the `/name` activation roster. Sorted by name so the
    // menu order does not depend on directory-listing order.
    if (plugins.length > 0) {
      const sortedPlugins = [...plugins].sort((a, b) =>
        a.pluginName.toLowerCase().localeCompare(b.pluginName.toLowerCase())
      )
      result.push({
        id: 'plugins',
        label: 'Plugins',
        items: sortedPlugins,
      })
    }

    return result
  }, [modes, recentFolders, homeDir, plugins])

  const handleInputChange = React.useCallback((value: string, cursorPosition: number) => {
    // Store current state for handleSelect
    currentInputRef.current = { value, cursorPosition }

    const textBeforeCursor = value.slice(0, cursorPosition)
    const slashMatch = textBeforeCursor.match(/(?:^|\s)\/(\w*)$/)

    // Only show menu if we have sections with items
    const hasItems = sections.some(s => s.items.length > 0)

    if (slashMatch && hasItems) {
      const filterText = slashMatch[1] || ''
      // Check if there are any filtered results before opening menu
      // This ensures Enter key works normally when no matches exist
      const filteredSections = filterSections(sections, filterText)
      const hasFilteredItems = filteredSections.some(s => s.items.length > 0)

      if (!hasFilteredItems) {
        // No results after filtering - close menu to allow normal Enter handling
        setIsOpen(false)
        setFilter('')
        setSlashStart(-1)
        return
      }

      const matchStart = textBeforeCursor.lastIndexOf('/')
      setSlashStart(matchStart)
      setFilter(filterText)

      if (inputRef.current) {
        // Try to get actual caret position from the input element
        const caretRect = inputRef.current.getCaretRect?.()

        if (caretRect && caretRect.x > 0) {
          // Use actual caret position
          setPosition({
            x: caretRect.x,
            y: caretRect.y,
          })
        } else {
          // Fallback: position at input element's left edge
          const rect = inputRef.current.getBoundingClientRect()
          const lineHeight = 20
          const linesBeforeCursor = textBeforeCursor.split('\n').length - 1
          setPosition({
            x: rect.left,
            y: rect.top + (linesBeforeCursor + 1) * lineHeight,
          })
        }
      }

      setIsOpen(true)
    } else {
      setIsOpen(false)
      setFilter('')
      setSlashStart(-1)
    }
  }, [inputRef, sections])

  const handleSelectCommand = React.useCallback((commandId: SlashCommandId): string => {
    // Capture values BEFORE any state changes to avoid race conditions
    let result = ''
    if (slashStart >= 0) {
      const { value: currentValue, cursorPosition } = currentInputRef.current
      const before = currentValue.slice(0, slashStart)
      const after = currentValue.slice(cursorPosition)
      result = (before + after).trim()
    }

    // Now safe to trigger state changes
    onSelectCommand(commandId)
    setIsOpen(false)

    return result
  }, [onSelectCommand, slashStart])

  const handleSelectFolder = React.useCallback((path: string): string => {
    // Capture values BEFORE any state changes to avoid race conditions
    // Folder selection directly changes working directory, doesn't insert text
    let result = ''
    if (slashStart >= 0) {
      const { value: currentValue, cursorPosition } = currentInputRef.current
      const before = currentValue.slice(0, slashStart)
      const after = currentValue.slice(cursorPosition)
      // Just remove the /command text, no badge insertion
      result = (before + after).trim()
    }

    // Trigger working directory change
    onSelectFolder(path)
    setIsOpen(false)

    return result
  }, [onSelectFolder, slashStart])

  const handleSelectPlugin = React.useCallback((pluginName: string): string => {
    // Same shape as folder selection: the `/name` text is consumed and nothing is
    // inserted — activation is session state, not message content (D7). The
    // agent learns about the plugin from the per-turn `<plugin_context>` block.
    let result = ''
    if (slashStart >= 0) {
      const { value: currentValue, cursorPosition } = currentInputRef.current
      const before = currentValue.slice(0, slashStart)
      const after = currentValue.slice(cursorPosition)
      result = (before + after).trim()
    }

    onSelectPlugin(pluginName)
    setIsOpen(false)

    return result
  }, [onSelectPlugin, slashStart])

  const close = React.useCallback(() => {
    setIsOpen(false)
    setFilter('')
    setSlashStart(-1)
  }, [])

  return {
    isOpen,
    filter,
    position,
    sections,
    handleInputChange,
    close,
    activeCommands,
    handleSelectCommand,
    handleSelectFolder,
    handleSelectPlugin,
  }
}
