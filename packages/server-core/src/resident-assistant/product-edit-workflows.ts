import { join } from 'node:path'
import { EDIT_CONFIGS, type EditContextKey } from '@phaneris/shared/config/edit-contexts'
import { PERMISSIONS_DIR, PREFERENCES_FILE, TOOL_ICONS_DIR } from '@phaneris/shared/config/paths'
import { loadAllSkills } from '@phaneris/shared/skills'
import { loadAllPlugins } from '@phaneris/shared/plugins'
import { loadWorkspaceSources } from '@phaneris/shared/sources'
import { loadProjectById } from '@phaneris/shared/projects'

const searchTerms: [RegExp, string][] = [
  [/source/, '数据源 连接'], [/permissions/, '权限'], [/skill/, '技能'], [/plugin/, '插件'],
  [/label|auto-rules/, '标签'], [/auto-rules/, '自动标签规则'], [/statuses/, '状态'],
  [/views/, '视图'], [/tool-icons/, '工具图标'], [/preferences/, '个人长期偏好'],
  [/automation/, '自动化 定时任务'], [/workspace/, '工作区'],
]

/** Each desktop edit entry also has a discoverable Task route. The desktop's
 * existing factory owns its file target, instructions and completion checks. */
export function discoverProductEdits(root: string, projectId: string | undefined, query: string, target?: string) {
  const entries = Object.keys(EDIT_CONFIGS) as EditContextKey[]
  return entries.flatMap(key => {
    const id = 'edit.' + key
    const factory = EDIT_CONFIGS[key]
    const { label } = factory('').context
    const keywords = searchTerms.filter(([pattern]) => pattern.test(key)).map(([, terms]) => terms)
    if (![id, label, ...keywords].join(' ').toLowerCase().includes(query.trim().toLowerCase())) return []
    if (query !== id && query !== key) return [{ id, label, route: 'task' }]
    let location = root
    let candidates: { name: string; path: string }[] | undefined
    if (key.startsWith('source-')) candidates = loadWorkspaceSources(root).map(s => ({ name: s.config.slug, path: s.folderPath }))
    if (key.startsWith('plugin-')) candidates = loadAllPlugins(root).plugins
    if (key.startsWith('skill-')) {
      const project = projectId ? loadProjectById(root, projectId) : null
      candidates = loadAllSkills(root, project?.config.workingDirectory).map(s => ({ name: s.slug, path: s.path }))
    }
    if (candidates) {
      const match = candidates.find(c => c.name === target)
      if (!match) return [{ id, label, route: 'task', selectTarget: candidates.map(c => c.name) }]
      location = match.path
    }
    if (key === 'preferences-notes') location = PREFERENCES_FILE
    if (key === 'default-permissions') location = join(PERMISSIONS_DIR, 'default.json')
    if (key === 'edit-tool-icons') location = join(TOOL_ICONS_DIR, 'tool-icons.json')
    const { context } = factory(location)
    return [{ id, label, route: 'task', file: context.filePath, guidance: context.context }]
  })
}
