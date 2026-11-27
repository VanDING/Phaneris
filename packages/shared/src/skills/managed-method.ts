import { createHash, randomUUID } from 'node:crypto'
import { existsSync, linkSync, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { loadProjectById } from '../projects/storage.ts'
import { getWorkspaceSkillsPath } from '../workspaces/storage.ts'
import { invalidateSkillsCache, PROJECT_AGENT_SKILLS_DIR } from './storage.ts'

export const managedMethodSlug = /^learned-[a-f0-9]{32}-r[1-9][0-9]*$/
export function methodProjectDirectory(workspaceRoot: string, projectId: string): string {
  const project = loadProjectById(workspaceRoot, projectId)
  if (!project || project.config.archivedAt) throw new Error('Method project is unavailable')
  return project.config.workingDirectory ?? project.folderPath
}
export function methodSkillPath(root: string, projectId: string | undefined, slug: string): string {
  if (!managedMethodSlug.test(slug)) throw new Error('Invalid managed skill identity')
  const base = projectId ? join(methodProjectDirectory(root, projectId), PROJECT_AGENT_SKILLS_DIR) : getWorkspaceSkillsPath(root)
  return join(base, slug, 'SKILL.md')
}
export function skillContentHash(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

function assertMethodDirectory(path: string): void {
  for (let folder = dirname(path); ; folder = dirname(folder)) {
    if (lstatSync(folder, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Managed skill directory was replaced')
    if (dirname(folder) === folder) return
  }
}

export function readMethodHash(path: string): string | undefined {
  assertMethodDirectory(path)
  const file = lstatSync(path, { throwIfNoEntry: false })
  if (!file) return
  if (!file.isFile()) throw new Error('Invalid managed skill file')
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

export function forgetMethodSkill(path: string, hash: string): void {
  if (readMethodHash(path) === hash) {
    unlinkSync(path)
    invalidateSkillsCache()
  }
}

/** Publish a complete immutable revision. link is atomic and never replaces an existing user file. */
export function publishMethodSkill(path: string, text: string, resume: boolean): void {
  assertMethodDirectory(path)
  const folder = dirname(path)
  mkdirSync(folder, { recursive: true })
  if (lstatSync(folder).isSymbolicLink()) throw new Error('Managed skill directory was replaced')
  if (existsSync(path)) {
    if (resume && !lstatSync(path).isSymbolicLink() && readFileSync(path, 'utf8') === text) {
      invalidateSkillsCache()
      return
    }
    throw new Error('Skill publication conflicts with an existing file')
  }
  const temporary = join(folder, '.publish-' + randomUUID())
  try {
    writeFileSync(temporary, text, { flag: 'wx', mode: 0o600 })
    linkSync(temporary, path)
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary)
  }
  invalidateSkillsCache()
}
