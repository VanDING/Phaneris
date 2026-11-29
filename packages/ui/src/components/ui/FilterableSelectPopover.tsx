import * as React from 'react'
import { Combobox } from '@base-ui/react/combobox'
import { usePortalLayer } from '../../context/PortalStackContext'
import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/utils'

export interface FilterableSelectRenderState {
  selected: boolean
  highlighted: boolean
}

export interface FilterableSelectPopoverProps<T> {
  open: boolean
  onOpenChange: (open: boolean) => void
  anchorRef: React.RefObject<HTMLElement | null>
  items: T[]
  getKey: (item: T) => string
  getLabel: (item: T) => string
  isSelected: (item: T) => boolean
  onToggle: (item: T) => void
  renderItem?: (item: T, state: FilterableSelectRenderState, index: number) => React.ReactNode
  filterPlaceholder?: string
  emptyState?: React.ReactNode
  noResultsState?: React.ReactNode
  closeOnSelect?: boolean
  minWidth?: number
  maxWidth?: number
}

/**
 * Reusable flat list selector with:
 * - text filtering
 * - keyboard navigation (↑/↓, Enter, Esc)
 * - click-outside dismissal
 * - anchor-based portal positioning
 */
export function FilterableSelectPopover<T>({
  open,
  onOpenChange,
  anchorRef,
  items,
  getKey,
  getLabel,
  isSelected,
  onToggle,
  renderItem,
  filterPlaceholder,
  emptyState,
  noResultsState,
  closeOnSelect = false,
  minWidth = 200,
  maxWidth = 320,
}: FilterableSelectPopoverProps<T>) {
  const { t } = useTranslation()
  const resolvedPlaceholder = filterPlaceholder ?? t('common.search')
  const [query, setQuery] = React.useState('')
  const inputRef = React.useRef<HTMLInputElement>(null)
  const layer = usePortalLayer('dropdown', 'z-floating-menu')
  const selected = items.filter(isSelected)
  const filtered = items.filter(item => getLabel(item).toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <Combobox.Root<T, true>
      multiple open={open} items={items} filteredItems={filtered} value={selected}
      autoHighlight itemToStringLabel={getLabel} itemToStringValue={getKey}
      isItemEqualToValue={(a, b) => getKey(a) === getKey(b)}
      inputValue={query}
      onInputValueChange={(next, details) => {
        if (details.reason !== 'input-clear' || !details.isItemPress) setQuery(next)
      }}
      onOpenChange={(next, details) => {
        // The anchor is rendered by the caller and toggles itself on click.
        const target = details.event instanceof FocusEvent ? details.event.relatedTarget : details.event.target
        if (!next && (details.reason === 'outside-press' || details.reason === 'focus-out')
          && target instanceof Node && anchorRef.current?.contains(target)) {
          details.cancel()
          return
        }
        onOpenChange(next)
      }}
      onOpenChangeComplete={visible => { if (!visible) setQuery('') }}
      onValueChange={next => {
        const changed = next.length > selected.length
          ? next.find(item => !isSelected(item))
          : selected.find(item => !next.some(other => getKey(other) === getKey(item)))
        if (changed !== undefined) onToggle(changed)
        if (closeOnSelect) onOpenChange(false)
      }}
    >
      <Combobox.Portal>
        <Combobox.Positioner anchor={anchorRef} side="top" align="start" sideOffset={8} collisionPadding={8}
          style={{ zIndex: layer, minWidth: `min(${minWidth}px, var(--available-width))`, maxWidth: `min(${maxWidth}px, var(--available-width))` }}>
          <Combobox.Popup initialFocus={inputRef} finalFocus={anchorRef}
            className="overflow-hidden rounded-shape-lg bg-background text-foreground shadow-modal-small">
            <div className="border-b border-border/50 px-3 py-2">
              <Combobox.Input ref={inputRef} aria-label={resolvedPlaceholder} placeholder={resolvedPlaceholder}
                className="w-full bg-transparent text-body outline-none placeholder:text-muted-foreground" />
            </div>
            <Combobox.Empty className="empty:hidden p-3 text-meta text-muted-foreground">
              {items.length ? noResultsState ?? t('chat.noResults') : emptyState ?? t('chat.noResults')}
            </Combobox.Empty>
            <Combobox.List aria-label={resolvedPlaceholder} className="max-h-[min(240px,var(--available-height))] overflow-y-auto p-1 empty:hidden">
              {(item: T, index: number) => (
                <Combobox.Item key={getKey(item)} value={item} index={index}
                  render={(props, state) => (
                    <div {...props} className={cn('w-full text-left outline-none',
                      !renderItem && 'cursor-pointer rounded-shape-md px-3 py-2 text-body data-highlighted:bg-foreground/5',
                    )}>
                      {renderItem ? renderItem(item, state, index) : getLabel(item)}
                    </div>
                  )}
                />
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}
