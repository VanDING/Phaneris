import assert from 'node:assert/strict'
import { join } from 'node:path'
import { formatTurnAsMarkdown, type AssistantTurn } from '@phaneris/ui/chat/turn-utils'
import { verificationWorkflow } from './verification-artifacts'
import { buildFixturePage } from './fixture-bundle'
import { launchWorkflowBrowser } from './workflow-browser'

await verificationWorkflow('markdown-popout', async run => {
  const launched = await launchWorkflowBrowser()
  const context = await launched.browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const fixture = await buildFixturePage({ runDirectory: run.directory, entry: 'scripts/verification/fixtures/markdown-popout.tsx' })
  const page = await context.newPage()
  const errors: string[] = []
  const checks: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await context.tracing.start({ screenshots: true, snapshots: true })
  try {
    await page.goto(fixture.url)
    await page.waitForFunction(() => window.popoutFixture?.ready)
    const reader = page.getByTestId('file-reader')
    const waitForDefaultSplit = () => page.waitForFunction(() => {
      const chat = document.querySelector('[data-testid="conversation"]')?.getBoundingClientRect()
      const reader = document.querySelector('[data-testid="file-reader"]')?.getBoundingClientRect()
      const available = document.documentElement.clientWidth - 6
      return chat && reader && chat.width === Math.max(380, Math.round(available * 0.45))
        && chat.right <= reader.left && reader.width === available - chat.width
    })
    for (const kind of ['message', 'response', 'turn', 'activity', 'source', 'long', 'long-source']) {
      await page.getByTestId('open-' + kind).click()
      await reader.waitFor()
      await waitForDefaultSplit()
      if (kind === 'message') {
        await reader.getByText('你好！有什么我可以帮你的？', { exact: true }).waitFor()
        await page.screenshot({ path: join(run.directory, 'message-light.png') })
      }
      if (kind === 'source') {
        await reader.locator('.shiki.github-light').waitFor()
        assert.match(await reader.locator('.shiki').innerText(), /\*\*保留源码标记\*\*/)
        await page.screenshot({ path: join(run.directory, 'source-light.png') })
        await page.evaluate(() => window.popoutFixture.setMode('dark'))
        await reader.locator('.shiki.github-dark').waitFor()
        assert.match(await reader.locator('.shiki').innerText(), /\*\*保留源码标记\*\*/)
        await page.screenshot({ path: join(run.directory, 'source-dark.png') })
        checks.push('open-source-follows-theme')
        await page.evaluate(() => window.popoutFixture.setMode('light'))
        await reader.locator('.shiki.github-light').waitFor()
      }
      if (kind.startsWith('long')) {
        const container = kind === 'long'
          ? reader.locator('[data-slot="reading-canvas"]')
          : reader.locator('[data-layout="viewer"] > div')
        assert(await container.evaluate(node => node.scrollHeight > node.clientHeight))
        await container.evaluate(node => { node.scrollTop = node.scrollHeight })
        assert(await container.evaluate(node => node.scrollTop > 0))
      }
      await page.keyboard.press('Escape')
      await reader.waitFor({ state: 'detached' })
      await page.waitForFunction(kind => document.activeElement?.getAttribute('data-testid') === 'open-' + kind, kind)
      checks.push('docked-snapshot-and-focus-' + kind)
    }
    const output = JSON.stringify({ data: JSON.stringify({ series: 'sample'.repeat(5000) }) })
    const wideOutput = JSON.stringify({ data: JSON.stringify(Array(500).fill('sample'.repeat(10))) })
    const turn: AssistantTurn = {
      type: 'assistant', turnId: 'many-tools', timestamp: 1, isStreaming: false, isComplete: true,
      activities: Array.from({ length: 82 }, (_, index) => ({
        type: 'tool', toolName: 'get_series', id: String(index), timestamp: index + 1, status: 'completed',
        toolInput: { symbol: `series-${index}` }, content: index === 0 ? '{"count":1}' : index === 81 ? wideOutput : output,
      })),
      response: { text: '**Final answer**', isStreaming: false, messageId: 'final' },
    }
    await page.evaluate(content => window.popoutFixture.openTarget({
      type: 'snapshot', id: 'turn:many-tools', title: 'Turn Details', sessionId: 'fixture', content,
    }), turn)
    const steps = reader.locator('details')
    await reader.getByText('Final answer', { exact: true }).waitFor()
    assert.equal(await steps.count(), 82)
    assert.equal(await reader.locator('pre, .w-json-view-container').count(), 0)
    const first = steps.first().locator('summary')
    await first.press('Enter')
    await steps.first().locator('.w-json-view-container').first().waitFor()
    await first.press('Enter')
    await steps.first().locator('.w-json-view-container').first().waitFor({ state: 'detached' })
    await steps.nth(1).locator('summary').click()
    await steps.nth(1).locator('.w-json-view-container').nth(1).waitFor()
    await steps.last().locator('summary').click()
    assert.equal(await steps.last().locator('pre').last().textContent(), wideOutput)
    await reader.getByRole('tab', { name: '源码' }).click()
    assert.equal(await reader.locator('pre').textContent(), formatTurnAsMarkdown(turn))
    await reader.getByRole('tab', { name: '预览' }).click()
    await steps.first().waitFor()
    await page.keyboard.press('Escape')
    await reader.waitFor({ state: 'detached' })
    checks.push('large-turn-lazy-activities-and-complete-source')

    await page.getByTestId('open-links').click()
    await reader.getByText('打开网页').click()
    await reader.getByText('打开文件').click()
    assert.deepEqual(await page.evaluate(() => window.popoutFixture.callbacks), [
      { type: 'url', value: 'https://example.test/audit' }, { type: 'file', value: '/fixture/response.md' },
    ])
    assert.equal(await reader.count(), 1)
    await reader.getByRole('button', { name: '关闭', exact: true }).click()
    await reader.waitFor({ state: 'detached' })
    checks.push('web-and-file-link-callbacks')
    await page.setViewportSize({ width: 390, height: 844 })
    const checkNarrowLayout = async () => {
      await page.waitForFunction(() => document.querySelector('[data-testid="file-reader"]')?.clientWidth === 390)
      assert(await reader.evaluate(node => node.scrollWidth <= node.clientWidth))
    }
    await page.getByTestId('open-long').click()
    await checkNarrowLayout()
    assert.equal(await reader.getByRole('button', { name: '展开至全宽' }).count(), 0)
    await page.screenshot({ path: join(run.directory, 'reader-narrow.png') })
    await page.keyboard.press('Escape')
    await reader.waitFor({ state: 'detached' })
    checks.push('narrow-document-fits-viewport')
    await page.getByTestId('open-source').click()
    await reader.locator('.shiki.github-light').waitFor()
    assert.match(await reader.locator('.shiki').innerText(), /\*\*保留源码标记\*\*/)
    await checkNarrowLayout()
    await page.screenshot({ path: join(run.directory, 'source-390.png') })
    await page.keyboard.press('Escape')
    await reader.waitFor({ state: 'detached' })
    checks.push('narrow-source-fits-viewport')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByTestId('open-response').click()
    const sash = page.locator('[data-workbench-dock] [role="separator"][aria-valuenow]')
    assert.equal(await sash.getAttribute('aria-orientation'), 'vertical')
    assert.equal(await sash.getAttribute('tabindex'), '0')
    assert(await sash.getAttribute('aria-label'))
    assert.equal(await sash.getAttribute('aria-hidden'), null)
    const width = async () => Number(await sash.getAttribute('aria-valuenow'))
    const min = Number(await sash.getAttribute('aria-valuemin'))
    const max = Number(await sash.getAttribute('aria-valuemax'))
    await sash.press('End')
    assert.equal(await width(), max)
    await sash.press('ArrowLeft')
    assert.equal(await width(), max - 16)
    await sash.press('Home')
    await sash.press('ArrowRight')
    assert.equal(await width(), min + 16)
    // The ARIA value updates before the pane finishes moving to the new split.
    await page.waitForFunction(expected =>
      document.querySelector('[data-testid="conversation"]')?.getBoundingClientRect().width === expected, min + 16)
    const handle = sash.locator(':scope > div')
    await handle.hover()
    const hit = await handle.boundingBox()
    assert(hit && hit.width > 0)
    const x = hit.x + hit.width / 2
    const y = hit.y + hit.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    assert.equal(await page.locator('body[data-pane-dragging]').count(), 1)
    await page.mouse.move(x + 2, y)
    assert.equal(await width(), min + 16)
    await page.mouse.move(x + 42, y)
    await page.mouse.up()
    assert(await width() > min + 16)
    assert.equal(await page.locator('body[data-pane-dragging]').count(), 0)
    checks.push('splitter-keyboard-and-pointer')
    await sash.press('Home')
    await page.setViewportSize({ width: 1866, height: 900 })
    await page.waitForFunction(() => document.querySelector('[data-testid="conversation"]')?.clientWidth === 380)
    await handle.dblclick()
    await waitForDefaultSplit()
    for (const width of [800, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await waitForDefaultSplit()
    }
    checks.push('responsive-split-manual-width-and-reset')

    const draft = page.getByRole('textbox', { name: 'Conversation draft' })
    await draft.fill('Keep this draft')
    await reader.getByRole('tab', { name: '源码' }).click()
    await reader.locator('.shiki').waitFor()
    await page.screenshot({ path: join(run.directory, 'reader-docked.png') })
    await reader.getByRole('button', { name: '展开至全宽' }).click()
    await page.waitForFunction(() => {
      const full = document.querySelector('[data-testid="file-reader"]')?.getBoundingClientRect()
      return full && Math.abs(full.width - document.documentElement.clientWidth) < 2
    })
    await page.screenshot({ path: join(run.directory, 'reader-full.png') })
    await reader.getByRole('button', { name: '还原布局' }).click()
    assert.equal(await reader.getByRole('tab', { name: '源码' }).getAttribute('aria-selected'), 'true')
    assert.equal(await draft.inputValue(), 'Keep this draft')
    checks.push('expand-and-restore-preserves-source-and-draft')
    await reader.getByRole('button', { name: '关闭' }).click()
    await reader.waitFor({ state: 'detached' })

    const files = {
      'reading.md': await Bun.file(join(import.meta.dir, '../../apps/electron/resources/docs/markdown-preview.md')).text(),
      'notes.txt': 'First line\n\n**Literal text**',
      'wide.md': '| 文件名称 | 所在目录 | 文件格式 | 当前版本 | 审阅状态 | 最后更新 |\n|---|---|---|---|---|---|\n| 阅读笔记 | 会话 | Markdown | 初稿 | 待审阅 | 今天 |',
      'report.json': '{"review":"ready"}',
      'layout.html': '<main>HTML preview</main>',
      'invoice.pdf': [...await Bun.file(join(import.meta.dir, '../../apps/electron/src/renderer/assets/samples/sample-invoice.pdf')).bytes()],
    }
    await page.evaluate(files => {
      const canvas = document.createElement('canvas')
      canvas.width = 120
      canvas.height = 1600
      window.readerFiles = { ...files, 'portrait.png': [...atob(canvas.toDataURL().split(',')[1]!)].map(c => c.charCodeAt(0)) }
    }, files)
    for (const [file, selector, layout] of [
      ['reading.md', 'table', 'document'], ['wide.md', 'table', 'document'], ['notes.txt', '.whitespace-pre-wrap', 'document'],
      ['report.json', '.w-json-view-container', 'viewer'], ['layout.html', 'iframe', 'viewer'],
      ['invoice.pdf', '.react-pdf__Page canvas', 'viewer'], ['portrait.png', 'img', 'media'],
    ] as const) {
      await page.evaluate(path => window.popoutFixture.openTarget({ type: 'file', path }), file)
      const sheet = reader.locator('[data-slot="reading-sheet"]')
      await sheet.locator(selector).first().waitFor()
      await waitForDefaultSplit()
      assert.equal(await sheet.getAttribute('data-layout'), layout)
      assert(await reader.evaluate(node => node.scrollWidth <= node.clientWidth), file + ' overflows its dock')
      if (file === 'reading.md') {
        await reader.getByRole('button', { name: '展开至全宽' }).click()
        await page.waitForFunction(() => document.querySelector('[data-layout="document"]')?.clientWidth === 960)
        await page.screenshot({ path: join(run.directory, 'reading-document.png') })
      } else if (file === 'wide.md') {
        await page.setViewportSize({ width: 390, height: 844 })
        await page.waitForFunction(() => document.querySelector('[data-testid="file-reader"]')?.clientWidth === 390)
        assert(await sheet.locator('table').evaluate(table => table.scrollWidth > table.parentElement!.clientWidth))
        assert(await reader.evaluate(node => node.scrollWidth === node.clientWidth))
        await page.setViewportSize({ width: 1440, height: 900 })
      } else if (file === 'notes.txt') {
        assert.match(await sheet.innerText(), /\*\*Literal text\*\*/)
        await reader.getByRole('tab', { name: '源码' }).click()
        await sheet.locator('.shiki').waitFor()
      } else if (file === 'portrait.png') {
        await page.setViewportSize({ width: 390, height: 550 })
        await page.waitForFunction(() => {
          const img = document.querySelector<HTMLImageElement>('[data-layout="media"] img')
          if (!img?.naturalHeight || img.closest('[data-testid="file-reader"]')?.clientWidth !== 390) return false
          const bounds = img.getBoundingClientRect()
          const canvas = img.closest('[data-slot="reading-canvas"]')!.getBoundingClientRect()
          return bounds.height > 0 && bounds.top > canvas.top && bounds.bottom < canvas.bottom
            && Math.abs(bounds.width / bounds.height - 120 / 1600) < 0.01
        })
      }
      await reader.getByRole('button', { name: '关闭', exact: true }).click()
      await reader.waitFor({ state: 'detached' })
      checks.push('file-layout-' + file)
    }
    assert.deepEqual(errors, [])
    run.complete(checks)
  } finally {
    run.json('markdown-popout.json', { checks, errors, browser: launched.browser.version() })
    await context.tracing.stop({ path: join(run.directory, 'trace.zip') })
    await context.close()
    await launched.close()
    await fixture.close()
  }
})
