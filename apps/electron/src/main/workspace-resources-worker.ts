import { parentPort } from 'node:worker_threads'
import { loadAllSkills, type LoadedSkill } from '@phaneris/shared/skills'
import { loadAllPlugins, summarizePluginsForRenderer } from '@phaneris/shared/plugins'
import type { ResourceRequest, ResourceReply } from './workspace-resources'

const reply = (message: ResourceReply) => parentPort!.postMessage(message)
parentPort!.once('message', ({ root, project, skills, plugins }: ResourceRequest) => {
  let listed: LoadedSkill[] | undefined
  if (skills) {
    try {
      listed = loadAllSkills(root, project)
      reply({ skills: listed })
    } catch (error) { reply({ failed: 'skills', message: String(error) }) }
  }
  if (plugins) {
    try {
      const catalog = loadAllPlugins(root)
      reply({ plugins: { plugins: summarizePluginsForRenderer(catalog.plugins, listed), errors: catalog.errors } })
    } catch (error) { reply({ failed: 'plugins', message: String(error) }) }
  }
})
