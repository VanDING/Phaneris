import { decisionGroups } from './decision-features'
import { atom } from 'jotai'
import {
  SETTINGS_PAGES,
  getSettingsPage,
  settingsDestination,
  type SettingsSubpage,
} from '../../../shared/settings-registry'

/** One navigation request, including when the destination page is already selected. */
export const settingsTargetAtom = atom<{
  page: SettingsSubpage
  key: string
  section?: SettingsSubpage
  label: string
} | null>(null)

const searchTerms: Partial<Record<SettingsSubpage, string[]>> = {
  preferences: [
    'settings.preferences.activity',
    'settings.profile.edit',
    'settings.profile.callMe',
    'settings.profile.bio',
    'settings.preferences.name',
    'settings.preferences.notes',
    'settings.profile.avatar',
    'settings.preferences.timezone',
    'settings.preferences.location',
    'settings.preferences.city',
    'settings.preferences.region',
    'settings.preferences.country',
    'settings.profile.notes',
    'settings.profile.language',
  ],
  usage: [
    'settings.usage.trend',
    'settings.usage.requests',
    'run.metric.cost',
    'settings.preferences.totalSessions',
    'settings.preferences.lifetimeTokens',
  ],
  app: [
    'settings.notifications.title',
    'settings.power.title',
    'settings.appearance.language',
    'settings.extra.reminders',
    'settings.notifications.desktopNotifications',
    'settings.power.keepScreenAwake',
    'settings.appearance.backgroundFinishedChip',
    'settings.about.versionAndUpdates',
  ],
  appearance: [
    'settings.appearance.mode',
    'settings.general.colors',
    'settings.appearance.workspaceAvatarColor',
    'settings.appearance.colorTheme',
    'settings.appearance.font',
    'settings.appearance.kanbanBoard',
    'settings.appearance.kanbanColumnStatus',
    'settings.appearance.dark',
    'settings.appearance.light',
    'settings.appearance.connectionIcons',
    'settings.appearance.projectColorTreatment',
    'settings.appearance.toolIcons',
  ],
  display: [
    'settings.display.layout',
    'settings.display.nextView',
    'settings.display.diff',
    'diff.enableBackground',
    'trajectory.views.trajectory',
    'trajectory.views.context',
    'trajectory.toolbar.duration',
  ],
  input: [
    'settings.input.sendMessageWith',
    'settings.input.typing',
    'settings.input.autoCapitalisation',
    'settings.input.spellCheck',
  ],
  ai: [
    'settings.ai.connections',
    'settings.ai.thinking',
    'settings.ai.defaultSection',
    'settings.ai.context.title',
    'settings.ai.context.threshold',
    'settings.ai.utility.title',
    'settings.ai.utility.model',
    'settings.ai.images.defaultModel',
    'settings.ai.performance',
    'settings.ai.cacheTitle',
    'settings.ai.images.title',
    'settings.ai.promptCacheWarming',
    'settings.ai.extendedPromptCache',
  ],
  decisions: [
    'settings.ai.decisions.service',
    'settings.ai.decisions.keySource',
    'settings.ai.decisions.apiKey',
    'settings.ai.decisions.baseUrl',
    'settings.ai.decisions.model',
    'settings.ai.decisions.test',
    'settings.extra.deadline',
    ...decisionGroups.flatMap((group) => [group.title, ...group.toggles.map((item) => item.label)]),
  ],
  tools: [
    'settings.tools.builtInBrowser',
    'settings.appearance.richToolDescriptions',
    'settings.ai.rtk.title',
    'settings.extra.remoteScripts',
    'settings.extra.fullOutput',
    'Git Bash',
    'RTK',
  ],
  server: [
    'settings.server.remoteAccess',
    'settings.server.port',
    'settings.server.certificate',
    'settings.server.privateKey',
  ],
  workspace: [
    'settings.workspace.workspaceInfo',
    'settings.workspace.defaultWorkingDir',
    'settings.memory.title',
    'settings.memory.learning',
    'settings.memory.use',
    'settings.assistant.branches',
    'settings.assistant.manageBranches',
    'settings.extra.assistantTasks',
    'settings.extra.concurrency',
    'settings.workspace.localMcpServers',
    'settings.workspace.icon',
  ],
  defaults: [
    'settings.workspace.defaultSources',
    'settings.workspace.chatStartersTitle',
    'settings.ai.workspaceModels',
  ],
  permissions: [
    'settings.workspace.defaultMode',
    'settings.workspace.modeCycling',
    'settings.permissions.defaultPermissions',
  ],
  labels: ['settings.labels.autoApplyRules', 'settings.labels.labelHierarchy'],
  messaging: [
    'settings.extra.messaging',
    'settings.messaging.telegram.title',
    'settings.messaging.whatsapp.title',
    'settings.messaging.wecom.title',
    'settings.messaging.lark.title',
    'settings.messaging.wechat.title',
    'WeCom',
    'Lark',
    'WeChat',
  ],
}

interface SearchResult {
  id: SettingsSubpage
  label: string
  key: string
  match?: string
  section?: SettingsSubpage
}

const proxyTerms = [
  'settings.network.title',
  'settings.network.httpProxy',
  'settings.network.httpsProxyLabel',
  'settings.network.bypassRules',
]

/** Rank individual settings, keeping full page names ahead of matching fields on other pages. */
export function searchSettings(
  query: string,
  translate: (key: string) => string,
  capabilities: { proxy: boolean; server: boolean }
): SearchResult[] {
  const needle = query.trim().toLocaleLowerCase()
  const results = new Map<string, SearchResult & { score: number }>()
  for (const entry of SETTINGS_PAGES) {
    if (entry.id === 'server' && !capabilities.proxy && !capabilities.server) continue
    const id = settingsDestination(entry.id)
    const label = translate(getSettingsPage(id).labelKey)
    const terms =
      entry.id === 'server'
        ? [...(capabilities.proxy ? proxyTerms : []), ...(capabilities.server ? searchTerms.server! : [])]
        : (searchTerms[entry.id] ?? [])
    for (const term of [entry.labelKey, entry.alias, entry.id, ...terms]) {
      if (!term) continue
      const text = term.includes('.') ? translate(term) : term
      const value = text.toLocaleLowerCase()
      if (!value.includes(needle)) continue
      const page = entry.id === id && (term === entry.labelKey || term === entry.alias || term === entry.id)
      const section = entry.id !== id && (term === entry.labelKey || term === entry.id) ? entry.id : undefined
      const match = page ? undefined : section ? translate(entry.labelKey) : text
      const score = (value === needle ? 0 : value.startsWith(needle) ? 2 : 4) + (page ? 0 : 1)
      const hash = id + '/' + (match ?? '')
      if ((results.get(hash)?.score ?? Infinity) <= score) continue
      results.set(hash, { id, label, match, key: page ? '' : term, section, score })
    }
  }
  return [...results.values()].sort((a, b) => a.score - b.score)
}
