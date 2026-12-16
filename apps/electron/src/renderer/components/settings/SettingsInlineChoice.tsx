import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Combobox } from '@base-ui/react/combobox'
import { Check, Search } from '@phaneris/ui/icons'
import { usePortalLayer } from '@phaneris/ui/context'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectTriggerButton,
  selectItemClassName,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

interface Option {
  label: string
  value: string
  group?: string
  disabled?: boolean
}

interface Props extends React.AriaAttributes {
  id?: string
  className?: string
  options: Option[]
  value: string
  placeholder?: string
  disabled?: boolean
  menuWidth?: number
  searchable?: boolean
  searchPlaceholder?: string
  onHover?: (value: string | null) => void
  onValueChange: (value: string) => void
}

/** The trigger stays in the row. Both menu variants anchor to its trailing edge. */
export function SettingsInlineChoice({
  options,
  value,
  placeholder,
  disabled,
  searchable = options.length > 8,
  searchPlaceholder,
  menuWidth,
  onValueChange,
  onHover,
  className,
  ...aria
}: Props) {
  const { t } = useTranslation()
  const layer = usePortalLayer('dropdown')
  const [query, setQuery] = React.useState('')
  const input = React.useRef<HTMLInputElement>(null)
  const needle = query.trim().toLocaleLowerCase()
  const choices = !needle
    ? options
    : options.filter((o) =>
        [o.label, o.value, o.group].some((field) => field?.toLocaleLowerCase().includes(needle))
      )
  const selected = options.find((o) => o.value === value)

  const searchLabel = searchPlaceholder ?? t('common.search')
  const style: React.CSSProperties = {
    width: menuWidth ?? (searchable ? 280 : 'max-content'),
    minWidth: 'min(var(--available-width), max(9rem, var(--anchor-width)))',
    maxWidth: 'min(var(--available-width), 24rem)',
  }
  const trigger = { ...aria, className: cn('h-control-md w-fit max-w-full py-0', className) }
  const label = <span className="min-w-0 truncate">{selected?.label ?? placeholder ?? value}</span>
  const openChanged = (open: boolean) => {
    if (!open) {
      setQuery('')
      onHover?.(null)
    }
  }
  const heading = (option: Option, index: number) =>
    option.group && choices[index - 1]?.group !== option.group ? (
      <div role="presentation" className="px-2 pt-2 pb-1 text-meta font-medium text-text-secondary">
        {option.group}
      </div>
    ) : null
  const optionLabel = (option: Option) => (
    <span className="block min-w-0 whitespace-normal text-start [overflow-wrap:anywhere]">{option.label}</span>
  )

  if (!searchable) {
    return (
      <Select
        modal={false}
        value={value}
        disabled={disabled}
        onOpenChange={openChanged}
        onValueChange={onValueChange}
      >
        <SelectTrigger {...trigger}>{label}</SelectTrigger>
        <SelectContent align="end" style={style} onMouseLeave={() => onHover?.(null)}>
          {choices.map((option, i) => (
            <React.Fragment key={option.value}>
              {heading(option, i)}
              <SelectItem
                value={option.value}
                label={option.label}
                disabled={option.disabled}
                onMouseEnter={() => !option.disabled && onHover?.(option.value)}
              >
                {optionLabel(option)}
              </SelectItem>
            </React.Fragment>
          ))}
        </SelectContent>
      </Select>
    )
  }

  return (
    <Combobox.Root<Option>
      modal={false}
      autoHighlight
      items={options}
      filteredItems={choices}
      value={selected ?? null}
      disabled={disabled}
      onOpenChange={openChanged}
      inputValue={query}
      onInputValueChange={setQuery}
      itemToStringLabel={(option) => option.label}
      itemToStringValue={(option) => option.value}
      isItemEqualToValue={(a, b) => a.value === b.value}
      onValueChange={(option) => {
        if (option) onValueChange(option.value)
      }}
      onItemHighlighted={(option) => onHover?.(option?.value ?? null)}
    >
      <Combobox.Trigger
        render={<SelectTriggerButton />}
        {...trigger}
        onKeyDown={event => {
          if (event.currentTarget.getAttribute('aria-expanded') !== 'true') return
          if (event.ctrlKey || event.metaKey || event.altKey || event.key === ' ') return
          // Keep pointer browsing on the trigger. Move focus before the browser
          // delivers the first typed character, including IME composition.
          if (event.key.length === 1 || event.key === 'Process' || event.key === 'Dead') {
            input.current?.focus({ preventScroll: true })
          }
        }}
      >
        {label}
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner align="end" sideOffset={4} collisionPadding={8} style={{ zIndex: layer }}>
          <Combobox.Popup
            initialFocus={method => method === 'keyboard' ? input.current : false}
            style={style}
            onMouseLeave={() => onHover?.(null)}
            className="craft-popover popover-styled flex max-h-(--available-height) flex-col overflow-clip p-1"
          >
            <div className="craft-field-shell mx-1 mt-1 mb-2 flex shrink-0 items-center gap-2 rounded-md bg-foreground/5 px-2.5">
              <Search aria-hidden="true" className="size-3.5 shrink-0 text-text-secondary" />
              <Combobox.Input
                ref={input}
                aria-label={searchLabel}
                placeholder={searchLabel}
                className="h-8 min-w-0 flex-1 bg-transparent text-body"
              />
            </div>
            <Combobox.Empty className="p-2 text-body text-text-secondary empty:hidden">
              {t('chat.noResults')}
            </Combobox.Empty>
            <Combobox.List
              aria-label={aria['aria-label'] ?? searchLabel}
              className="min-h-0 overflow-y-auto overscroll-contain text-body"
              // Fit eight single-line rows when the current selection scrolls into view.
              style={{ maxHeight: 'calc(8lh + 16 * var(--theme-menu-item-padding-y))' }}
            >
              {(option: Option, i: number) => (
                <React.Fragment key={option.value}>
                  {heading(option, i)}
                  <Combobox.Item value={option} disabled={option.disabled} className={selectItemClassName}>
                    {optionLabel(option)}
                    <Combobox.ItemIndicator className="absolute right-2 flex items-center">
                      <Check className="size-4" />
                    </Combobox.ItemIndicator>
                  </Combobox.Item>
                </React.Fragment>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}
