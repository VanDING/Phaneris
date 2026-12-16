import { memo } from "react"
import { formatDistanceStrict } from "date-fns"
import type { Locale } from "date-fns"
import { useTranslation } from 'react-i18next'
import { Tooltip, TooltipContent, TooltipTrigger } from '@phaneris/ui'
import { ChevronRight, Flag, ShieldAlert, CornerDownRight, Send } from "@phaneris/ui/icons"
import { useActionLabel } from "@/actions"
import { cn } from "@/lib/utils"
import { rendererPerf } from "@/lib/perf"
import { Spinner, ThinkingIndicator } from "@phaneris/ui"
import { EntityRow } from "@/components/ui/entity-row"
import { EntityListBadge } from "@/components/ui/entity-list-badge"
import { SessionMenu } from "./SessionMenu"
import { BatchSessionMenu } from "./BatchSessionMenu"
import { CompactSessionMenu } from "./CompactSessionMenu"
import { SessionStatusIcon } from "./SessionStatusIcon"
import { SessionBadges } from "./SessionBadges"
import { SessionProjectColorWrapper } from "./SessionProjectColorWrapper"
import { hasTransferTargets } from "./transfer-targets"
import { useProjectColorTreatment } from "@/hooks/useProjectColorTreatment"
import { getSessionTitle, getSessionPreviewText, highlightMatch, shortTimeLocale } from "@/utils/session"
import { useSessionListContext } from "@/context/SessionListContext"
import { useAppShellContext } from "@/context/AppShellContext"
import type { SessionMeta } from "@/atoms/sessions"
import { messagingBindingsBySessionAtom } from "@/atoms/messaging"
import { useAtomValue } from "jotai"
import { extractLabelId } from "@phaneris/shared/labels"
import { CONTEXT_HANDOFF_ACTIVE_PHASES } from '@phaneris/shared/agent/context-policy'

const PLATFORM_PILL: Record<string, { label: string; colorClass: string }> = {
  telegram: {
    label: 'Telegram',
    colorClass: 'bg-accent/10 text-accent-text',
  },
  whatsapp: {
    label: 'WhatsApp',
    colorClass: 'bg-success/10 text-success-text',
  },
  wechat: {
    label: 'WeChat',
    colorClass: 'bg-success/10 text-success-text',
  },
};
export interface SessionItemProps {
  item: SessionMeta
  itemProps: Record<string, unknown>
  isSelected: boolean
  isFirstInGroup: boolean
  isInMultiSelect: boolean
  onSelect: () => void
  onToggleSelect?: () => void
  onRangeSelect?: () => void
  subtaskCount?: number
  subtasksExpanded?: boolean
  subtaskRunningCount?: number
  subtaskNeedsAttention?: boolean
  containsActiveSubtask?: boolean
  onToggleSubtasks?: () => void
}

// Reuse the formatted label during bursts of list commits. Bucket relative
// to the message timestamp so the seconds boundary stays exact.
const SessionTime = memo(function SessionTime({ timestamp, elapsed }: { timestamp: number; elapsed: number }) {
  useTranslation()
  return (
    <span className="block max-w-16 truncate text-meta text-text-secondary">
      {formatDistanceStrict(timestamp, timestamp + elapsed * 1000, { locale: shortTimeLocale as Locale, roundingMethod: 'floor' })}
    </span>
  )
})

export function SessionItem({
  item,
  itemProps,
  isSelected,
  isFirstInGroup,
  isInMultiSelect,
  onSelect,
  onToggleSelect,
  onRangeSelect,
  subtaskCount = 0,
  subtasksExpanded = false,
  subtaskRunningCount = 0,
  subtaskNeedsAttention = false,
  containsActiveSubtask = false,
  onToggleSubtasks,
}: SessionItemProps) {
  const { t } = useTranslation()
  const ctx = useSessionListContext()
  const { workspaces, isCompactMode } = useAppShellContext()
  const canSendToWorkspace = hasTransferTargets(workspaces)
  const { hotkey: nextHotkey } = useActionLabel('chat.nextSearchMatch')
  const { hotkey: prevHotkey } = useActionLabel('chat.prevSearchMatch')
  const title = getSessionTitle(item)
  // For the active session, prefer logical match count over ripgrep count
  const activeMatch = ctx.activeChatMatchInfo
  const isActiveSession = isSelected && activeMatch?.sessionId === item.id
  const ripgrepMatchCount = ctx.contentSearchResults.get(item.id)?.matchCount
  const chatMatchCount = isActiveSession ? activeMatch!.count : ripgrepMatchCount
  const hasMatch = chatMatchCount != null && chatMatchCount > 0
  const hasLabels = !!(item.labels && item.labels.length > 0 && ctx.flatLabels.length > 0 && item.labels.some(entry => {
    const labelId = extractLabelId(entry)
    return ctx.flatLabels.some(l => l.id === labelId)
  }))
  const hasPendingPrompt = ctx.hasPendingPrompt?.(item.id) ?? false
  const previewText = isCompactMode ? getSessionPreviewText(item) : null
  const messagingBindingsBySession = useAtomValue(messagingBindingsBySessionAtom)
  const sessionBindings = messagingBindingsBySession.get(item.id) ?? []
  const hasMessagingBinding = sessionBindings.length > 0

  // Context handoff state. An unfinished or failed handoff pauses ordinary
  // execution, so it takes the trailing slot — the user needs to see why the
  // chat stopped. A finished handoff must NOT: the parent keeps its timestamp,
  // and the continuation chip rides beside the title instead.
  const handoff = item.contextHandoff
  const handoffActive = !!handoff && CONTEXT_HANDOFF_ACTIVE_PHASES[handoff.phase] === true
  const handoffFailed = handoff?.phase === 'failed' || handoff?.phase === 'cancelled'
  const handoffContinues = handoff?.phase === 'complete'
  const handoffLabel = !handoff ? undefined
    : handoff.phase === 'complete' ? t('session.handoff.complete')
    : handoff.phase === 'failed' ? t('session.handoff.failed')
    : handoff.phase === 'cancelled' ? t('session.handoff.cancelled')
    : handoff.phase === 'starting' ? t('session.handoff.starting')
    : t('session.handoff.generating')

  // Resolve the bound project so the row can show a project-themed stripe /
  // tint and reveal the project name on hover. Treatment is a user preference
  // under Appearance.
  const projectColorTreatment = useProjectColorTreatment()
  const boundProject = item.projectId
    ? ctx.projects?.find(p => p.id === item.projectId)
    : undefined
  const projectColor = boundProject?.color
  const projectName = boundProject?.name

  const handleClick = (e: React.MouseEvent) => {
    ctx.onFocusZone()
    if (e.button === 2) {
      if (ctx.isMultiSelectActive && !isInMultiSelect && onToggleSelect) onToggleSelect()
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.shiftKey) {
      // Cmd+Shift+Click: add the session to the window-local foreground layout.
      e.preventDefault()
      ctx.onOpenSideBySide?.(item)
      return
    }
    if ((e.metaKey || e.ctrlKey) && onToggleSelect) {
      // Cmd+Click: always toggle multi-select (standard OS behavior)
      e.preventDefault()
      onToggleSelect()
      return
    }
    if (e.shiftKey && onRangeSelect) {
      e.preventDefault()
      onRangeSelect()
      return
    }
    rendererPerf.startSessionSwitch(item.id)
    onSelect()
  }

  return (
    <SessionProjectColorWrapper color={projectColor} treatment={projectColorTreatment}>
    <EntityRow
      className="session-item @container/session-row"
      dataAttributes={{ role: 'listitem', 'data-session-id': item.id }}
      showSeparator={!isFirstInGroup}
      separatorClassName="pl-[calc(var(--control-height-sm)*var(--ui-scale)+0.875rem)] pr-4"
      isSelected={isSelected}
      isInMultiSelect={isInMultiSelect}
      // When a project stripe is drawn at the leading edge, suppress EntityRow's
      // own blue selection bar so they don't stack. The row's background tint
      // continues to convey "selected".
      suppressSelectionBar={!!projectColor}
      onMouseDown={handleClick}
      buttonProps={{
        ...itemProps,
        onKeyDown: (e: React.KeyboardEvent) => {
          ;(itemProps as { onKeyDown: (event: React.KeyboardEvent) => void }).onKeyDown(e)
          ctx.onKeyDown(e, item)
        },
      }}
      leadingAction={<SessionStatusIcon item={item} />}
      beforeMenu={subtaskCount > 0 ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-expanded={subtasksExpanded}
              aria-controls={subtasksExpanded ? `session-children-${item.id}` : undefined}
              aria-label={t(subtasksExpanded ? 'trajectory.map.collapse' : 'trajectory.map.expand') + ` (${subtaskCount})`}
              onClick={onToggleSubtasks}
              className={cn('craft-icon-button flex h-control-sm items-center justify-center gap-1 rounded-md px-1.5 text-meta tabular-nums hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-ring', containsActiveSubtask ? 'bg-accent/10 text-accent-text' : 'text-text-secondary')}
            >
              {subtaskRunningCount > 0 ? <ThinkingIndicator className="size-3" /> : subtaskNeedsAttention ? <ShieldAlert className="size-3 text-info" /> : null}
              <span>{subtaskCount}</span>
              <ChevronRight className={cn('size-3 transition-transform duration-160 motion-reduce:transition-none', subtasksExpanded && 'rotate-90')} />
            </button>
          </TooltipTrigger>
          <TooltipContent>
            {t(subtasksExpanded ? 'trajectory.map.collapse' : 'trajectory.map.expand')}
            {subtaskRunningCount > 0 && ` · ${t('session.subtasksRunning', { count: subtaskRunningCount })}`}
            {subtaskNeedsAttention && ` · ${t('session.subtasksAttention')}`}
            {containsActiveSubtask && ` · ${t('session.activeSubtask')}`}
          </TooltipContent>
        </Tooltip>
      ) : undefined}
      menuContent={
        <SessionMenu
          item={item}
          sessionStatuses={ctx.sessionStatuses}
          labels={ctx.labels}
          onLabelsChange={ctx.onLabelsChange ? (ls) => ctx.onLabelsChange!(item.id, ls) : undefined}
          onRename={() => ctx.onRenameClick(item.id, title)}
          onFlag={() => ctx.onFlag?.(item.id)}
          onUnflag={() => ctx.onUnflag?.(item.id)}
          onArchive={() => ctx.onArchive?.(item.id)}
          onUnarchive={() => ctx.onUnarchive?.(item.id)}
          onMarkUnread={() => ctx.onMarkUnread(item.id)}
          onSessionStatusChange={(s) => ctx.onSessionStatusChange(item.id, s)}
          onOpenInNewWindow={() => ctx.onOpenInNewWindow(item)}
          onOpenSideBySide={ctx.onOpenSideBySide ? () => ctx.onOpenSideBySide!(item) : undefined}
          onSendToWorkspace={ctx.onSendToWorkspace ? () => ctx.onSendToWorkspace!([item.id]) : undefined}
          hasTransferTargets={canSendToWorkspace}
          onDelete={() => ctx.onDelete(item.id)}
        />
      }
      contextMenuContent={ctx.isMultiSelectActive && isInMultiSelect ? <BatchSessionMenu /> : undefined}
      isCompactMode={isCompactMode}
      compactMenu={({ open, onOpenChange }) => (
        <CompactSessionMenu
          open={open}
          onOpenChange={onOpenChange}
          trigger={null}
          title={title}
          item={item}
          sessionStatuses={ctx.sessionStatuses}
          labels={ctx.labels}
          hasTransferTargets={canSendToWorkspace}
          onLabelsChange={ctx.onLabelsChange ? (ls) => ctx.onLabelsChange!(item.id, ls) : undefined}
          onRename={() => ctx.onRenameClick(item.id, title)}
          onFlag={() => ctx.onFlag?.(item.id)}
          onUnflag={() => ctx.onUnflag?.(item.id)}
          onArchive={() => ctx.onArchive?.(item.id)}
          onUnarchive={() => ctx.onUnarchive?.(item.id)}
          onMarkUnread={() => ctx.onMarkUnread(item.id)}
          onSessionStatusChange={(s) => ctx.onSessionStatusChange(item.id, s)}
          onOpenInNewWindow={() => ctx.onOpenInNewWindow(item)}
          onOpenSideBySide={ctx.onOpenSideBySide ? () => ctx.onOpenSideBySide!(item) : undefined}
          onSendToWorkspace={ctx.onSendToWorkspace ? () => ctx.onSendToWorkspace!([item.id]) : undefined}
          onDelete={() => ctx.onDelete(item.id)}
        />
      )}
      icon={(item.lastMessageRole === 'plan' || hasPendingPrompt || handoffContinues) ? (
          <div className="flex items-center gap-1">
            {item.lastMessageRole === 'plan' && (
              <Send className="h-3.5 w-3.5" />
            )}
            {hasPendingPrompt && <ShieldAlert className="h-3.5 w-3.5 text-info" />}
            {handoffContinues && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="flex items-center text-text-secondary">
                    <CornerDownRight className="size-3" />
                  </span>
                </TooltipTrigger>
                <TooltipContent>{handoffLabel}</TooltipContent>
              </Tooltip>
            )}
          </div>
      ) : undefined}
      title={ctx.searchQuery ? highlightMatch(title, ctx.searchQuery) : title}
      titleClassName={cn("text-body", item.isAsyncOperationOngoing && "animate-shimmer-text")}
      subtitle={previewText}
      titleSuffix={projectName ? (
        <span
          className="hidden max-w-32 truncate pl-1.5 text-meta text-text-secondary @min-[280px]/session-row:group-hover:block @min-[280px]/session-row:group-focus-within:block"
          title={projectName}
        >
          {projectName}
        </span>
      ) : undefined}
      titleTrailing={subtaskCount > 0 ? undefined : hasMatch ? (
        <span
          className={cn(
            "inline-flex items-center justify-center min-w-[24px] px-1 py-0.5 rounded-shape-md text-micro font-medium tabular-nums leading-tight whitespace-nowrap shadow-tinted",
            isSelected
              ? "bg-info/10 border border-info text-info-text"
              : "bg-info/10 border border-info/20 text-info-text"
          )}
          style={{
            '--shadow-color': isSelected ? 'rgb(234, 179, 8)' : 'rgb(133, 77, 14)',
          } as React.CSSProperties}
          title={`Matches found (${nextHotkey} next, ${prevHotkey} prev)`}
        >
          {chatMatchCount}
        </span>
      ) : (handoffActive || handoffFailed) ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <div className="p-1 flex items-center justify-center">
              {handoffActive
                ? <Spinner className="text-micro" />
                : <ShieldAlert className="h-3.5 w-3.5 text-info" />}
            </div>
          </TooltipTrigger>
          <TooltipContent>{handoffLabel}</TooltipContent>
        </Tooltip>
      ) : item.isFlagged ? (
        <div className="p-1 flex items-center justify-center">
          <Flag className="h-3.5 w-3.5 text-info" />
        </div>
      ) : item.lastMessageAt ? (
        <SessionTime timestamp={item.lastMessageAt} elapsed={Math.trunc((Date.now() - item.lastMessageAt) / 1000)} />
      ) : undefined}
      badges={hasLabels || hasMessagingBinding ? (
        <>
          {hasLabels && <SessionBadges item={item} />}
          {sessionBindings.map((binding) => {
            const pill = PLATFORM_PILL[binding.platform]
            if (!pill) return null
            return (
              <EntityListBadge key={binding.id} colorClass={pill.colorClass} tooltip={`Connected to ${pill.label}`}>
                {pill.label}
              </EntityListBadge>
            )
          })}
        </>
      ) : undefined}
    />
    </SessionProjectColorWrapper>
  )
}
