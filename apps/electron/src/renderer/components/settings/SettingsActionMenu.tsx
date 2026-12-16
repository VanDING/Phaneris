import { useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { MoreHorizontal } from '@phaneris/ui/icons'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuTrigger, StyledDropdownMenuContent } from '@/components/ui/styled-dropdown'
import { settingsEscape } from './settings-escape'

interface SettingsActionMenuProps {
  label: string
  disabled?: boolean
  confirmation?: {
    action: string
    description?: string
    onCancel: () => void
    onConfirm: () => void
  } | null
  children: ReactNode
}

// Focus the safe choice once, when a user explicitly requests a destructive action.
function focusCancel(button: HTMLButtonElement | null) {
  button?.focus()
}

/** Place at the end of a wrapping flex row. Only confirmations take a second line. */
export function SettingsActionMenu({ label, disabled, confirmation, children }: SettingsActionMenuProps) {
  const { t } = useTranslation()
  const trigger = useRef<HTMLButtonElement>(null)
  function cancel() {
    if (disabled) return
    confirmation?.onCancel()
    trigger.current?.focus()
  }

  return (
    <>
      <DropdownMenu modal={false} onOpenChange={open => { if (open) confirmation?.onCancel() }}>
        <DropdownMenuTrigger asChild ref={trigger} disabled={disabled}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`${t('common.moreActions')} (${label})`}
            className="shrink-0 text-text-secondary hover:bg-foreground/5 hover:text-foreground"
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <StyledDropdownMenuContent align="end" minWidth="min-w-48" aria-label={label}>
          {children}
        </StyledDropdownMenuContent>
      </DropdownMenu>
      {confirmation && (
        <div
          role="group"
          aria-label={confirmation.description ?? `${confirmation.action} (${label})`}
          className="flex basis-full flex-wrap items-center justify-end gap-2 text-body"
          {...settingsEscape(cancel)}
        >
          {confirmation.description && <p className="flex-[1_1_250px]">{confirmation.description}</p>}
          <Button ref={focusCancel} size="sm" variant="outline" disabled={disabled} onClick={cancel}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" variant="destructive" disabled={disabled} onClick={confirmation.onConfirm}>
            {confirmation.action}
          </Button>
        </div>
      )}
    </>
  )
}
