import { DEFAULT_ASSISTANT_TASK_CONCURRENCY } from '@phaneris/session-tools-core/delegation-contracts'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { atomicWriteFileSync } from '@phaneris/shared/utils/files'
import { RPC_CHANNELS } from '@phaneris/shared/protocol'
import { getPreferencesPath } from '@phaneris/shared/config';
import { getSessionDraft, setSessionDraft, deleteSessionDraft, getCatalogDrafts } from '@phaneris/shared/sessions';
import { accessReaderFollowUps } from '@phaneris/shared/sessions'
import type { ReaderFollowUpChange } from '@phaneris/shared/protocol'
import type { RequestContext } from '@phaneris/server-core/transport'
import { getWorkspaceByNameOrId } from '@phaneris/shared/config/workspace-selection';
import { getDefaultThinkingLevel, setDefaultThinkingLevel } from '@phaneris/shared/config/connections';
import { isValidThinkingLevel, normalizeThinkingLevel, THINKING_LEVEL_IDS } from '@phaneris/shared/agent/thinking-levels'

const VALID_THINKING_LEVELS_LIST = THINKING_LEVEL_IDS.map(id => `'${id}'`).join(', ')
import { getWorkspaceOrThrow } from '@phaneris/server-core/handlers'
import { pushTyped, type RpcServer } from '@phaneris/server-core/transport'
import type { HandlerDeps } from '../handler-deps'
import { requestClientOpenFileDialog } from '@phaneris/server-core/transport'
import { isValidWorkingDirectory } from '../../utils/path-validation'
import { parseAssistantMemoryPolicy, readAssistantMemoryPolicy } from '@phaneris/shared/workspaces'

export const HANDLED_CHANNELS = [
  RPC_CHANNELS.workspace.SETTINGS_GET,
  RPC_CHANNELS.workspace.SETTINGS_UPDATE,
  RPC_CHANNELS.preferences.READ,
  RPC_CHANNELS.preferences.WRITE,
  RPC_CHANNELS.drafts.GET,
  RPC_CHANNELS.drafts.SET,
  RPC_CHANNELS.drafts.DELETE,
  RPC_CHANNELS.drafts.GET_ALL,
  RPC_CHANNELS.drafts.READER_FOLLOW_UPS,
  RPC_CHANNELS.input.GET_AUTO_CAPITALISATION,
  RPC_CHANNELS.input.SET_AUTO_CAPITALISATION,
  RPC_CHANNELS.input.GET_SEND_MESSAGE_KEY,
  RPC_CHANNELS.input.SET_SEND_MESSAGE_KEY,
  RPC_CHANNELS.input.GET_SPELL_CHECK,
  RPC_CHANNELS.input.SET_SPELL_CHECK,
  RPC_CHANNELS.power.GET_KEEP_AWAKE,
  RPC_CHANNELS.appearance.GET_RICH_TOOL_DESCRIPTIONS,
  RPC_CHANNELS.appearance.SET_RICH_TOOL_DESCRIPTIONS,
  RPC_CHANNELS.caching.GET_EXTENDED_PROMPT_CACHE,
  RPC_CHANNELS.caching.GET_CONTEXT_POLICY,
  RPC_CHANNELS.caching.SET_CONTEXT_POLICY,
  RPC_CHANNELS.caching.GET_COMPACTION_THRESHOLD,
  RPC_CHANNELS.caching.SET_COMPACTION_THRESHOLD,
  RPC_CHANNELS.caching.GET_PROMPT_CACHE_WARMING,
  RPC_CHANNELS.caching.SET_EXTENDED_PROMPT_CACHE,
  RPC_CHANNELS.caching.SET_PROMPT_CACHE_WARMING,
  RPC_CHANNELS.sessions.GET_MODEL,
  RPC_CHANNELS.sessions.SET_MODEL,
  RPC_CHANNELS.settings.GET_DEFAULT_THINKING_LEVEL,
  RPC_CHANNELS.settings.SET_DEFAULT_THINKING_LEVEL,
  RPC_CHANNELS.settings.GET_CALL_LLM_SETTINGS,
  RPC_CHANNELS.settings.SET_CALL_LLM_SETTINGS,
  RPC_CHANNELS.settings.GET_IMAGE_GENERATION_SETTINGS,
  RPC_CHANNELS.settings.DISCOVER_IMAGE_GENERATION_MODELS,
  RPC_CHANNELS.settings.SET_IMAGE_GENERATION_SETTINGS,
  RPC_CHANNELS.tools.GET_BROWSER_TOOL_ENABLED,
  RPC_CHANNELS.tools.SET_BROWSER_TOOL_ENABLED,
  RPC_CHANNELS.settings.GET_NETWORK_PROXY,
  RPC_CHANNELS.dialog.OPEN_FOLDER,
  RPC_CHANNELS.rtk.GET_ENABLED,
  RPC_CHANNELS.rtk.SET_ENABLED,
  RPC_CHANNELS.rtk.GET_EXCLUSIONS,
  RPC_CHANNELS.rtk.SET_EXCLUSIONS,
  RPC_CHANNELS.rtk.GET_STATUS,
  RPC_CHANNELS.rtk.GET_GAIN,
] as const

export function registerSettingsHandlers(server: RpcServer, deps: HandlerDeps): void {
  server.handle(RPC_CHANNELS.settings.GET_CALL_LLM_SETTINGS, async () => {
    const { getCallLlmSettings } = await import('@phaneris/shared/config/appearance');
    return getCallLlmSettings();
  });
  server.handle(RPC_CHANNELS.settings.SET_CALL_LLM_SETTINGS, async (_ctx, input: unknown) => {
    const { setCallLlmSettings } = await import('@phaneris/shared/config/appearance');
    return setCallLlmSettings(input);
  });
  server.handle(RPC_CHANNELS.settings.GET_IMAGE_GENERATION_SETTINGS, async () => {
    const { getImageGenerationStatus } = await import('../../services/image-generation');
    return getImageGenerationStatus();
  });
  server.handle(RPC_CHANNELS.settings.DISCOVER_IMAGE_GENERATION_MODELS, async (_ctx, slug: string) => {
    const { getLlmConnection, supportsNativeImageGeneration } = await import('@phaneris/shared/config');
    const connection = typeof slug === 'string' && slug ? getLlmConnection(slug) : null;
    if (!connection || !supportsNativeImageGeneration(connection)) {
      throw new Error('Select an image generation connection.');
    }
    const { getCredentialManager } = await import('@phaneris/shared/credentials');
    const apiKey = await getCredentialManager().getLlmApiKey(connection.slug);
    if (!apiKey) throw new Error('Missing image provider API key.');
    const { discoverImageGenerationModels } = await import('@phaneris/shared/agent/backend');
    const { getImageModels } = await import('../../services/image-generation');
    const baseUrl = connection.baseUrl?.trim() || (connection.piAuthProvider === 'openrouter'
      ? 'https://openrouter.ai/api/v1' : 'https://api.openai.com/v1');
    const known = await getImageModels(connection);
    return discoverImageGenerationModels(baseUrl, apiKey, new Set(known.map(model => model.id)));
  });
  server.handle(RPC_CHANNELS.settings.SET_IMAGE_GENERATION_SETTINGS, async (_ctx, input: unknown) => {
    const { normalizeImageGenerationSettings, getLlmConnection, supportsNativeImageGeneration, imageProviderForConnection, setImageGenerationSettings } = await import('@phaneris/shared/config');
    const { getDefaultImageModel, getImageGenerationStatus, getImageModels } = await import('../../services/image-generation');
    const settings = normalizeImageGenerationSettings(input);
    if (settings.connectionSlug) {
      const connection = getLlmConnection(settings.connectionSlug);
      if (!connection || !supportsNativeImageGeneration(connection)) throw new Error('Select a connection that supports image generation.');
      if (!settings.model && !getDefaultImageModel(connection)) throw new Error('Select an image model supported by this connection.');
      if (imageProviderForConnection(connection) !== 'openai-compatible' && settings.model && !(await getImageModels(connection)).some(model => model.id === settings.model)) throw new Error('Select an image generation model supported by this connection.');
    } else if (settings.model) throw new Error('Choose an image connection before overriding its model.');
    setImageGenerationSettings(settings);
    return getImageGenerationStatus();
  });
  // ============================================================
  // Settings - Default Thinking Level (App-Level)
  // ============================================================

  server.handle(RPC_CHANNELS.settings.GET_DEFAULT_THINKING_LEVEL, async () => {
    return getDefaultThinkingLevel()
  })

  server.handle(RPC_CHANNELS.settings.SET_DEFAULT_THINKING_LEVEL, async (_ctx, level: string) => {
    if (!isValidThinkingLevel(level)) {
      throw new Error(`Invalid thinking level: ${level}. Valid values: ${VALID_THINKING_LEVELS_LIST}`)
    }
    const success = setDefaultThinkingLevel(level)
    if (!success) {
      throw new Error('Failed to persist default thinking level')
    }
    return { success: true }
  })

  // ============================================================
  // Settings - Model (Session-Specific)
  // ============================================================

  // Get session-specific model
  server.handle(RPC_CHANNELS.sessions.GET_MODEL, async (_ctx, sessionId: string, _workspaceId: string): Promise<string | null> => {
    const session = await deps.sessionManager.getSession(sessionId)
    return session?.model ?? null
  })

  // Set session-specific model (and optionally connection)
  server.handle(RPC_CHANNELS.sessions.SET_MODEL, async (_ctx, sessionId: string, workspaceId: string, model: string | null, connection?: string) => {
    await deps.sessionManager.updateSessionModel(sessionId, workspaceId, model, connection)
    deps.platform.logger.info(`Session ${sessionId} model updated to: ${model}${connection ? ` (connection: ${connection})` : ''}`)
  })

  // Open native folder dialog for selecting working directory (routed to client)
  server.handle(RPC_CHANNELS.dialog.OPEN_FOLDER, async (ctx) => {
    const result = await requestClientOpenFileDialog(server, ctx.clientId, {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select Working Directory',
    })
    return result.canceled ? null : result.filePaths[0]
  })

  // ============================================================
  // Workspace Settings (per-workspace configuration)
  // ============================================================

  // Get workspace settings (model, permission mode, working directory, credential strategy)
  server.handle(RPC_CHANNELS.workspace.SETTINGS_GET, async (_ctx, workspaceId: string) => {
    const workspace = getWorkspaceByNameOrId(workspaceId)
    if (!workspace) {
      deps.platform.logger.error(`Workspace not found: ${workspaceId}`)
      return null
    }

    // Load workspace config
    const { loadWorkspaceConfig } = await import('@phaneris/shared/workspaces')
    const config = loadWorkspaceConfig(workspace.rootPath)

    const memoryPolicy = readAssistantMemoryPolicy(workspace)
    return {
      assistantMemory: { version: memoryPolicy.version, learning: memoryPolicy.learning, use: memoryPolicy.use },
      name: config?.name,
      model: config?.defaults?.model,
      permissionMode: config?.defaults?.permissionMode,
      cyclablePermissionModes: config?.defaults?.cyclablePermissionModes,
      thinkingLevel: normalizeThinkingLevel(config?.defaults?.thinkingLevel),
      workingDirectory: config?.defaults?.workingDirectory,
      localMcpEnabled: config?.localMcpServers?.enabled ?? true,
      assistantTaskConcurrency: config?.assistantTasks?.concurrency,
      assistantTaskConcurrencyDefault: DEFAULT_ASSISTANT_TASK_CONCURRENCY,
      defaultLlmConnection: config?.defaults?.defaultLlmConnection,
      enabledSourceSlugs: config?.defaults?.enabledSourceSlugs ?? [],
      // Top-level, not under defaults. An invalid stored value reads as "none".
      chatStarters: (await import('@phaneris/shared/workspaces')).readChatStarters(config?.chatStarters),
    }
  })

  // Update a workspace setting
  server.handle(RPC_CHANNELS.workspace.SETTINGS_UPDATE, async (_ctx, workspaceId: string, key: string, value: unknown) => {
    const workspace = getWorkspaceOrThrow(workspaceId)
    const normalizedValue = key === 'workingDirectory' && typeof value === 'string'
      ? value.trim()
      : value

    // Validate key is a known workspace setting
    const validKeys = ['name', 'model', 'enabledSourceSlugs', 'permissionMode', 'cyclablePermissionModes', 'thinkingLevel', 'workingDirectory', 'localMcpEnabled', 'defaultLlmConnection', 'chatStarters', 'assistantMemory', 'assistantTaskConcurrency']
    if (!validKeys.includes(key)) {
      throw new Error(`Invalid workspace setting key: ${key}. Valid keys: ${validKeys.join(', ')}`)
    }

    // Chat starters are validated here, at the RPC boundary: the UI is not the
    // only caller, and "at most 3, non-empty, bounded" has to hold for anything
    // that reaches config.json. A rejected payload throws and writes nothing.
    let normalizedStarters: unknown
    const normalizedMemoryPolicy = key === 'assistantMemory' ? parseAssistantMemoryPolicy(value) : undefined
    if (key === 'chatStarters') {
      const { normalizeChatStarters } = await import('@phaneris/shared/workspaces')
      normalizedStarters = normalizeChatStarters(value) ?? []
    }

    // Validate defaultLlmConnection exists before saving
    if (key === 'defaultLlmConnection' && normalizedValue !== undefined && normalizedValue !== null) {
      const { getLlmConnection } = await import('@phaneris/shared/config/storage')
      if (!getLlmConnection(normalizedValue as string)) {
        throw new Error(`LLM connection "${normalizedValue}" not found`)
      }
    }

    if (key === 'workingDirectory' && normalizedValue !== undefined && normalizedValue !== null) {
      const validation = isValidWorkingDirectory(String(normalizedValue))
      if (!validation.valid) {
        throw new Error(validation.reason!)
      }
    }

    // Resolve dependencies before taking the snapshot; no async gap between
    // reading it and the atomic save when a UI edit overlaps an assistant edit.
    const connections = key === 'defaultLlmConnection' ? await import('@phaneris/shared/config') : undefined
    const { loadWorkspaceConfig, saveWorkspaceConfig } = await import('@phaneris/shared/workspaces')
    const config = loadWorkspaceConfig(workspace.rootPath)
    if (!config) {
      throw new Error(`Failed to load workspace config: ${workspaceId}`)
    }

    // Handle 'name' specially - it's a top-level config property, not in defaults
    if (key === 'assistantMemory') {
      config.assistantMemory = normalizedMemoryPolicy!
    } else if (key === 'name') {
      config.name = String(normalizedValue).trim()
    } else if (key === 'assistantTaskConcurrency') {
      if (normalizedValue == null) {
        delete config.assistantTasks?.concurrency
        if (config.assistantTasks && !Object.keys(config.assistantTasks).length) delete config.assistantTasks
      } else {
        if (typeof normalizedValue !== 'number' || !Number.isSafeInteger(normalizedValue) || normalizedValue < 1) {
          throw new Error('Assistant task concurrency must be a positive integer')
        }
        config.assistantTasks = { ...config.assistantTasks, concurrency: normalizedValue }
      }
    } else if (key === 'localMcpEnabled') {
      // Store in localMcpServers.enabled (top-level, not in defaults)
      config.localMcpServers = config.localMcpServers || { enabled: true }
      config.localMcpServers.enabled = Boolean(normalizedValue)
    } else if (key === 'chatStarters') {
      // Top-level field, not in defaults. An empty list clears it.
      const starters = normalizedStarters as Array<{ label: string; prompt: string }>
      if (starters.length > 0) config.chatStarters = starters
      else delete config.chatStarters
    } else {
      // Update the setting in defaults
      config.defaults = config.defaults || {}
      ;(config.defaults as Record<string, unknown>)[key] = normalizedValue
    }

    // A connection and its model are one configuration. Clear an incompatible
    // model in the same write, including when returning to the app default.
    if (connections && config.defaults?.model) {
      const { getDefaultLlmConnection, getLlmConnection, getModelsForProviderType, getStoredModelCatalog } = connections;
      const slug = typeof normalizedValue === 'string' ? normalizedValue : getDefaultLlmConnection();
      const connection = slug ? getLlmConnection(slug) : null;
      const models = connection ? getStoredModelCatalog(connection) ?? getModelsForProviderType(connection.providerType, connection.piAuthProvider) : [];
      if (!models.some(model => (typeof model === 'string' ? model : model.id) === config.defaults!.model)) delete config.defaults.model;
    }

    // Save the config
    saveWorkspaceConfig(workspace.rootPath, config)
    if (key === 'assistantMemory') deps.sessionManager?.scheduleAssistantMemory?.(workspaceId)
    deps.platform.logger.info(`Workspace setting updated: ${key} = ${JSON.stringify(normalizedValue)}`)
  })

  // ============================================================
  // User Preferences
  // ============================================================

  // Read user preferences file
  server.handle(RPC_CHANNELS.preferences.READ, async () => {
    const path = getPreferencesPath()
    if (!existsSync(path)) {
      return { content: '{}', exists: false, path }
    }
    return { content: readFileSync(path, 'utf-8'), exists: true, path }
  })

  // Write user preferences file (validates JSON before saving)
  server.handle(RPC_CHANNELS.preferences.WRITE, async (_, content: string, expectedContent?: string) => {
    try {
      JSON.parse(content) // Validate JSON
      const path = getPreferencesPath()
      if (expectedContent !== undefined && (existsSync(path) ? readFileSync(path, 'utf-8') : '{}') !== expectedContent) {
        return { success: false, conflict: true }
      }
      mkdirSync(dirname(path), { recursive: true })
      atomicWriteFileSync(path, content, { mode: 0o600 })
      return { success: true }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
    }
  })

  // ============================================================
  // Session Drafts (persisted input text)
  // ============================================================

  const draftOwner = async (ctx: RequestContext, sessionId?: string) => {
    await deps.sessionManager.waitForInit()
    const workspaceId = ctx.workspaceId ?? deps.windowManager?.getWorkspaceForWindow(ctx.webContentsId!)
    const workspace = getWorkspaceOrThrow(workspaceId ?? '')
    if (sessionId && deps.sessionManager.getSessionWorkspaceId(sessionId) !== workspace.id) {
      throw new Error(`Session ${sessionId} not found in workspace`)
    }
    return workspace
  }
  const draftWorkspace = async (ctx: RequestContext, id: string) => (await draftOwner(ctx, id)).rootPath
  // Get draft for a session (text + attachment refs)
  server.handle(RPC_CHANNELS.drafts.GET, async (ctx, sessionId: string) => {
    return getSessionDraft(await draftWorkspace(ctx, sessionId), sessionId)
  })

  // Set draft for a session (empty drafts are cleared)
  server.handle(RPC_CHANNELS.drafts.SET, async (ctx, sessionId: string, draft: import('@phaneris/shared/config').SessionDraft) => {
    setSessionDraft(await draftWorkspace(ctx, sessionId), sessionId, draft)
  })

  // Delete draft for a session
  server.handle(RPC_CHANNELS.drafts.DELETE, async (ctx, sessionId: string) => {
    deleteSessionDraft(await draftWorkspace(ctx, sessionId), sessionId)
  })

  server.handle(RPC_CHANNELS.drafts.READER_FOLLOW_UPS, async (ctx, sessionId: string, change?: ReaderFollowUpChange) => {
    const root = await draftWorkspace(ctx, sessionId)
    const state = accessReaderFollowUps(root, sessionId, change)
    const workspaceId = deps.sessionManager.getSessionWorkspaceId(sessionId)
    if (change && workspaceId) pushTyped(server, RPC_CHANNELS.drafts.READER_FOLLOW_UPS_CHANGED, { to: 'workspace', workspaceId }, sessionId, state.version)
    return state
  })

  // Get all drafts (for loading on app start)
  server.handle(RPC_CHANNELS.drafts.GET_ALL, async (ctx) => {
    const workspace = await draftOwner(ctx)
    const manager = deps.sessionManager
    const ids = manager.getSessionIds?.(workspace.id) ?? manager.getSessions(workspace.id).map(session => session.id)
    return getCatalogDrafts(workspace.rootPath, ids,
      id => manager.getSessionWorkspaceId(id) === workspace.id)
  })

  // ============================================================
  // Input Settings
  // ============================================================

  const broadcastInputPreferences = (config: typeof import('@phaneris/shared/config/storage')) => {
    pushTyped(server, RPC_CHANNELS.input.PREFERENCES_CHANGED, { to: 'all' }, {
      autoCapitalisation: config.getAutoCapitalisation(),
      sendMessageKey: config.getSendMessageKey(),
      spellCheck: config.getSpellCheck(),
    })
  }

  // Get auto-capitalisation setting
  server.handle(RPC_CHANNELS.input.GET_AUTO_CAPITALISATION, async () => {
    const { getAutoCapitalisation } = await import('@phaneris/shared/config/storage')
    return getAutoCapitalisation()
  })

  // Set auto-capitalisation setting
  server.handle(RPC_CHANNELS.input.SET_AUTO_CAPITALISATION, async (_ctx, enabled: boolean) => {
    const config = await import('@phaneris/shared/config/storage')
    config.setAutoCapitalisation(enabled)
    broadcastInputPreferences(config)
  })

  // Get send message key setting
  server.handle(RPC_CHANNELS.input.GET_SEND_MESSAGE_KEY, async () => {
    const { getSendMessageKey } = await import('@phaneris/shared/config/storage')
    return getSendMessageKey()
  })

  // Set send message key setting
  server.handle(RPC_CHANNELS.input.SET_SEND_MESSAGE_KEY, async (_ctx, key: 'enter' | 'cmd-enter') => {
    const config = await import('@phaneris/shared/config/storage')
    config.setSendMessageKey(key)
    broadcastInputPreferences(config)
  })

  // Get spell check setting
  server.handle(RPC_CHANNELS.input.GET_SPELL_CHECK, async () => {
    const { getSpellCheck } = await import('@phaneris/shared/config/storage')
    return getSpellCheck()
  })

  // Set spell check setting
  server.handle(RPC_CHANNELS.input.SET_SPELL_CHECK, async (_ctx, enabled: boolean) => {
    const config = await import('@phaneris/shared/config/storage')
    config.setSpellCheck(enabled)
    broadcastInputPreferences(config)
  })

  // ============================================================
  // Power Settings
  // ============================================================

  // Get keep awake while running setting
  server.handle(RPC_CHANNELS.power.GET_KEEP_AWAKE, async () => {
    const { getKeepAwakeWhileRunning } = await import('@phaneris/shared/config/storage')
    return getKeepAwakeWhileRunning()
  })

  // ============================================================
  // Appearance Settings
  // ============================================================

  // Get rich tool descriptions setting
  server.handle(RPC_CHANNELS.appearance.GET_RICH_TOOL_DESCRIPTIONS, async () => {
    const { getRichToolDescriptions } = await import('@phaneris/shared/config/storage')
    return getRichToolDescriptions()
  })

  // Set rich tool descriptions setting
  server.handle(RPC_CHANNELS.appearance.SET_RICH_TOOL_DESCRIPTIONS, async (_ctx, enabled: boolean) => {
    const { setRichToolDescriptions } = await import('@phaneris/shared/config/storage')
    setRichToolDescriptions(enabled)
  })

  // ============================================================
  // Prompt Caching Settings
  // ============================================================

  // Get long-lived prompt cache retention setting
  server.handle(RPC_CHANNELS.caching.GET_EXTENDED_PROMPT_CACHE, async () => {
    const { getExtendedPromptCache } = await import('@phaneris/shared/config/storage')
    return getExtendedPromptCache()
  })

  // Set long-lived prompt cache retention (Pi SDK native cacheRetention)
  server.handle(RPC_CHANNELS.caching.SET_EXTENDED_PROMPT_CACHE, async (_ctx, enabled: boolean) => {
    const { setExtendedPromptCache } = await import('@phaneris/shared/config/storage')
    setExtendedPromptCache(enabled)
    deps.sessionManager.refreshExtendedPromptCache?.(enabled)
  })

  server.handle(RPC_CHANNELS.caching.GET_CONTEXT_POLICY, async () => {
    const { getContextPolicy } = await import('@phaneris/shared/config/storage')
    return getContextPolicy()
  })
  server.handle(RPC_CHANNELS.caching.GET_COMPACTION_THRESHOLD, async () => {
    const { getCompactionThreshold } = await import('@phaneris/shared/config/storage')
    return getCompactionThreshold()
  })
  server.handle(RPC_CHANNELS.caching.SET_COMPACTION_THRESHOLD, async (_ctx, value: unknown) => {
    const { isCompactionThreshold } = await import('@phaneris/shared/agent/compaction-threshold')
    if (!isCompactionThreshold(value)) throw new Error('Invalid compaction threshold')
    const { setCompactionThreshold } = await import('@phaneris/shared/config/storage')
    setCompactionThreshold(value)
    await deps.sessionManager.refreshCompactionThreshold?.()
  })
  server.handle(RPC_CHANNELS.caching.SET_CONTEXT_POLICY, async (_ctx, policy: unknown) => {
    const { isContextPolicy } = await import('@phaneris/shared/agent/context-policy')
    if (!isContextPolicy(policy)) throw new Error('Invalid context policy')
    const { setContextPolicy } = await import('@phaneris/shared/config/storage')
    setContextPolicy(policy)
    // Applies to the next request; session-specific overrides remain authoritative.
    await deps.sessionManager.refreshContextPolicy?.()
  })
  server.handle(RPC_CHANNELS.caching.GET_PROMPT_CACHE_WARMING, async () => {
    const { getPromptCacheWarming } = await import('@phaneris/shared/config/storage')
    return getPromptCacheWarming()
  })

  server.handle(RPC_CHANNELS.caching.SET_PROMPT_CACHE_WARMING, async (_ctx, enabled: boolean) => {
    if (typeof enabled !== 'boolean') throw new Error('Prompt cache warming must be a boolean')
    const { setPromptCacheWarming } = await import('@phaneris/shared/config/storage')
    setPromptCacheWarming(enabled)
    deps.sessionManager.refreshPromptCacheWarming?.(enabled)
  })

  // ============================================================
  // RTK Token-Optimization Settings
  // ============================================================

  // Get rtk Bash-output compression setting
  server.handle(RPC_CHANNELS.rtk.GET_ENABLED, async () => {
    const { getRtkEnabled } = await import('@phaneris/shared/config/storage')
    return getRtkEnabled()
  })

  // Set rtk Bash-output compression setting
  server.handle(RPC_CHANNELS.rtk.SET_ENABLED, async (_ctx, enabled: boolean) => {
    const { setRtkEnabled } = await import('@phaneris/shared/config/storage')
    setRtkEnabled(enabled)
  })

  server.handle(RPC_CHANNELS.rtk.GET_EXCLUSIONS, async () => {
    const { getRtkExcludeCommands } = await import('@phaneris/shared/config/appearance')
    return getRtkExcludeCommands()
  })

  server.handle(RPC_CHANNELS.rtk.SET_EXCLUSIONS, async (_ctx, commands: unknown) => {
    const { setRtkExcludeCommands } = await import('@phaneris/shared/config/appearance')
    return setRtkExcludeCommands(commands)
  })

  // Detect rtk installation (used by Settings UI to swap install prompt ↔ toggle)
  server.handle(RPC_CHANNELS.rtk.GET_STATUS, async (_ctx, opts?: { forceRecheck?: boolean }) => {
    const { getRtkStatusAsync } = await import('@phaneris/shared/agent')
    return getRtkStatusAsync(opts)
  })

  // Token-savings summary from `rtk gain --format json` (efficiency meter)
  server.handle(RPC_CHANNELS.rtk.GET_GAIN, async () => {
    const { getRtkGain } = await import('@phaneris/shared/agent')
    return getRtkGain()
  })

  // ============================================================
  // Tools Settings
  // ============================================================

  server.handle(RPC_CHANNELS.tools.GET_BROWSER_TOOL_ENABLED, async () => {
    const { getBrowserToolEnabled } = await import('@phaneris/shared/config/storage')
    return getBrowserToolEnabled()
  })

  server.handle(RPC_CHANNELS.tools.SET_BROWSER_TOOL_ENABLED, async (_ctx, enabled: boolean) => {
    const { setBrowserToolEnabled } = await import('@phaneris/shared/config/storage')
    setBrowserToolEnabled(enabled)
    deps.sessionManager.refreshBrowserToolAvailability(enabled)
  })

  // ============================================================
  // Network Proxy Settings
  // ============================================================

  // Get network proxy settings
  server.handle(RPC_CHANNELS.settings.GET_NETWORK_PROXY, async () => {
    const { getNetworkProxySettings } = await import('@phaneris/shared/config/storage')
    return getNetworkProxySettings()
  })
}
