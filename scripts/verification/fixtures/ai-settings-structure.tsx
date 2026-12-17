/** Actual settings pages; synthetic accounts and an in-memory transport only. */
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import { Provider } from 'jotai'
import { I18nextProvider } from 'react-i18next'
import i18next from 'i18next'
import en from '../../../packages/shared/src/i18n/locales/en.json'
import zh from '../../../packages/shared/src/i18n/locales/zh-Hans.json'
import { AGNES_AI, imageProviderForConnection } from '../../../packages/shared/src/config/image-generation'
import { TooltipProvider } from '@phaneris/ui'
import { EscapeInterruptProvider } from '../../../apps/electron/src/renderer/context/EscapeInterruptContext'
import { ModalProvider } from '../../../apps/electron/src/renderer/context/ModalContext'
import { ThemeProvider } from '../../../apps/electron/src/renderer/context/ThemeContext'
import { AppShellProvider, type AppShellContextType } from '../../../apps/electron/src/renderer/context/AppShellContext'
import DecisionSettingsPage from '../../../apps/electron/src/renderer/pages/settings/DecisionSettingsPage'
import AiSettingsPage from '../../../apps/electron/src/renderer/pages/settings/AiSettingsPage'
import MessagingSettingsPage from '../../../apps/electron/src/renderer/pages/settings/MessagingSettingsPage'
import { NavigationContext } from '../../../apps/electron/src/renderer/context/NavigationContext'
import WorkspaceSettingsPage from '../../../apps/electron/src/renderer/pages/settings/WorkspaceSettingsPage'
import DefaultsSettingsPage from '../../../apps/electron/src/renderer/pages/settings/DefaultsSettingsPage'
import ToolsSettingsPage from '../../../apps/electron/src/renderer/pages/settings/ToolsSettingsPage'
import PermissionsSettingsPage from '../../../apps/electron/src/renderer/pages/settings/PermissionsSettingsPage'
import { createClientPlatform, initializeClient } from '../../../apps/electron/src/renderer/platform/client'
import { DEFAULT_THEME_FILE } from '../../../packages/shared/src/config/theme'
import { navigate, routes, NAVIGATE_EVENT } from '../../../apps/electron/src/renderer/lib/navigate'
import '../../../apps/electron/src/renderer/index.css'

const params = new URLSearchParams(location.search)
const language = params.get('lang') ?? 'en', mode = params.get('mode') === 'dark' ? 'dark' : 'light'
await i18next.init({ lng: language, keySeparator: false, resources: { en: { translation: en }, 'zh-Hans': { translation: zh } } })
const scenario = params.get('scenario') ?? 'ready'
const catalog: any[] = [
  { slug: 'openai', name: 'OpenAI', providerType: 'pi', piAuthProvider: 'openai', authType: 'api_key', isDefault: true, isAuthenticated: true, defaultModel: 'gpt-5.4', models: [{ id: 'gpt-5.4', name: 'GPT-5.4', description: '', supportsImages: true }] },
  { slug: 'router', name: 'OpenRouter', providerType: 'pi', piAuthProvider: 'openrouter', authType: 'api_key', isAuthenticated: true, defaultModel: 'anthropic/claude-sonnet-4.6', models: ['anthropic/claude-sonnet-4.6'] },
  { slug: 'chatgpt', name: 'ChatGPT Plus', providerType: 'pi', piAuthProvider: 'openai-codex', authType: 'oauth', isAuthenticated: true, defaultModel: 'text-only', models: [{ id: 'text-only', name: 'Text Model', description: '', supportsImages: false }, { id: 'vision', name: 'Vision Model', description: '', supportsImages: true }] },
]
const workspaces = ['Research', 'Writing', 'Design'].map((name, index) => ({ id: `workspace-${index}`, name, rootPath: `/fixture/${name}` }))
const state = {
  callLlm: null as { connectionSlug: string; model: string } | null,
  connections: scenario === 'subscription' ? [{ ...catalog[2], isDefault: true }] : catalog,
  compactionThreshold: null as { percent: number } | number | null, failThreshold: false,
  activeWorkspaceId: 'workspace-0', contextPolicy: 'compact', thinking: 'medium', extendedCache: false, warming: false, rtk: false,
  failContext: false, failImages: false, failWorkspace: false, failWorkspaceLoad: scenario === 'workspace-error', failCache: false, failRtk: false,
  failDecisions: scenario === 'decision-error', failImageLoad: scenario === 'image-error',
  delayWorkspace: false,
  releaseWorkspace: null as (() => void) | null,
  image: (scenario === 'broken' ? { connectionSlug: 'openai', model: 'gpt-image-2' } : scenario === 'deleted' ? { connectionSlug: 'deleted-account', model: 'gpt-image-2' } : {}) as { connectionSlug?: string; model?: string },
  workspaceById: Object.fromEntries(workspaces.map(w => [w.id, { name: w.name, permissionMode: 'ask', ...(w.id === 'workspace-0' ? { defaultLlmConnection: 'router', model: 'anthropic/claude-sonnet-4.6' } : {}) }])) as Record<string, any>,
  calls: [] as Array<{ method: string; args: any[] }>,
  decision: { settings: { enabled: false, provider: 'typesafe', model: 'jev', features: { guardedMode: true, suggestions: true, smartTitles: true, adaptiveThinking: true, midTurnMessages: true, largeResults: true } }, providersWithKey: [], reusableConnections: [], guardedMode: { available: false, reason: 'disabled' }, presets: [{ id: 'typesafe', label: 'TypeSafe', requiresKey: true, baseUrl: 'https://api.typesafe.ai', defaultModel: 'jev', keyPlaceholder: 'API key' }] } as any,
}
if (scenario === 'broken') state.connections[0] = { ...state.connections[0], isAuthenticated: false }
if (scenario === 'gateway-only') state.connections = [{ ...catalog[2], isDefault: true }]
if (scenario === 'agnes') state.connections.push({
  slug: 'agnes', name: 'Agnes AI', providerType: 'pi_compat', authType: 'api_key_with_endpoint', isAuthenticated: true,
  customEndpoint: { api: 'openai-completions' }, baseUrl: AGNES_AI.url, defaultModel: AGNES_AI.chatModels[0].id, models: AGNES_AI.chatModels.map(m => m.id),
})
if (scenario === 'compatible' || scenario === 'gateway-only') state.connections.push({ slug: 'compatible', name: 'Image Gateway', providerType: 'pi_compat', piAuthProvider: 'openai', authType: 'api_key_with_endpoint', customEndpoint: { api: 'openai-completions' }, baseUrl: 'https://gateway.example/v1', isAuthenticated: true, defaultModel: 'chat', models: ['chat'] })
const clone = (value: any) => JSON.parse(JSON.stringify(value))
const refresh = () => window.dispatchEvent(new Event('fixture-refresh'))
const imageStatus = () => {
  const connections = state.connections.filter(c => imageProviderForConnection(c)).map(c => {
    const provider = imageProviderForConnection(c)
    const models = provider === 'agnes' ? [AGNES_AI.imageModel]
      : provider === 'openai-compatible' ? (c.customEndpoint.imageModelIds ?? []).map((id: string) => ({ id, name: id }))
      : provider === 'openai' ? [{ id: 'gpt-image-2', name: 'GPT Image 2' }]
      : [{ id: 'google/gemini-2.5-flash-image', name: 'Gemini Flash Image' }]
    return { slug: c.slug, name: c.name, available: c.isAuthenticated, provider, defaultModel: models[0]?.id, models }
  })
  const selected = state.image.connectionSlug ? connections.find(c => c.slug === state.image.connectionSlug) : connections.find(c => c.available && c.provider !== 'openai-compatible')
  return clone({ settings: state.image, connections, ...(selected?.available ? { effective: { connectionSlug: selected.slug, connectionName: selected.name, model: state.image.model ?? selected.models[0]?.id } } : state.image.connectionSlug ? { error: 'The selected image account is unavailable. Update its key or choose another connection.' } : { error: 'No image-capable API-key connection is configured. Add an OpenAI or OpenRouter API connection in AI Settings.' }) })
}
const handlers: Record<string, (...args: any[]) => any> = {
  getTransportConnectionState: () => ({ status: 'connected' }),
  getRtkExcludeCommands: () => [], getRichToolDescriptions: () => true, getSkills: () => [], listLabels: () => [],
  checkGitBash: () => ({ platform: 'darwin', found: true }), getWorkspaces: () => workspaces,
  getWorkspaceSettings: async id => {
    if (state.failWorkspaceLoad) throw Error('Fixture workspace unavailable')
    const snapshot = clone(state.workspaceById[id])
    if (state.delayWorkspace && id === 'workspace-0') {
      // Hold the next settings read until the test switches to a different workspace.
      state.delayWorkspace = false
      await new Promise<void>(resolve => { state.releaseWorkspace = resolve })
      state.releaseWorkspace = null
    }
    return snapshot
  },
  updateWorkspaceSetting: (id, key, value) => {
    if (state.failWorkspace) throw Error('Fixture workspace save failed')
    const ws = state.workspaceById[id]; ws[key] = value
    if (key === 'defaultLlmConnection') { const c = state.connections.find(c => c.slug === (value || state.connections.find(c => c.isDefault)?.slug)); if (!c?.models.some((m: any) => (typeof m === 'string' ? m : m.id) === ws.model)) ws.model = undefined }
  },
  getDefaultThinkingLevel: () => state.thinking, setDefaultThinkingLevel: value => { state.thinking = value; return { success: true } },
  getExtendedPromptCache: () => state.extendedCache, setExtendedPromptCache: value => { if (state.failCache) throw Error('Fixture cache save failed'); state.extendedCache = value },
  getPromptCacheWarming: () => state.warming, setPromptCacheWarming: value => { if (state.failCache) throw Error('Fixture cache save failed'); state.warming = value },
  getCompactionThreshold: () => state.compactionThreshold, setCompactionThreshold: value => { if (state.failThreshold) throw Error('Fixture threshold save failed'); state.compactionThreshold = value },
  getContextPolicy: () => state.contextPolicy, setContextPolicy: policy => { if (state.failContext) throw Error('Fixture save failed'); state.contextPolicy = policy },
  getRtkEnabled: () => state.rtk, setRtkEnabled: value => { if (state.failRtk) throw Error('Fixture RTK save failed'); state.rtk = value },
  getRtkStatus: () => ({ installed: true, path: '/fixture/rtk', version: '0.31.0', outdated: false }), getRtkGain: () => null, getCredentialHealth: () => ({ issues: [], healthy: true }),
  getDecisionLayerStatus: () => { if (state.failDecisions) throw Error('Fixture decision unavailable'); return clone(state.decision) },
  setDecisionLayerSettings: patch => { Object.assign(state.decision.settings, { ...patch, features: { ...state.decision.settings.features, ...patch.features } }); return clone(state.decision.settings) },
  getCallLlmSettings: () => state.callLlm,
  setCallLlmSettings: settings => { state.callLlm = settings; return settings },
  getImageGenerationSettings: () => { if (state.failImageLoad) throw Error('Fixture image status unavailable'); return imageStatus() },
  discoverImageGenerationModels: slug => {
    if (scenario === 'catalog-error') throw Error('HTTP 403')
    return slug === 'openai' ? [{ id: 'gpt-image-2', name: 'GPT Image 2' }] : [{ id: 'studio', name: 'Studio' }]
  },
  setImageGenerationSettings: settings => {
    if (state.failImages) throw Error('Fixture image save failed')
    if (settings.model && !settings.connectionSlug) throw Error('Orphan image model')
    if (settings.connectionSlug && !settings.model && !imageStatus().connections.find((c: any) => c.slug === settings.connectionSlug)?.defaultModel) throw Error('Missing model')
    state.image = settings
    return imageStatus()
  },
  getThemePreferences: () => ({ mode, colorTheme: 'default', font: 'theme' }), getWorkspaceColorTheme: () => null, loadPresetTheme: () => DEFAULT_THEME_FILE, getSystemTheme: () => mode === 'dark',
  getPiProviderBaseUrl: () => null, getPiProviderModels: () => ({ models: [] }), getWorkspaceIcon: () => null, readWorkspaceImage: () => null, getSources: () => [],
  getDefaultPermissionsConfig: () => ({ config: null, path: null }), getWorkspacePermissionsConfig: () => null,
  testLlmConnection: () => ({ success: false, error: 'Fixture authentication failed. Update your API key and retry.' }),
  getLlmConnection: slug => clone(state.connections.find(c => c.slug === slug)),
  getMessagingConfig: () => ({ enabled: true, runtime: {
    wechat: { connected: true, state: 'connected' },
    ...(scenario === 'telegram' && { telegram: { connected: true, state: 'connected', identity: 'test_bot' } }),
  } }),
  getMessagingBindings: () => (scenario === 'telegram' ? [
    { id: 'dm', platform: 'telegram', sessionId: 'direct', channelName: 'Direct', enabled: true },
    { id: 'topic', platform: 'telegram', sessionId: 'topic', threadId: 7, channelName: 'Review', enabled: true },
  ] : [{ id: 'wechat-binding', platform: 'wechat', sessionId: 'wechat-session', channelName: 'Assistant', enabled: true }]),
  getMessagingPlatformAccessMode: () => 'owner-only',
  getMessagingPlatformOwners: () => [],
  getMessagingPendingSenders: () => [],
  getMessagingSupergroup: () => scenario === 'telegram' ? { chatId: '123', title: 'Team' } : null,
  setDefaultLlmConnection: slug => { state.connections = state.connections.map(c => ({ ...c, isDefault: c.slug === slug })); refresh(); return { success: true } },
  saveLlmConnection: c => { state.connections = state.connections.map(old => old.slug === c.slug ? { ...old, ...c } : old); refresh(); return { success: true } },
  renameLlmConnection: (slug, name) => { state.connections = state.connections.map(c => c.slug === slug ? { ...c, name } : c); refresh(); return { success: true } },
  testLlmConnectionSetup: () => ({ success: true }),
  setupLlmConnection: setup => {
    if (setup.updateOnly) {
      const c = state.connections.find(c => c.slug === setup.slug)
      if (!c) return { success: false }
      c.utilityModel = setup.utilityModel ?? undefined
    } else {
      state.connections = [...state.connections, { ...catalog[0], slug: setup.slug, name: setup.create?.name ?? 'Image API', isDefault: false,
        piAuthProvider: setup.piAuthProvider, ...(setup.customEndpoint ? { providerType: 'pi_compat', authType: 'api_key_with_endpoint',
          baseUrl: setup.baseUrl, customEndpoint: setup.customEndpoint, models: setup.models, defaultModel: undefined } : {}) }]
    }
    refresh()
    return { success: true }
  },
  getLlmConnectionApiKey: slug => slug === 'compatible' ? 'synthetic-stored-key' : '', deleteLlmConnection: slug => { state.connections = state.connections.filter(c => c.slug !== slug); refresh(); return { success: true } },
}
const pages = { ai: AiSettingsPage, decisions: DecisionSettingsPage, workspace: WorkspaceSettingsPage, defaults: DefaultsSettingsPage, permissions: PermissionsSettingsPage, tools: ToolsSettingsPage }
type Page = keyof typeof pages
Object.assign(window, {
  electronAPI: new Proxy({}, { get: (_target, key: string) => key.startsWith('on') ? () => () => {} : async (...args: any[]) => { state.calls.push({ method: key, args }); return handlers[key]?.(...args) } }),
  aiStructureState: () => state, aiStructureRefresh: refresh,
  aiStructureNavigate: (page: Page) => navigate(routes.view.settings(page)),
})
await initializeClient(createClientPlatform('web', window.electronAPI), window.electronAPI)
function App() {
  const [route, setRoute] = React.useState(params.get('page') ?? 'ai')
  const [, render] = React.useReducer(n => n + 1, 0)
  React.useEffect(() => {
    const onNavigate = (event: Event) => {
      const value = (event as CustomEvent).detail.route
      const page = (Object.keys(pages) as Page[]).find(key => routes.view.settings(key) === value)
      if (page) setRoute(page)
    }
    window.addEventListener(NAVIGATE_EVENT, onNavigate); window.addEventListener('fixture-refresh', render)
    return () => { window.removeEventListener(NAVIGATE_EVENT, onNavigate); window.removeEventListener('fixture-refresh', render) }
  }, [])
  const shell = { workspaces, activeWorkspaceId: state.activeWorkspaceId, llmConnections: state.connections, refreshLlmConnections: async () => refresh(), onRefreshWorkspaces: refresh,
    isCompactMode: false, pendingPermissions: new Map(), pendingCredentials: new Map(), pendingQuestions: new Map(), sessionOptions: new Map(), sessions: [], sources: [], skills: [], labels: [], statuses: [] } as unknown as AppShellContextType
  const messaging = route === 'messaging' && (
    <NavigationContext.Provider value={{
      navigateToSession: (id: string) => { state.calls.push({ method: 'navigateToSession', args: [id] }) },
    } as React.ContextType<typeof NavigationContext>}>
      <MessagingSettingsPage />
    </NavigationContext.Provider>
  )
  const SettingsPage = pages[route as Page] ?? AiSettingsPage
  return <AppShellProvider value={shell}>
    <div className="h-screen flex flex-col bg-background">
      {messaging || <SettingsPage key={route === 'workspace' ? state.activeWorkspaceId : route} />}
    </div>
  </AppShellProvider>
}
createRoot(document.getElementById('root')!).render(<Provider><I18nextProvider i18n={i18next}><TooltipProvider><ModalProvider><EscapeInterruptProvider><ThemeProvider defaultMode={mode}><App /></ThemeProvider></EscapeInterruptProvider></ModalProvider></TooltipProvider></I18nextProvider></Provider>)
