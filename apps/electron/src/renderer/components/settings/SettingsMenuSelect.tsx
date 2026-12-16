import * as React from 'react'
import { cn } from '@/lib/utils'
import { SettingsInlineChoice } from './SettingsInlineChoice'
import { settingsControlWidths, settingsUI, type SettingsControlWidth } from './SettingsUIConstants'

export interface SettingsMenuSelectOption {
  /** Value for this option */
  value: string
  /** Display label */
  label: string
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

export function SettingsMenuSelect({ ariaLabel, describedBy, ...props }: SettingsMenuSelectProps) {
  return <SettingsInlineChoice {...props} aria-label={ariaLabel} aria-describedby={describedBy} />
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
  description?: React.ReactNode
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
      <div data-layout="settings-control" className={cn('settings-choice', settingsUI.controlColumn, settingsControlWidths[controlWidth])}>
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
