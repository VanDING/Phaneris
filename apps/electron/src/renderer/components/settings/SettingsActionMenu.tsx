import { useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { MoreHorizontal } from '@phaneris/ui/icons'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuTrigger, StyledDropdownMenuContent } from '@/components/ui/styled-dropdown'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'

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

export function SettingsActionMenu({ label, disabled, confirmation, children }: SettingsActionMenuProps) {
  const { t } = useTranslation()
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <>
      <DropdownMenu
        modal={false}
        onOpenChange={(open) => {
          if (open) confirmation?.onCancel()
        }}
      >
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
      <ConfirmDialog
        open={!!confirmation}
        busy={disabled}
        finalFocus={trigger}
        onOpenChange={(open) => {
          if (!open) confirmation?.onCancel()
        }}
        title={confirmation ? `${confirmation.action} (${label})` : label}
        description={confirmation?.description}
        confirmLabel={confirmation?.action ?? t('common.delete')}
        variant="destructive"
        onConfirm={() => confirmation?.onConfirm()}
      />
    </>
  )
}
