import { useAvailablePermissionModes } from '@/hooks/useAvailablePermissionModes'
import { useAtomValue } from 'jotai'
import { guardedModeAvailableAtom } from '@/atoms/permission-modes'
import { openDecisionModelSettings } from '@/lib/ai-settings-navigation'
import * as React from 'react'
import { useTranslation } from "react-i18next"
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SlashCommandMenu, permissionModeCommandsFor, type SlashCommandId } from '@/components/ui/slash-command-menu'
import { ChevronDown, Info, Shapes, X } from '@phaneris/ui/icons'
import { PERMISSION_MODE_CONFIG, type PermissionMode } from '@phaneris/shared/agent/modes'
import { ActiveTasksBar, type BackgroundTask } from './ActiveTasksBar'
import type { TerminalOverlayData } from './TaskActionMenu'
import { LabelIcon, LabelValueTypeIcon } from '@/components/ui/label-icon'
import { LabelValuePopover } from '@/components/ui/label-value-popover'
import type { LabelConfig } from '@phaneris/shared/labels'
import { flattenLabels, parseLabelEntry, formatLabelEntry, formatDisplayValue } from '@phaneris/shared/labels'
import { resolveEntityColor } from '@phaneris/shared/colors'
import { useTheme } from '@/context/ThemeContext'
import { useDynamicStack } from '@/hooks/useDynamicStack'
import type { SessionStatus } from '@/config/session-status-config'
import { getState } from '@/config/session-status-config'
import { SessionStatusMenu } from '@/components/ui/session-status-menu'
import { MetadataBadge } from '@/components/ui/metadata-badge'
import { openLabelLink } from '@/lib/open-label-link'
import { SessionInfoPopover } from './SessionInfoPopover'

// ============================================================================
// Permission Mode Icon Component
// ============================================================================

function PermissionModeIcon({ mode, className }: { mode: PermissionMode; className?: string }) {
  const config = PERMISSION_MODE_CONFIG[mode]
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

export interface ActiveOptionBadgesProps {
  /** Current permission mode */
  permissionMode?: PermissionMode
  /** Callback when permission mode changes */
  onPermissionModeChange?: (mode: PermissionMode) => void
  /** Background tasks to display */
  tasks?: BackgroundTask[]
  /** Session ID for opening preview windows */
  sessionId?: string
  /** Absolute path to the session folder (for Files header actions) */
  sessionFolderPath?: string
  /** Callback when kill button is clicked on a task */
  onKillTask?: (taskId: string) => void
  /** Callback to insert message into input field */
  onInsertMessage?: (text: string) => void
  /** Callback to show a task's output in a terminal overlay (optional) */
  onShowTerminalOverlay?: (data: TerminalOverlayData) => void
  /** Label entries applied to this session (e.g., ["bug", "priority::3"]) */
  sessionLabels?: string[]
  /** Available label configs (tree structure) for resolving label display */
  labels?: LabelConfig[]
  /** Callback when a label is removed (legacy — prefer onLabelsChange) */
  onRemoveLabel?: (labelId: string) => void
  /** Callback when session labels array changes (value edits or removals) */
  onLabelsChange?: (updatedLabels: string[]) => void
  /** Label ID whose value popover should auto-open (set when a valued label is added via # menu) */
  autoOpenLabelId?: string | null
  /** Called after the auto-open has been consumed, so the parent can clear the signal */
  onAutoOpenConsumed?: () => void
  // ── State/status badge (in dynamic stack) ──
  /** Available workflow states */
  sessionStatuses?: SessionStatus[]
  /** Current session state ID */
  currentSessionStatus?: string
  /** Callback when state changes */
  onSessionStatusChange?: (stateId: string) => void
  // ── Active plugin badge (D12: at most one per session) ──
  /** Name of the plugin bundle active for this session, if any. */
  activePlugin?: string | null
  /** Callback to clear the active-plugin slot (null) */
  onActivePluginChange?: (pluginName: string | null) => void
  /** Additional CSS classes */
  className?: string
}

/** Resolved label entry: config + parsed value + original index in sessionLabels */
interface ResolvedLabelEntry {
  config: LabelConfig
  rawValue?: string
  index: number
}

export function ActiveOptionBadges({
  permissionMode = 'ask',
  onPermissionModeChange,
  tasks = [],
  sessionId,
  sessionFolderPath,
  onKillTask,
  onInsertMessage,
  onShowTerminalOverlay,
  sessionLabels = [],
  labels = [],
  onRemoveLabel,
  onLabelsChange,
  autoOpenLabelId,
  onAutoOpenConsumed,
  sessionStatuses = [],
  currentSessionStatus,
  onSessionStatusChange,
  activePlugin,
  onActivePluginChange,
  className,
}: ActiveOptionBadgesProps) {
  // Resolve session label entries to their config objects + parsed values.
  // Entries may be bare IDs ("bug") or valued ("priority::3").
  // Preserves the raw value and original index for editing/removal.
  const resolvedLabels = React.useMemo((): ResolvedLabelEntry[] => {
    if (sessionLabels.length === 0 || labels.length === 0) return []
    const flat = flattenLabels(labels)
    const result: ResolvedLabelEntry[] = []
    for (let i = 0; i < sessionLabels.length; i++) {
      const parsed = parseLabelEntry(sessionLabels[i])
      const config = flat.find(l => l.id === parsed.id)
      if (config) {
        result.push({ config, rawValue: parsed.rawValue, index: i })
      }
    }
    return result
  }, [sessionLabels, labels])

  const hasLabels = resolvedLabels.length > 0

  // Resolve the current state from sessionStatuses for the badge display.
  // Every session always has a state — fall back to the default state (or 'todo')
  // when currentSessionStatus isn't explicitly set, matching SessionList's behavior.
  const effectiveStateId = currentSessionStatus || 'todo'
  const resolvedState = sessionStatuses.length > 0 ? getState(effectiveStateId, sessionStatuses) : undefined
  const hasState = !!resolvedState

  // Show the stacking container when there are labels (state badge is now rendered standalone on the left)
  const hasStackContent = hasLabels

  // Dynamic stacking with equal visible strips: ResizeObserver computes per-badge
  // margins directly on children. Wider badges get more negative margins so each
  // shows the same visible strip when stacked. No React re-renders needed.
  const stackRef = useDynamicStack({ gap: 8, minVisible: 20, reservedStart: 0 })

  // Only render if badges or tasks are active
  if (!permissionMode && tasks.length === 0 && !hasState && !hasStackContent && !activePlugin) {
    return null
  }

  return (
    <>
      {/* Background tasks row — running / done / orphaned chips. Rendered above the
       * options row so a growing number of tasks wraps without disturbing the
       * mode/label badges. Only present when there are active/recent tasks. */}
      {tasks.length > 0 && sessionId && (
        <div className="flex items-center flex-wrap gap-2 mb-2 px-px">
          <ActiveTasksBar
            tasks={tasks}
            sessionId={sessionId}
            onKillTask={onKillTask}
            onInsertMessage={onInsertMessage}
            onShowTerminalOverlay={onShowTerminalOverlay}
          />
        </div>
      )}

    <div className={cn("session-option-badges flex items-start gap-2 mb-2 px-px pt-px pb-0.5 @max-[360px]/panel:flex-wrap", className)}>
      {/* Left side: mode → state → labels stack */}
      <div className="flex items-start gap-2 min-w-0 flex-1 @max-[360px]/panel:contents">
        {/* Permission Mode Badge */}
        {permissionMode && (
          <div className="session-option-choice shrink-0 max-w-full">
            <PermissionModeDropdown
              permissionMode={permissionMode}
              onPermissionModeChange={onPermissionModeChange}
              sessionId={sessionId}
            />
          </div>
        )}

        {/* Active Plugin Badge — the session's resident capability bundle (D12).
         * Sits next to the mode because it is the same kind of state: one slot,
         * session-scoped, silently replaceable. */}
        {activePlugin && (
          <div className="session-option-choice shrink-0 max-w-full">
            <PluginBadge
              pluginName={activePlugin}
              onClear={onActivePluginChange ? () => onActivePluginChange(null) : undefined}
            />
          </div>
        )}

        {/* State Badge — standalone on the left, after Mode */}
        {hasState && resolvedState && (
          <div className="session-option-choice shrink-0 max-w-full">
            <StateBadge
              state={resolvedState}
              sessionStatuses={sessionStatuses}
              onSessionStatusChange={onSessionStatusChange}
              sessionId={sessionId}
            />
          </div>
        )}

        {/* Stacking container for label badges (left side).
         * useDynamicStack sets per-child marginLeft directly via ResizeObserver.
         * overflow: clip prevents scroll container while py/-my gives shadow room. */}
        {hasStackContent && (
          <div
            className="flex-1 min-w-0 max-w-full py-0.5 -my-0.5 @max-[360px]/panel:basis-full"
            style={{
              // shadow-minimal replicated as drop-shadow (traces masked alpha, no clipping).
              // Ring uses higher blur+opacity for visible border feel (hard 1px ring can't be replicated exactly).
              // Blur shadows use reduced blur+opacity to stay tight (accounting for no negative spread in drop-shadow).
              filter: 'drop-shadow(0px 0px 0.5px color-mix(in srgb, var(--foreground) 30%, transparent)) drop-shadow(0px 1px 0.1px rgba(0,0,0,0.04)) drop-shadow(0px 3px 0.2px rgba(0,0,0,0.03))',
            }}
          >
            <div
              ref={stackRef}
              className="flex items-center min-w-0 py-1 -my-1"
              style={{ overflow: 'clip' }}
            >
              {/* Label badges */}
              {resolvedLabels.map(({ config, rawValue, index }) => (
                <LabelBadge
                  key={`${config.id}-${index}`}
                  label={config}
                  value={rawValue}
                  autoOpen={config.id === autoOpenLabelId}
                  onAutoOpenConsumed={onAutoOpenConsumed}
                  sessionId={sessionId}
                  onValueChange={(newValue) => {
                    // Rebuild the sessionLabels array with the updated entry
                    const updated = [...sessionLabels]
                    updated[index] = formatLabelEntry(config.id, newValue)
                    onLabelsChange?.(updated)
                  }}
                  onRemove={() => {
                    if (onLabelsChange) {
                      onLabelsChange(sessionLabels.filter((_, i) => i !== index))
                    } else {
                      onRemoveLabel?.(config.id)
                    }
                  }}
                />
              ))}
            </div>
          </div>
        )}

      </div>

      {/* Right side: Files popover button */}
      <div className="session-option-info ml-auto shrink-0 max-w-full">
        <FilesPopoverButton sessionId={sessionId} sessionFolderPath={sessionFolderPath} />
      </div>
    </div>
    </>
  )
}

// ============================================================================
// Plugin Badge Component
// ============================================================================

/**
 * Resident badge for the session's active plugin bundle (D12).
 *
 * Deliberately not a dropdown: a plugin is invoked with `/name` and replaced by
 * `/other-name`, so the badge's only job is to make the current context visible
 * and offer a way out. Listing plugins here would duplicate the `/` menu and
 * imply a picker that the single-slot model does not have.
 *
 * The chip metrics are copied from `MetadataBadge`, which is what the mode and
 * state neighbours render through. Matching it is not cosmetic: this row is
 * `items-start`, so a chip of a different height or corner radius does not sit
 * level with the ones beside it, and a badge that looks almost-but-not-quite
 * like its neighbours reads as broken rather than as deliberately different.
 */
function PluginBadge({
  pluginName,
  onClear,
}: {
  pluginName: string
  onClear?: () => void
}) {
  const { t } = useTranslation()
  return (
    <div
      className="h-control-md pl-3 pr-2 text-meta font-medium rounded-shape-lg flex items-center shadow-minimal outline-none select-none shrink-0 bg-[color-mix(in_srgb,var(--background)_97%,var(--foreground))]"
      title={t('chat.activePlugin', { name: pluginName })}
    >
      <Shapes className="shrink-0 h-3.5 w-3.5 text-muted-foreground" />
      {/* `ml-2` after the icon matches MetadataBadge 's icon/label gap. */}
      <span className="ml-2 max-w-[14rem] truncate">{pluginName}</span>
      {onClear && (
        <button
          type="button"
          onClick={onClear}
          className="shrink-0 ml-1.5 -mr-0.5 grid place-items-center h-4 w-4 rounded-full text-muted-foreground hover:text-foreground hover:bg-foreground/10 transition-colors"
          aria-label={t('chat.clearPlugin')}
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  )
}

// ============================================================================
// Label Badge Component
// ============================================================================

/**
 * Renders a single label badge with LabelValuePopover for editing/removal.
 * No box-shadow on the badge itself — all shadows come from the parent
 * wrapper's drop-shadow filter (traces masked alpha without clipping).
 * Shows: [color circle] [name] [· value in mono] [chevron]
 */
function LabelBadge({
  label,
  value,
  autoOpen,
  onAutoOpenConsumed,
  onValueChange,
  onRemove,
  sessionId,
}: {
  label: LabelConfig
  value?: string
  /** When true, auto-open the value popover on mount (for newly added valued labels) */
  autoOpen?: boolean
  onAutoOpenConsumed?: () => void
  onValueChange?: (newValue: string | undefined) => void
  onRemove: () => void
  sessionId?: string
}) {
  const { isDark } = useTheme()
  const [open, setOpen] = React.useState(false)

  // Auto-open the value popover when this label was just added via # menu
  // and has a valueType. Opens exactly once, then clears the signal.
  React.useEffect(() => {
    if (autoOpen && label.valueType) {
      setOpen(true)
      onAutoOpenConsumed?.()
    }
  }, [autoOpen, label.valueType, onAutoOpenConsumed])

  // Resolve label color for tinting background and text via CSS color-mix
  const resolvedColor = label.color
    ? resolveEntityColor(label.color, isDark)
    : 'var(--foreground)'

  const displayValue = value ? formatDisplayValue(value, label.valueType) : undefined

  return (
    <LabelValuePopover
      label={label}
      value={value}
      open={open}
      onOpenChange={setOpen}
      onValueChange={onValueChange}
      onRemove={onRemove}
      sessionId={sessionId}
    >
      <MetadataBadge
        label={label.name}
        value={displayValue}
        onValueClick={label.valueType === 'link' && value ? () => openLabelLink(value) : undefined}
        icon={<LabelIcon label={label} size="lg" />}
        valueHintIcon={label.valueType ? <LabelValueTypeIcon valueType={label.valueType} /> : undefined}
        badgeColor={resolvedColor}
        interactive
        isActive={open}
        showChevron
        shadow="none"
        className="relative"
      />
    </LabelValuePopover>
  )
}

// ============================================================================
// State Badge Component
// ============================================================================

/**
 * Renders the current workflow state as a badge in the dynamic stacking container.
 * Click opens a SessionStatusMenu popover for changing the state.
 * Styled consistently with label badges (30px height, 8px radius, color-mix tinting).
 */
function StateBadge({
  state,
  sessionStatuses,
  onSessionStatusChange,
  sessionId,
}: {
  state: SessionStatus
  sessionStatuses: SessionStatus[]
  onSessionStatusChange?: (stateId: string) => void
  sessionId?: string
}) {
  const { t } = useTranslation()
  const [open, setOpen] = React.useState(false)

  const handleSelect = React.useCallback((stateId: string) => {
    setOpen(false)
    onSessionStatusChange?.(stateId)
  }, [onSessionStatusChange])

  // Use the state's resolved color for tinting (same color-mix pattern as labels)
  const badgeColor = state.resolvedColor || 'var(--foreground)'
  const applyColor = state.iconColorable

  const DEFAULT_STATUS_IDS = new Set(['backlog', 'todo', 'needs-review', 'done', 'cancelled'])
  const stateLabel = DEFAULT_STATUS_IDS.has(state.id) ? t(`status.${state.id}`, state.label) : state.label

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <MetadataBadge
          label={stateLabel}
          badgeColor={badgeColor}
          interactive
          isActive={open}
          showChevron
          icon={(
            <span
              className="shrink-0 flex items-center w-3.5 h-3.5 [&>svg]:w-full [&>svg]:h-full [&>img]:w-full [&>img]:h-full [&>span]:text-meta"
              style={applyColor ? { color: state.resolvedColor } : undefined}
            >
              {state.icon}
            </span>
          )}
          className="max-w-full pl-2.5"
        />
      </PopoverTrigger>
      <PopoverContent
        className="w-auto p-0 border-0 shadow-none bg-transparent"
        side="top"
        align="end"
        sideOffset={4}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('craft:focus-input', {
            detail: { sessionId }
          }))
        }}
      >
        <SessionStatusMenu
          activeState={state.id}
          onSelect={handleSelect}
          states={sessionStatuses}
        />
      </PopoverContent>
    </Popover>
  )
}

function FilesPopoverButton({ sessionId, sessionFolderPath }: { sessionId?: string; sessionFolderPath?: string }) {
  const { t } = useTranslation()
  const [open, setOpen] = React.useState(false)

  if (!sessionId) return null

  return (
    <SessionInfoPopover
      sessionId={sessionId}
      sessionFolderPath={sessionFolderPath}
      trigger={(
        <button
          type="button"
          className={cn(
            "craft-control h-control-md pl-[12px] pr-[14px] text-meta font-medium rounded-shape-lg flex items-center gap-1.5 shrink-0",
            "outline-none select-none transition-colors shadow-minimal",
            "hover:bg-foreground/5 data-popup-open:bg-foreground/5",
            "bg-[color-mix(in_srgb,var(--background)_97%,var(--foreground)_3%)]",
            "text-foreground/80",
          )}
        >
          <Info className="h-3.5 w-3.5 shrink-0" />
          <span className="whitespace-nowrap">{t("common.info")}</span>
        </button>
      )}
    />
  )
}

interface PermissionModeDropdownProps {
  permissionMode: PermissionMode
  onPermissionModeChange?: (mode: PermissionMode) => void
  sessionId?: string
}

function PermissionModeDropdown({ permissionMode, onPermissionModeChange, sessionId }: PermissionModeDropdownProps) {
  const { t } = useTranslation()
  const [open, setOpen] = React.useState(false)
  // Optimistic local state - updates immediately, syncs with prop
  const [optimisticMode, setOptimisticMode] = React.useState(permissionMode)

  // Sync optimistic state when prop changes (confirmation from backend)
  React.useEffect(() => {
    setOptimisticMode(permissionMode)
  }, [permissionMode])

  const activeCommands = React.useMemo((): SlashCommandId[] => {
    return [optimisticMode as SlashCommandId]
  }, [optimisticMode])

  const modes = useAvailablePermissionModes(optimisticMode)
  const guardedAvailable = useAtomValue(guardedModeAvailableAtom)
  const modeGroups = React.useMemo(() => [{ id: 'modes', commands: permissionModeCommandsFor(modes.filter(mode => mode !== 'guarded' || guardedAvailable)) }], [modes, guardedAvailable])

  // Handle command selection from dropdown
  const handleSelect = React.useCallback((commandId: SlashCommandId) => {
    if (commandId === 'safe' || commandId === 'ask' || commandId === 'guarded' || commandId === 'allow-all') {
      setOptimisticMode(commandId)
      onPermissionModeChange?.(commandId)
    }
    setOpen(false)
  }, [onPermissionModeChange])

  // Get config for current mode (use optimistic state for instant UI update)
  const config = PERMISSION_MODE_CONFIG[optimisticMode]

  // Mode-specific styling using CSS variables (theme-aware)
  // - safe (Explore): foreground at 60% opacity - subtle, read-only feel
  // - ask (Ask to Edit): info color - amber, prompts for edits
  // - allow-all (Auto): accent color - purple, full autonomy
  //
  // Text uses the `*-text` role, never the raw fill. `--info` is the fill colour
  // (borders, icons, the 10% wash behind it) and it is too light to be read at
  // 11px: `text-info` on `bg-info/10` measured 4.43:1. `--info-text` is the same
  // hue pre-compensated for text and clears 4.5:1 by construction.
  const modeStyles: Record<PermissionMode, { className: string; shadowVar: string }> = {
    'safe': {
      className: 'bg-foreground/5 text-text-secondary',
      shadowVar: 'var(--foreground)',
    },
    'ask': {
      className: 'bg-info/10 text-info-text',
      shadowVar: 'var(--info)',
    },
    guarded: { className: 'bg-success/10 text-success-text', shadowVar: 'var(--success)' },
    'allow-all': {
      className: 'bg-accent/5 text-accent-text',
      shadowVar: 'var(--accent)',
    },
  }
  const currentStyle = modeStyles[optimisticMode]

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-tutorial="permission-mode-dropdown"
          className={cn(
            "h-control-md pl-2.5 pr-2 text-meta font-medium rounded-shape-lg flex items-center gap-1.5 shadow-tinted outline-none select-none",
            currentStyle.className
          )}
          style={{ '--shadow-color': currentStyle.shadowVar } as React.CSSProperties}
        >
          <PermissionModeIcon mode={optimisticMode} className="h-3.5 w-3.5" />
          <span>{t(`mode.${optimisticMode}`)}</span>
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-auto p-0 rounded-shape-lg bg-background text-foreground shadow-modal-small"
        side="top"
        align="start"
        sideOffset={4}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          // Don't auto-focus the text input on touch devices — it pulls up the virtual keyboard
          const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0
          if (!isTouchDevice) {
            window.dispatchEvent(new CustomEvent('craft:focus-input', {
              detail: { sessionId }
            }))
          }
        }}
      >
        <SlashCommandMenu
          commandGroups={modeGroups}
          activeCommands={activeCommands}
          onSelect={handleSelect}
          showFilter
        />
        {!guardedAvailable && <button type="button" onClick={() => { setOpen(false); openDecisionModelSettings() }}
          className="craft-control flex w-full items-start gap-3 border-t border-border/70 px-3 py-3 text-left hover:bg-foreground/3">
          <PermissionModeIcon mode="guarded" className="size-4 mt-0.5 text-muted-foreground" />
          <span><span className="block text-body">{t("mode.guarded")}</span><span className="block text-meta text-muted-foreground">{t("settings.ai.guarded.configureHint")}</span></span>
        </button>}
      </PopoverContent>
    </Popover>
  )
}
