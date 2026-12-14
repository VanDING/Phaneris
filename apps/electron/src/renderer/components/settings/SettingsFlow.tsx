import { settingsEscape } from '@/components/settings/settings-escape'
import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from '@phaneris/ui/icons'
import * as Modal from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

// These connection and update flows are also used outside settings. Keep those hosts unchanged.
export const InlineSettingsFlow = createContext(false)

type FlowProps = { open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode }
type ContentProps = { className?: string; children?: ReactNode }

export function Dialog({ open, onOpenChange, children }: FlowProps) {
  const inline = useContext(InlineSettingsFlow)
  const { t } = useTranslation()
  const panel = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (!inline || !open) return
    const trigger = document.activeElement
    panel.current?.scrollIntoView({ block: 'nearest' })
    const input = panel.current?.querySelector<HTMLInputElement>('input:enabled')
    ;(input ?? panel.current)?.focus({ preventScroll: true })
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [inline, open])
  if (!inline)
    return (
      <Modal.Dialog open={open} onOpenChange={onOpenChange}>
        {children}
      </Modal.Dialog>
    )
  if (!open) return null
  return (
    <section
      ref={panel}
      tabIndex={-1}
      className="relative border-t border-border py-5 outline-none"
      {...settingsEscape(() => onOpenChange(false))}
    >
      <button
        type="button"
        className="craft-control absolute top-4 right-0 p-2 text-text-secondary hover:text-foreground"
        aria-label={t('common.close')}
        onClick={() => onOpenChange(false)}
      >
        <X className="size-4" />
      </button>
      {children}
    </section>
  )
}

export function DialogContent(props: ContentProps) {
  return useContext(InlineSettingsFlow) ? (
    <div className="flex flex-col gap-4 [&>div:first-child]:pe-9">{props.children}</div>
  ) : (
    <Modal.DialogContent {...props} />
  )
}
export function DialogTitle(props: ContentProps) {
  return useContext(InlineSettingsFlow) ? (
    <h3 {...props} className={cn('text-title font-semibold', props.className)}>
      {props.children}
    </h3>
  ) : (
    <Modal.DialogTitle {...props} />
  )
}
export function DialogDescription(props: ContentProps) {
  return useContext(InlineSettingsFlow) ? (
    <p {...props} className={cn('text-body text-text-secondary', props.className)} />
  ) : (
    <Modal.DialogDescription {...props} />
  )
}

export { DialogHeader, DialogFooter } from '@/components/ui/dialog'
