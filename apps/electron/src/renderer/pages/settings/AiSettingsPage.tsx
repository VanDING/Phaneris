import { Dialog, DialogContent, DialogTitle } from '@/components/settings/SettingsFlow'
import { SettingsHeading } from './SettingsHeading'
import { CompactionThresholdSetting } from '@/components/settings/CompactionThresholdSetting'
import { useState, useEffect, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { knownImageBase, supportsNativeImageGeneration } from '@config/image-generation'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Button } from '@/components/ui/button'
import { DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@/components/ui/dropdown-menu'
import { StyledDropdownMenuItem, StyledDropdownMenuSeparator } from '@/components/ui/styled-dropdown'
import { SettingsActionMenu } from '@/components/settings/SettingsActionMenu'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { routes } from '@/lib/navigate'
import { getModelOptionsForConnection, connectionImageUnderstanding } from '@/lib/ai-model-options'
import { Pencil, Trash2, Star, CheckCircle2, AlertTriangle, RefreshCcw, Settings2 } from '@phaneris/ui/icons'
import type { CredentialHealthStatus, CredentialHealthIssue } from '../../../shared/types'
import { Spinner } from '@phaneris/ui'

import type { LlmConnectionWithStatus, ThinkingLevel, WorkspaceSettings } from '../../../shared/types'
import { DEFAULT_THINKING_LEVEL, THINKING_LEVELS } from '@phaneris/shared/agent/thinking-levels'
import { type ContextPolicy } from '@phaneris/shared/agent/context-policy'
import type { DetailsPageMeta } from '@/lib/navigation-registry'

import { cn } from '@/lib/utils'
import { ConnectionIcon } from '@/components/icons/ConnectionIcon'

import {
  SettingsSection,
  SettingsCard,
  SettingsRow,
  SettingsMenuSelectRow,
  SettingsToggle,
} from '@/components/settings'
import { useOnboarding } from '@/hooks/useOnboarding'
import { usePerformanceSettings } from './usePerformanceSettings'
import { useImageSettings } from './useImageSettings'
import { useConnectionRename } from './useConnectionRename'
import { UtilityModelSettings } from './UtilityModelSettings'
import { ImageGenerationModelSetting } from './ImageGenerationModelSetting'
import { OnboardingWizard, type ApiSetupMethod } from '@/components/onboarding'
import { InlineRename } from './InlineRename'
import { useAppShellContext } from '@/context/AppShellContext'
import type { ModelDefinition } from '@config/models'
import { resolveMidStreamBehavior, type CustomEndpointApi, type MidStreamBehavior } from '@config/llm-connections'
import { toast } from '@phaneris/ui/ui/toast'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'ai',
}

// ============================================
// Credential Health Warning Banner
// ============================================

/** Get user-friendly message for credential health issue */
function getHealthIssueMessage(issue: CredentialHealthIssue, t: (key: string) => string): string {
  switch (issue.type) {
    case 'file_corrupted':
      return t("settings.ai.credentialCorrupted")
    case 'decryption_failed':
      return t("settings.ai.credentialOtherMachine")
    case 'no_default_credentials':
      return t("settings.ai.credentialNotFound")
    default:
      return issue.message || 'Credential issue detected.'
  }
}

interface CredentialHealthBannerProps {
  issues: CredentialHealthIssue[]
  onReauthenticate: () => void
}

function CredentialHealthBanner({ issues, onReauthenticate }: CredentialHealthBannerProps) {
  const { t } = useTranslation()
  if (issues.length === 0) return null

  return (
    <div className="rounded-lg border border-info/30 bg-info/10 p-4 mb-6">
      <div className="flex items-start gap-3">
        <AlertTriangle className="h-5 w-5 text-info flex-shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <h4 className="text-body font-medium text-info-text">
            {t("settings.ai.credentialIssue")}
          </h4>
          <p className="mt-1 text-body text-info-text">
            {getHealthIssueMessage(issues[0], t)}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={onReauthenticate}
          className="flex-shrink-0 border-info/30 text-info-text hover:bg-info/10"
        >
          {t("settings.ai.reAuthenticate")}
        </Button>
      </div>
    </div>
  )
}

// ============================================
// Pi Auth Provider Display Names
// ============================================

// ============================================
// Connection Row Component
// ============================================

type ValidationState = 'idle' | 'validating' | 'success' | 'error'

interface ConnectionRowProps {
  connection: LlmConnectionWithStatus
  usedForImages?: boolean
  confirmingDelete: boolean
  onConfirmingDeleteChange: (confirm: boolean) => void
  onRenameClick: () => void
  onDelete: () => void
  onSetDefault: () => void
  onValidate: () => void
  onReauthenticate: () => void
  onEdit: () => void
  onSetMidStreamBehavior: (behavior: MidStreamBehavior) => void
  validationState: ValidationState
  validationError?: string
  /** True when another OAuth connection resolves to the same Anthropic account (issue #838) */
  isDuplicateAccount?: boolean
}

function ConnectionRow({
  connection, usedForImages, confirmingDelete, onConfirmingDeleteChange, onRenameClick, onDelete,
  onSetDefault, onValidate, onReauthenticate, onEdit, onSetMidStreamBehavior,
  validationState, validationError, isDuplicateAccount,
}: ConnectionRowProps) {
  const { t } = useTranslation()

  const imageUnderstanding = connectionImageUnderstanding(connection)
  const needsChatModel = (connection.providerType === 'pi_compat' || !!connection.accountCatalogId) && !connection.defaultModel && !connection.models?.length
  const imageOutput = connection.providerType === 'pi_compat'
    ? usedForImages || !!connection.customEndpoint?.imageModelIds?.length || !!knownImageBase(connection.baseUrl)
    : supportsNativeImageGeneration(connection)
  const capabilities = [
    needsChatModel ? (imageOutput ? null : t("apiSetup.noChatModels")) : t("settings.ai.capabilityChat"),
    imageUnderstanding === 'all' ? t("settings.ai.capabilityImageInput") : imageUnderstanding === 'some' ? t("settings.ai.capabilityImageInputSome") : null,
    imageOutput ? t("settings.ai.capabilityImageGeneration") : null,
  ].filter(Boolean)
  const identity = connection.authType === 'oauth' && connection.oauthAccountEmail
    ? [connection.oauthAccountEmail, connection.oauthOrganizationName].filter(Boolean).join(' · ') : null
  const validation = validationState === 'validating' ? t("settings.ai.validating")
    : validationState === 'success' ? t("settings.ai.connectionValid")
    : validationState === 'error' ? validationError || t("settings.ai.validationFailed")
    : !connection.isAuthenticated ? t("settings.ai.notAuthenticated") : null

  return (
    <div data-connection-slug={connection.slug} className="flex flex-wrap items-center gap-3 py-3.5">
      <ConnectionIcon connection={connection} size={24} />
      <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 @max-[480px]/settings-page:flex @max-[480px]/settings-page:flex-wrap">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 @max-[480px]/settings-page:contents">
          <span className="text-body font-medium text-text-primary">{connection.name}</span>
          {(connection.isDefault || usedForImages) && <div className="order-1 flex flex-wrap gap-1.5">
            {connection.isDefault && (
              <span className="rounded-shape-sm bg-accent/10 px-1.5 py-0.5 text-meta font-medium text-accent-text">
                {t('settings.ai.defaultConversationUse')}
              </span>
            )}
            {usedForImages && (
              <span className="rounded-shape-sm bg-muted px-1.5 py-0.5 text-meta font-medium text-text-secondary">
                {t('settings.ai.imageGenerationUse')}
              </span>
            )}
          </div>}
        </div>
        <span className="col-start-2 row-span-2 row-start-1 text-label text-text-secondary">
          {connection.authType === 'oauth' ? t('settings.ai.authSubscription') : t('settings.ai.authApiKey')}
        </span>
        <div className="order-2 basis-full space-y-0.5 text-label text-text-secondary">
          {identity && <p>{identity}</p>}
          {isDuplicateAccount && <p className="text-info-text">{t('settings.ai.duplicateAccount')}</p>}
          <p>{capabilities.join(' · ')}</p>
          {validation && (
            <p role="status" className={cn('flex items-start gap-1.5 text-label',
              validationState === 'validating' ? 'text-text-secondary'
                : validationState === 'success' ? 'text-success-text' : 'text-destructive-text')}>
              {validationState === 'validating' ? <Spinner /> : validationState === 'success'
                ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
                : <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />}
              {validation}
            </p>
          )}
        </div>
      </div>
      <SettingsActionMenu
        label={connection.name}
        confirmation={confirmingDelete ? {
          action: t('common.delete'),
          description: t('settings.ai.deleteConnectionConfirm', { name: connection.name }),
          onCancel: () => onConfirmingDeleteChange(false),
          onConfirm: onDelete,
        } : null}
      >
        {!connection.isDefault && (
          <StyledDropdownMenuItem onClick={onSetDefault}>
            <Star />{t('settings.ai.setAsDefault')}
          </StyledDropdownMenuItem>
        )}
        <StyledDropdownMenuItem onClick={onRenameClick}>
          <Pencil />{t('common.rename')}
        </StyledDropdownMenuItem>
        {connection.authType === 'oauth' ? (
          <StyledDropdownMenuItem onClick={onReauthenticate}>
            <RefreshCcw />{t('settings.ai.reAuthenticate')}
          </StyledDropdownMenuItem>
        ) : (
          <StyledDropdownMenuItem onClick={onEdit}>
            <Settings2 />{t('common.edit')}
          </StyledDropdownMenuItem>
        )}
        <StyledDropdownMenuItem onClick={onValidate} disabled={validationState === 'validating'}>
          <CheckCircle2 />{t('settings.ai.validateConnection')}
        </StyledDropdownMenuItem>
        <StyledDropdownMenuSeparator />
        <DropdownMenuRadioGroup className="[&_[data-checked]]:font-medium [&_[data-checked]]:text-accent-text"
          value={resolveMidStreamBehavior(connection)} onValueChange={onSetMidStreamBehavior}
          aria-label={t('settings.ai.midStream.title')}>
          <div aria-hidden="true" className="px-2 py-1 text-meta font-medium text-text-secondary">{t('settings.ai.midStream.title')}</div>
          <DropdownMenuRadioItem value="steer" closeOnClick>{t('settings.ai.midStream.steer')}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="queue" closeOnClick>{t('settings.ai.midStream.queue')}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <StyledDropdownMenuSeparator />
        <StyledDropdownMenuItem variant="destructive" onClick={() => onConfirmingDeleteChange(true)}>
          <Trash2 />{t('common.delete')}
        </StyledDropdownMenuItem>
      </SettingsActionMenu>
    </div>
  )
}

// ============================================
// Helpers
// ============================================

/** Map a connection's provider type to the corresponding API key setup method. */
function getApiKeyMethodForConnection(conn: LlmConnectionWithStatus): ApiSetupMethod {
  const provider = conn.providerType || conn.type
  if (provider === 'pi' || provider === 'pi_compat') return 'pi_api_key'
  return 'anthropic_api_key'
}

// ============================================
// Main Component
// ============================================

export default function AiSettingsPage() {
  const { t, i18n } = useTranslation()
  const { llmConnections, refreshLlmConnections, activeWorkspaceId, workspaces } = useAppShellContext()

  const imageSettings = useImageSettings(llmConnections)
  const { imageStatus } = imageSettings

  // API Setup overlay state
  const [showApiSetup, setShowApiSetup] = useState(false)
  const [editingConnectionSlug, setEditingConnectionSlug] = useState<string | null>(null)
  const [isDirectEdit, setIsDirectEdit] = useState(false)
  const [editInitialValues, setEditInitialValues] = useState<{
    apiKey?: string
    baseUrl?: string
    connectionDefaultModel?: string
    utilityModel?: string
    imageModelIds?: string[]
    activePreset?: string
    models?: string[]
    customApi?: CustomEndpointApi
  } | undefined>(undefined)

  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings | null>(null)
  const [workspaceLoadError, setWorkspaceLoadError] = useState(false)
  const activeWorkspace = workspaces.find(workspace => workspace.id === activeWorkspaceId)
  useEffect(() => {
    let cancelled = false
    setWorkspaceSettings(null); setWorkspaceLoadError(false)
    if (activeWorkspaceId) window.electronAPI.getWorkspaceSettings(activeWorkspaceId).then(settings => {
      if (!cancelled) { setWorkspaceSettings(settings); setWorkspaceLoadError(!settings) }
    }).catch(() => { if (!cancelled) setWorkspaceLoadError(true) })
    return () => { cancelled = true }
  }, [activeWorkspaceId, llmConnections])

  const {
    extendedPromptCache,
    savingExtendedCache,
    promptCacheWarming,
    savingCacheWarming,
    contextPolicy,
    savingContextPolicy,
    handleExtendedPromptCacheChange,
    handlePromptCacheWarmingChange,
    handleContextPolicyChange,
  } = usePerformanceSettings(activeWorkspaceId)

  // Default settings state (app-level)
  const [defaultThinking, setDefaultThinking] = useState<ThinkingLevel>(DEFAULT_THINKING_LEVEL)
  const contextPolicyOptions = [
    { value: 'compact', label: t("settings.ai.context.autoCompact"), description: t("settings.ai.context.autoCompactDesc") },
    { value: 'handoff', label: t("settings.ai.context.autoHandoff"), description: t("settings.ai.context.autoHandoffDesc") },
    { value: 'manual', label: t("settings.ai.context.manual"), description: t("settings.ai.context.manualDesc") },
  ]

  const {
    renameDialogOpen,
    setRenameDialogOpen,
    renamingConnection,
    renameValue,
    setRenameValue,
    handleRenameClick,
    handleRenameSubmit,
  } = useConnectionRename(refreshLlmConnections)
  const [deletingSlug, setDeletingSlug] = useState<string | null>(null)

  // Validation state per connection
  const [validationStates, setValidationStates] = useState<Record<string, {
    state: ValidationState
    error?: string
  }>>({})

  // Credential health state (for startup warning banner)
  const [credentialHealthIssues, setCredentialHealthIssues] = useState<CredentialHealthIssue[]>([])

  // Load workspaces, default settings, and credential health
  useEffect(() => {
    const load = async () => {
      if (!window.electronAPI) return
      try {
        const defaultThinkingLevel = await window.electronAPI.getDefaultThinkingLevel()
        setDefaultThinking(defaultThinkingLevel)

        // Check credential health for potential issues (corruption, machine migration)
        const health = await window.electronAPI.getCredentialHealth()
        if (!health.healthy) {
          setCredentialHealthIssues(health.issues)
        }
      } catch (error) {
        console.error('Failed to load settings:', error)
      }
    }
    load()
  }, [activeWorkspaceId])

  const openApiSetup = useCallback((connectionSlug?: string) => {
    setEditingConnectionSlug(connectionSlug || null)
    setShowApiSetup(true)
  }, [])

  const closeApiSetup = useCallback(() => {
    setShowApiSetup(false)
    setEditingConnectionSlug(null)
    setIsDirectEdit(false)
    setEditInitialValues(undefined)
  }, [])

  // Derive existing slugs for unique slug generation
  const existingSlugs = useMemo(
    () => new Set(llmConnections.map(c => c.slug)),
    [llmConnections],
  )

  // OnboardingWizard hook for editing API connection
  const apiSetupOnboarding = useOnboarding({
    initialStep: 'provider-select',
    onConfigSaved: refreshLlmConnections,
    onComplete: () => {
      closeApiSetup()
      refreshLlmConnections?.()
      apiSetupOnboarding.reset()
    },
    onDismiss: () => {
      closeApiSetup()
      apiSetupOnboarding.reset()
    },
    editingSlug: editingConnectionSlug,
    existingSlugs,
  })

  const handleApiSetupFinish = useCallback(() => {
    closeApiSetup()
    refreshLlmConnections?.()
    apiSetupOnboarding.reset()
    // Clear any credential health issues after successful re-authentication
    setCredentialHealthIssues([])
    setIsDirectEdit(false)
    setEditInitialValues(undefined)
  }, [closeApiSetup, refreshLlmConnections, apiSetupOnboarding])

  // Handler for closing the modal via X button or Escape - resets state and cancels OAuth
  const handleCloseApiSetup = useCallback(() => {
    closeApiSetup()
    apiSetupOnboarding.reset()
    setIsDirectEdit(false)
    setEditInitialValues(undefined)
  }, [closeApiSetup, apiSetupOnboarding])

  // Handler for re-authenticate button in credential health banner
  const handleReauthenticate = useCallback(() => {
    // Open API setup for the default connection (or first connection if available)
    const defaultConn = llmConnections.find(c => c.isDefault) || llmConnections[0]
    if (defaultConn) {
      openApiSetup(defaultConn.slug)
    } else {
      openApiSetup()
    }
  }, [llmConnections, openApiSetup])

  const handleReauthenticateConnection = useCallback((connection: LlmConnectionWithStatus) => {
    openApiSetup(connection.slug)
    apiSetupOnboarding.reset()

    if (connection.authType === 'oauth') {
      const piAuth = connection.piAuthProvider
      let method: ApiSetupMethod
      if (connection.providerType === 'pi') {
        if (piAuth === 'github-copilot') method = 'pi_copilot_oauth'
        else if (piAuth === 'chatgpt-plus') method = 'pi_chatgpt_oauth'
        else if (piAuth === 'grok-x') method = 'pi_xai_oauth'
        else if (piAuth === 'openrouter') method = 'pi_openrouter_oauth'
        else if (piAuth === 'kimi-coding') method = 'pi_kimi_oauth'
        else if (piAuth === 'radius') method = 'pi_radius_oauth'
        else method = 'pi_chatgpt_oauth'
      } else {
        method = 'claude_oauth'
      }
      apiSetupOnboarding.handleStartOAuth(method, connection.slug)
    }
  }, [apiSetupOnboarding, openApiSetup])

  const handleEditConnection = useCallback(async (connection: LlmConnectionWithStatus) => {
    // Fetch stored API key (best-effort — if IPC not available yet, skip pre-fill)
    let apiKey: string | undefined
    try {
      apiKey = (await window.electronAPI.getLlmConnectionApiKey(connection.slug)) ?? undefined
    } catch {
      // IPC method may not exist if app wasn't restarted after code change
    }

    // Set initial values before opening overlay so ApiKeyInput mounts with them
    const modelIds = connection.models
      ?.map((m: string | ModelDefinition) => typeof m === 'string' ? m : m.id)
      .filter(Boolean)

    const isCustomEndpointConnection = !!connection.customEndpoint && !!connection.baseUrl?.trim()

    setEditInitialValues({
      apiKey,
      baseUrl: connection.baseUrl,
      connectionDefaultModel: connection.defaultModel,
      utilityModel: connection.utilityModel,
      imageModelIds: connection.customEndpoint?.imageModelIds,
      activePreset: isCustomEndpointConnection
        ? connection.brandId === 'agnes' && knownImageBase(connection.baseUrl) === 'agnes' ? 'agnes' : 'custom'
        : (connection.piAuthProvider || undefined),
      models: modelIds,
      customApi: connection.customEndpoint?.api,
    })

    // Open overlay and jump directly to credentials step (no reset — jumpToCredentials sets state)
    openApiSetup(connection.slug)
    setIsDirectEdit(true)
    const method = getApiKeyMethodForConnection(connection)
    apiSetupOnboarding.jumpToCredentials(method)
  }, [apiSetupOnboarding, openApiSetup])

  const handleDeleteConnection = useCallback(async (slug: string) => {
    if (!window.electronAPI) return
    try {
      const result = await window.electronAPI.deleteLlmConnection(slug)
      if (result.success) {
        refreshLlmConnections?.()
      } else {
        console.error('Failed to delete connection:', result.error)
      }
    } catch (error) {
      console.error('Failed to delete connection:', error)
    }
  }, [refreshLlmConnections])

  const handleValidateConnection = useCallback(async (slug: string) => {
    if (!window.electronAPI) return

    // Set validating state
    setValidationStates(prev => ({ ...prev, [slug]: { state: 'validating' } }))

    try {
      const result = await window.electronAPI.testLlmConnection(slug)

      if (result.success) {
        setValidationStates(prev => ({ ...prev, [slug]: { state: 'success' } }))
      } else {
        setValidationStates(prev => ({
          ...prev,
          [slug]: { state: 'error', error: result.error }
        }))

      }
    } catch (error) {
      setValidationStates(prev => ({
        ...prev,
        [slug]: { state: 'error', error: t("settings.ai.validationFailed") }
      }))

    }
  }, [t])

  const handleSetDefaultConnection = useCallback(async (slug: string) => {
    if (!window.electronAPI) return
    try {
      const result = await window.electronAPI.setDefaultLlmConnection(slug)
      if (result.success) {
        refreshLlmConnections?.()
      } else {
        console.error('Failed to set default connection:', result.error)
      }
    } catch (error) {
      console.error('Failed to set default connection:', error)
    }
  }, [refreshLlmConnections])

  // Update a connection's mid-stream send behavior (steer vs queue).
  // Uses the same saveLlmConnection RPC as other connection edits.
  const handleSetMidStreamBehavior = useCallback(async (
    connection: LlmConnectionWithStatus,
    behavior: MidStreamBehavior,
  ) => {
    if (!window.electronAPI) return
    if (resolveMidStreamBehavior(connection) === behavior) return
    try {
      const updated = { ...connection, midStreamBehavior: behavior }
      const { isAuthenticated: _a, authError: _b, isDefault: _c, ...connectionData } = updated
      const result = await window.electronAPI.saveLlmConnection(connectionData as import('../../../shared/types').LlmConnection)
      if (result.success) {
        refreshLlmConnections?.()
      } else {
        console.error('Failed to update mid-stream behavior:', result.error)
        toast.error(t('settings.ai.midStream.updateFailed'))
      }
    } catch (error) {
      console.error('Failed to update mid-stream behavior:', error)
      toast.error(t('settings.ai.midStream.updateFailed'))
    }
  }, [refreshLlmConnections, t])

  // Get the default connection for display
  const defaultConnection = useMemo(() => {
    return llmConnections.find(c => c.isDefault)
  }, [llmConnections])

  // Anthropic account UUIDs that resolve from 2+ connections (issue #838).
  // Surfaces a warning when several Claude connections share one account/quota.
  const duplicateAccountUuids = useMemo(() => {
    const counts = new Map<string, number>()
    for (const conn of llmConnections) {
      const uuid = conn.oauthAccountUuid
      if (uuid) counts.set(uuid, (counts.get(uuid) ?? 0) + 1)
    }
    return new Set([...counts].filter(([, n]) => n > 1).map(([uuid]) => uuid))
  }, [llmConnections])

  const defaultModel = defaultConnection?.defaultModel ?? ''

  // App-level default handlers
  const handleDefaultModelChange = useCallback(async (model: string) => {
    if (!window.electronAPI || !defaultConnection) return
    // Update defaultModel on the connection, then save the full connection
    const updated = { ...defaultConnection, defaultModel: model }
    // Remove status fields that aren't part of LlmConnection
    const { isAuthenticated: _a, authError: _b, isDefault: _c, ...connectionData } = updated
    await window.electronAPI.saveLlmConnection(connectionData as import('../../../shared/types').LlmConnection)
    await refreshLlmConnections()
  }, [defaultConnection, refreshLlmConnections])

  const handleDefaultThinkingChange = useCallback(async (level: ThinkingLevel) => {
    if (!window.electronAPI) return

    const previous = defaultThinking
    setDefaultThinking(level)

    try {
      const result = await window.electronAPI.setDefaultThinkingLevel(level)
      if (!result.success) {
        console.error('Failed to set default thinking level:', result.error)
        setDefaultThinking(previous)
      }
    } catch (error) {
      console.error('Failed to set default thinking level:', error)
      setDefaultThinking(previous)
    }
  }, [defaultThinking])

  return (
    <div className="h-full flex flex-col">
      <Dialog open={showApiSetup} onOpenChange={open => { if (!open) handleCloseApiSetup() }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto overscroll-contain sm:max-w-xl" aria-describedby={undefined}>
          <DialogTitle className="sr-only">{t('settings.ai.connections')}</DialogTitle>
          <OnboardingWizard embedded
            state={apiSetupOnboarding.state}
            onContinue={apiSetupOnboarding.handleContinue}
            onBack={isDirectEdit ? handleCloseApiSetup : apiSetupOnboarding.handleBack}
            onSelectProvider={apiSetupOnboarding.handleSelectProvider}
            onSelectApiSetupMethod={apiSetupOnboarding.handleSelectApiSetupMethod}
            onSubmitCredential={apiSetupOnboarding.handleSubmitCredential}
            onSubmitLocalModel={apiSetupOnboarding.handleSubmitLocalModel}
            onStartOAuth={apiSetupOnboarding.handleStartOAuth}
            onFinish={handleApiSetupFinish}
            isWaitingForCode={apiSetupOnboarding.isWaitingForCode}
            onSubmitAuthCode={apiSetupOnboarding.handleSubmitAuthCode}
            onCancelOAuth={apiSetupOnboarding.handleCancelOAuth}
            copilotDeviceCode={apiSetupOnboarding.copilotDeviceCode}
            editInitialValues={editInitialValues}
          />
        </DialogContent>
      </Dialog>
      <PanelHeader actions={<HeaderMenu route={routes.view.settings('ai')} />} />
      <div className="flex-1 min-h-0">
        <ScrollArea className="h-full" viewportClassName="mask-fade-y">
          <div className="settings-page-body">
            <SettingsHeading page="ai" />
            {/* Credential Health Warning Banner */}
            <CredentialHealthBanner
              issues={credentialHealthIssues}
              onReauthenticate={handleReauthenticate}
            />

            <div className="space-y-8">
              {/* Connections Management */}
              <div data-ai-settings-section="connections"><SettingsSection
                title={t('settings.ai.connections')}
                className="[&>.settings-section-heading]:items-center"
                action={<Button variant="outline" size="sm" className="text-label" onClick={() => openApiSetup()}>
                  {t('settings.ai.addConnection')}
                </Button>}
              >
                <SettingsCard className="overflow-visible">
                  {llmConnections.length === 0 ? (
                    <div className="px-4 py-6 text-center text-body text-text-secondary">
                      {t("settings.ai.noConnections")}
                    </div>
                  ) : (
                    [...llmConnections]
                      .sort((a, b) => {
                        if (a.isDefault && !b.isDefault) return -1
                        if (!a.isDefault && b.isDefault) return 1
                        return a.name.localeCompare(b.name)
                      })
                      .map((conn) => (
                        <InlineRename
                              key={conn.slug}
                              open={renameDialogOpen && renamingConnection?.slug === conn.slug}
                              onOpenChange={setRenameDialogOpen}
                              title={t("settings.ai.renameConnection")}
                              value={renameValue}
                              onValueChange={setRenameValue}
                              onSubmit={handleRenameSubmit}
                              placeholder={t("settings.ai.enterConnectionName")}
                        >
                            <ConnectionRow
                              connection={conn}
                              usedForImages={imageStatus?.effective?.connectionSlug === conn.slug}
                              confirmingDelete={deletingSlug === conn.slug}
                              onConfirmingDeleteChange={confirm => {
                                if (confirm) setRenameDialogOpen(false)
                                setDeletingSlug(confirm ? conn.slug : null)
                              }}
                              onRenameClick={() => { setDeletingSlug(null); handleRenameClick(conn) }}
                              onDelete={() => { setDeletingSlug(null); void handleDeleteConnection(conn.slug) }}
                              onSetDefault={() => handleSetDefaultConnection(conn.slug)}
                              onValidate={() => handleValidateConnection(conn.slug)}
                              onReauthenticate={() => handleReauthenticateConnection(conn)}
                              onEdit={() => handleEditConnection(conn)}
                              onSetMidStreamBehavior={(behavior) => handleSetMidStreamBehavior(conn, behavior)}
                              validationState={validationStates[conn.slug]?.state || 'idle'}
                              validationError={validationStates[conn.slug]?.error}
                              isDuplicateAccount={!!conn.oauthAccountUuid && duplicateAccountUuids.has(conn.oauthAccountUuid)}
                            />
                        </InlineRename>
                      ))
                  )}
                </SettingsCard>
              </SettingsSection></div>

              <div data-ai-settings-section="conversation">
              <SettingsSection title={t("settings.ai.defaultSection")}>
                <SettingsCard>
                  <SettingsMenuSelectRow
                    id="default-connection-select"
                    label={t("settings.ai.connection")}
                    value={defaultConnection?.slug || ''}
                    disabled={!llmConnections.length}
                    onValueChange={handleSetDefaultConnection}
                    options={llmConnections.map((conn) => ({
                      value: conn.slug,
                      label: conn.name,
                    }))}
                  />
                  <SettingsMenuSelectRow
                    label={t("settings.ai.model")}
                    controlWidth="long"
                    value={defaultModel}
                    disabled={!defaultConnection}
                    onValueChange={handleDefaultModelChange}
                    options={getModelOptionsForConnection(defaultConnection)}
                  />
                  <SettingsMenuSelectRow
                    label={t("settings.ai.thinking")}
                    controlWidth="short"
                    value={defaultThinking}
                    onValueChange={(v) => handleDefaultThinkingChange(v as ThinkingLevel)}
                    options={THINKING_LEVELS.map(({ id, nameKey }) => ({
                      value: id,
                      label: t(nameKey),
                    }))}
                  />
                  <SettingsMenuSelectRow
                    id="context-policy-select"
                    label={t("settings.ai.context.title")}
                    description={contextPolicyOptions.find(option => option.value === contextPolicy)?.description}
                    value={contextPolicy}
                    options={contextPolicyOptions}
                    disabled={savingContextPolicy}
                    onValueChange={value => void handleContextPolicyChange(value as ContextPolicy)}
                  />
                  <CompactionThresholdSetting disabled={contextPolicy !== 'compact'} />

                </SettingsCard>
                {activeWorkspace && (
                  <p className="text-label text-text-secondary" data-workspace-conversation-status>
                    {workspaceLoadError ? t("settings.ai.workspaceLoadFailed") : !workspaceSettings ? t("common.loading")
                      : workspaceSettings.defaultLlmConnection || workspaceSettings.model || workspaceSettings.thinkingLevel
                        ? t("settings.ai.workspaceOverrideStatus", { name: activeWorkspace.name })
                        : `${activeWorkspace.name} · ${t("settings.ai.workspaceInherited")}`}
                  </p>
                )}
              </SettingsSection></div>
              <UtilityModelSettings connections={llmConnections} onSaved={refreshLlmConnections} />
              <ImageGenerationModelSetting {...imageSettings} />
              <div data-ai-settings-section="cache">
                <SettingsSection title={t('settings.ai.cacheTitle')} description={t('settings.ai.cacheScope')}>
                  <SettingsCard>
                    <SettingsToggle
                      label={t("settings.ai.extendedPromptCache")}
                      description={t("settings.ai.extendedPromptCacheDesc")}
                      checked={extendedPromptCache}
                      disabled={savingExtendedCache}
                      onCheckedChange={handleExtendedPromptCacheChange}
                    />
                    <SettingsToggle
                      label={t("settings.ai.promptCacheWarming")}
                      description={t("settings.ai.promptCacheWarmingDesc")}
                      checked={promptCacheWarming}
                      disabled={savingCacheWarming}
                      onCheckedChange={handlePromptCacheWarmingChange}
                    />
                  </SettingsCard>
                </SettingsSection>
              </div>
            </div>
          </div>
        </ScrollArea>
      </div>
    </div>
  )
}
