import { settingsEscape } from '@/components/settings/settings-escape'
/**
 * ColorPicker - Hex color picker in a Popover.
 *
 * Wraps `react-colorful`'s `HexColorPicker` and exposes optional preset
 * swatches above it. Designed to replace native `<input type="color">` so
 * the picker stays inside the app window and respects app theming.
 *
 * Value is a 6-digit hex string (`#RRGGBB`) or `''` for "no color".
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Check } from '@phaneris/ui/icons'
import { HexColorPicker, HexColorInput } from 'react-colorful'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

interface ColorPickerProps {
  inline?: boolean
  value: string
  onChange: (hex: string) => void
  /** Optional preset swatches shown above the picker for quick selection. */
  presets?: readonly string[]
  /** Fallback hex used when `value` is empty (just for the popover's initial state). */
  fallbackColor?: string
  /** Visual style of the trigger swatch. */
  triggerClassName?: string
  /** Accessible label for the trigger button. */
  ariaLabel?: string
  /** Where the popover opens relative to the trigger. */
  align?: 'start' | 'center' | 'end'
  /** Render-prop trigger to fully replace the default swatch button. */
  trigger?: React.ReactNode
  /** If set, shows a "Reset" link inside the popover that invokes this callback. */
  onClear?: () => void
  /** Label for the clear/reset action (default "Reset to default"). */
  clearLabel?: string
}

export function ColorPicker({
  inline = false,
  value,
  onChange,
  presets,
  fallbackColor = '#6366f1',
  triggerClassName,
  ariaLabel = 'Pick color',
  align = 'start',
  trigger,
  onClear,
  clearLabel = 'Reset to default',
}: ColorPickerProps) {
  const { t } = useTranslation()
  const displayColor = value || fallbackColor

  const [open, setOpen] = React.useState(false)
  const button = trigger ?? (
          <button
            type="button"
            aria-label={ariaLabel}
            className={cn(
              'craft-focus h-7 w-7 rounded-md ring-1 ring-foreground/10 hover:ring-foreground/30 transition-shadow cursor-pointer',
              triggerClassName
            )}
            style={{ backgroundColor: value || 'transparent' }}
          />
  )
  const controls = (
        <div className="flex flex-col gap-3">
          <HexColorPicker
            color={displayColor}
            onChange={onChange}
            className="!w-48 !h-40"
          />

          <div className="flex items-center gap-2 px-0.5">
            <span className="text-text-secondary text-meta font-mono">#</span>
            <HexColorInput
              color={displayColor}
              onChange={onChange}
              prefixed={false}
              className="flex-1 bg-transparent text-body font-mono outline-none rounded px-1.5 py-1 ring-1 ring-foreground/10 focus:ring-foreground/30 transition-shadow"
              aria-label={t('common.hexValue')}
            />
          </div>

          {presets && presets.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-2 border-t border-foreground/5">
              {presets.map((swatch) => {
                const isActive = swatch.toLowerCase() === value.toLowerCase()
                return (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => onChange(swatch)}
                    className={cn(
                      'craft-focus motion-interactive relative h-5 w-5 rounded-full transition-[color,background-color,box-shadow,opacity,transform] flex items-center justify-center',
                      isActive
                        ? 'ring-2 ring-offset-2 ring-foreground ring-offset-background'
                        : 'ring-1 ring-foreground/10 hover:ring-foreground/40 hover:scale-110'
                    )}
                    style={{ backgroundColor: swatch }}
                    aria-label={swatch}
                    aria-pressed={isActive}
                  >
                    {isActive && (
                      <Check
                        className="h-3 w-3 text-white"

                        style={{ filter: 'drop-shadow(0 1px 1px rgba(0,0,0,0.4))' }}
                      />
                    )}
                  </button>
                )
              })}
            </div>
          )}

          {onClear && value && (
            <button
              type="button"
              onClick={onClear}
              className="craft-focus text-meta text-text-secondary hover:text-foreground self-start mt-1"
            >
              {clearLabel}
            </button>
          )}
        </div>
  )
  if (inline && React.isValidElement<React.ButtonHTMLAttributes<HTMLButtonElement>>(button)) {
    return <>
      {React.cloneElement(button, { 'aria-expanded': open, onClick: () => setOpen(!open) })}
      {open && <div className="settings-inline-color" {...settingsEscape(() => setOpen(false))}>{controls}</div>}
    </>
  }
  return (
    <Popover>
      <PopoverTrigger asChild>{button}</PopoverTrigger>
      <PopoverContent align={align} sideOffset={6} className="w-auto p-3 font-sans">
        {controls}
      </PopoverContent>
    </Popover>
  )
}
