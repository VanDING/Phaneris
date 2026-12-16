import { memo, useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { ThinkingIndicator, Tooltip, TooltipContent, TooltipTrigger } from "@phaneris/ui"
import { cn } from "@/lib/utils"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { DEFAULT_STATUS_IDS, SessionStatusMenu } from "@/components/ui/session-status-menu"
import { getStateIcon, getStateIconStyle, getStateLabel } from "@/config/session-status-config"
import { useSessionListContext, type SessionListContextValue } from "@/context/SessionListContext"
import type { SessionMeta } from "@/atoms/sessions"
import { getSessionStatus } from "@/utils/session"

interface SessionStatusIconProps {
  item: SessionMeta
}

export function SessionStatusIcon({ item }: SessionStatusIconProps) {
  const { sessionStatuses, onSessionStatusChange, onArchive, onUnarchive } = useSessionListContext()
  return <StatusButton item={item} sessionStatuses={sessionStatuses} onSessionStatusChange={onSessionStatusChange}
    onArchive={onArchive} onUnarchive={onUnarchive} />
}

// The list's focused row and search state change on every navigation.
// Only status data and the actions used by this popover affect its contents.
type StatusButtonProps = SessionStatusIconProps & Pick<SessionListContextValue,
  'sessionStatuses' | 'onSessionStatusChange' | 'onArchive' | 'onUnarchive'>

const StatusButton = memo(function StatusButton({ item, ...ctx }: StatusButtonProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const showTooltip = tooltipOpen && !open
  const descriptionId = useId()
  const status = getSessionStatus(item)
  const statusLabel = getStateLabel(status, ctx.sessionStatuses)
  const label = DEFAULT_STATUS_IDS.has(status) ? t(`status.${status}`, statusLabel) : statusLabel
  const changeLabel = t("status.change")
  const statusDescription = item.isProcessing
    ? t("session.statusButton.processing", { status: label })
    : t("session.statusButton.current", { status: label })

  const handleSelect = (state: import("@/config/session-status-config").SessionStatusId) => {
    setOpen(false)
    ctx.onSessionStatusChange(item.id, state)
  }

  return (
    <Popover modal={true} open={open} onOpenChange={setOpen}>
      <Tooltip open={showTooltip} onOpenChange={setTooltipOpen}>
        <PopoverTrigger asChild>
          <TooltipTrigger asChild>
            <button
              type="button"
              className={cn(
                "craft-icon-button size-control-sm shrink-0 flex items-center justify-center rounded-full transition-colors cursor-pointer",
                "hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                "[&>svg]:w-5 [&>svg]:h-5 [&>img]:w-5 [&>img]:h-5 [&>span]:text-reading",
              )}
              style={item.isProcessing ? undefined : getStateIconStyle(status, ctx.sessionStatuses)}
              aria-haspopup="menu"
              aria-expanded={open}
              aria-label={changeLabel}
              aria-describedby={showTooltip ? undefined : descriptionId}
              onMouseDown={event => event.stopPropagation()}
              onKeyDown={event => event.stopPropagation()}
              onContextMenu={(e) => {
                e.preventDefault()
                e.stopPropagation()
              }}
            >
              {item.isProcessing ? (
                <span aria-hidden="true" className="inline-flex text-foreground">
                  <ThinkingIndicator className="size-3" />
                </span>
              ) : getStateIcon(status, ctx.sessionStatuses)}
              <span id={descriptionId} hidden>{statusDescription}</span>
            </button>
          </TooltipTrigger>
        </PopoverTrigger>
        <TooltipContent aria-label={statusDescription} className="max-w-xs wrap-break-word">
          <div>{changeLabel}</div>
          <div className="text-text-secondary">{statusDescription}</div>
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        className="w-auto p-0 border-0 shadow-none bg-transparent"
        align="start"
        side="bottom"
        sideOffset={4}
        onMouseDown={event => event.stopPropagation()}
        onKeyDown={event => event.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
        }}
      >
        <SessionStatusMenu
          activeState={status}
          onSelect={handleSelect}
          states={ctx.sessionStatuses}
          isArchived={item.isArchived}
          onArchive={ctx.onArchive ? () => { setOpen(false); ctx.onArchive!(item.id) } : undefined}
          onUnarchive={ctx.onUnarchive ? () => { setOpen(false); ctx.onUnarchive!(item.id) } : undefined}
        />
      </PopoverContent>
    </Popover>
  )
})



