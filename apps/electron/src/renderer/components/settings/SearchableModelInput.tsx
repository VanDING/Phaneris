/**
 * SearchableModelInput
 *
 * Input field with a dropdown button that shows a searchable list of models.
 * Used for custom model name configuration in API settings.
 */

import * as React from 'react'
import { Autocomplete } from '@base-ui/react/autocomplete'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Search } from '@phaneris/ui/icons'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Spinner } from '@phaneris/ui'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

export interface ModelOption {
  id: string
  name?: string
}

export interface SearchableModelInputProps {
  id?: string
  'aria-describedby'?: string
  disabled?: boolean
  /** Override how a picked ID is applied, e.g. append it to a manual list. */
  onSelectModel?: (id: string) => void
  /** Current value */
  value: string
  /** Change handler */
  onChange: (value: string) => void
  /** Blur handler (for saving) */
  onBlur?: () => void
  /** Placeholder text */
  placeholder?: string
  /** Available models to choose from */
  models: ModelOption[]
  /** Whether models are currently being fetched */
  isLoading?: boolean
  /** Handler to fetch models (called when dropdown button is clicked) */
  onFetchModels?: () => void | Promise<void>
  /** Whether fetch button should be disabled */
  fetchDisabled?: boolean
  /** Additional className */
  className?: string
}

export function SearchableModelInput({
  id,
  'aria-describedby': describedBy,
  disabled,
  onSelectModel,
  value,
  onChange,
  onBlur,
  placeholder = 'e.g., claude-sonnet-4-6',
  models,
  isLoading,
  onFetchModels,
  fetchDisabled,
  className,
}: SearchableModelInputProps) {
  const { t } = useTranslation()
  const [fetchError, setFetchError] = React.useState(false)
  const [isOpen, setIsOpen] = React.useState(false)
  const [searchQuery, setSearchQuery] = React.useState('')
  const fetchRequest = React.useRef(0)
  const canBrowse = Boolean(onFetchModels || models.length)
  const searchInputRef = React.useRef<HTMLInputElement>(null)

  // Filter models based on search query
  const filteredModels = React.useMemo(() => {
    if (!searchQuery.trim()) return models
    const query = searchQuery.toLowerCase()
    return models.filter((model) => model.id.toLowerCase().includes(query) || model.name?.toLowerCase().includes(query))
  }, [models, searchQuery])

  const handleSelect = (modelId: string) => {
    const applySelection = onSelectModel ?? onChange
    applySelection(modelId)
    setIsOpen(false)
    setSearchQuery('')
    onBlur?.()
    browse.current?.focus()
  }

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open)
    setSearchQuery('')
    const request = ++fetchRequest.current
    if (open && onFetchModels) {
      setFetchError(false)
      // The opener owns visibility even when the provider responds after dismissal.
      void Promise.resolve()
        .then(onFetchModels)
        .catch(() => {
          if (request === fetchRequest.current) setFetchError(true)
        })
    }
  }

  const browse = React.useRef<HTMLButtonElement>(null)

  return (
    <div className={cn('relative', className)}>
      <Input
        id={id}
        aria-label={id ? undefined : t('apiSetup.searchModels')}
        aria-describedby={describedBy}
        disabled={disabled}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        className={canBrowse ? 'pr-12' : undefined}
      />
      {canBrowse && (
        <Popover open={isOpen} onOpenChange={handleOpenChange}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              ref={browse}
              aria-label={t('apiSetup.searchModels')}
              aria-busy={isLoading || undefined}
              variant="outline"
              size="sm"
              className="absolute right-1 top-1 h-7"
              disabled={disabled || fetchDisabled}
            >
              {isLoading ? <Spinner className="size-3" /> : <ChevronDown className="size-4" />}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-80 max-w-(--available-width) max-h-(--available-height) overflow-y-auto p-2"
            initialFocus={searchInputRef}
            onEscapeKeyDown={(event) => {
              if (event.isComposing) event.preventDefault()
            }}
          >
            {fetchError && (
              <p role="status" className="craft-field-error px-2 py-2">
                {t('common.errorLoadingContent')}
              </p>
            )}
            <Autocomplete.Root<ModelOption>
              inline
              open
              autoHighlight="always"
              keepHighlight
              items={filteredModels}
              filter={null}
              value={searchQuery}
              onValueChange={setSearchQuery}
              itemToStringValue={(model) => model.id}
            >
              <div className="relative mb-1.5">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-text-secondary" />
                <Autocomplete.Input
                  ref={searchInputRef}
                  type="text"
                  aria-label={t('apiSetup.searchModels')}
                  placeholder={t('apiSetup.searchModels')}
                  className={cn(
                    'craft-control w-full h-8 pl-8 pr-3 text-body rounded-md',
                    'bg-foreground/5 border-0',
                    'placeholder:text-text-secondary'
                  )}
                />
              </div>
              {/* Model list */}
              <Autocomplete.List aria-label={t('apiSetup.searchModels')} className="max-h-64 overflow-auto space-y-0.5">
                {filteredModels.length === 0 ? (
                  <div className="px-2.5 py-3 text-body text-text-secondary text-center">
                    {isLoading ? <Spinner className="size-3" /> : t('chat.noResults')}
                  </div>
                ) : (
                  filteredModels.map((model) => (
                    <Autocomplete.Item
                      key={model.id}
                      value={model}
                      className={cn(
                        'craft-control craft-menu-item w-full px-2.5 py-[var(--theme-menu-item-padding-y)] text-left text-body rounded-lg',
                        'data-highlighted:bg-foreground/5 transition-colors',
                        value === model.id && 'bg-foreground/3'
                      )}
                      onClick={() => handleSelect(model.id)}
                    >
                      {model.name || model.id}
                    </Autocomplete.Item>
                  ))
                )}
              </Autocomplete.List>
            </Autocomplete.Root>
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}
