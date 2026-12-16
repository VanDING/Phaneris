import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronRight } from '@phaneris/ui/icons'
import { settingsEscape } from './settings-escape'

/** Only for a parent and its own child records. Settings fields stay in their rows. */
export function SettingsDisclosure({
  title,
  summary,
  count,
  action,
  open,
  onOpenChange,
  children,
}: {
  title: string
  summary: string
  count?: number
  action?: ReactNode
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const reveal = useRef(false)
  const Chevron = open ? ChevronDown : ChevronRight

  useLayoutEffect(() => {
    const button = toggle.current
    if (!open || !reveal.current || !button || !panel.current) return
    reveal.current = false
    const viewport = button.closest<HTMLElement>('[data-slot="scroll-area-viewport"]')
    if (!viewport) return
    const first = panel.current.querySelector('[data-settings-child]') ?? panel.current
    const bounds = viewport.getBoundingClientRect()
    const clipped = first.getBoundingClientRect().bottom - bounds.bottom + 12
    const room = button.getBoundingClientRect().top - bounds.top - 12
    if (clipped > 0 && room > 0) viewport.scrollTop += Math.min(clipped, room)
  }, [open])

  return (
    <div
      className="settings-disclosure my-2 rounded-lg border border-border"
      data-open={open || undefined}
      {...(open &&
        settingsEscape((event) => {
          if (!event.currentTarget.contains(event.target as Node)) return
          onOpenChange(false)
          toggle.current?.focus({ preventScroll: true })
        }))}
    >
      <div className="flex items-center gap-1 pe-1">
        <button
          ref={toggle}
          type="button"
          id={id}
          aria-expanded={open}
          aria-controls={id + '-children'}
          className="craft-control settings-disclosure-toggle flex min-w-0 flex-1 items-center gap-2 px-3 py-3 text-left"
          onClick={() => {
            reveal.current = !open
            onOpenChange(!open)
          }}
        >
          <Chevron aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block text-body font-medium">{title}</span>
            {summary && <span className="block text-meta text-text-secondary">{summary}</span>}
          </span>
          <span className="shrink-0 text-label tabular-nums">
            {open ? t('settings.disclosure.collapse') : t('settings.disclosure.expand')}
            {count !== undefined && ' · ' + count}
          </span>
        </button>
        {action}
      </div>
      <div
        ref={panel}
        id={id + '-children'}
        aria-labelledby={id}
        role="group"
        hidden={!open}
        className="settings-disclosure-children"
      >
        {open && children}
      </div>
    </div>
  )
}
