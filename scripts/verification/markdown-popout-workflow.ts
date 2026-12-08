import assert from 'node:assert/strict'
import { join } from 'node:path'
import { verificationWorkflow } from './verification-artifacts'
import { buildFixturePage } from './fixture-bundle'
import { launchWorkflowBrowser } from './workflow-browser'

await verificationWorkflow('markdown-popout', async run => {
  const launched = await launchWorkflowBrowser()
  const context = await launched.browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const fixture = await buildFixturePage({ runDirectory: run.directory, entry: 'scripts/verification/fixtures/markdown-popout.tsx' })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.goto(fixture.url)
    await page.waitForFunction(() => window.popoutFixture?.ready)
    const reader = page.getByTestId('file-reader')
    for (const kind of ['message', 'response', 'turn', 'activity', 'source', 'long', 'long-source']) {
      await page.getByTestId('open-' + kind).click()
      await reader.waitFor()
      await page.waitForFunction(() => {
        const bounds = document.querySelector('[data-testid="file-reader"]')?.getBoundingClientRect()
        return bounds && Math.abs(bounds.left) < 1 && Math.abs(bounds.width - document.documentElement.clientWidth) < 2
      })
      if (kind === 'source') {
        await reader.locator('.shiki').waitFor()
        assert.match(await reader.locator('.shiki').innerText(), /\*\*保留源码标记\*\*/)
      }
      if (kind.startsWith('long')) {
        const container = reader.locator('article > div')
        assert(await container.evaluate(node => node.scrollHeight > node.clientHeight))
        await container.evaluate(node => { node.scrollTop = node.scrollHeight })
        assert(await container.evaluate(node => node.scrollTop > 0))
      }
      await page.keyboard.press('Escape')
      await reader.waitFor({ state: 'detached' })
      await page.waitForFunction(kind => document.activeElement?.getAttribute('data-testid') === 'open-' + kind, kind)
    }
    await page.getByTestId('open-links').click()
    await reader.getByText('打开网页').click()
    await reader.getByText('打开文件').click()
    assert.deepEqual(await page.evaluate(() => window.popoutFixture.callbacks), [
      { type: 'url', value: 'https://example.test/audit' }, { type: 'file', value: '/fixture/response.md' },
    ])
    assert.equal(await reader.count(), 1)
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByTestId('open-long').click()
    assert.equal(await reader.getByRole('button', { name: '并排阅读' }).count(), 0)
    assert(await reader.evaluate(node => node.scrollWidth <= node.clientWidth))
    await page.screenshot({ path: join(run.directory, 'reader-narrow.png') })
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByTestId('open-response').click()
    await reader.getByRole('button', { name: '并排阅读' }).click()
    await page.waitForFunction(() => {
      const split = document.querySelector('[data-testid="file-reader"]')?.getBoundingClientRect()
      return split && split.x > 500 && split.width < 1000
    })
    await reader.getByRole('button', { name: '全窗阅读' }).click()
    await page.screenshot({ path: join(run.directory, 'reader-full.png') })
    assert.deepEqual(errors, [])
    run.complete(['all-snapshots-use-one-reader', 'format-and-scroll', 'return-focus', 'links', 'narrow-and-split'])
  } finally {
    await context.close()
    await launched.browser.close()
    await fixture.close()
  }
})
