import * as React from 'react'
import { atom, useAtomValue, type Atom } from 'jotai'
import { cn } from '@/lib/utils'
import { CHAT_LAYOUT } from '@/config/layout'
import { flattenLabels, type LabelConfig } from '@phaneris/shared/labels'
import type { PermissionMode } from '@phaneris/shared/agent/modes'
import type { SessionStatus } from '@/config/session-status-config'
import type { BackgroundTask } from '../ActiveTasksBar'
import { ActiveOptionBadges } from '../ActiveOptionBadges'
import { InputContainer } from './InputContainer'
import { InputErrorBoundary } from './InputErrorBoundary'

const noDraft = atom(() => undefined)

interface ChatInputZoneProps {
  inputDraft?: Atom<string>
  compactMode?: boolean
  showOptionBadges?: boolean
  permissionMode?: PermissionMode
  previousPermissionMode?: PermissionMode
  onPermissionModeChange?: (mode: PermissionMode) => void
  tasks?: BackgroundTask[]
  sessionId: string
  sessionFolderPath?: string
  onKillTask?: (taskId: string) => void
  onInsertMessage?: (text: string) => void
  sessionLabels?: string[]
  labels?: LabelConfig[]
  onLabelsChange?: (labels: string[]) => void
  sessionStatuses?: SessionStatus[]
  currentSessionStatus?: string
  onSessionStatusChange?: (stateId: string) => void
  /** Plugin bundle active for this session (D12 single slot) */
  activePlugin?: string
  /** Activate a plugin bundle by name; null clears the slot */
  onActivePluginChange?: (pluginName: string | null) => void
  className?: string
  inputProps: React.ComponentProps<typeof InputContainer>
}

export function ChatInputZone({
  compactMode = false,
  showOptionBadges,
  permissionMode = 'ask',
  previousPermissionMode,
  onPermissionModeChange,
  tasks = [],
  sessionId,
  sessionFolderPath,
  onKillTask,
  onInsertMessage,
  sessionLabels = [],
  labels = [],
  onLabelsChange,
  sessionStatuses = [],
  currentSessionStatus = 'todo',
  onSessionStatusChange,
  activePlugin,
  onActivePluginChange,
  className,
  inputDraft,
  inputProps: suppliedProps,
}: ChatInputZoneProps) {
  const text = useAtomValue(inputDraft ?? noDraft)
  const inputProps = text === undefined ? suppliedProps : { ...suppliedProps, inputValue: text }
  const [autoOpenLabelId, setAutoOpenLabelId] = React.useState<string | null>(null)
  const shouldShowOptionBadges = showOptionBadges ?? !compactMode
  const inputResetKey = sessionId

  const handleClearDraft = React.useCallback(() => {
    suppliedProps.onInputChange?.('')
    suppliedProps.onAttachmentsChange?.([])
  }, [suppliedProps])

  const handleLabelAdd = React.useCallback((labelId: string) => {
    const current = sessionLabels || []
    if (current.includes(labelId)) return

    onLabelsChange?.([...current, labelId])

    const config = flattenLabels(labels || []).find(label => label.id === labelId)
    if (config?.valueType) {
      setAutoOpenLabelId(labelId)
    }
  }, [labels, onLabelsChange, sessionLabels])

  return (
    <div className={cn(
      CHAT_LAYOUT.maxWidth,
      'mx-auto w-full mt-1',
      compactMode ? [CHAT_LAYOUT.compactPaddingX, 'pb-3'] : [CHAT_LAYOUT.containerPaddingX, 'pb-4'],
      className,
    )}>
      {shouldShowOptionBadges && (
        <ActiveOptionBadges
          permissionMode={permissionMode}
          onPermissionModeChange={onPermissionModeChange}
          tasks={tasks}
          sessionId={sessionId}
          sessionFolderPath={sessionFolderPath}
          onKillTask={onKillTask}
          onInsertMessage={onInsertMessage ?? inputProps.onInputChange}
          sessionLabels={sessionLabels}
          labels={labels}
          onLabelsChange={onLabelsChange}
          onRemoveLabel={(labelId) => {
            const next = (sessionLabels || []).filter(entry => entry !== labelId && !entry.startsWith(`${labelId}::`))
            onLabelsChange?.(next)
          }}
          autoOpenLabelId={autoOpenLabelId}
          onAutoOpenConsumed={() => setAutoOpenLabelId(null)}
          sessionStatuses={sessionStatuses}
          currentSessionStatus={currentSessionStatus}
          onSessionStatusChange={onSessionStatusChange}
          activePlugin={activePlugin}
          onActivePluginChange={onActivePluginChange}
        />
      )}

      {inputProps.structuredInput && <div key={inputProps.structuredInput.requestId} className="mb-2">
        <InputContainer {...inputProps} compactMode={false} onAnimatedHeightChange={undefined} />
      </div>}
      <InputErrorBoundary
        sessionId={sessionId}
        resetKey={inputResetKey}
        onClearDraft={handleClearDraft}
      >
        <InputContainer
          {...inputProps}
          structuredInput={undefined}
          compactMode={compactMode}
          permissionMode={permissionMode}
          previousPermissionMode={previousPermissionMode}
          onPermissionModeChange={onPermissionModeChange}
          labels={labels}
          sessionLabels={sessionLabels}
          onLabelAdd={handleLabelAdd}
          sessionFolderPath={sessionFolderPath}
          sessionId={sessionId}
          currentSessionStatus={currentSessionStatus}
        />
      </InputErrorBoundary>
    </div>
  )
}
