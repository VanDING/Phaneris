import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parse } from '@babel/parser'

// Run against the original checkout. A vendor example can require components this product never installed.
const root = resolve(import.meta.dirname, '../../..')
const checkout = resolve(process.argv[2] ?? root)
const { baseline } = JSON.parse(readFileSync(join(root, 'analysis/agent-context-audit/protocol.json'), 'utf8'))
const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' })
git('diff', '--exit-code', '--quiet', baseline, '--', 'apps/electron/tsconfig.json', 'apps/electron/src', 'packages/ui', 'bun.lock')
const skills = git('ls-tree', '-r', '--name-only', baseline, '--', '.agents/skills/coss').trim().split('\n')
const rows = []
const sources = []
function add(row, statement) {
  rows.push(row)
  sources.push(statement)
}
for (const path of skills) {
  const markdown = git('show', baseline + ':' + path)
  for (const block of markdown.matchAll(/^```(?:tsx?|jsx?)\s*\r?\n([\s\S]*?)^```/gm)) {
    const code = block[1]
    const firstLine = markdown.slice(0, block.index).split('\n').length + 1
    for (const match of code.matchAll(/\bimport\s+(?:type\s+)?\{[^}]*\}\s+from\s+['"]@\/components\/ui\/[^'"]+['"]/g)) {
      const node = parse(match[0], { sourceType: 'module', plugins: ['typescript'] }).program.body[0]
      const specifier = node.source.value
      const offset = code.slice(0, match.index).split('\n').length - 1
      for (const named of node.specifiers) {
        const symbol = named.imported.name
        const line = firstLine + offset + named.loc.start.line - 1
        add({ path, line, module: specifier, name: symbol, kind: 'named import' },
          `import type { ${symbol} as Sample${rows.length} } from ${JSON.stringify(specifier)}`)
      }
    }
  }
  if (path.endsWith('/primitives/button.md')) {
    const lines = markdown.split('\n')
    const index = lines.findIndex(line => line.startsWith('Sizes:'))
    if (index < 0) throw new Error('Expected the pinned Button size declaration')
    for (const [, size] of lines[index].matchAll(/`([^`]+)`/g)) {
      add({ path, line: index + 1, module: '@/components/ui/button', name: size, kind: 'Button size' },
        `const size${rows.length}: NonNullable<import('@/components/ui/button').ButtonProps['size']> = ${JSON.stringify(size)}`)
    }
  }
}
const scratch = join(checkout, '.cache/verification')
mkdirSync(scratch, { recursive: true })
const fixture = mkdtempSync(join(scratch, 'skill-imports-'))
writeFileSync(join(fixture, 'samples.ts'), sources.join('\n') + '\n')
writeFileSync(join(fixture, 'tsconfig.json'), JSON.stringify({
  extends: join(checkout, 'apps/electron/tsconfig.json'), compilerOptions: { rootDir: checkout },
  files: ['samples.ts', join(checkout, 'apps/electron/src/renderer/vite-env.d.ts'), join(checkout, 'packages/ui/src/css.d.ts')],
  include: [join(checkout, 'apps/electron/src/**/*.d.ts'), join(checkout, 'packages/shared/src/**/*.d.ts')],
}))
const checked = spawnSync(process.execPath, [join(checkout, 'node_modules/typescript/bin/tsc'), '-p', fixture, '--pretty', 'false'], { encoding: 'utf8', cwd: checkout })
if (checked.error || ![0, 1, 2].includes(checked.status)) throw new Error(checked.stderr || String(checked.error))
const diagnostics = checked.stdout + checked.stderr
writeFileSync(join(fixture, 'diagnostics.txt'), diagnostics)
const dependencyErrors = diagnostics.split(/\r?\n/).filter(line => /error TS\d+:/.test(line) && !/samples\.ts\(\d+,\d+\):/.test(line))
if (dependencyErrors.length) throw new Error('Errors outside the sample. See ' + join(fixture, 'diagnostics.txt'))
for (const match of diagnostics.matchAll(/samples\.ts\((\d+),\d+\): error TS(\d+): ([^\r\n]+)/g)) {
  const row = rows[Number(match[1]) - 1]
  row.diagnostic = Number(match[2])
  row.message = match[3]
}
const sizes = rows.filter(r => r.kind === 'Button size')
if (!sizes.some(r => r.name === 'icon' && !r.diagnostic) || !sizes.some(r => r.name === 'icon-xs' && [2322, 2820].includes(r.diagnostic))) {
  throw new Error('Could not resolve the Button size union. See ' + join(fixture, 'diagnostics.txt'))
}
const out = join(root, '.cache/verification/agent-context-audit/inventory')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'skill-imports.jsonl'), rows.map(row => JSON.stringify(row)).join('\n') + '\n')
console.log(`${rows.length} source assertions across ${new Set(rows.map(r => r.path)).size} skill files, ${rows.filter(r => r.diagnostic).length} compiler diagnostics`)
