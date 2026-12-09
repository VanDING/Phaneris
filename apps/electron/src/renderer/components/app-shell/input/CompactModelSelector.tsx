import * as React from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
} from '@phaneris/ui/icons'
import { Spinner } from '@phaneris/ui'
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerClose,
} from '@/components/ui/drawer'
import { cn } from '@/lib/utils'
import * as storage from '@/lib/local-storage'
import { navigate, routes } from '@/lib/navigate'
import { useOptionalAppShellContext } from '@/context/AppShellContext'
import {
  MODEL_REGISTRY,
  getModelDisplayName,
  getModelShortName,
} from '@config/models'
import {
  isCompatProvider,
  modelSupportsImages,
  resolveEffectiveConnectionSlug,
  type LlmConnectionWithStatus,
} from '@config/llm-connections'
import {
  getThinkingLevelsForModel,
  type ThinkingLevel,
} from '@phaneris/shared/agent/thinking-levels'
import { ConnectionIcon } from '@/components/icons/ConnectionIcon'
import { derivePickerMode } from './picker-mode'
import {
  formatTokenCount,
  stripPiPrefixForDisplay,
} from './model-picker-helpers'
import { useModelVisionToggle } from './useModelVisionToggle'

interface CompactModelSelectorProps {
  currentModel: string
  currentConnection?: string
  onModelChange: (model: string, connection?: string) => void

  thinkingLevel?: ThinkingLevel
  onThinkingLevelChange?: (level: ThinkingLevel) => void
  isEmptySession?: boolean
  connectionUnavailable?: boolean
  isProcessing?: boolean
  contextStatus?: {
    isCompacting?: boolean
    inputTokens?: number
    contextWindow?: number
    /**
     * The context changed (compaction) and no fresh occupancy count exists yet.
     * The badge shows its unknown state instead of any previous number.
     */
    isUsageUnknown?: boolean
  }
}

/** One shared empty list: a fresh [] in a dependency array re-creates the value
 *  on every render, which defeats the memo the list feeds. */
const EMPTY_CONNECTIONS: never[] = []

export function CompactModelSelector({
  currentModel,
  currentConnection,
  onModelChange,
  thinkingLevel = 'medium',
  onThinkingLevelChange,
  isEmptySession = false,
  connectionUnavailable = false,
  isProcessing = false,
  contextStatus,
}: CompactModelSelectorProps) {
  const { t } = useTranslation()
  const [open, setOpen] = React.useState(false)
  const [expandedConnection, setExpandedConnection] = React.useState<string | null>(null)

  const appShellCtx = useOptionalAppShellContext()
  const llmConnections = appShellCtx?.llmConnections ?? EMPTY_CONNECTIONS
  const workspaceDefaultConnection = appShellCtx?.workspaceDefaultLlmConnection

  const toggleVision = useModelVisionToggle()

  const effectiveConnection = resolveEffectiveConnectionSlug(
    currentConnection,
    workspaceDefaultConnection,
    llmConnections,
  )

  const effectiveConnectionDetails = React.useMemo(() => {
    if (!effectiveConnection) return null
    return llmConnections.find(c => c.slug === effectiveConnection) ?? null
  }, [llmConnections, effectiveConnection])

  const connectionDefaultModel = React.useMemo(() => {
    const conn = effectiveConnectionDetails
    if (!conn) return null
    if (!isCompatProvider(conn.providerType)) return null
    if (conn.models && conn.models.length > 1) return null
    return conn.defaultModel ?? null
  }, [effectiveConnectionDetails])

  const pickerMode = derivePickerMode({
    connectionUnavailable,
    connectionDefaultModel,
    isEmptySession,
    connectionCount: llmConnections.length,
  })

  const availableModels = React.useMemo(() => {
    if (connectionUnavailable) return []
    if (!effectiveConnectionDetails) return MODEL_REGISTRY
    return effectiveConnectionDetails.models || MODEL_REGISTRY
  }, [effectiveConnectionDetails, connectionUnavailable])

  const currentModelDisplayName = React.useMemo(() => {
    const modelToDisplay = connectionDefaultModel ?? currentModel
    const model = availableModels.find(m =>
      typeof m === 'string' ? m === modelToDisplay : m.id === modelToDisplay,
    )
    if (!model) return stripPiPrefixForDisplay(getModelDisplayName(modelToDisplay))
    if (typeof model === 'string') return stripPiPrefixForDisplay(model)
    return model.name ?? stripPiPrefixForDisplay(model.id)
  }, [availableModels, currentModel, connectionDefaultModel])

  const thinkingDisabled = React.useMemo(() => {
    const model = availableModels.find(
      m => typeof m !== 'string' && m.id === currentModel,
    )
    return typeof model !== 'string' && model?.supportsThinking === false
  }, [availableModels, currentModel])

  const availableThinkingLevels = React.useMemo(() => {
    const model = availableModels.find(
      m => typeof m !== 'string' && m.id === currentModel,
    )
    const capability = typeof model !== 'string' && model
      ? model
      : effectiveConnectionDetails && isCompatProvider(effectiveConnectionDetails.providerType)
        ? { supportsThinking: false as const }
        : undefined
    return getThinkingLevelsForModel(capability)
  }, [availableModels, currentModel, effectiveConnectionDetails])

  // Reset accordion state when the drawer closes so re-open shows top-level switcher.
  React.useEffect(() => {
    if (!open) setExpandedConnection(null)
  }, [open])

  const showConnectionIcon =
    !!effectiveConnectionDetails &&
    llmConnections.length > 1 &&
    storage.get(storage.KEYS.showConnectionIcons, true)

  // Reset accordion state when the drawer closes so re-open shows top-level switcher.
  React.useEffect(() => {
    if (!open) setExpandedConnection(null)
  }, [open])

  const handlePickFlatModel = React.useCallback(
    (modelId: string) => {
      onModelChange(modelId, effectiveConnection)
    },
    [onModelChange, effectiveConnection],
  )

  const handlePickSwitcherModel = React.useCallback(
    (connSlug: string, modelId: string) => {
      onModelChange(modelId, connSlug)
      setExpandedConnection(null)
    },
    [onModelChange],
  )

  // Context section occupancy. `null` from the SDK (context changed, no fresh count
  // yet) renders as unknown rather than a stale pre-compaction number, so the
  // drawer never shows a value the context no longer holds.
  const contextUsageLabel = contextStatus?.isUsageUnknown
    ? t('chat.contextUsage.unknown')
    : contextStatus?.inputTokens != null && contextStatus.inputTokens > 0
      ? t('chat.tokensUsed', { displayCount: formatTokenCount(contextStatus.inputTokens) })
      : null
  const contextUsageWindow =
    !contextStatus?.isUsageUnknown &&
    contextStatus?.contextWindow != null &&
    contextStatus.contextWindow > 0
      ? contextStatus.contextWindow
      : null

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger asChild>
        <button
          type="button"
          disabled={isProcessing}
          aria-label={connectionUnavailable
            ? t('common.unavailable')
            : `${t('common.model')}: ${currentModelDisplayName}`}
          className={cn(
            'h-7 pl-2 pr-2 text-meta font-medium rounded-shape-md flex items-center gap-1.5 shadow-tinted outline-none select-none min-w-[64px] shrink',
            connectionUnavailable
              ? 'bg-destructive/10 text-destructive'
              : 'bg-foreground/5 text-text-secondary',
            isProcessing && 'pointer-events-none opacity-50',
          )}
          style={{ '--shadow-color': 'var(--foreground)' } as React.CSSProperties}
        >
          {connectionUnavailable ? (
            <>
              <AlertCircle className="h-3.5 w-3.5" />
              <span>{t('common.unavailable')}</span>
            </>
          ) : (
            <>
              {showConnectionIcon && effectiveConnectionDetails && (
                <ConnectionIcon connection={effectiveConnectionDetails} size={14} />
              )}
              <span className="composer-model-label truncate min-w-0">{currentModelDisplayName}</span>
            </>
          )}
          {pickerMode !== 'locked-single' && (
            <ChevronDown className="h-3 w-3 opacity-50 shrink-0" />
          )}
        </button>
      </DrawerTrigger>

      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{t('common.model')}</DrawerTitle>
        </DrawerHeader>

        <div className="px-2 pb-4 flex flex-col gap-0.5 max-h-[55vh] overflow-y-auto">
          {/* === Models section === */}
          {connectionUnavailable && (
            <div className="flex flex-col items-center justify-center py-6 px-4 text-center">
              <AlertCircle className="h-8 w-8 text-destructive mb-2" />
              <div className="font-medium text-body mb-1">
                {t('chat.connectionUnavailable')}
              </div>
              <div className="text-meta text-muted-foreground mb-3">
                {t('chat.connectionUnavailableDescription')}
              </div>
            </div>
          )}
          {pickerMode === 'unavailable' ? (
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                navigate(routes.view.settings('ai'))
              }}
              className="craft-control self-center text-meta underline text-text-secondary hover:text-foreground"
            >
              {t('chat.modelPicker.openAiSettings')}
            </button>
          ) : pickerMode === 'locked-single' && connectionDefaultModel ? (
            <LockedSingleRow
              modelId={connectionDefaultModel}
              connection={effectiveConnectionDetails}
              onToggleVision={toggleVision}
            />
          ) : pickerMode === 'switcher' ? (
            /* Flat list: every connection is a peer. providerType is transport
               metadata (native Pi catalog vs user-supplied endpoint) and never
               a user-facing category. */
            llmConnections.map(conn => {
              const isCurrentConnection = effectiveConnection === conn.slug
              const isAuthenticated = conn.isAuthenticated
              const isExpanded = expandedConnection === conn.slug
              return (
                <React.Fragment key={conn.slug}>
                  <button
                    type="button"
                    disabled={!isAuthenticated}
                    data-selected={isCurrentConnection || undefined}
                    onClick={() =>
                      setExpandedConnection(prev => (prev === conn.slug ? null : conn.slug))
                    }
                    className={cn(
                      'craft-control flex items-center gap-2 w-full px-3 py-2 rounded-lg text-left transition-colors',
                      !isAuthenticated && 'opacity-50 cursor-not-allowed',
                      isAuthenticated && 'hover:bg-foreground/5',
                      isCurrentConnection && !isExpanded && 'bg-foreground/5',
                    )}
                  >
                    <ConnectionIcon connection={conn} size={14} />
                    <div className="flex-1 min-w-0">
                      <div className="text-body font-medium truncate">{conn.name}</div>
                      {!isAuthenticated && (
                        <div className="text-meta text-muted-foreground">
                          {t('settings.ai.notAuthenticated')}
                        </div>
                      )}
                    </div>
                    {isCurrentConnection && (
                      <Check className="h-3 w-3 text-text-secondary shrink-0" />
                    )}
                    {isAuthenticated && (
                      <ChevronRight
                        className={cn(
                          'h-3 w-3 opacity-60 shrink-0 transition-transform',
                          isExpanded && 'rotate-90',
                        )}
                      />
                    )}
                  </button>
                  {isAuthenticated && isExpanded && (
                    <div className="pl-6 flex flex-col gap-0.5">
                      {(conn.models || MODEL_REGISTRY).map(model => {
                        const modelId = typeof model === 'string' ? model : model.id
                        const modelName = typeof model === 'string'
                          ? stripPiPrefixForDisplay(getModelShortName(model))
                          : (model.name ?? stripPiPrefixForDisplay(model.id))
                        const isSelectedModel =
                          isCurrentConnection && currentModel === modelId
                        const showVision = isCompatProvider(conn.providerType)
                        const visionOn = showVision && modelSupportsImages(conn, modelId)
                        return (
                          <React.Fragment key={modelId}>
                            <button
                              type="button"
                              onClick={() => handlePickSwitcherModel(conn.slug, modelId)}
                              data-selected={isSelectedModel || undefined}
                              className={cn(
                                'craft-control flex items-center justify-between w-full px-3 py-2 rounded-lg text-left transition-colors',
                                isSelectedModel
                                  ? 'bg-foreground/5'
                                  : 'hover:bg-foreground/5',
                              )}
                            >
                              <span className="text-body font-medium truncate">{modelName}</span>
                              <div className="flex items-center gap-1 ml-3 shrink-0">
                                {showVision && (
                                  <VisionToggle
                                    visionOn={visionOn}
                                    onToggle={(e) => {
                                      e.preventDefault()
                                      e.stopPropagation()
                                      toggleVision(conn.slug, modelId, !visionOn)
                                    }}
                                  />
                                )}
                                {isSelectedModel && (
                                  <Check className="h-3 w-3 text-text-secondary" />
                                )}
                              </div>
                            </button>
                          </React.Fragment>
                        )
                      })}
                    </div>
                  )}
                </React.Fragment>
              )
            })
          ) : (
            // 'flat' — list models of the active connection
            availableModels.map(model => {
              const modelId = typeof model === 'string' ? model : model.id
              const modelName = typeof model === 'string'
                ? stripPiPrefixForDisplay(getModelShortName(model))
                : (model.name ?? stripPiPrefixForDisplay(model.id))
              const isSelected = currentModel === modelId
              const descriptionKey =
                typeof model !== 'string' && 'descriptionKey' in model
                  ? (model.descriptionKey as string)
                  : undefined
              const description = descriptionKey
                ? t(descriptionKey)
                : (typeof model !== 'string' && 'description' in model
                    ? (model.description as string)
                    : '')
              const showVision =
                !!effectiveConnectionDetails &&
                isCompatProvider(effectiveConnectionDetails.providerType)
              const visionOn =
                showVision && modelSupportsImages(effectiveConnectionDetails!, modelId)
              return (
                <React.Fragment key={modelId}>
                  <button
                    type="button"
                    onClick={() => handlePickFlatModel(modelId)}
                    data-selected={isSelected || undefined}
                    className={cn(
                      'craft-control flex items-center justify-between w-full px-3 py-2 rounded-lg text-left transition-colors',
                      isSelected ? 'bg-foreground/5' : 'hover:bg-foreground/5',
                    )}
                  >
                    <div className="min-w-0">
                      <div className="text-body font-medium truncate">{modelName}</div>
                      {description && (
                        <div className="text-meta text-text-secondary truncate">
                          {description}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 ml-3 shrink-0">
                      {showVision && effectiveConnectionDetails && (
                        <VisionToggle
                          visionOn={visionOn}
                          onToggle={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            toggleVision(
                              effectiveConnectionDetails.slug,
                              modelId,
                              !visionOn,
                            )
                          }}
                        />
                      )}
                      {isSelected && (
                        <Check className="h-3 w-3 text-text-secondary" />
                      )}
                    </div>
                  </button>
                </React.Fragment>
              )
            })
          )}

          {/* === Thinking section === */}
          {availableThinkingLevels.length > 0 && pickerMode !== 'unavailable' && (
            <>
              <div className="px-3 pt-4 pb-1 text-meta font-medium text-text-secondary uppercase tracking-wide select-none">
                {t('chat.modelPicker.thinkingSection')}
              </div>
              {availableThinkingLevels.map(({ id, nameKey, descriptionKey }) => {
                const isSelected = thinkingLevel === id
                return (
                  <DrawerClose asChild key={id}>
                    <button
                      type="button"
                      disabled={thinkingDisabled}
                      data-selected={isSelected || undefined}
                      onClick={() => onThinkingLevelChange?.(id)}
                      className={cn(
                        'craft-control flex items-center justify-between w-full px-3 py-2 rounded-lg text-left transition-colors',
                        thinkingDisabled && 'opacity-50 cursor-not-allowed',
                        !thinkingDisabled && isSelected && 'bg-foreground/5',
                        !thinkingDisabled && !isSelected && 'hover:bg-foreground/5',
                      )}
                    >
                      <div className="min-w-0">
                        <div className="text-body font-medium">{t(nameKey)}</div>
                        <div className="text-meta text-text-secondary">
                          {t(descriptionKey)}
                        </div>
                      </div>
                      {isSelected && (
                        <Check className="h-3 w-3 text-text-secondary shrink-0 ml-3" />
                      )}
                    </button>
                  </DrawerClose>
                )
              })}
            </>
          )}

          {/* === Context section === */}
          {contextUsageLabel && (
            <>
              <div className="px-3 pt-4 pb-1 text-meta font-medium text-text-secondary uppercase tracking-wide select-none">
                {t('chat.modelPicker.contextSection')}
              </div>
              <div className="flex items-center justify-between px-3 py-2 text-meta text-text-secondary select-none">
                <span>{t('chat.context')}</span>
                <span className="flex items-center gap-1.5 tabular-nums">
                  {contextStatus?.isCompacting && <Spinner className="h-3 w-3" />}
                  {contextUsageLabel}
                  {contextUsageWindow != null && (
                    <span className="opacity-60"> / {formatTokenCount(contextUsageWindow)}</span>
                  )}
                </span>
              </div>
            </>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  )
}

function LockedSingleRow({
  modelId,
  connection,
  onToggleVision,
}: {
  modelId: string
  connection: LlmConnectionWithStatus | null
  onToggleVision: (connectionSlug: string, modelId: string, enabled: boolean) => Promise<void>
}) {
  const { t } = useTranslation()
  const showVision = !!connection && isCompatProvider(connection.providerType)
  const visionOn = !!(showVision && connection && modelSupportsImages(connection, modelId))
  return (
    <div className="flex items-center justify-between px-3 py-2 rounded-lg opacity-80 select-none">
      <div className="min-w-0">
        <div className="text-body font-medium truncate">{stripPiPrefixForDisplay(modelId)}</div>
        <div className="text-meta text-text-secondary">{t('chat.connectionDefault')}</div>
      </div>
      <div className="flex items-center gap-1 ml-3 shrink-0">
        {showVision && connection && (
          <VisionToggle
            visionOn={visionOn}
            onToggle={(e) => {
              e.preventDefault()
              e.stopPropagation()
              onToggleVision(connection.slug, modelId, !visionOn)
            }}
          />
        )}
        <Check className="h-3 w-3 text-text-secondary" />
      </div>
    </div>
  )
}

function VisionToggle({
  visionOn,
  onToggle,
}: {
  visionOn: boolean
  onToggle: (e: React.MouseEvent | React.KeyboardEvent) => void
}) {
  const { t } = useTranslation()
  return (
    <span
      role="button"
      tabIndex={0}
      aria-pressed={visionOn}
      aria-label={visionOn
        ? t('chat.modelPicker.supportsImagesOn')
        : t('chat.modelPicker.supportsImagesOff')}
      className={cn("inline-flex items-center justify-center p-2 rounded hover:bg-foreground/5 cursor-pointer",
        visionOn ? 'text-foreground' : 'text-text-secondary')}
      onClick={onToggle}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onToggle(e)
      }}
    >
      <ImageIcon className="h-3.5 w-3.5" />
    </span>
  )
}
