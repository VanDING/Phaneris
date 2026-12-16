/**
 * SettingsToggle
 *
 * Toggle switch row with label and optional description.
 * Designed for use inside SettingsCard.
 */

import * as React from 'react'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { settingsUI } from './SettingsUIConstants'

export interface SettingsToggleProps {
  /** Toggle label (string or JSX for custom rendering) */
  label: React.ReactNode
  /** Optional description below label */
  description?: string
  /** Observed usage or other secondary information, separate from feature help. */
  note?: React.ReactNode
  /** Current checked state */
  checked: boolean
  /** Change handler */
  onCheckedChange: (checked: boolean) => void
  /** Disabled state */
  disabled?: boolean
  /** Additional className */
  className?: string
  /** Whether the toggle is inside a card (affects padding) */
  inCard?: boolean
}

/**
 * SettingsToggle - Toggle switch with label and description
 *
 * @example
 * <SettingsCard>
 *   <SettingsToggle
 *     label="Desktop notifications"
 *     description="Get notified when AI finishes working"
 *     checked={enabled}
 *     onCheckedChange={setEnabled}
 *   />
 * </SettingsCard>
 */
export function SettingsToggle({
  label,
  description,
  note,
  checked,
  onCheckedChange,
  disabled,
  className,
  inCard = true,
}: SettingsToggleProps) {
  const id = React.useId()

  return (
    <div
      data-layout="settings-row"
      className={cn(
        'craft-settings-row flex items-center justify-between',
        inCard ? 'craft-settings-padding' : 'craft-settings-plain',
        disabled && 'text-text-secondary',
        className
      )}
    >
      <label htmlFor={id} className="flex-1 min-w-0 cursor-pointer select-none">
        <div className={settingsUI.label} id={id + '-label'}>
          {label}
        </div>
        {description && (
          <div id={id + '-description'} className={cn(settingsUI.description, settingsUI.labelDescriptionGap)}>
            {description}
          </div>
        )}
        {note && (
          <div id={id + '-note'} className={cn(settingsUI.description, 'mt-1 tabular-nums')}>
            {note}
          </div>
        )}
      </label>
      <Switch
        id={id}
        aria-labelledby={id + '-label'}
        aria-describedby={
          [description && id + '-description', note && id + '-note'].filter(Boolean).join(' ') || undefined
        }
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        data-layout="settings-control"
        className="ml-4 shrink-0"
      />
    </div>
  )
}
