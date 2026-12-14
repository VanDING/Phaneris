import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkProductDocs, reviewTargets } from './check-product-docs'

const root = join(import.meta.dir, '..')
test('product references match the shipped toolchain, guides and bundled manuals', () => {
  expect(checkProductDocs(root)).toEqual([])
})

test('a stale translated badge, a missing manual and obsolete approval advice fail independently', () => {
  const errors = checkProductDocs(root, file => {
    if (file.endsWith('/docs/project-memory.md')) return ''
    const original = readFileSync(join(root, file), 'utf8')
    if (file === 'README.zh-CN.md') return original.replace(/Pi%20SDK-[\d.]+/, 'Pi%20SDK-0.0.0')
    if (file.endsWith('en/core-concepts/permissions.md')) return original + '\nFull autonomy. No prompts.'
    if (file.endsWith('zh-Hans/getting-started/installation.md')) return original.replace(/Bun [\d.]+/, 'Bun 0.0.0')
    return original
  })
  for (const term of ['README.zh-CN.md', 'project-memory.md', 'permissions.md', 'installation.md']) {
    expect(errors.some(message => message.includes(term))).toBe(true)
  }
})

test('change advice highlights untouched translations without blocking unrelated edits', () => {
  const paths = ['packages/shared/src/agent/mode-manager.ts', 'apps/electron/src/renderer/docs/guide/en/core-concepts/permissions.md']
  expect(reviewTargets(paths)).toEqual([
    'apps/electron/src/renderer/docs/guide/zh-Hans/core-concepts/permissions.md',
    'apps/electron/resources/docs/permissions.md',
  ])
  expect(reviewTargets(['docs/archive/old.md', 'packages/shared/src/agent/mode-manager.test.ts'])).toEqual([])
})
