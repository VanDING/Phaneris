/**
 * SettingsMenuSelect
 *
 * Menu-style dropdown select with support for option descriptions.
 * Includes search/filter when options exceed threshold.
 */

import * as React from 'react'
import { useTranslation } from "react-i18next"
import { Check, Search } from '@phaneris/ui/icons'
import { cn } from '@/lib/utils'
import { Combobox } from '@base-ui/react/combobox'
import { Select, SelectTrigger, SelectTriggerButton, SelectContent, SelectItem, selectItemClassName } from '@/components/ui/select'
import { usePortalLayer } from '@phaneris/ui/context'
import { settingsControlWidths, settingsUI, type SettingsControlWidth } from './SettingsUIConstants'

export interface SettingsMenuSelectOption {
  /** Value for this option */
  value: string
  /** Display label */
  label: string
  /** Optional description/subtitle */
  description?: string
}

export interface SettingsMenuSelectProps {
  /** Currently selected value */
  value: string
  /** Change handler */
  onValueChange: (value: string) => void
  /** Available options */
  options: SettingsMenuSelectOption[]
  /** Placeholder when nothing selected */
  placeholder?: string
  /** Disabled state */
  disabled?: boolean
  /** Additional className for trigger */
  className?: string
  /** Width of the dropdown menu */
  menuWidth?: number
  /** Called when hovering over an option (for live preview). Pass null on leave. */
  onHover?: (value: string | null) => void
  /** Enable search filter (auto-enabled when options > 8) */
  searchable?: boolean
  /** Placeholder for search input */
  searchPlaceholder?: string
  id?: string
  ariaLabel?: string
  describedBy?: string
}

/**
 * SettingsMenuSelect - Menu-style dropdown with descriptions
 *
 * Includes search filter when options exceed 8 or searchable prop is true.
 */
export function SettingsMenuSelect({
  value,
  onValueChange,
  options,
  placeholder = 'Select...',
  disabled,
  className,
  menuWidth,
  onHover,
  searchable,
  searchPlaceholder,
  id,
  ariaLabel,
  describedBy,
}: SettingsMenuSelectProps) {
  const { t } = useTranslation()
  const effectiveSearchPlaceholder = searchPlaceholder ?? t("common.search")
  const [isOpen, setIsOpen] = React.useState(false)
  const [searchQuery, setSearchQuery] = React.useState('')
  const searchInputRef = React.useRef<HTMLInputElement>(null)

  const selectedOption = options.find((o) => o.value === value)

  // Show search when explicitly enabled or when there are many options
  const showSearch = searchable ?? options.length > 8
  const popupWidth = menuWidth ?? (showSearch || options.some(option => option.description) ? 280 : undefined)
  const popupStyle = {
    width: popupWidth ?? 'max-content',
    maxWidth: popupWidth === undefined ? 'min(20rem, var(--available-width))' : 'var(--available-width)',
  }

  // Filter options based on search query
  const filteredOptions = React.useMemo(() => {
    if (!searchQuery.trim()) return options
    const query = searchQuery.toLowerCase()
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(query) ||
        option.value.toLowerCase().includes(query) ||
        option.description?.toLowerCase().includes(query)
    )
  }, [options, searchQuery])

  const layer = usePortalLayer('dropdown')
  const triggerClass = cn(settingsUI.selectTrigger, 'w-fit max-w-full', className)
  const handleOpenChange = (open: boolean) => {
    setIsOpen(open)
    if (!open) {
      setSearchQuery('')
      onHover?.(null)
    }
  }
  const optionText = (option: SettingsMenuSelectOption) => (
    <span className="min-w-0 flex-1 text-left">
      <span className={cn('block', settingsUI.label)}>{option.label}</span>
      {option.description && <span className={cn('block', settingsUI.descriptionSmall, settingsUI.labelDescriptionGap)}>{option.description}</span>}
    </span>
  )
  const triggerProps = { id, 'aria-label': ariaLabel, 'aria-describedby': describedBy, className: triggerClass }
  const label = <span className="truncate">{selectedOption?.label || placeholder}</span>

  if (!showSearch) {
    return <Select value={value} disabled={disabled} onValueChange={onValueChange} onOpenChange={handleOpenChange}>
      <SelectTrigger {...triggerProps}>{label}</SelectTrigger>
      <SelectContent align="end" style={popupStyle} onMouseLeave={() => onHover?.(null)}>
        {options.map(option => (
          <SelectItem key={option.value} value={option.value} label={option.label}
            onMouseEnter={() => onHover?.(option.value)} onFocus={() => onHover?.(option.value)}>
            {optionText(option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  }

  return (
    <Combobox.Root<SettingsMenuSelectOption>
      autoHighlight items={options} filteredItems={filteredOptions} value={selectedOption ?? null}
      disabled={disabled} open={isOpen} onOpenChange={handleOpenChange}
      inputValue={searchQuery} onInputValueChange={setSearchQuery}
      itemToStringValue={option => option.value} itemToStringLabel={option => option.label}
      isItemEqualToValue={(a, b) => a.value === b.value}
      onValueChange={option => { if (option) onValueChange(option.value) }}
      onItemHighlighted={option => onHover?.(option?.value ?? null)}
    >
      <Combobox.Trigger render={<SelectTriggerButton />} {...triggerProps}>{label}</Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner align="end" sideOffset={4} collisionPadding={8} style={{ zIndex: layer }}>
          <Combobox.Popup initialFocus={searchInputRef} style={popupStyle}
            className="craft-popover popover-styled min-w-(--anchor-width) p-1.5" onMouseLeave={() => onHover?.(null)}>
            <div className="relative mb-1.5">
              <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-text-secondary" />
              <Combobox.Input ref={searchInputRef} aria-label={effectiveSearchPlaceholder} placeholder={effectiveSearchPlaceholder}
                className="craft-control h-8 w-full rounded-md bg-foreground/5 pl-8 pr-3 text-body" />
            </div>
            <Combobox.Empty className="p-2 text-meta text-text-secondary empty:hidden">{t('chat.noResults')}</Combobox.Empty>
            <Combobox.List aria-label={ariaLabel ?? effectiveSearchPlaceholder} className="max-h-[min(16rem,var(--available-height))] overflow-auto">
              {(option: SettingsMenuSelectOption) => (
                <Combobox.Item key={option.value} value={option} className={selectItemClassName}>
                  <Combobox.ItemIndicator className="absolute right-2 flex size-3.5 items-center justify-center"><Check className="size-4" /></Combobox.ItemIndicator>
                  {optionText(option)}
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}

/**
 * SettingsMenuSelectRow - Inline row with label and menu select
 */
export interface SettingsMenuSelectRowProps {
  /** Preferred width of the closed control in a horizontal row. */
  controlWidth?: SettingsControlWidth
  /** Row label */
  label: string
  /** Optional description below label */
  description?: string
  /** Currently selected value */
  value: string
  /** Change handler */
  onValueChange: (value: string) => void
  /** Available options */
  options: SettingsMenuSelectOption[]
  /** Placeholder text */
  placeholder?: string
  /** Disabled state */
  disabled?: boolean
  /** Additional className */
  className?: string
  /** Whether inside a card */
  inCard?: boolean
  /** Width of the dropdown menu */
  menuWidth?: number
  /** Called when hovering over an option (for live preview). Pass null on leave. */
  onHover?: (value: string | null) => void
  /** Enable search filter (auto-enabled when options > 8) */
  searchable?: boolean
  /** Placeholder for search input */
  searchPlaceholder?: string
  id?: string
  ariaLabel?: string
  describedBy?: string
}

export function SettingsMenuSelectRow({
  controlWidth = 'medium',
  label,
  description,
  value,
  onValueChange,
  options,
  placeholder = 'Select...',
  disabled,
  className,
  inCard = true,
  menuWidth,
  onHover,
  searchable,
  searchPlaceholder,
  id,
  ariaLabel,
  describedBy,
}: SettingsMenuSelectRowProps) {
  const generatedId = React.useId()
  const controlId = id ?? generatedId
  return (
    <div
      data-layout="settings-row"
      className={cn(
        'craft-settings-row flex items-center justify-between',
        inCard ? 'craft-settings-padding' : 'craft-settings-plain',
        className
      )}
    >
      <div className="flex-1 min-w-0">
        <label htmlFor={controlId} className={settingsUI.label}>{label}</label>
        {description && (
          <p id={controlId + '-description'} className={cn(settingsUI.description, settingsUI.labelDescriptionGap)}>{description}</p>
        )}
      </div>
      <div data-layout="settings-control" className={cn(settingsUI.controlColumn, settingsControlWidths[controlWidth])}>
        <SettingsMenuSelect
          className="w-full"
          id={controlId}
          ariaLabel={ariaLabel}
          describedBy={[describedBy, description && controlId + '-description'].filter(Boolean).join(' ') || undefined}
          value={value}
          onValueChange={onValueChange}
          options={options}
          placeholder={placeholder}
          disabled={disabled}
          menuWidth={menuWidth}
          onHover={onHover}
          searchable={searchable}
          searchPlaceholder={searchPlaceholder}
        />
      </div>
    </div>
  )
}
