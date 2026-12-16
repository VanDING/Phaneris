import type { MessagingConfigInfo, MessagingBindingInfo } from '../handlers/messaging-registry-interface'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { RPC_CHANNELS as c, validateRpcArguments } from '@phaneris/shared/protocol'
import { THINKING_LEVEL_IDS } from '@phaneris/shared/agent/thinking-levels'
import { DECISION_LAYER_FEATURES, RETIRED_DECISION_FEATURES, type DecisionLayerFeature } from '@phaneris/shared/decisions/settings'
import { getDefaultLlmConnection, getLlmConnection, getModelsForProviderType, getStoredModelCatalog, validateLabels } from '@phaneris/shared/config'
import { SETTINGS_PAGES, type SettingsSubpage } from '@phaneris/shared/config/settings-pages'
import { loadWorkspaceSources, saveSourceConfig } from '@phaneris/shared/sources'
import { isRegexAutoLabelRule, findLabelById } from '@phaneris/shared/labels'
import { loadLabelConfig, saveLabelConfig, listLabelsFlat } from '@phaneris/shared/labels/storage'
import { evaluateAutoLabels, validateAutoLabelRule } from '@phaneris/shared/labels/auto'
import type { PluginInstallConfirmation, PluginInstallResult, PluginSummaryDto } from '@phaneris/shared/plugins'
import { inspectSchedules, inspectRunnableAutomations, changeSchedule, savedRunReceipt, ScheduleChange, AutomationRunRequest } from './product-automations'
import { discoverProductEdits } from './product-edit-workflows'
import type { RpcServer } from '../transport/types'

const flag = z.boolean(), text = z.string().trim().min(1).max(512)
const thinking = z.enum(THINKING_LEVEL_IDS)
const mode = z.enum(['safe', 'ask', 'guarded', 'allow-all']).describe('Explore / 探索 = safe, Ask / 询问 = ask, Guarded / 受保护 = guarded, Execute / 执行 = allow-all')
const sourceChange = z.discriminatedUnion('action', [
  z.object({ action: z.literal('enable'), slug: text, enabled: flag }).strict(),
  z.object({ action: z.literal('connect_http_mcp'), name: text, provider: text, url: z.url({ protocol: /^https?$/ }).describe('Service endpoint without credentials; use the authentication flow for secrets.'), authType: z.enum(['oauth', 'bearer', 'none']) }).strict(),
])
const appendLabelRule = z.object({
  labelId: text, pattern: z.string().min(1).max(320),
  flags: z.string().min(1).max(8).optional(),
  valueTemplate: text.optional().describe('For a valued label, e.g. $1 for the first capture. Without a template the engine uses the first capture or the whole match.'),
  sample: z.string().min(1).max(256).optional().describe('If provided, verify it against the new rule before saving.'),
}).strict()
const installPlugin = z.object({ packagePath: text.describe('Absolute path to the local plugin directory the user requested.') }).strict()
function matchesLabelRule(candidate: Parameters<typeof isRegexAutoLabelRule>[0], rule: Pick<z.infer<typeof appendLabelRule>,'pattern'|'flags'|'valueTemplate'>) {
  return isRegexAutoLabelRule(candidate) && candidate.pattern === rule.pattern
    && (candidate.flags ?? 'gi') === (rule.flags ?? 'gi') && candidate.valueTemplate === rule.valueTemplate
}
type Setting = { id: string; description: string; get: string; set: string; schema: z.ZodType; field?: string;
  property?: string; nested?: string; workspaceScope?: boolean; merge?: boolean }
const setting = (id: string, description: string, get: string, set: string, schema: z.ZodType = flag): Setting =>
  ({ id, description, get, set, schema })
const workspace = (field: string, description: string, schema: z.ZodType): Setting => ({
  ...setting('workspace.' + field, description, c.workspace.SETTINGS_GET, c.workspace.SETTINGS_UPDATE, schema), field,
})
const decisionNames: Partial<Record<DecisionLayerFeature, string>> = {
  decideTool: '智能体工具', taskVerdicts: '任务裁定', semanticLabels: '语义标签规则',
  turnOutcome: '轮次结果', guardedMode: '受保护模式', riskBadges: '风险标记',
  automationConditions: '自动化条件', taskRepairs: '定向任务修复', smartTitles: '更智能的标题 智能标题',
  suggestions: '技能和数据源建议',
}
const settings: Setting[] = [
  workspace('name', '工作区名称 · workspace name', text),
  workspace('workingDirectory', '新会话默认工作目录 · default directory, null to inherit', text.nullable()),
  workspace('model', '新会话默认模型 · model on effective connection, null to inherit', text.nullable()),
  workspace('defaultLlmConnection', '新会话默认模型连接 · connection slug, null to inherit', text.nullable()),
  workspace('thinkingLevel', '工作区默认思考强度 · default thinking level for new sessions, null to inherit', thinking.nullable()),
  workspace('permissionMode', '新会话默认权限模式 · default permission mode for new sessions', mode),
  workspace('cyclablePermissionModes', '可切换权限模式 · cycling order', z.array(mode).min(2).max(4).refine(v => new Set(v).size === v.length)),
  workspace('localMcpEnabled', '本地 MCP 服务开关 · local MCP servers', flag),
  workspace('enabledSourceSlugs', '新会话默认数据源 · default sources', z.array(text).refine(v => new Set(v).size === v.length)),
  workspace('assistantMemory', '助手记忆学习与使用 · memory policy', z.object({ version: z.literal(1), learning: z.enum(['automatic', 'explicit', 'paused']), use: flag }).strict()),
  workspace('chatStarters', '新对话快捷提示 · chat starters', z.array(z.object({ label: z.string().trim().min(1).max(60), prompt: z.string().trim().min(1).max(2000) }).strict()).max(3)),
  setting('app.notifications', '应用通知 · desktop notifications', c.notification.GET_ENABLED, c.notification.SET_ENABLED),
  setting('app.keepAwake', '运行期间保持唤醒 · keep awake', c.power.GET_KEEP_AWAKE, c.power.SET_KEEP_AWAKE),
  setting('input.spellCheck', '拼写检查 · spelling', c.input.GET_SPELL_CHECK, c.input.SET_SPELL_CHECK),
  setting('input.autoCapitalisation', '自动首字母大写 · capitalisation', c.input.GET_AUTO_CAPITALISATION, c.input.SET_AUTO_CAPITALISATION),
  setting('input.sendMessageKey', '设置 → 输入 → 发送消息方式 · send shortcut. Ctrl/Command+Enter = cmd-enter; Enter = enter.',
    c.input.GET_SEND_MESSAGE_KEY, c.input.SET_SEND_MESSAGE_KEY, z.enum(['enter', 'cmd-enter'])),
  { ...setting('appearance.theme', '外观：浅色/深色模式、配色主题和字体 · theme, color scheme and font. Omitted fields are preserved.',
    c.theme.GET_PREFERENCES, c.theme.SET_PREFERENCES,
    z.object({ mode: z.enum(['light', 'dark', 'system']), colorTheme: text, font: z.enum(['theme', 'system', 'inter']) }).partial().strict().refine(v => Object.keys(v).length > 0)), merge: true },
  setting('appearance.richTools', '工具说明 · rich tool descriptions', c.appearance.GET_RICH_TOOL_DESCRIPTIONS, c.appearance.SET_RICH_TOOL_DESCRIPTIONS),
  setting('tools.browser', '浏览器工具 · browser availability', c.tools.GET_BROWSER_TOOL_ENABLED, c.tools.SET_BROWSER_TOOL_ENABLED),
  setting('ai.thinkingLevel', '应用默认思考强度 · app default thinking level', c.settings.GET_DEFAULT_THINKING_LEVEL, c.settings.SET_DEFAULT_THINKING_LEVEL, thinking),
  setting('ai.contextPolicy', '上下文管理 · context policy', c.caching.GET_CONTEXT_POLICY, c.caching.SET_CONTEXT_POLICY, z.enum(['compact', 'handoff', 'manual'])),
  setting('ai.compactionThreshold', '上下文压缩阈值 · token or percentage threshold', c.caching.GET_COMPACTION_THRESHOLD, c.caching.SET_COMPACTION_THRESHOLD,
    z.union([z.null(), z.int().min(4096), z.object({ percent: z.int().min(1).max(99) }).strict()])),
  setting('ai.extendedCache', '延长提示缓存 · extended prompt cache', c.caching.GET_EXTENDED_PROMPT_CACHE, c.caching.SET_EXTENDED_PROMPT_CACHE),
  setting('ai.cacheWarming', '缓存预热 · prompt cache warming', c.caching.GET_PROMPT_CACHE_WARMING, c.caching.SET_PROMPT_CACHE_WARMING),
  setting('tools.rtk', '终端输出压缩 · RTK compression', c.rtk.GET_ENABLED, c.rtk.SET_ENABLED),
  { ...setting('messaging.enabled', '工作区消息网关开关 · messaging integrations', c.messaging.GET_CONFIG, c.messaging.UPDATE_CONFIG), property: 'enabled', workspaceScope: true },
  { ...setting('ai.decisions', '辅助决策模型总开关 · decision model', c.decisions.GET_SETTINGS, c.decisions.SET_SETTINGS), property: 'enabled' },
  ...DECISION_LAYER_FEATURES.filter(feature => !RETIRED_DECISION_FEATURES.includes(feature)).map(feature => ({
    ...setting('decisions.' + feature, '辅助决策 · ' + (decisionNames[feature] ?? feature), c.decisions.GET_SETTINGS, c.decisions.SET_SETTINGS),
    property: feature, nested: 'features',
  })),
  setting('ai.imageGeneration', '图像生成模型及连接 · image generation defaults', c.settings.GET_IMAGE_GENERATION_SETTINGS, c.settings.SET_IMAGE_GENERATION_SETTINGS,
    z.object({ connectionSlug: text.optional(), model: text.optional() }).strict()),
]

// Navigation for workflows whose execution owner is an existing tool, a Worker, or
// the desktop. These routes are discoverable without pretending they are direct setters.
const routes = [
  ['models', '模型连接 · inspect assistant_worker_options(kind=connections/models). Use Settings → Models to add provider credentials.'],
  ['memory', '助手记忆、历史、分支 · assistant_memory_search, assistant_memory_update, assistant_context; history and branch management in workspace settings.'],
  ['tasks', '任务、目标、进度、暂停、验收 · task_query/create/amend/control/verify; assistant_worker_control for execution settings.'],
  ['skills', '技能 · Sidebar → Skills (技能); assistant_worker_options(kind=skills) lists installed skills. Delegate authoring or editing.'],
  ['plugins', '插件 · Sidebar → Plugins (插件). plugins.install installs a named local bundle of skills or prompt material. Replacements and packages with sources or startup commands need desktop review.'],
  ['projects', '项目与看板 · Sidebar → Projects (项目) → select a project for its board and metadata; assistant_worker_options(kind=projects) lists projects.'],
  ['pages', '页面和小应用 · delegate Page creation, editing and data work with the Pages tools; the user publishes.'],
  ['artifacts', '文件、产物和审核 · delegate generation or revision; inspect the exact submitted artifact revision before delivery.'],
  ['automationRules', '事件触发、多动作、脚本、Webhook 自动化 · delegate complex rule authoring and validation; use the workspace automation history for run outcomes.'],
  ['sourceSetup', '数据源、API、本地或 stdio、鉴权 · delegate custom connector setup and testing; inspect configured sources, then authenticate and activate in the requesting Session.'],
  ['labels', '标签、自动标签、状态与视图 · delegate taxonomy configuration; validate definitions and read them back.'],
  ['permissions', '自定义权限规则 · delegate workspace/source permission configuration and validate; workspace.permissionMode sets new-session defaults.'],
  ['preferences', '个人资料、长期协作偏好 · explicit collaboration memory via assistant_memory_update; Preferences owns profile and instruction editing.'],
  ['messaging', '消息渠道、绑定和配对 · Settings → Messaging owns platform credential entry and pairing; delegate authorized channel work after binding.'],
  ['server', '服务器、远程访问、网络代理 · Settings → General (设置 → 通用) for the app network proxy and available remote access settings.'],
  ['appearanceLocal', '语言、看板视觉、工作区头像、完成提示 · language in General, local window preferences in Appearance.'],
  ['shortcuts', '键盘快捷键 · Settings → Shortcuts shows bindings; input.sendMessageKey controls chat submission.'],
  ['usage', '使用量、用量统计 · Profile / personal usage analytics.'],
  ['updates', '版本与应用更新 · Settings → App owns download and restart.'],
  ['calendar', '日程、工作项 · Calendar shows scheduled workspace items; delegate work-item edits using supported planning tools.'],
  ['decisions', '决策模型与辅助功能 · Settings → Decision model owns provider, features and connectivity testing.'],
] as const

const pageTerms: Partial<Record<SettingsSubpage, string>> = {
  app: '应用 更新 通知 电源 语言 网络代理 language', ai: '模型 连接 缓存 辅助模型', decisions: '决策模型 决策辅助 超时 decision model', appearance: '外观 主题 字体 看板 头像',
  input: '输入 拼写 快捷发送', workspace: '工作区 记忆 分支', permissions: '权限',
  labels: '会话标签 标签 应用规则', messaging: '消息渠道 配对', server: '服务器 远程访问 网络代理', shortcuts: '快捷键', preferences: '个人资料 偏好 称呼 时区',
  defaults: '工作区 新会话 默认模型 目录 数据源', tools: '工具 浏览器 RTK Git Bash',
  display: '文件对比 运行视图', usage: '用量 活动 统计',
}

/** The generic tool can carry a double-quoted enum. Free text stays literal. */
function productInput(schema: z.ZodType, value: unknown) {
  const unquoted = typeof value === 'string' && /^"[^"]+"$/.test(value) ? value.slice(1,-1) : undefined
  return unquoted && schema instanceof z.ZodEnum && schema.safeParse(unquoted).success ? unquoted : value
}

export function productCapabilities(server: RpcServer | null, ws: { id: string; rootPath: string }, sessionId: string,
  projectId: () => string | undefined, connectedMcp: (slug: string) => boolean, runAutomation?: (id: string, scheduledAt?: number) => Promise<unknown>, occurrences?: (id:string) => unknown) {
  const handler = (channel: string) => server?.registeredHandler?.(channel)
  const invoke = async (channel: string, ...args: unknown[]) => {
    const method = handler(channel)
    if (!method) throw new Error('This operation is unavailable on the connected Phaneris host.')
    return method({ clientId: sessionId, workspaceId: ws.id, webContentsId: null }, ...validateRpcArguments(channel, args))
  }
  const sources = () => loadWorkspaceSources(ws.rootPath)
  const getSetting = async (item: Setting) => {
    const value = await invoke(item.get, ...(item.field ? [ws.id] : []))
    if (item.field && !value) throw new Error('Workspace settings unavailable.')
    if (item.field) return (value as Record<string, unknown>)[item.field] ?? null
    if (item.property) {
      const record = item.nested ? (value as Record<string, Record<string, unknown>>)?.[item.nested] : value as Record<string, unknown>
      if (!record || !(item.property in record)) throw new Error('The feature is unavailable or has not been initialized.')
      return record[item.property]
    }
    return item.id === 'ai.imageGeneration' ? (value as { settings: unknown }).settings : value
  }
  const sourceView = ({ config }: ReturnType<typeof sources>[number]) => ({ slug: config.slug, name: config.name, type: config.type,
    provider: config.provider, enabled: config.enabled, connectionStatus: config.connectionStatus ?? 'untested',
    authType: config.mcp?.authType ?? config.api?.authType, authenticated: config.isAuthenticated,
    ...(config.type === 'mcp' ? { connectedInThisSession: connectedMcp(config.slug) } : {}) })
  const scopeOf = (id: string) => /^(workspace\.|automations\.|labels\.|plugins\.|sources$)/.test(id) || settings.find(s => s.id === id)?.workspaceScope ? ws.id : 'application'
  const managedRecipients = async () => {
    if (!handler(c.messaging.GET_CONFIG) || !handler(c.messaging.GET_BINDINGS)) return []
    const config = await invoke(c.messaging.GET_CONFIG) as MessagingConfigInfo | null
    const account = config?.runtime.wecom?.identity
    if (!config?.enabled || !account) return []
    const bindings = await invoke(c.messaging.GET_BINDINGS) as MessagingBindingInfo[]
    return bindings.filter(b => b.enabled && b.platform === 'wecom' && b.workspaceId === ws.id)
      .map(b => ({platform:'wecom',accountId:account,bindingId:b.id,channelId:b.channelId,name:b.channelName}))
  }
  const readPlugins = async () => await invoke(c.plugins.LIST, ws.id) as { plugins: PluginSummaryDto[]; errors: unknown[] }
  const entries = () => [
    ...settings.map(item => ({ id: item.id, description: item.description, read: !!handler(item.get), write: !!handler(item.set), schema: item.schema })),
    { id: 'automations.run', description: '立即运行、手动触发或补跑一个已有定时自动化 · list runnable schedules and app-event rules, or run one saved workspace automation once by exact ID. Returns action receipts; prompt sessions may still be executing.', read: true, write: !!runAutomation, schema: AutomationRunRequest },
    { id: 'automations.schedule', description: 'Phaneris 工作区内置定时自动化、定时任务、每日/每周执行 · cron, scheduler, timer, recurring reminders. List, create, edit, pause or resume by ID. Runs create a new session in this workspace. External delivery is a separate integration.', read: true, write: true, schema: ScheduleChange },
    { id: 'sources', description: '数据源连接 · register HTTP MCP; for OAuth use source_oauth_trigger with the saved slug, then source_activate after consent. Inspect, enable or disable existing sources.', read: true, write: true, schema: sourceChange },
    { id: 'labels.autoRules', description: '自动标签规则 · inspect workspace labels and append a regex rule to an existing label. Use the label ID. For bulk, semantic or structural edits use edit.edit-auto-rules.', read: true, write: true, schema: appendLabelRule },
    { id: 'plugins.install', description: '安装插件 · inspect installed local plugins; install an additive bundle with skills or prompts. Bundles that replace resources or connect sources require desktop review.', read: !!handler(c.plugins.LIST), write: !!handler(c.plugins.ANALYZE_INSTALL) && !!handler(c.plugins.INSTALL), schema: installPlugin },
  ]
  const validateProduct = (id:string, value:unknown): void => {
    const entry = entries().find(capability => capability.id===id)
    if (!entry?.write) throw new Error('This capability has no available writer: '+id)
    const parsed = entry.schema.safeParse(productInput(entry.schema,value))
    if (!parsed.success) throw new Error('Invalid value for '+id+' before execution. '+parsed.error.message+
      '. Inspect assistant_capabilities with this ID for its writable fields. Correct the value and resubmit the intake.')
  }
  return {
    validateProduct,
    productCapabilities: async (query = '', target?: string) => {
      const term = query.trim().toLowerCase()
      const keywords = term.split(/[\s,，/]+/).filter(word => word.length >= 3)
      const matches = (id: string, description: string) => {
        const haystack = (id.replace(/([a-z])([A-Z])/g, '$1 $2') + ' ' + id + ' ' + description).toLowerCase()
        return haystack.includes(term) || keywords.length > 1 && keywords.filter(word => haystack.includes(word)).length >= Math.max(2, Math.ceil(keywords.length / 2))
      }
      return { workspaceId: ws.id, capabilities: entries().filter(e => matches(e.id, e.description)).map(({ schema, ...e }) => ({
        ...e, scope: scopeOf(e.id), ...(query.trim() && e.write ? { valueSchema: schema.toJSONSchema() } : {}),
      })), workflows: routes.filter(([id, desc]) => matches(id, desc)).map(([id, route]) => ({ id, route })),
        settingsPages: SETTINGS_PAGES.filter(page => matches('settings/' + page.id, pageTerms[page.id] ?? '')).map(page => ({
          route: 'settings/' + page.id, topics: pageTerms[page.id] ?? page.id,
        })),
        taskEdits: discoverProductEdits(ws.rootPath, projectId(), query, target) }
    },
    reconcileProduct: async (inputId: string, id: string, value: unknown) => {
      if (id === 'labels.autoRules') {
        const rule = appendLabelRule.parse(value)
        const saved = findLabelById(loadLabelConfig(ws.rootPath).labels, rule.labelId)?.autoRules?.find(candidate => matchesLabelRule(candidate,rule))
        return saved && {id, scope:ws.id, labelId:rule.labelId, saved}
      }
      if (id === 'automations.run') {
        const input = AutomationRunRequest.parse(value)
        const receipt = savedRunReceipt(ws.rootPath,sessionId,inputId,input.id,input.scheduledAt ? Date.parse(input.scheduledAt) : undefined)
        return receipt && ['submitted','completed'].includes(receipt.status) ? receipt : undefined
      }
      if (id === 'automations.schedule') {
        const { id: target, prompt, replaceDelivery, ...changes } = ScheduleChange.parse(value)
        const saved = target && inspectSchedules(ws.rootPath).find(row => row.id === target)
        if (saved && Object.entries(changes).every(([key,v]) => isDeepStrictEqual(saved[key as keyof typeof saved], v))
          && (!replaceDelivery || isDeepStrictEqual(saved.actions.slice(replaceDelivery.index,replaceDelivery.index+replaceDelivery.actions.length),replaceDelivery.actions))
          && (prompt === undefined || saved.actions.length === 1 && 'prompt' in saved.actions[0]! && saved.actions[0].prompt === prompt)) return { id, saved }
        return
      }
      const setting = settings.find(s => s.id === id)
      if (setting && isDeepStrictEqual(await getSetting(setting), value)) return { id, value }
    },
    inspectProduct: async (id: string, target?: string) => {
      if (id === 'automations.run') return { id, scope: ws.id, automations: inspectRunnableAutomations(ws.rootPath), ...(target ? {occurrences:occurrences?.(target)} : {}) }
      if (id === 'automations.schedule') {
        const schedules = inspectSchedules(ws.rootPath)
        if (!target) return { id, scope: ws.id, schedules, managedRecipients:await managedRecipients() }
        const schedule = schedules.find(row => row.id === target)
        if (!schedule) throw new Error('Schedule not found. List schedules to select its current ID.')
        const history = await invoke(c.automations.GET_HISTORY, ws.id, target, 5) as { ts: number; ok: boolean; sessionId?: string; skipped?: string }[]
        return { id, scope: ws.id, schedule, occurrences:occurrences?.(target), recentRuns: history.map(({ ts, ok, sessionId, skipped }) => ({ ts, ok, sessionId, skipped })) }
      }
      if (id === 'sources') return { id, scope: ws.id, sources: sources().map(sourceView) }
      if (id === 'plugins.install') return { id, scope: ws.id, ...await readPlugins() }
      if (id === 'labels.autoRules') {
        const labels = listLabelsFlat(ws.rootPath)
        return { id, scope: ws.id, labels: labels.filter(label => !target || label.id === target)
          .map(({ id, name, valueType, autoRules }) => ({ id, name, valueType, autoRules })) }
      }
      const item = settings.find(s => s.id === id)
      if (!item) throw new Error('Unknown direct capability. Use assistant_capabilities to find the supported route.')
      return { id, scope: scopeOf(id), value: await getSetting(item) }
    },
    configureProduct: async (id: string, value: unknown) => {
      if (id === 'automations.run' && runAutomation) {
        const input = AutomationRunRequest.parse(value)
        return runAutomation(input.id, input.scheduledAt ? Date.parse(input.scheduledAt) : undefined)
      }
      if (id === 'automations.schedule') return { id, scope: ws.id, saved: await changeSchedule(ws.rootPath, ScheduleChange.parse(value)) }
      if (id === 'plugins.install') {
        const { packagePath } = installPlugin.parse(value)
        const plan = await invoke(c.plugins.ANALYZE_INSTALL, ws.id, packagePath) as PluginInstallConfirmation
        if (plan.overwrites.length || plan.stdioCommands.length || plan.sources.length || plan.warnings.length) {
          return { id, scope: ws.id, status: 'review_required', name: plan.name, overwrites: plan.overwrites, commands: plan.stdioCommands,
            sources: plan.sources, warnings: plan.warnings }
        }
        const installed = await invoke(c.plugins.INSTALL, ws.id, plan.planId) as PluginInstallResult
        const readback = (await readPlugins()).plugins.find(plugin => plugin.name === installed.name)
        if (!readback) throw new Error('Plugin install could not be verified in the workspace list.')
        return { id, scope: ws.id, status: 'installed', saved: readback, skills: installed.skills, warnings: installed.warnings }
      }
      if (id === 'labels.autoRules') {
        const { labelId, sample, ...rule } = appendLabelRule.parse(value)
        const validated = validateLabels(ws.rootPath)
        if (!validated.valid) throw new Error('Existing label configuration is invalid. ' + validated.errors.slice(0, 3)
          .map(issue => `${issue.path}: ${issue.message}`).join(' '))
        const config = loadLabelConfig(ws.rootPath)
        const label = findLabelById(config.labels, labelId)
        if (!label) throw new Error('Unknown label ID. Inspect labels.autoRules first.')
        if (rule.valueTemplate && !label.valueType) throw new Error('This label has no value type. Select a valued label or edit its definition first.')
        const validation = validateAutoLabelRule(rule.pattern, rule.flags, { valueType: label.valueType, valueTemplate: rule.valueTemplate })
        if (!validation.valid) throw new Error(validation.errors.join('\n'))
        const matches = sample ? evaluateAutoLabels(sample, [{ ...label, children: [], autoRules: [rule] }]) : undefined
        if (matches && !matches.some(match => !label.valueType || match.value)) throw new Error('The sample did not match the rule or yield the required label value.')
        const equivalent = (candidate: NonNullable<typeof label.autoRules>[number]) => matchesLabelRule(candidate, rule)
        const changed = !label.autoRules?.some(equivalent)
        if (changed) {
          label.autoRules = [...(label.autoRules ?? []), rule]
          saveLabelConfig(ws.rootPath, config)
        }
        const saved = findLabelById(loadLabelConfig(ws.rootPath).labels, labelId)?.autoRules?.find(equivalent)
        if (!saved) throw new Error('Auto-label rule could not be read back.')
        return { id, scope: ws.id, labelId, changed, saved, matches, warnings: validation.warnings }
      }
      if (id === 'sources') {
        const change = sourceChange.parse(value)
        const installed = sources()
        let slug: string
        let effect: 'registered' | 'enabled' | 'disabled' | 'unchanged' = 'unchanged'
        if (change.action === 'enable') {
          const source = installed.find(s => s.config.slug === change.slug)
          if (!source) throw new Error('Unknown source in this workspace.')
          slug = source.config.slug
          if (source.config.enabled !== change.enabled) {
            saveSourceConfig(ws.rootPath, { ...source.config, enabled: change.enabled })
            effect = change.enabled ? 'enabled' : 'disabled'
          }
        } else {
          const endpoint = new URL(change.url)
          if (endpoint.username || endpoint.password) throw new Error('Enter credentials through the product authentication prompt.')
          const candidates = installed.filter(s => s.config.name === change.name || s.config.mcp?.url === change.url)
          const existing = candidates[0]?.config
          if (existing) {
            if (candidates.length > 1 || existing.name !== change.name || existing.mcp?.url !== change.url || existing.mcp.authType !== change.authType || existing.provider !== change.provider) throw new Error('Existing source conflicts with the requested connection. Inspect the workspace sources.')
            slug = existing.slug
            if (!existing.enabled) {
              saveSourceConfig(ws.rootPath, { ...existing, enabled: true })
              effect = 'enabled'
            }
          } else {
            const created = await invoke(c.sources.CREATE, ws.id, { name: change.name, provider: change.provider, type: 'mcp', enabled: true, mcp: { transport: 'http', url: change.url, authType: change.authType } }) as { slug: string }
            slug = created.slug
            effect = 'registered'
          }
        }
        const source = sources().find(item => item.config.slug === slug)
        if (!source || source.config.enabled !== (change.action === 'enable' ? change.enabled : true)
          || change.action === 'connect_http_mcp' && source.config.mcp?.url !== change.url) throw new Error('Source configuration readback failed.')
        return { id, scope: ws.id, effect, saved: sourceView(source),
          ...(change.action === 'connect_http_mcp' ? { requestedEndpointVerified: true } : {}) }
      }
      const item = settings.find(s => s.id === id)
      if (!item) throw new Error('Unknown writable capability. Discover the product workflow first.')
      const parsed = item.schema.parse(productInput(item.schema,value))
      const before = await getSetting(item)
      const requested = item.merge ? { ...(before as object), ...(parsed as object) } : parsed
      if (item.field === 'enabledSourceSlugs') {
        const slugs = new Set(sources().filter(s => s.config.enabled).map(s => s.config.slug))
        if ((requested as string[]).some(slug => !slugs.has(slug))) throw new Error('Select enabled sources installed in this workspace.')
      }
      if (item.field === 'model' && typeof requested === 'string') {
        const wsSettings = await invoke(c.workspace.SETTINGS_GET, ws.id) as { defaultLlmConnection?: string }
        const slug = wsSettings.defaultLlmConnection ?? getDefaultLlmConnection()
        const connection = slug && getLlmConnection(slug)
        const models = connection ? getStoredModelCatalog(connection) ?? getModelsForProviderType(connection.providerType, connection.piAuthProvider) : []
        if (!models.some(m => (typeof m === 'string' ? m : m.id) === requested)) throw new Error('Select a model on the effective workspace connection.')
      }
      const valueArgs = item.property ? { [item.property]: requested } : requested
      if (!isDeepStrictEqual(before, requested)) {
        await invoke(item.set, ...(item.field ? [ws.id, item.field, requested ?? undefined] : [item.nested ? { [item.nested]: valueArgs } : valueArgs]))
      }
      const after = await getSetting(item)
      if (!isDeepStrictEqual(after, requested)) throw new Error('Setting readback differs from the request. Inspect the current value before retrying.')
      return { id, scope: scopeOf(id), before, value: after, changed: !isDeepStrictEqual(before, after),
        ...(item.field === 'defaultLlmConnection' ? { workspaceModelAfter: (await invoke(c.workspace.SETTINGS_GET, ws.id) as { model?: string }).model ?? null } : {}) }
    },
  }
}
