import { RPC_CHANNELS, type LlmConnectionSetup } from '@phaneris/shared/protocol'
import { getLlmConnections, getLlmConnection, addLlmConnection, updateLlmConnection, deleteLlmConnection, getDefaultLlmConnection, setDefaultLlmConnection, touchLlmConnection } from '@phaneris/shared/config/connections';
import { isCompatProvider, getDefaultModelsForConnection, getDefaultModelForConnection, type LlmConnection, type LlmConnectionWithStatus, toBedrockNativeId, deriveBedrockRegionPrefix } from '@phaneris/shared/config';
import { getCredentialManager } from '@phaneris/shared/credentials'
import { knownImageBase } from '@phaneris/shared/config/image-generation'
import { commitConnectionSetup } from '../../domain/commit-connection-setup'
import type { CredentialId, StoredCredential } from '@phaneris/shared/credentials'
import {
  resolveSetupTestConnectionHint,
  fetchBackendModels,
  testBackendConnection,
  validateStoredBackendConnection,
  type AgentProvider,
} from '@phaneris/shared/agent/backend'
import { getModelRefreshService } from '@phaneris/server-core/model-fetchers'
import { parseTestConnectionError, createBuiltInConnection, validateModelList, piAuthProviderDisplayName, validateSetupTestInput, setupTestRequiresApiKey, resolveConnectionTransport, resolveSetupTestApiKey, maskApiKey, isMaskedApiKey } from '@phaneris/server-core/domain'
import { getWorkspaceOrThrow, buildBackendHostRuntimeContext } from '@phaneris/server-core/handlers'
import { pushTyped, type RpcServer } from '@phaneris/server-core/transport'
import type { HandlerDeps } from '../handler-deps'
import { randomUUID } from 'node:crypto'
import { CLIENT_OPEN_EXTERNAL } from '@phaneris/server-core/transport'
// The Pi SDK lazily loads its OAuth flow modules through a bundler-opaque
// dynamic import that reads `import.meta.url`. esbuild's CJS output (electron
// main) replaces `import.meta.url` with an empty object, so the lazy load
// throws "Cannot read properties of undefined (reading 'endsWith')" on every
// SDK OAuth login (grok-x, kimi-coding, openrouter). Register the flows
// statically — the SDK's sanctioned path for bundled runtimes.
import { registerBunOAuthFlows } from '@earendil-works/pi-ai/bun-oauth'

registerBunOAuthFlows()

// Local OAuth state
let copilotOAuthAbort: AbortController | null = null

// Pending headless manual-code prompts for the unified Pi OAuth flows.
// Keyed by `${clientId}:${connectionSlug}`; resolved by `pi:submitOAuthCode`.
const pendingManualOAuthCodes = new Map<string, {
  resolve: (code: string) => void
  reject: (err: Error) => void
}>()

export const HANDLED_CHANNELS = [
  RPC_CHANNELS.llmConnections.LIST,
  RPC_CHANNELS.llmConnections.LIST_WITH_STATUS,
  RPC_CHANNELS.llmConnections.GET,
  RPC_CHANNELS.llmConnections.GET_API_KEY,
  RPC_CHANNELS.llmConnections.SAVE,
  RPC_CHANNELS.llmConnections.DELETE,
  RPC_CHANNELS.llmConnections.TEST,
  RPC_CHANNELS.llmConnections.SET_DEFAULT,
  RPC_CHANNELS.llmConnections.SET_WORKSPACE_DEFAULT,
  RPC_CHANNELS.llmConnections.REFRESH_MODELS,
  RPC_CHANNELS.chatgpt.START_OAUTH,
  RPC_CHANNELS.chatgpt.COMPLETE_OAUTH,
  RPC_CHANNELS.chatgpt.CANCEL_OAUTH,
  RPC_CHANNELS.chatgpt.GET_AUTH_STATUS,
  RPC_CHANNELS.chatgpt.LOGOUT,
  RPC_CHANNELS.copilot.START_OAUTH,
  RPC_CHANNELS.copilot.CANCEL_OAUTH,
  RPC_CHANNELS.copilot.GET_AUTH_STATUS,
  RPC_CHANNELS.copilot.LOGOUT,
  RPC_CHANNELS.settings.SETUP_LLM_CONNECTION,
  RPC_CHANNELS.settings.TEST_LLM_CONNECTION_SETUP,
  RPC_CHANNELS.pi.START_OAUTH,
  RPC_CHANNELS.pi.SUBMIT_OAUTH_CODE,
  RPC_CHANNELS.pi.CANCEL_OAUTH,
  RPC_CHANNELS.pi.GET_API_KEY_PROVIDERS,
  RPC_CHANNELS.pi.GET_PROVIDER_BASE_URL,
  RPC_CHANNELS.pi.GET_PROVIDER_MODELS,
] as const

function normalizeImageModels(endpoint: LlmConnection['customEndpoint']) {
  if (endpoint?.imageModelIds === undefined) return endpoint
  const ids = endpoint.imageModelIds
  if (endpoint.api !== 'openai-completions' || !Array.isArray(ids)
    || ids.some(id => typeof id !== 'string' || !id.trim() || id.trim().length > 256)) {
    throw new Error('Invalid Images API model IDs.')
  }
  return { ...endpoint, imageModelIds: [...new Set(ids.map(id => id.trim()))] }
}

export function registerLlmConnectionsHandlers(server: RpcServer, deps: HandlerDeps): void {
  const { sessionManager } = deps

  // Fire-and-forget model-list refresh after a credential change (setup, re-auth,
  // validation). Re-auth can switch to an account with different model
  // entitlements, so the cached list from the previous account must be replaced
  // (#820). Never throws into the caller — a failed refresh must not fail the
  // credential flow that triggered it.
  const refreshModelsInBackground = (slug: string, context: string) => {
    try {
      getModelRefreshService().refreshNow(slug).catch(err => {
        deps.platform.logger?.warn(`Model refresh after ${context} failed for ${slug}: ${err instanceof Error ? err.message : err}`)
      })
    } catch (err) {
      deps.platform.logger?.warn(`Model refresh service unavailable after ${context} for ${slug}: ${err instanceof Error ? err.message : err}`)
    }
  }

  // Unified handler for LLM connection setup
  async function setupConnection(setup: LlmConnectionSetup, radiusLogin?: { credential: StoredCredential; signal: AbortSignal }): Promise<{ success: boolean; error?: string }> {
    try {
      if (setup.customEndpoint?.api === 'openai-responses') {
        return {
          success: false,
          error: 'OpenAI Responses is no longer available for custom endpoints. Choose OpenAI Compatible instead.',
        }
      }
      if (setup.customEndpoint) setup.customEndpoint = normalizeImageModels(setup.customEndpoint)
      const manager = getCredentialManager()

      // Resolve the transport before the connection exists: a brand new
      // connection seeds its model list from the provider it will be stored as.
      const existing = getLlmConnection(setup.slug)
      const transport = resolveConnectionTransport({
        baseUrl: setup.baseUrl,
        customEndpoint: setup.customEndpoint,
        credential: setup.credential,
        current: existing ?? undefined,
      })

      // Ensure connection exists in config
      let connection = existing
      let isNewConnection = false
      if (!connection) {
        // Reauth guard: if updateOnly is set, the connection must already exist.
        // Clean up any orphaned credentials from a preceding OAuth flow.
        if (setup.updateOnly) {
          await manager.deleteLlmCredentials(setup.slug).catch(() => {})
          deps.platform.logger?.warn(`[SETUP_LLM_CONNECTION] updateOnly rejected for missing slug: ${setup.slug}`)
          return { success: false, error: 'Connection not found. Cannot re-authenticate a non-existent connection.' }
        }
        // Create connection with appropriate defaults based on slug
        if (setup.create) {
          const name = setup.create.name.trim()
          if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(setup.slug)) return { success: false, error: 'A valid connection name and slug are required.' }
          connection = { slug: setup.slug, name, providerType: transport?.providerType ?? 'pi',
            authType: transport?.authType ?? 'api_key', createdAt: Date.now() }
        } else {
          connection = createBuiltInConnection(setup.slug, transport?.providerType)
        }
        isNewConnection = true
      }

      const updates: Partial<LlmConnection> = {}
      if (setup.piAuthProvider && setup.create && !transport) updates.providerType = 'pi'
      const modelSourceChanged = !!existing && (
        (transport && transport.providerType !== existing.providerType)
        || (setup.piAuthProvider !== undefined && setup.piAuthProvider !== existing.piAuthProvider)
        || (!!setup.customEndpoint && (
          setup.customEndpoint.api !== existing.customEndpoint?.api
          || setup.baseUrl?.trim() !== existing.baseUrl?.trim()
        ))
      )
      if (modelSourceChanged) {
        updates.accountCatalogId = undefined
        updates.models = []
        updates.defaultModel = undefined
        updates.utilityModel = undefined
      }
      if (setup.baseUrl !== undefined) {
        // Persisted for the edit form and for custom endpoints. It is *not*
        // what decides the provider type — see resolveConnectionTransport().
        updates.baseUrl = setup.baseUrl?.trim() || undefined
      }

      if (transport) {
        updates.providerType = transport.providerType
        updates.authType = transport.authType
        // Explicitly clears the protocol for connections that stop being custom
        // endpoints (undefined means "clear" in updateLlmConnection for this
        // field, same as utilityModel).
        updates.customEndpoint = transport.customEndpoint
        if (transport.piAuthProvider !== undefined) updates.piAuthProvider = transport.piAuthProvider
        if (transport.name !== undefined) updates.name = transport.name

        // Brand-name override on first setup only (user-renamed connections aren't clobbered on re-save).
        if (isNewConnection && !setup.create && transport.providerType === 'pi_compat' && updates.name === undefined) {
          if (knownImageBase(setup.baseUrl) === 'agnes') {
            updates.name = 'Agnes AI'
          } else if (setup.baseUrl?.toLowerCase().includes('manifest.build')) {
            updates.name = 'Manifest'
          } else if (setup.defaultModel) {
            // Custom endpoint: name the connection after the chosen model
            // instead of the generic template default, so the list is
            // recognizable without manual renaming.
            updates.name = setup.defaultModel
          }
        }
      }
      const isCustomEndpointCompat = transport?.providerType === 'pi_compat'

      if (setup.defaultModel !== undefined) {
        updates.defaultModel = setup.defaultModel ?? undefined
      }
      if (setup.utilityModel !== undefined) {
        updates.utilityModel = setup.utilityModel ?? undefined
      }
      if (setup.models !== undefined) {
        updates.models = setup.models ?? undefined
      }
      if (setup.modelSelectionMode !== undefined) {
        updates.modelSelectionMode = setup.modelSelectionMode
      }

      // Pi API key flow: set piAuthProvider from setup data (e.g. 'anthropic', 'google', 'openai').
      // Skip when custom endpoint protocol is driving routing.
      if (setup.piAuthProvider && !isCustomEndpointCompat) {
        updates.piAuthProvider = setup.piAuthProvider
        // Update connection name to show the actual provider (e.g. "Phaneris Backend (Google AI Studio)")
        const providerName = piAuthProviderDisplayName(setup.piAuthProvider)
        if (providerName && !setup.create) {
          updates.name = `Phaneris Backend (${providerName})`
        }
        // Seed the provider's own catalog when the user didn't pick models.
        // A base URL is no longer a signal of anything here: native providers
        // have one, and the presets prefill it.
        if (!setup.models?.length && (isNewConnection || modelSourceChanged || !connection.models?.length)) {
          updates.models = getDefaultModelsForConnection('pi', setup.piAuthProvider)
          updates.defaultModel = setup.defaultModel ?? getDefaultModelForConnection('pi', setup.piAuthProvider)
          updates.modelSelectionMode ??= 'automaticallySyncedFromProvider'
        }
      }

      // Pi+Bedrock auth method override — set authType for IAM or environment auth.
      // providerType stays 'pi' (Bedrock routes through Pi SDK).
      if (setup.bedrockAuthMethod) {
        updates.authType = setup.bedrockAuthMethod
      }

      // Resolved Anthropic OAuth identity (issue #838). Threaded through SETUP so
      // it persists on both the new-connection path (addLlmConnection) and the
      // re-auth path (updateLlmConnection) via the shared pendingConnection/updates
      // flow below. Fail-soft: only stamp when at least one identity block arrived.
      const oauthIdentity = setup.oauthIdentity
      if (oauthIdentity?.account || oauthIdentity?.organization) {
        // Set only fields that are actually present, so `updates` never carries an
        // explicit `undefined` (matches the guarded-assignment style used above and
        // keeps the update intent clean). Missing sub-fields are simply not touched;
        // on re-auth the storage allowlist then preserves any prior value.
        if (oauthIdentity.account?.uuid) updates.oauthAccountUuid = oauthIdentity.account.uuid
        if (oauthIdentity.account?.emailAddress) updates.oauthAccountEmail = oauthIdentity.account.emailAddress
        if (oauthIdentity.organization?.uuid) updates.oauthOrganizationUuid = oauthIdentity.organization.uuid
        if (oauthIdentity.organization?.name) updates.oauthOrganizationName = oauthIdentity.organization.name
        updates.oauthProfileVerifiedAt = Date.now()
      }

      const effectiveProviderType = updates.providerType ?? connection.providerType
      if (effectiveProviderType === 'pi') {
        const isBedrockPi = (updates.piAuthProvider ?? connection.piAuthProvider) === 'amazon-bedrock'
        // For Pi+Bedrock, normalize bare Anthropic IDs to Bedrock-native before adding pi/ prefix
        // so that resolvePiModel() can find them in the amazon-bedrock registry.
        // Use the configured AWS region to select the correct inference profile prefix (us/eu).
        const regionPrefix = isBedrockPi ? deriveBedrockRegionPrefix(setup.awsRegion) : undefined
        const toPiModelId = (id: string) => {
          const bare = id.startsWith('pi/') ? id.slice(3) : id
          const normalized = isBedrockPi ? toBedrockNativeId(bare, regionPrefix) : bare
          return `pi/${normalized}`
        }
        if (updates.models) {
          updates.models = updates.models.map(m => typeof m === 'string' ? toPiModelId(m) : { ...m, id: toPiModelId(m.id) })
        }
        if (updates.defaultModel) {
          updates.defaultModel = toPiModelId(updates.defaultModel)
        }
        if (updates.utilityModel) {
          updates.utilityModel = toPiModelId(updates.utilityModel)
        }
      }

      const pendingConnection: LlmConnection = {
        ...connection,
        ...updates,
      }

      const radiusAccount = pendingConnection.providerType === 'pi' && pendingConnection.piAuthProvider === 'radius'
      if (radiusLogin && (!radiusAccount || pendingConnection.authType !== 'oauth')) {
        return { success: false, error: 'The selected Radius connection changed during sign-in' }
      }
      if (radiusAccount) {
        const credentials = pendingConnection.authType === 'oauth'
          ? { oauthAccessToken: radiusLogin?.credential.value ?? (await manager.getLlmOAuth(setup.slug))?.accessToken }
          : { apiKey: (setup.credential && !isMaskedApiKey(setup.credential) ? setup.credential : await manager.getLlmApiKey(setup.slug)) ?? undefined }
        const catalog = await fetchBackendModels({ connection: pendingConnection, credentials,
          hostRuntime: buildBackendHostRuntimeContext(deps.platform) })
        const ids = new Set(catalog.models.map(model => model.id))
        const currentDefault = pendingConnection.defaultModel
        const accountCatalogId = radiusLogin || (setup.credential && !isMaskedApiKey(setup.credential))
          ? randomUUID() : pendingConnection.accountCatalogId ?? randomUUID()
        const accountModels: Partial<LlmConnection> = { models: catalog.models, accountCatalogId,
          modelSelectionMode: 'automaticallySyncedFromProvider',
          defaultModel: currentDefault && ids.has(currentDefault) ? currentDefault : catalog.serverDefault ?? catalog.models[0]?.id,
          utilityModel: pendingConnection.utilityModel && ids.has(pendingConnection.utilityModel) ? pendingConnection.utilityModel : undefined }
        Object.assign(pendingConnection, accountModels)
        Object.assign(updates, accountModels)
      }

      if (isCompatProvider(pendingConnection.providerType) && !pendingConnection.modelSelectionMode) {
        pendingConnection.modelSelectionMode = 'automaticallySyncedFromProvider'
        updates.modelSelectionMode = 'automaticallySyncedFromProvider'
      }

      // Custom endpoints may expose OpenAI/Anthropic/Ollama model-list APIs.
      // Direct setup callers may omit discovery. An explicit list (including
      // an empty one) is the wizard's discovery result or the user's choice.
      if (isCompatProvider(pendingConnection.providerType) && (!pendingConnection.defaultModel || setup.create) && setup.models == null) {
        const isMaskedCredential = isMaskedApiKey(setup.credential)
        const apiKey = setup.credential && !isMaskedCredential
          ? setup.credential
          : await manager.getLlmApiKey(setup.slug) ?? undefined
        try {
          const discovered = await fetchBackendModels({
            connection: pendingConnection,
            credentials: { apiKey },
            hostRuntime: buildBackendHostRuntimeContext(deps.platform),
          })
          if (discovered.models.length > 0) {
            const defaultModel = discovered.serverDefault ?? discovered.models[0]!.id
            pendingConnection.models = discovered.models
            pendingConnection.defaultModel = defaultModel
            pendingConnection.modelSelectionMode = 'automaticallySyncedFromProvider'
            updates.models = discovered.models
            updates.defaultModel = defaultModel
            updates.modelSelectionMode = 'automaticallySyncedFromProvider'
          }
        } catch (error) {
          return { success: false, error: parseTestConnectionError(error instanceof Error ? error.message : String(error)) }
        }
      }

      if (pendingConnection.providerType === 'pi') {
        const modelIds = (pendingConnection.models ?? []).map(m => typeof m === 'string' ? m : m.id)
        deps.platform.logger?.info('Pi setup pending connection snapshot', {
          slug: pendingConnection.slug,
          piAuthProvider: pendingConnection.piAuthProvider,
          modelSelectionMode: pendingConnection.modelSelectionMode,
          defaultModel: pendingConnection.defaultModel,
          modelCount: modelIds.length,
          modelsFirst5: modelIds.slice(0, 5),
          setupModelCount: setup.models?.length,
          setupDefaultModel: setup.defaultModel,
        })
      }

      if (pendingConnection.providerType === 'pi' && pendingConnection.piAuthProvider) {
        pendingConnection.modelSelectionMode = 'automaticallySyncedFromProvider'
        updates.modelSelectionMode = 'automaticallySyncedFromProvider'
      }
      if (setup.brandId !== undefined) {
        pendingConnection.brandId = setup.brandId
        updates.brandId = setup.brandId
      }

      if (updates.models && updates.models.length > 0) {
        const validation = validateModelList(updates.models, pendingConnection.defaultModel)
        if (!validation.valid) {
          return { success: false, error: validation.error }
        }
        if (validation.resolvedDefaultModel) {
          pendingConnection.defaultModel = validation.resolvedDefaultModel
          updates.defaultModel = validation.resolvedDefaultModel
        }
      }

      const credentialWrites: { id: CredentialId; value: StoredCredential }[] = []
      const connectionSlug = setup.slug
      if (radiusLogin) {
        radiusLogin.signal.throwIfAborted()
        credentialWrites.push({ id: { type: 'llm_oauth', connectionSlug }, value: radiusLogin.credential })
      } else if (setup.credential && !isMaskedApiKey(setup.credential)) {
        const type = pendingConnection.authType === 'oauth' ? 'llm_oauth' : 'llm_api_key'
        credentialWrites.push({ id: { type, connectionSlug }, value: { value: setup.credential } })
      }
      if (setup.iamCredentials) {
        credentialWrites.push({
          id: { type: 'llm_iam', connectionSlug },
          value: { value: setup.iamCredentials.secretAccessKey, awsAccessKeyId: setup.iamCredentials.accessKeyId,
            awsRegion: setup.awsRegion, awsSessionToken: setup.iamCredentials.sessionToken },
        })
      }

      await commitConnectionSetup(credentialWrites, () =>
        isNewConnection ? addLlmConnection(pendingConnection, { makeDefault: setup.makeDefault })
          : updateLlmConnection(setup.slug, updates, { makeDefault: setup.makeDefault }))

      // Fetch available models before returning to the UI.
      // Always refresh for auto-synced connections (e.g. Copilot, Bedrock) — the static
      // catalog from setup is just a seed that needs replacing with live API data
      // filtered by the user's policy. For user-defined connections, only refresh
      // when no models were populated during setup.
      // Awaited so the model selector shows real available models immediately.
      const pendingModels = Array.isArray(pendingConnection.models) ? pendingConnection.models : []
      const isAutoSynced = pendingConnection.modelSelectionMode === 'automaticallySyncedFromProvider'
      const emptyCustomCatalog = isCompatProvider(pendingConnection.providerType) && !pendingModels.length
      if (!radiusAccount && !emptyCustomCatalog && (!pendingModels.length || isAutoSynced)) {
        try {
          await getModelRefreshService().refreshNow(setup.slug)
        } catch (err) {
          deps.platform.logger?.warn(`Model refresh after setup failed for ${setup.slug}: ${err instanceof Error ? err.message : err}`)
        }
      }

      // Reinitialize auth for the connection that was just created/updated,
      // not the global default (which may be a different connection).
      await sessionManager.reinitializeAuth(setup.slug).catch(error =>
        deps.platform.logger?.warn('Connection was saved; runtime refresh can retry:', error))

      return { success: true }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      deps.platform.logger?.error('Failed to setup LLM connection:', message)
      return { success: false, error: message }
    }
  }

  const pendingMutations = new Map<string, Promise<unknown>>()
  async function mutateConnection<T>(slug: string, mutate: () => Promise<T>): Promise<T> {
    const previous = pendingMutations.get(slug) ?? Promise.resolve()
    const result = previous.then(mutate, mutate)
    pendingMutations.set(slug, result)
    try {
      return await result
    } finally {
      if (pendingMutations.get(slug) === result) pendingMutations.delete(slug)
    }
  }

  server.handle(RPC_CHANNELS.settings.SETUP_LLM_CONNECTION, (_ctx, setup: LlmConnectionSetup) =>
    mutateConnection(setup.slug, () => setupConnection(setup)))

  // Prefer catalog discovery for automatic setup. Explicit manual models and
  // providers without a credential-aware catalog retain the runtime probe.
  server.handle(RPC_CHANNELS.settings.TEST_LLM_CONNECTION_SETUP, async (_ctx, params: import('@phaneris/shared/protocol').TestLlmConnectionParams): Promise<import('@phaneris/shared/protocol').TestLlmConnectionResult> => {
    const { provider, apiKey, baseUrl, model, piAuthProvider, customEndpoint, connectionSlug } = params
    const allowEmptyApiKey = !setupTestRequiresApiKey(baseUrl)

    // The edit form echoes the stored key back as the GET_API_KEY placeholder;
    // resolve it to the real credential instead of testing the bullets
    // (craft-agents-oss#1048). A missing key surfaces here as a "re-enter the
    // key" error rather than the old early return.
    const keyResolution = await resolveSetupTestApiKey(
      { apiKey, connectionSlug, allowEmptyApiKey },
      (slug) => getCredentialManager().getLlmApiKey(slug),
    )
    if (!keyResolution.ok) {
      return { success: false, error: keyResolution.error }
    }
    if (keyResolution.source === 'stored') {
      deps.platform.logger?.info(`[testLlmConnectionSetup] Using the stored API key of ${connectionSlug}`)
    }
    const trimmedKey = keyResolution.apiKey

    const setupValidation = validateSetupTestInput({ provider, baseUrl, piAuthProvider })
    if (!setupValidation.valid) {
      return { success: false, error: setupValidation.error }
    }

    const hint = resolveSetupTestConnectionHint({ baseUrl, piAuthProvider, customEndpoint })
    deps.platform.logger?.info(`[testLlmConnectionSetup] Testing: provider=${provider}${piAuthProvider ? ` piAuth=${piAuthProvider}` : ''}${baseUrl ? ` baseUrl=${baseUrl}` : ''} hasCustomEndpoint=${!!customEndpoint} hintProvider=${hint.providerType}`)

    const startedAt = Date.now()
    try {
      if ((!model && hint.providerType === 'pi_compat') || (hint.providerType === 'pi' && (piAuthProvider === 'deepseek' || piAuthProvider === 'radius'))) {
        const discovered = await fetchBackendModels({
          connection: {
            slug: '__setup-discovery',
            name: 'API setup',
            authType: allowEmptyApiKey ? 'none' : 'api_key_with_endpoint',
            createdAt: Date.now(),
            ...hint,
            baseUrl,
          },
          credentials: { apiKey: trimmedKey },
          hostRuntime: buildBackendHostRuntimeContext(deps.platform),
          timeoutMs: 15000,
        })
        const models = discovered.models.map(entry => entry.id)
        const preferred = model ?? (hint.providerType === 'pi' ? getDefaultModelForConnection('pi', piAuthProvider) : undefined)
        const defaultModel = preferred && models.includes(preferred) ? preferred : discovered.serverDefault ?? models[0]
        return { success: true, models, defaultModel, ...(!defaultModel ? { notice: 'no_models' as const } : {}) }
      }
      const testModel = model ?? getDefaultModelForConnection(provider, piAuthProvider)
      const agentProvider: AgentProvider = 'pi'
      const result = await testBackendConnection({
        provider: agentProvider,
        apiKey: trimmedKey,
        allowEmptyApiKey,
        model: testModel,
        baseUrl,
        timeoutMs: 45000,
        hostRuntime: buildBackendHostRuntimeContext(deps.platform),
        connection: hint,
      })
      const elapsed = Date.now() - startedAt

      if (!result.success) {
        // A payment refusal is a setup warning. The provider still enforces
        // billing when the user sends a message. Match the HTTP status itself.
        if (/^402(?:\s|:|$)/.test(result.error?.trim() ?? '')) {
          return { success: true, defaultModel: testModel, notice: 'billing_required' }
        }
        deps.platform.logger?.info(`[testLlmConnectionSetup] Elapsed: ${elapsed}ms, success=false`)
        deps.platform.logger?.info(`[testLlmConnectionSetup] Raw error: ${(result.error || '').slice(0, 1000)}`)
        return { success: false, error: parseTestConnectionError(result.error || 'Unknown error') }
      }
      deps.platform.logger?.info(`[testLlmConnectionSetup] Elapsed: ${elapsed}ms, success=true`)
      return { success: true, defaultModel: testModel }
    } catch (error) {
      const elapsed = Date.now() - startedAt
      const msg = error instanceof Error ? error.message : String(error)
      deps.platform.logger?.info(`[testLlmConnectionSetup] Elapsed: ${elapsed}ms, threw: ${msg.slice(0, 1000)}`)
      const discoveryUnavailable = !model && hint.providerType === 'pi_compat' && msg.includes('invalid model list')
      return { success: false, error: parseTestConnectionError(msg), ...(discoveryUnavailable ? { errorCode: 'model_discovery_failed' as const } : {}) }
    }
  })

  // ============================================================
  // Pi Provider Discovery (main process only — Pi SDK can't run in renderer)
  // ============================================================

  server.handle(RPC_CHANNELS.pi.GET_API_KEY_PROVIDERS, async () => {
    const { getPiApiKeyProviders } = await import('@phaneris/shared/config')
    return getPiApiKeyProviders()
  })

  server.handle(RPC_CHANNELS.pi.GET_PROVIDER_BASE_URL, async (_ctx, provider: string) => {
    const { getPiProviderBaseUrl } = await import('@phaneris/shared/config')
    return getPiProviderBaseUrl(provider)
  })

  server.handle(RPC_CHANNELS.pi.GET_PROVIDER_MODELS, async (_ctx, provider: string) => {
    const { getBuiltinModels } = await import('@earendil-works/pi-ai/providers/all')
    try {
      const models = getBuiltinModels(provider as Parameters<typeof getBuiltinModels>[0])
      const sorted = [...models].sort((a, b) => b.cost.output - a.cost.output || b.cost.input - a.cost.input)
      return {
        models: sorted.map(m => ({
          id: m.id.startsWith('pi/') ? m.id : `pi/${m.id}`,
          name: m.name,
          costInput: m.cost.input,
          costOutput: m.cost.output,
          contextWindow: m.contextWindow,
          reasoning: m.reasoning,
        })),
        totalCount: models.length,
      }
    } catch {
      return { models: [], totalCount: 0 }
    }
  })

  // ============================================================
  // LLM Connections (provider configurations)
  // ============================================================

  // List all LLM connections (includes built-in and custom)
  server.handle(RPC_CHANNELS.llmConnections.LIST, async (): Promise<LlmConnection[]> => {
    return getLlmConnections()
  })

  // List all LLM connections with authentication status
  server.handle(RPC_CHANNELS.llmConnections.LIST_WITH_STATUS, async (): Promise<LlmConnectionWithStatus[]> => {
    const connections = getLlmConnections()
    const credentialManager = getCredentialManager()
    const defaultSlug = getDefaultLlmConnection()

    return Promise.all(connections.map(async (conn): Promise<LlmConnectionWithStatus> => {
      // Check if credentials exist for this connection
      const hasCredentials = await credentialManager.hasLlmCredentials(conn.slug, conn.authType)
      return {
        ...conn,
        isAuthenticated: conn.authType === 'none' || hasCredentials,
        isDefault: conn.slug === defaultSlug,
      }
    }))
  })

  // Get a specific LLM connection by slug
  server.handle(RPC_CHANNELS.llmConnections.GET, async (_ctx, slug: string): Promise<LlmConnection | null> => {
    return getLlmConnection(slug)
  })

  // Get stored API key for an LLM connection (masked — for edit form display only)
  server.handle(RPC_CHANNELS.llmConnections.GET_API_KEY, async (_ctx, slug: string): Promise<string | null> => {
    const manager = getCredentialManager()
    const key = await manager.getLlmApiKey(slug)
    if (!key) return null
    // Provider prefix + mask + last four; the test handler resolves this back by slug
    return maskApiKey(key)
  })

  // Edit an existing connection. New connections are published by setupConnection.
  server.handle(RPC_CHANNELS.llmConnections.SAVE, (_ctx, connection: LlmConnection) => mutateConnection(connection.slug, async () => {
    try {
      if (connection.customEndpoint?.api === 'openai-responses') {
        return {
          success: false,
          error: 'OpenAI Responses is no longer available for custom endpoints. Choose OpenAI Compatible instead.',
        }
      }
      const { slug, ...updates } = connection
      if (updates.customEndpoint) updates.customEndpoint = normalizeImageModels(updates.customEndpoint)
      if (!updateLlmConnection(slug, updates)) {
        return { success: false, error: 'Connection not found. Run connection setup to create it.' }
      }
      deps.platform.logger?.info(`LLM connection saved: ${connection.slug}`)
      // Push runtime updates (e.g. supportsImages toggle) to live sessions on
      // this connection. Detached so SAVE doesn't block on the per-session
      // 15s `update_runtime_config` timeout when subprocesses are slow or
      // wedged. SessionManager serializes the refresh with the next send via
      // its per-session mutex, and the lazy `getOrCreateAgent` refresh remains
      // the correctness backstop if the detached push fails.
      sessionManager.refreshConnectionRuntime(connection.slug).catch(error => {
        deps.platform.logger?.warn(
          `Detached runtime push failed for ${connection.slug}: ${error instanceof Error ? error.message : error}`,
        )
      })
      // Reinitialize auth if the saved connection is the current default
      // (validation + logging; provider auth flows via SDK postInit()/token_update)
      const defaultSlug = getDefaultLlmConnection()
      if (defaultSlug === connection.slug) {
        await sessionManager.reinitializeAuth()
      }
      return { success: true }
    } catch (error) {
      deps.platform.logger?.error('Failed to save LLM connection:', error)
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
    }
  }))

  // Delete an LLM connection (at least one connection must remain)
  server.handle(RPC_CHANNELS.llmConnections.DELETE, (_ctx, slug: string) => mutateConnection(slug, async () => {
    try {
      const connection = getLlmConnection(slug)
      if (!connection) {
        return { success: false, error: 'Connection not found' }
      }
      // deleteLlmConnection handles the "at least one must remain" check
      const success = deleteLlmConnection(slug)
      if (success) {
        // Stop any periodic model refresh timer for this connection
        getModelRefreshService().stopConnection(slug)
        // Also delete associated credentials
        const credentialManager = getCredentialManager()
        await credentialManager.deleteLlmCredentials(slug)
        deps.platform.logger?.info(`LLM connection deleted: ${slug}`)
      }
      return { success }
    } catch (error) {
      deps.platform.logger?.error('Failed to delete LLM connection:', error)
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
    }
  }))

  // Test an LLM connection (validate credentials and connectivity with actual API call)
  server.handle(RPC_CHANNELS.llmConnections.TEST, async (_ctx, slug: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const result = await validateStoredBackendConnection({
        slug,
        hostRuntime: buildBackendHostRuntimeContext(deps.platform),
      })

      if (!result.success) {
        return { success: false, error: result.error }
      }

      touchLlmConnection(slug)

      if (result.shouldRefreshModels) {
        refreshModelsInBackground(slug, 'validation')
      }

      deps.platform.logger?.info(`LLM connection validated: ${slug}`)
      return { success: true }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      deps.platform.logger?.info(`[LLM_CONNECTION_TEST] Error for ${slug}: ${msg.slice(0, 500)}`)
      const { parseValidationError } = await import('@phaneris/shared/config')
      return { success: false, error: parseValidationError(msg) }
    }
  })

  // Set global default LLM connection
  server.handle(RPC_CHANNELS.llmConnections.SET_DEFAULT, async (_ctx, slug: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const success = setDefaultLlmConnection(slug)
      if (success) {
        deps.platform.logger?.info(`Global default LLM connection set to: ${slug}`)
        // Reinitialize auth for the new default connection (validation + logging; auth handled internally)
        await sessionManager.reinitializeAuth()
      }
      return { success, error: success ? undefined : 'Connection not found' }
    } catch (error) {
      deps.platform.logger?.error('Failed to set default LLM connection:', error)
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
    }
  })

  // Set workspace default LLM connection
  server.handle(RPC_CHANNELS.llmConnections.SET_WORKSPACE_DEFAULT, async (_ctx, workspaceId: string, slug: string | null): Promise<{ success: boolean; error?: string }> => {
    try {
      const workspace = getWorkspaceOrThrow(workspaceId)

      // Validate connection exists if setting (not clearing)
      if (slug) {
        const connection = getLlmConnection(slug)
        if (!connection) {
          return { success: false, error: 'Connection not found' }
        }
      }

      const { loadWorkspaceConfig, saveWorkspaceConfig } = await import('@phaneris/shared/workspaces')
      const config = loadWorkspaceConfig(workspace.rootPath)
      if (!config) {
        return { success: false, error: 'Failed to load workspace config' }
      }

      // Update workspace defaults
      config.defaults = config.defaults || {}
      if (slug) {
        config.defaults.defaultLlmConnection = slug
      } else {
        delete config.defaults.defaultLlmConnection
      }

      saveWorkspaceConfig(workspace.rootPath, config)
      deps.platform.logger?.info(`Workspace ${workspaceId} default LLM connection set to: ${slug}`)
      return { success: true }
    } catch (error) {
      deps.platform.logger?.error('Failed to set workspace default LLM connection:', error)
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
    }
  })

  // Refresh available models for a connection (dynamic model discovery)
  server.handle(RPC_CHANNELS.llmConnections.REFRESH_MODELS, async (_ctx, slug: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const connection = getLlmConnection(slug)
      if (!connection) {
        return { success: false, error: 'Connection not found' }
      }

      await getModelRefreshService().refreshNow(slug)
      return { success: true }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error'
      deps.platform.logger?.error(`Failed to refresh models for ${slug}: ${msg}`)
      return { success: false, error: msg }
    }
  })

  // ============================================================
  // ChatGPT OAuth (for Codex chatgptAuthTokens mode)
  // Server-owned: prepare + exchange happen here, browser + callback on client.
  // ============================================================

  interface PendingChatGptFlow {
    flowId: string
    state: string
    codeVerifier: string
    connectionSlug: string
    ownerClientId: string
    createdAt: number
  }
  const chatGptDeviceFlows = new Map<string, AbortController>()
  const piDeviceFlows = new Map<string, { slug: string; controller: AbortController }>()
  const pendingChatGptFlows = new Map<string, PendingChatGptFlow>()
  const CHATGPT_FLOW_TTL_MS = 5 * 60 * 1000

  function cleanupExpiredChatGptFlows() {
    const now = Date.now()
    for (const [state, flow] of pendingChatGptFlows) {
      if (now - flow.createdAt > CHATGPT_FLOW_TTL_MS) {
        pendingChatGptFlows.delete(state)
      }
    }
  }

  // chatgpt:startOAuth — prepare PKCE + auth URL, store flow, return to client
  server.handle(RPC_CHANNELS.chatgpt.START_OAUTH, async (ctx, connectionSlug: string): Promise<{
    authUrl: string
    state: string
    flowId: string
  }> => {
    cleanupExpiredChatGptFlows()
    const { prepareChatGptOAuth } = await import('@phaneris/shared/auth')

    const prepared = prepareChatGptOAuth()
    const flowId = randomUUID()

    pendingChatGptFlows.set(prepared.state, {
      flowId,
      state: prepared.state,
      codeVerifier: prepared.codeVerifier,
      connectionSlug,
      ownerClientId: ctx.clientId,
      createdAt: Date.now(),
    })

    deps.platform.logger?.info(`[ChatGPT OAuth] Flow started for ${connectionSlug} (flow=${flowId})`)
    return { authUrl: prepared.authUrl, state: prepared.state, flowId }
  })

  // chatgpt:completeOAuth — exchange code for tokens and store credentials
  server.handle(RPC_CHANNELS.chatgpt.COMPLETE_OAUTH, async (ctx, args: {
    flowId: string
    code: string
    state: string
  }): Promise<{ success: boolean; error?: string }> => {
    const { flowId, code, state } = args
    const flow = pendingChatGptFlows.get(state)

    if (!flow) throw new Error('Unknown or expired ChatGPT OAuth flow')
    if (flow.flowId !== flowId) throw new Error('Flow ID mismatch')
    if (flow.ownerClientId !== ctx.clientId) throw new Error('OAuth flow owned by different client')
    if (Date.now() - flow.createdAt > CHATGPT_FLOW_TTL_MS) {
      pendingChatGptFlows.delete(state)
      throw new Error('ChatGPT OAuth flow expired')
    }

    try {
      const { exchangeChatGptTokens } = await import('@phaneris/shared/auth')
      const credentialManager = getCredentialManager()

      const tokens = await exchangeChatGptTokens(code, flow.codeVerifier)

      await credentialManager.setLlmOAuth(flow.connectionSlug, {
        accessToken: tokens.accessToken,
        idToken: tokens.idToken,
        refreshToken: tokens.refreshToken,
        expiresAt: tokens.expiresAt,
      })

      pendingChatGptFlows.delete(state)
      deps.platform.logger?.info(`[ChatGPT OAuth] Flow complete for ${flow.connectionSlug}`)
      refreshModelsInBackground(flow.connectionSlug, 'ChatGPT auth')
      return { success: true }
    } catch (error) {
      pendingChatGptFlows.delete(state)
      deps.platform.logger?.error('[ChatGPT OAuth] Token exchange failed:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Token exchange failed',
      }
    }
  })

  // Cancel ongoing ChatGPT OAuth flow
  server.handle(RPC_CHANNELS.chatgpt.CANCEL_OAUTH, async (ctx, args?: { state?: string }): Promise<{ success: boolean }> => {
    if (!args?.state) chatGptDeviceFlows.get(ctx.clientId)?.abort()
    if (args?.state) {
      const flow = pendingChatGptFlows.get(args.state)
      if (flow && flow.ownerClientId === ctx.clientId) {
        pendingChatGptFlows.delete(args.state)
        deps.platform.logger?.info(`[ChatGPT OAuth] Flow cancelled for ${flow.connectionSlug}`)
      }
    }
    return { success: true }
  })

  // Get ChatGPT authentication status
  server.handle(RPC_CHANNELS.chatgpt.GET_AUTH_STATUS, async (_ctx, connectionSlug: string): Promise<{
    authenticated: boolean
    expiresAt?: number
    hasRefreshToken?: boolean
  }> => {
    try {
      const credentialManager = getCredentialManager()
      const creds = await credentialManager.getLlmOAuth(connectionSlug)

      if (!creds) {
        return { authenticated: false }
      }

      // Check if expired (with 5-minute buffer)
      const isExpired = creds.expiresAt && Date.now() > creds.expiresAt - 5 * 60 * 1000

      return {
        authenticated: !isExpired || !!creds.refreshToken, // Can refresh if has refresh token
        expiresAt: creds.expiresAt,
        hasRefreshToken: !!creds.refreshToken,
      }
    } catch (error) {
      deps.platform.logger?.error('Failed to get ChatGPT auth status:', error)
      return { authenticated: false }
    }
  })

  // Logout from ChatGPT (clear stored tokens)
  server.handle(RPC_CHANNELS.chatgpt.LOGOUT, async (_ctx, connectionSlug: string): Promise<{ success: boolean }> => {
    try {
      const credentialManager = getCredentialManager()
      await credentialManager.deleteLlmCredentials(connectionSlug)
      deps.platform.logger?.info('ChatGPT credentials cleared')
      return { success: true }
    } catch (error) {
      deps.platform.logger?.error('Failed to clear ChatGPT credentials:', error)
      return { success: false }
    }
  })

  // ============================================================
  // GitHub Copilot OAuth
  // ============================================================

  // Start GitHub Copilot OAuth flow (device flow via Pi SDK)
  server.handle(RPC_CHANNELS.copilot.START_OAUTH, async (ctx, connectionSlug: string): Promise<{
    success: boolean
    error?: string
  }> => {
    try {
      const { githubCopilotProvider } = await import('@earendil-works/pi-ai/providers/github-copilot')
      const oauth = githubCopilotProvider().auth.oauth
      if (!oauth) return { success: false, error: 'GitHub Copilot OAuth flow unavailable' }
      const credentialManager = getCredentialManager()

      // Cancel any previous in-flight flow
      copilotOAuthAbort?.abort()
      copilotOAuthAbort = new AbortController()

      deps.platform.logger?.info(`Starting GitHub Copilot OAuth device flow for connection: ${connectionSlug}`)

      // SDK-native login flow — handles the device code flow AND the
      // critical Copilot token exchange that determines the correct API
      // endpoint for the user's subscription tier
      // (individual/business/enterprise).
      const credentials = await oauth.login({
        signal: copilotOAuthAbort.signal,
        notify: (event) => {
          if (event.type === 'device_code') {
            deps.platform.logger?.info(`[GitHub OAuth] Device code: ${event.userCode}`)
            pushTyped(server, RPC_CHANNELS.copilot.DEVICE_CODE, { to: 'client', clientId: ctx.clientId }, {
              userCode: event.userCode,
              verificationUri: event.verificationUri,
            })
            // Open GitHub device code page on the client's machine
            server.invokeClient(ctx.clientId, CLIENT_OPEN_EXTERNAL, event.verificationUri).catch(err => {
              deps.platform.logger?.warn(`Failed to open browser for GitHub OAuth: ${err}`)
            })
          } else if (event.type === 'progress') {
            deps.platform.logger?.info(`[GitHub OAuth] ${event.message}`)
          }
        },
        prompt: async () => {
          // SDK asks for the GitHub Enterprise domain — return empty for github.com
          return ''
        },
      })

      copilotOAuthAbort = null

      // Store the full OAuth credential:
      // - accessToken = Copilot API token (contains proxy-ep for correct endpoint)
      // - refreshToken = GitHub access token (used to refresh the Copilot token)
      // - expiresAt = Copilot token expiry (short-lived, ~1 hour)
      await credentialManager.setLlmOAuth(connectionSlug, {
        accessToken: credentials.access,
        refreshToken: credentials.refresh,
        expiresAt: credentials.expires,
      })

      deps.platform.logger?.info('GitHub Copilot OAuth completed successfully')
      refreshModelsInBackground(connectionSlug, 'Copilot auth')
      return { success: true }
    } catch (error) {
      copilotOAuthAbort = null
      deps.platform.logger?.error('GitHub Copilot OAuth failed:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'OAuth authentication failed',
      }
    }
  })

  // Cancel ongoing GitHub OAuth flow
  server.handle(RPC_CHANNELS.copilot.CANCEL_OAUTH, async (): Promise<{ success: boolean }> => {
    if (copilotOAuthAbort) {
      copilotOAuthAbort.abort()
      copilotOAuthAbort = null
      deps.platform.logger?.info('GitHub Copilot OAuth cancelled')
    }
    return { success: true }
  })

  // Get GitHub Copilot authentication status
  server.handle(RPC_CHANNELS.copilot.GET_AUTH_STATUS, async (_ctx, connectionSlug: string): Promise<{
    authenticated: boolean
  }> => {
    try {
      const credentialManager = getCredentialManager()
      const creds = await credentialManager.getLlmOAuth(connectionSlug)

      return {
        authenticated: !!creds?.accessToken,
      }
    } catch (error) {
      deps.platform.logger?.error('Failed to get GitHub auth status:', error)
      return { authenticated: false }
    }
  })

  // Logout from Copilot (clear stored tokens)
  server.handle(RPC_CHANNELS.copilot.LOGOUT, async (_ctx, connectionSlug: string): Promise<{ success: boolean }> => {
    try {
      const credentialManager = getCredentialManager()
      await credentialManager.deleteLlmCredentials(connectionSlug)
      deps.platform.logger?.info('Copilot credentials cleared')
      return { success: true }
    } catch (error) {
      deps.platform.logger?.error('Failed to clear Copilot credentials:', error)
      return { success: false }
    }
  })

  // ============================================================
  // Pi SDK Unified OAuth
  // ============================================================
  server.handle(RPC_CHANNELS.pi.START_OAUTH, async (ctx, connectionSlug: string, method?: 'chatgpt_device'): Promise<{
    success: boolean
    error?: string
    deviceCode?: { userCode: string; verificationUri: string }
    authUrl?: string
  }> => {
    const credentialManager = getCredentialManager()

    try {
      if (method === 'chatgpt_device') {
        const existing = getLlmConnection(connectionSlug)
        if (!connectionSlug || (existing && (existing.authType !== 'oauth' || existing.piAuthProvider !== 'openai-codex'))) {
          return { success: false, error: 'Select a ChatGPT OAuth connection' }
        }
        const { openaiCodexProvider } = await import('@earendil-works/pi-ai/providers/openai-codex')
        const controller = new AbortController()
        chatGptDeviceFlows.get(ctx.clientId)?.abort()
        chatGptDeviceFlows.set(ctx.clientId, controller)
        try {
          const credential = await openaiCodexProvider().auth.oauth!.login({
            signal: controller.signal,
            prompt: async prompt => {
              if (prompt.type === 'select') return 'device_code'
              throw new Error('Unsupported ChatGPT device login prompt')
            },
            notify: event => {
              if (event.type === 'device_code') pushTyped(server, RPC_CHANNELS.copilot.DEVICE_CODE, { to: 'client', clientId: ctx.clientId }, {
                userCode: event.userCode, verificationUri: event.verificationUri,
              })
            },
          })
          controller.signal.throwIfAborted()
          await credentialManager.setLlmOAuth(connectionSlug, {
            accessToken: credential.access, refreshToken: credential.refresh, expiresAt: credential.expires,
          })
          return { success: true }
        } finally {
          if (chatGptDeviceFlows.get(ctx.clientId) === controller) chatGptDeviceFlows.delete(ctx.clientId)
        }
      }
      const stored = getLlmConnection(connectionSlug)
      if (stored && (stored.providerType !== 'pi' || stored.authType !== 'oauth')) {
        return { success: false, error: 'Select a subscription connection' }
      }
      const provider = stored?.piAuthProvider ?? connectionSlug.replace(/-\d+$/, '')
      switch (provider) {

        // ── xAI / Grok (SDK device-code flow) ────────────────────
        case 'grok-x':
        case 'xai': {
          const { xaiProvider } = await import('@earendil-works/pi-ai/providers/xai')
          const oauth = xaiProvider().auth.oauth
          if (!oauth) return { success: false, error: 'Grok OAuth flow unavailable' }

          try {
            const credential = await oauth.login({
              signal: new AbortController().signal,
              notify: (event) => {
                if (event.type === 'device_code') {
                  pushTyped(server, RPC_CHANNELS.copilot.DEVICE_CODE, { to: 'client', clientId: ctx.clientId }, {
                    userCode: event.userCode,
                    verificationUri: event.verificationUri,
                  })
                  server.invokeClient(ctx.clientId, CLIENT_OPEN_EXTERNAL, event.verificationUri).catch(() => {})
                } else if (event.type === 'progress') {
                  pushTyped(server, RPC_CHANNELS.copilot.DEVICE_CODE, { to: 'client', clientId: ctx.clientId }, {
                    userCode: '',
                    verificationUri: '',
                    progressMessage: event.message,
                  })
                }
              },
              prompt: async (prompt) => {
                throw new Error(`Unsupported Grok login prompt: ${(prompt as { type: string }).type}`)
              },
            })

            await credentialManager.setLlmOAuth(connectionSlug, {
              accessToken: credential.access,
              refreshToken: credential.refresh,
              expiresAt: credential.expires,
            })
            return { success: true }
          } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : 'Grok OAuth failed' }
          }
        }

        // The device flow works with both a local desktop and a remote Phaneris server.
        case 'radius':
        case 'kimi-coding': {
          const native = provider === 'radius'
            ? (await import('@earendil-works/pi-ai/providers/radius')).radiusProvider()
            : (await import('@earendil-works/pi-ai/providers/kimi-coding')).kimiCodingProvider()
          const oauth = native.auth.oauth
          if (!oauth) return { success: false, error: `${native.name} OAuth flow unavailable` }
          piDeviceFlows.get(ctx.clientId)?.controller.abort()
          const controller = new AbortController()
          piDeviceFlows.set(ctx.clientId, { slug: connectionSlug, controller })

          try {
            const credential = await oauth.login({
              signal: controller.signal,
              notify: (event) => {
                if (event.type === 'device_code') {
                  pushTyped(server, RPC_CHANNELS.copilot.DEVICE_CODE, { to: 'client', clientId: ctx.clientId }, {
                    userCode: event.userCode,
                    verificationUri: event.verificationUri,
                  })
                  server.invokeClient(ctx.clientId, CLIENT_OPEN_EXTERNAL, event.verificationUri).catch(() => {})
                } else if (event.type === 'progress') {
                  pushTyped(server, RPC_CHANNELS.copilot.DEVICE_CODE, { to: 'client', clientId: ctx.clientId }, {
                    userCode: '',
                    verificationUri: '',
                    progressMessage: event.message,
                  })
                }
              },
              prompt: async (prompt) => {
                if (provider === 'radius' && prompt.type === 'select' && prompt.options.some(option => option.id === 'device-code')) return 'device-code'
                throw new Error(`Unsupported ${native.name} login prompt: ${prompt.type}`)
              },
            })

            controller.signal.throwIfAborted()
            if (provider === 'radius') {
              return await mutateConnection(connectionSlug, () => setupConnection({ slug: connectionSlug, updateOnly: !!stored }, {
                credential: { value: credential.access, refreshToken: credential.refresh, expiresAt: credential.expires },
                signal: controller.signal,
              }))
            }
            await credentialManager.setLlmOAuth(connectionSlug, {
              accessToken: credential.access,
              refreshToken: credential.refresh,
              expiresAt: credential.expires,
            })
            return { success: true }
          } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : `${native.name} OAuth failed` }
          } finally {
            if (piDeviceFlows.get(ctx.clientId)?.controller === controller) piDeviceFlows.delete(ctx.clientId)
          }
        }

        // ── OpenRouter (SDK PKCE flow: loopback callback + headless paste) ──
        case 'openrouter': {
          // Use the Pi SDK's bundled OpenRouter OAuth flow (v0.83+): PKCE with a
          // one-shot loopback callback server, raced against a manual prompt so
          // remote/headless sessions can paste the redirect URL or auth code.
          const { openrouterProvider } = await import('@earendil-works/pi-ai/providers/openrouter')
          const oauth = openrouterProvider().auth.oauth
          if (!oauth) return { success: false, error: 'OpenRouter OAuth flow unavailable' }

          const promptKey = `${ctx.clientId}:${connectionSlug}`
          try {
            const credential = await oauth.login({
              // 0.84.0: ProviderAuthInteraction requires a concrete signal.
              // This RPC flow has no request-level cancellation, so pass a
              // never-aborted signal.
              signal: new AbortController().signal,
              notify: (event) => {
                if (event.type === 'auth_url') {
                  pushTyped(server, RPC_CHANNELS.copilot.DEVICE_CODE, { to: 'client', clientId: ctx.clientId }, {
                    userCode: '',
                    verificationUri: event.url,
                    instructions: event.instructions,
                  })
                  server.invokeClient(ctx.clientId, CLIENT_OPEN_EXTERNAL, event.url).catch(() => {})
                } else if (event.type === 'progress') {
                  pushTyped(server, RPC_CHANNELS.copilot.DEVICE_CODE, { to: 'client', clientId: ctx.clientId }, {
                    userCode: '',
                    verificationUri: '',
                    progressMessage: event.message,
                  })
                }
              },
              prompt: async (prompt) => {
                if (prompt.type === 'manual_code') {
                  pushTyped(server, RPC_CHANNELS.copilot.DEVICE_CODE, { to: 'client', clientId: ctx.clientId }, {
                    userCode: '',
                    verificationUri: '',
                    manualCodeRequested: true,
                    placeholder: prompt.placeholder,
                  })
                  return await new Promise<string>((resolve, reject) => {
                    pendingManualOAuthCodes.set(promptKey, { resolve, reject })
                    prompt.signal?.addEventListener('abort', () => {
                      pendingManualOAuthCodes.delete(promptKey)
                      reject(new Error('Login cancelled'))
                    }, { once: true })
                  })
                }
                throw new Error(`Unsupported OpenRouter login prompt: ${(prompt as { type: string }).type}`)
              },
            })

            await credentialManager.setLlmOAuth(connectionSlug, {
              accessToken: credential.access,
              refreshToken: credential.refresh,
              expiresAt: credential.expires,
            })
            return { success: true }
          } finally {
            pendingManualOAuthCodes.delete(promptKey)
          }
        }

        // ── Legacy providers ────────────────────────────────────
        case 'chatgpt-plus':
          return { success: false, error: 'Use ChatGPT OAuth flow' }
        case 'claude-max':
          return { success: false, error: 'Use Claude OAuth flow' }
        case 'github-copilot':
          return { success: false, error: 'Use GitHub Copilot OAuth flow' }

        default:
          return { success: false, error: `Unknown OAuth provider: ${connectionSlug}` }
      }
    } catch (error) {
      deps.platform.logger?.error(`Pi OAuth failed for ${connectionSlug}:`, error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'OAuth failed',
      }
    }
  })

  server.handle(RPC_CHANNELS.pi.CANCEL_OAUTH, (ctx, slug: string) => {
    const flow = piDeviceFlows.get(ctx.clientId)
    if (flow?.slug === slug) flow.controller.abort()
  })

  // Headless OAuth: submit a pasted authorization code / redirect URL.
  // Resolves the pending `manual_code` prompt of the OpenRouter SDK login flow.
  server.handle(RPC_CHANNELS.pi.SUBMIT_OAUTH_CODE, async (ctx, connectionSlug: string, code: string): Promise<{ success: boolean; error?: string }> => {
    const trimmed = typeof code === 'string' ? code.trim() : ''
    if (!trimmed) return { success: false, error: 'Missing authorization code' }

    const entry = pendingManualOAuthCodes.get(`${ctx.clientId}:${connectionSlug}`)
    if (!entry) return { success: false, error: 'No pending OAuth code prompt for this connection' }

    pendingManualOAuthCodes.delete(`${ctx.clientId}:${connectionSlug}`)
    entry.resolve(trimmed)
    return { success: true }
  })
}
