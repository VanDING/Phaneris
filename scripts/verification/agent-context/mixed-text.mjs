import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parse } from '@babel/parser'
import { VISITOR_KEYS } from '@babel/types'

const root = resolve(import.meta.dirname, '../../..')
const { baseline } = JSON.parse(readFileSync(join(root, 'analysis/agent-context-audit/protocol.json'), 'utf8'))
const out = join(root, '.cache/verification/agent-context-audit/inventory')
mkdirSync(out, { recursive: true })
const raw = execFileSync('git', ['ls-tree', '-rz', baseline], { cwd: root, encoding: 'utf8', maxBuffer: 16 << 20 })
const items = raw.split('\0').filter(Boolean).map(line => {
  const [meta, path] = line.split('\t')
  return { path, hash: meta.split(' ')[2] }
})
const modules = items.filter(({path}) => /^(apps|packages)\//.test(path) && /\.[cm]?tsx?$/.test(path)
  && !/\/(?:__tests__|fixtures|vendor)\/|\.(?:test|spec|isolated)\.[^.]+$/.test(path))
// Work against the pinned blob even when a file in the developer's checkout has changed.
const material = execFileSync('git', ['cat-file', '--batch'], { cwd: root, input: modules.map(m => m.hash).join('\n') + '\n', maxBuffer: 160 << 20 })
const rows = []
let offset = 0
function assess(path, names, text) {
  const symbol = names.join('/')
  if (/RtkUpdateDialog\.tsx$|components\/chat\/SystemMessage\.tsx$|\/print-system-prompt\.ts$/.test(path)
      || /shouldPromptInAskMode|findProjectContextFile|scanContextFiles|ContextFileCache|readProjectContextFile/.test(symbol)
      || /^(?:['`]\[(?:Automations|getSystemPrompt)\]|['`]Unsupported .* login prompt|['`]Configuration is unavailable|['`]Prompt cancelled|['`]Question '\$\{key\}': instructions|['`]Prompt failed:)/.test(text)
      || path.endsWith('/pi-agent-server/src/index.ts') && names[0] === 'handlePrompt') {
    return ['diagnostic, renderer or example output', 'not an instruction']
  }
  if (names[0] === 'example' || /Did the deployment succeed/.test(text)) return ['example', 'not an instruction']
  if (path.includes('/server-core/src/decisions/') || path.endsWith('/tasks/verdict-decision.ts')) {
    return ['model classifier question', 'judgment candidate']
  }
  if (/src\/tool-defs\.ts$/.test(path) && names.some(n => n.endsWith('Schema') || n === 'inputSchema')) {
    return ['model-facing schema field', /short user-facing|tradeoff|specific question|recommend|relevant|human-readable/i.test(text) ? 'judgment candidate' : 'enforceable candidate']
  }
  if ((text.includes('${') && !/\b(?:read|use|please|never|always|must|prefer|should)\b/i.test(text))
      || names[0] === 'handler' || /handleSource(?:List|Get)Prompt|formatWorkspaceCapabilities|validateInstructions/.test(symbol)) {
    return ['formatted data, capability or tool result', 'restates runtime state']
  }
  if (/\b(?:prefer|appropriate|concise|tone|consider|user intent|focused|clarity|relevant)\b|偏好|措辞|权衡|适当/i.test(text)) {
    return ['product guidance', 'judgment candidate']
  }
  return ['product prompt, handler text or tool interface', 'enforceable candidate']
}
for (const {path} of modules) {
  const end = material.indexOf(10, offset)
  const size = Number(material.toString('ascii', offset, end).split(' ')[2])
  const body = material.toString('utf8', end + 1, end + 1 + size)
  offset = end + size + 2
  const owner = /\/src\/prompts\/|\/(?:system-prompt|resident-role|tool-defs|capability-guidance)\.[cm]?tsx?$/.test(path)
  if (!owner && !/systemPrompt|instructions|modelGuidance|toolDescription|systemMessage|modelPrompt/i.test(body)) continue
  const file = parse(body, { sourceType: 'unambiguous', plugins: path.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'] })
  function visit(node, parents) {
    const identifier = node.id?.name ?? node.key?.name ?? node.key?.value
    const names = typeof identifier === 'string' ? [identifier, ...parents] : parents
    if (node.type === 'StringLiteral' || node.type === 'TemplateLiteral') {
      const text = body.slice(node.start, node.end)
      const field = names.find(n => /prompt|instructions|guidance|systemmessage|tooldescription/i.test(n))
      if ((owner || field) && /(?:\p{L}.*[ \n].*\p{L}|[\u3400-\u9fff]{6})/su.test(text) && text.length >= 24) {
        const [audience, classification] = assess(path, names, text)
        rows.push({ path, line: node.loc.start.line, end: node.loc.end.line, symbol: names.slice(0, 3), text,
          literal_bytes: Buffer.byteLength(text), discovery: owner ? 'dedicated module' : 'named prompt field',
          classification, audience, disposition: 'source triage; no removal from the coding-task result' })
      }
    }
    for (const key of VISITOR_KEYS[node.type] ?? []) {
      const children = node[key]
      if (Array.isArray(children)) {
        for (const child of children) if (child) visit(child, names)
      } else if (children) visit(children, names)
    }
  }
  visit(file, [])
}
const structured = '.impeccable/design.json'
const design = JSON.parse(execFileSync('git', ['show', baseline + ':' + structured], { cwd: root, encoding: 'utf8' }))
rows.push({ path: structured, symbol: ['extensions.narrative'], literal_bytes: Buffer.byteLength(JSON.stringify(design.extensions.narrative)),
  discovery: 'mixed structured design asset', audience: 'design reference', classification: 'judgment candidate', disposition: 'on-demand JSON outside Markdown treatment' })
writeFileSync(join(out, 'mixed-text.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n')
console.log('Located ' + rows.length + ' mixed-source text spans.')
