import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DOCS_LOCALES, DOCS_PAGES } from '../apps/electron/src/renderer/docs/manifest'
import { DOC_REFS } from '../packages/shared/src/docs/index'

const guideRoot = 'apps/electron/src/renderer/docs/guide'
const manuals = 'apps/electron/resources/docs'
const topics = [
  'core-concepts/assistant', 'core-concepts/memory', 'core-concepts/computer-use',
  'sources/discovery', 'go-further/tasks', 'go-further/run', 'go-further/file-reader',
]

/** Check maintained product claims against the workspace that will ship them.
 * Release history, design proposals and archived snapshots keep their old values. */
export function checkProductDocs(root: string, read = (file: string) =>
  existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : ''): string[] {
  const failures: string[] = []
  const manifest = JSON.parse(read('package.json'))
  const bun = manifest.packageManager.replace(/^bun@/, '')
  const pi = JSON.parse(read('packages/pi-agent-server/package.json')).dependencies['@earendil-works/pi-coding-agent']
  const requireText = (file: string, doc: string, value: string) => {
    if (!doc.includes(value)) failures.push(`${file}: missing or outdated ${value}`)
  }
  for (const file of ['README.md', 'README.zh-CN.md']) {
    const doc = read(file)
    const release = file === 'README.md' ? 'version' : '版本'
    for (const label of [`${release}-${manifest.version}-`, `Pi%20SDK-${pi}-`, `Bun-${bun}-`]) {
      requireText(file, doc, '/badge/' + label)
    }
    for (const [name, version] of [['Pi SDK', pi], ['Bun', bun]]) {
      requireText(file, doc, name + ' `' + version + '`')
      for (const found of doc.matchAll(new RegExp(name + ' `?(\\d+\\.\\d+\\.\\d+)', 'g'))) {
        if (found[1] !== version) failures.push(`${file}: ${name} ${found[1]} differs from ${version}`)
      }
    }
  }
  for (const slug of topics) {
    if (!DOCS_PAGES.some(page => page.slug === slug)) failures.push('Missing help topic in manifest: ' + slug)
  }
  for (const locale of DOCS_LOCALES) {
    for (const page of DOCS_PAGES) {
      const file = `${guideRoot}/${locale}/${page.slug}.md`
      const doc = read(file)
      if (!doc.trim()) { failures.push(`${file}: missing help content`); continue }
      if (page.slug === 'getting-started/installation') {
        const pin = /Bun(?:\]\([^)]+\))?\s+(\d+\.\d+\.\d+)/.exec(doc)?.[1]
        if (pin !== bun) failures.push(`${file}: installation requires the pinned Bun ${bun}`)
      }
      if (page.slug === 'core-concepts/permissions') {
        for (const value of ['guarded', 'tool-call-rules.json', 'defaults.permissionMode']) requireText(file, doc, value)
        if (/returns no answer, the call follows Execute|判断没有返回答案时仍按执行路径继续|Full autonomy\. No prompts/i.test(doc))
          failures.push(file + ': obsolete approval policy')
      }
      if (page.slug === 'core-concepts/computer-use') {
        for (const value of ['Windows x64', 'Ctrl+Alt+Esc', 'UAC']) requireText(file, doc, value)
      }
      if (page.slug === 'sources/discovery') requireText(file, doc, 'tool_search')
      if (page.slug === 'go-further/tasks') for (const value of ['create_task', 'task.yaml']) requireText(file, doc, value)
      if (page.slug === 'reference/llm-connections') requireText(file, doc, 'Radius')
    }
  }
  for (const path of new Set(Object.values(DOC_REFS))) {
    if (!path.endsWith('.md')) continue
    const file = manuals + '/' + path.split('/').pop()
    if (!read(file).trim()) failures.push(file + ': no bundled manual for DOC_REFS')
  }
  for (const slug of ['data-tables', 'pdf-preview', 'html-preview']) {
    const file = manuals + '/' + slug + '.md'
    if (!/Windows[^.\n]{0,80}transform_data/.test(read(file))) failures.push(file + ': missing Windows transform_data constraint')
  }
  return failures
}

const surfaces = [
  { code: /\/(?:computer-use|computer-turn|session-tool-defs)[/.]/, guide: 'core-concepts/computer-use', manual: 'computer-use' },
  { code: /\/(?:mode-manager|mode-types|guarded-mode|browser-tool-effects)[/.]/, guide: 'core-concepts/permissions', manual: 'permissions' },
  { code: /\/(?:resident-assistant|resident-role)[/.]/, guide: 'core-concepts/assistant', manual: 'tasks' },
  { code: /\/(?:project-memory|memory-policy)[/.]/, guide: 'core-concepts/memory', manual: 'project-memory' },
  { code: /\/(?:tool-defs|tool-discovery|phaneris-resource-loader)[/.]/, guide: 'sources/discovery' },
  { code: /\/(?:artifacts?|file-reader)[/.]/, guide: 'go-further/file-reader', manual: 'artifacts' },
  { code: /\/(?:prompts|request-diagnostics|trajectory)[/.]/, guide: 'go-further/run' },
]

export function reviewTargets(paths: string[]): string[] {
  const changed = new Set(paths)
  const targets = new Set<string>()
  for (const surface of surfaces) {
    if (!paths.some(path => /^(?:packages|apps)\/.+\.(?:ts|tsx)$/.test(path) && !path.includes('.test.') && surface.code.test(path))) continue
    for (const locale of DOCS_LOCALES) targets.add(`${guideRoot}/${locale}/${surface.guide}.md`)
    if (surface.manual) targets.add(`${manuals}/${surface.manual}.md`)
  }
  return [...targets].filter(path => !changed.has(path))
}

/** Optional local advisory. No fetch or branch selection on behalf of CI. */
export function changedProductDocs(root: string): string[] {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
  return reviewTargets([...git('diff', '--name-only', '-z', 'HEAD', '--'), ...git('ls-files', '--others', '--exclude-standard', '-z')])
}
