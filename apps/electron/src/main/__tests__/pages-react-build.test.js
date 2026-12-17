import { describe, expect, it } from 'bun:test'
import { appendFile, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { scaffoldPage } from '../../../resources/docs/pages-scaffold.mjs'
import { buildCounterPage, buildPage, withPageProject } from './pages-react-fixture.mjs'

describe('Pages React single-file build', () => {
  it('does not overwrite an existing authoring project', () => withPageProject(async project => {
    await expect(scaffoldPage(project)).rejects.toThrow()
  }))

  it('starts without UI components, styles or sample content', () => withPageProject(async project => {
    const { dependencies } = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'))
    expect(Object.keys(dependencies).sort()).toEqual(['react', 'react-dom'])
    expect(await readdir(project)).not.toContain('components.json')
    expect(await readdir(join(project, 'src'))).not.toContain('components')
    expect(await readFile(join(project, 'src/App.tsx'), 'utf8')).toMatch(/return null/)
    expect(await readFile(join(project, 'src/styles.css'), 'utf8')).toBe('')
    const html = await buildPage(project)
    expect(html).toContain('<style></style>')
    expect(html).not.toContain('phaneris-pages/v1')
  }), 30000)

  it('bundles authored React, opt-in Tailwind, bridge and assets with safe HTML delimiters', () => withPageProject(async project => {
    await writeFile(join(project, 'page.json'), JSON.stringify({ title: 'A & B', lang: 'zh-Hans' }))
    await appendFile(join(project, 'src/main.tsx'), '\nconsole.log("</ScRiPt><script>bad()</script><!--")\n')
    const html = await buildCounterPage(project)
    expect(html).toContain('<html lang="zh-Hans">')
    expect(html).toContain('<title>A &amp; B</title>')
    expect(html).toContain('data:image/svg+xml')
    expect(html).toContain('.text-3xl')
    expect(html).toContain('phaneris-pages/v1')
    expect(html).toContain('craft-pages/v1')
    expect(html.match(/<\/script\s*>/gi)).toHaveLength(1)
    expect(html).not.toMatch(/<script[^>]+src=/i)
    expect(html).not.toMatch(/<link\b/i)
    expect(Buffer.byteLength(html)).toBeLessThan(5 * 1024 * 1024)
  }), 30000)

  it('fails on external CSS assets and removes the previous artifact', () => withPageProject(async project => {
    await buildPage(project)
    await writeFile(join(project, 'src/styles.css'), 'body { background-image: url(https://example.com/image.png) }\n')
    await expect(buildPage(project)).rejects.toThrow('CSS must not reference external files')
    await expect(readFile(join(project, 'dist/index.html'))).rejects.toThrow()
  }), 60000)
})
