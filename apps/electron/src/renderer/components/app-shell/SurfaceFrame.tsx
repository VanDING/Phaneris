import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { RADIUS_EDGE, RADIUS_INNER } from './panel-constants'

/** Panel frame shared by the main workspace and the resident assistant's dock. */
export function SurfaceFrame({ id, label, isFocusedPanel, isOnly, isAtLeftEdge, isAtRightEdge, isCompact,
  isConversationGroup, hidden = false, onPointerDown, header, children }: {
  id: string; label: string; isFocusedPanel: boolean; isOnly?: boolean; isAtLeftEdge?: boolean; isAtRightEdge?: boolean
  isCompact?: boolean; isConversationGroup?: boolean; hidden?: boolean; onPointerDown?(): void; header?: ReactNode; children: ReactNode
}) {
  return (
    <div
      onPointerDown={onPointerDown}
      data-panel-role="content"
      data-surface-id={id}
      // A content pane is a landmark: it holds the pane's header and its
      // scrolling body. Without one, axe reported every panel header and its
      // masked scroll viewport as "content not contained by landmarks" — 139
      // nodes across the app, the largest remaining accessibility rule. Named
      // so several panes side by side stay distinguishable in a landmark list
      // (the workbench and the converse make that the normal case).
      role="region"
      aria-label={label}
      inert={hidden}
      aria-hidden={hidden || undefined}
      data-compact={isCompact || undefined}
      data-active-conversation={isConversationGroup ? isFocusedPanel : undefined}
      className={cn(
        'h-full overflow-hidden relative @container/panel',
        !isOnly && isFocusedPanel
          ? cn('shadow-panel-focused z-component-overlay', isConversationGroup && 'ring-1 ring-inset ring-accent/30')
          : 'shadow-middle z-component-content',
        'bg-paper',
      )}
      style={{
        // Keep Primary mounted while a tool temporarily fills the content area.
        display: hidden ? 'none' : undefined,
        // The unfocused surface overrides --background so all
        // bg-background children render at the elevated (dimmed) background.
        ...(!isFocusedPanel && !isOnly
          ? {
              '--background': 'var(--background-elevated)',
              '--shadow-minimal': 'var(--shadow-minimal-flat)',
              '--user-message-bubble': 'var(--user-message-bubble-dimmed)',
            } as React.CSSProperties
          : {}
        ),
        // Corner radii: edge corners (touching window boundary) vs interior corners.
        // Compact mode panels run flush to the viewport floor — no rounded bottom.
        borderTopLeftRadius: RADIUS_INNER,
        borderBottomLeftRadius: isCompact ? 0 : (isAtLeftEdge ? RADIUS_EDGE : RADIUS_INNER),
        borderTopRightRadius: RADIUS_INNER,
        borderBottomRightRadius: isCompact ? 0 : (isAtRightEdge ? RADIUS_EDGE : RADIUS_INNER),
        flex: '1 1 0px',
        minWidth: 0,
      }}
    >
      {isConversationGroup && !isFocusedPanel && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-component-header bg-foreground/[0.02]"
        />
      )}
      {isConversationGroup && isFocusedPanel && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-0 z-component-controls h-0.5 w-7 -translate-x-1/2 rounded-b-full bg-accent/65"
        />
      )}
      <div className="h-full flex flex-col">
        {header}
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </div>
  )
}
