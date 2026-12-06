import { ComposerSuggestions, type SuggestionEditorRef, type ComposerSuggestion } from './ComposerSuggestions'
import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Plus } from '@phaneris/ui/icons'
import { LabelIcon } from './label-icon'
import type { LabelConfig } from '@phaneris/shared/labels'
import { createLabelMenuItems, filterItems, segmentScore, type LabelMenuItem } from './label-menu-utils'
import { getStatusIconStyle, type SessionStatus } from '@/config/session-status-config'

export { createLabelMenuItems, filterItems, type LabelMenuItem } from './label-menu-utils'

// ============================================================================
// Types
// ============================================================================

export interface InlineLabelMenuProps {
  editorRef: SuggestionEditorRef
  open: boolean
  onOpenChange: (open: boolean) => void
  items: LabelMenuItem[]
  onSelect: (labelId: string) => void
  /** Called when user picks "Add New Label" (receives the current filter text as prefill) */
  onAddLabel?: (prefill: string) => void
  filter?: string
  position: { x: number; y: number }
  className?: string
  // ── State selection (optional — when provided, shows a "States" section) ──
  /** Available workflow states to show in the menu */
  states?: SessionStatus[]
  /** Currently active state ID (shows checkmark) */
  activeStateId?: string
  /** Callback when a state is selected */
  onSelectState?: (stateId: string) => void
}

// ============================================================================
// Filter utilities
// ============================================================================

/**
 * Filter states by a simple text match on the state label.
 * Uses the same segmentScore logic for consistency with label filtering.
 */
export function filterSessionStatuses(states: SessionStatus[], filter: string): SessionStatus[] {
  if (!filter) return states

  const segments = filter.toLowerCase().split('/').map(s => s.trim()).filter(Boolean)
  if (segments.length === 0) return states

  // States are flat (no hierarchy), so just match the first segment against the label
  const segment = segments[0]
  const scored: { state: SessionStatus; score: number }[] = []

  for (const state of states) {
    const score = segmentScore(state.label, segment)
    if (score > 0) {
      scored.push({ state, score })
    }
  }

  scored.sort((a, b) => b.score - a.score || a.state.label.localeCompare(b.state.label))
  return scored.map(s => s.state)
}

// ============================================================================
// InlineLabelMenu Component
// ============================================================================

/**
 * Inline autocomplete menu for labels and states, triggered by # in the input.
 * When states are provided, shows a "States" section above the labels section.
 * Appears above the cursor position and allows keyboard navigation across both sections.
 */
export function InlineLabelMenu({
  editorRef,
  open,
  onOpenChange,
  items,
  onSelect,
  onAddLabel,
  filter = '',
  position,
  className,
  states = [],
  activeStateId,
  onSelectState,
}: InlineLabelMenuProps) {
  const { t } = useTranslation()
  if (!open) return null
  const labels = filterItems(items, filter)
  const statuses = filterSessionStatuses(states, filter)
  const grouped = statuses.length > 0 && labels.length > 0
  const options: ComposerSuggestion[] = statuses.map(state => ({
    key: `state-${state.id}`, group: grouped ? t('sidebar.statuses') : undefined,
    className: state.id === activeStateId ? 'bg-foreground/7' : undefined,
    select: () => onSelectState?.(state.id),
    content: <>
      <span className="flex size-4 shrink-0 items-center [&>svg]:size-full [&>img]:size-full" style={getStatusIconStyle(state)}>{state.icon}</span>
      <span className="min-w-0 flex-1 truncate">{state.label}</span>
      {state.id === activeStateId && <Check className="size-3.5 shrink-0 text-muted-foreground" />}
    </>,
  }))
  options.push(...labels.map(item => ({
    key: `label-${item.id}`, group: grouped ? t('sessionMenu.labels') : undefined,
    select: () => onSelect(item.id),
    content: <><LabelIcon label={item.config} size="lg" /><span className="min-w-0 flex-1 truncate">
      {item.parentPath && <span className="text-muted-foreground">{item.parentPath}</span>}{item.label}
    </span></>,
  })))
  if (!options.length && onAddLabel) options.push({
    key: 'create', select: () => onAddLabel(filter),
    content: <><Plus className="size-3.5" />{t('sidebarMenu.addNewLabel')}</>,
  })
  if (!options.length) return null
  return <ComposerSuggestions editorRef={editorRef} options={options} query={filter} position={position}
    label={t('sidebarMenu.editLabels')} className={className} style={{ minWidth: 200, maxWidth: 260 }}
    onClose={() => onOpenChange(false)} />
}

// ============================================================================
// Hook: useInlineLabelMenu
// ============================================================================

/** Interface for elements compatible with this hook */
export interface LabelMenuInputElement {
  getBoundingClientRect: () => DOMRect
  getCaretRect?: () => DOMRect | null
  value: string
  selectionStart: number
}

export interface UseInlineLabelMenuOptions {
  /** Ref to the input element */
  inputRef: React.RefObject<LabelMenuInputElement | null>
  /** Available labels (tree structure) */
  labels: LabelConfig[]
  /** Already-applied labels on the session (to exclude from menu) */
  sessionLabels?: string[]
  /** Callback when a label is selected */
  onSelect: (labelId: string) => void
  // ── State selection (optional — enables states in the # menu) ──
  /** Available workflow states */
  sessionStatuses?: SessionStatus[]
  /** Currently active state ID */
  activeStateId?: string
}

export interface UseInlineLabelMenuReturn {
  isOpen: boolean
  filter: string
  position: { x: number; y: number }
  items: LabelMenuItem[]
  /** Workflow states passed through for the menu component */
  states: SessionStatus[]
  /** Currently active state ID */
  activeStateId?: string
  handleInputChange: (value: string, cursorPosition: number) => void
  close: () => void
  /** Returns the cleaned input text after removing the #trigger text */
  handleSelect: (labelId: string) => string
}

/**
 * Hook that manages inline label/state menu state.
 * Detects # trigger in input text and shows a filterable menu of available labels and states.
 * Already-applied labels are excluded from the menu to prevent duplicates.
 */
export function useInlineLabelMenu({
  inputRef,
  labels,
  sessionLabels = [],
  onSelect,
  sessionStatuses = [],
  activeStateId,
}: UseInlineLabelMenuOptions): UseInlineLabelMenuReturn {
  const [isOpen, setIsOpen] = React.useState(false)
  const [filter, setFilter] = React.useState('')
  const [position, setPosition] = React.useState({ x: 0, y: 0 })
  const [hashStart, setHashStart] = React.useState(-1)
  // Store current input state for handleSelect
  const currentInputRef = React.useRef({ value: '', cursorPosition: 0 })

  // Build flat menu items from label tree, excluding already-applied labels
  const items = React.useMemo(
    () => createLabelMenuItems(labels, sessionLabels),
    [labels, sessionLabels],
  )

  const handleInputChange = React.useCallback((value: string, cursorPosition: number) => {
    // Store current state for handleSelect
    currentInputRef.current = { value, cursorPosition }

    const textBeforeCursor = value.slice(0, cursorPosition)
    // Match # at start of input or after whitespace, followed by optional filter text
    const hashMatch = textBeforeCursor.match(/(?:^|\s)#([\w\-\/]*)$/)

    if (hashMatch) {
      const filterText = hashMatch[1] || ''

      const matchStart = textBeforeCursor.lastIndexOf('#')
      setHashStart(matchStart)
      setFilter(filterText)

      if (inputRef.current) {
        // Try to get actual caret position
        const caretRect = inputRef.current.getCaretRect?.()
        if (caretRect && caretRect.x > 0) {
          setPosition({ x: caretRect.x, y: caretRect.y })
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
      setHashStart(-1)
    }
  }, [inputRef])

  // Handle label selection: remove #trigger text from input, call onSelect
  const handleSelect = React.useCallback((labelId: string): string => {
    let result = ''
    if (hashStart >= 0) {
      const { value: currentValue, cursorPosition } = currentInputRef.current
      const before = currentValue.slice(0, hashStart)
      const after = currentValue.slice(cursorPosition)
      result = (before + after).trim()
    }

    onSelect(labelId)
    setIsOpen(false)

    return result
  }, [onSelect, hashStart])

  const close = React.useCallback(() => {
    setIsOpen(false)
    setFilter('')
    setHashStart(-1)
  }, [])

  return {
    isOpen,
    filter,
    position,
    items,
    states: sessionStatuses,
    activeStateId,
    handleInputChange,
    close,
    handleSelect,
  }
}
