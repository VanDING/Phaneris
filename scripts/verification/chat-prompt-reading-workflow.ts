import assert from 'node:assert/strict'
import { join } from 'node:path'
import { buildFixturePage } from './fixture-bundle'
import { verificationWorkflow } from './verification-artifacts'
import { launchWorkflowBrowser } from './workflow-browser'

await verificationWorkflow('chat-prompt-reading', async run => {
  const fixture = await buildFixturePage({ runDirectory: run.directory, entry: 'scripts/verification/fixtures/chat-starters-landing.tsx' })
  const launched = await launchWorkflowBrowser()
  const page = await launched.browser.newPage({ viewport: { width: 1160, height: 890 } })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.goto(fixture.url + '?transcript')
    await page.waitForFunction(() => window.chatStartersLanding?.ready)
    await page.evaluate(() => document.fonts.ready)

    const prompt = page.locator('[data-share-message-role="user"]').last()
    const expand = prompt.getByRole('button', { name: '展开全文' })
    const collapse = prompt.getByRole('button', { name: '收起全文' })
    const lines = ['请核对本周交付清单。', '检查每项工作的负责人。', '标出仍然缺少的材料。', '列出需要确认的变更。', '最后给出下一步建议。', '补充说明见附件。']
    const send = async (value: string) => {
      const editor = page.locator('#chat [contenteditable="true"]').first()
      const count = await page.locator('[data-share-message-role="user"]').count()
      await editor.fill(value)
      await editor.press('Enter')
      await page.waitForFunction(n => document.querySelectorAll('[data-share-message-role="user"]').length === n + 1, count)
    }
    await send(lines.slice(0, 5).join('\n'))
    const fiveLines = await prompt.locator('p').first().evaluate(p => p.clientHeight / parseFloat(getComputedStyle(p).lineHeight))
    assert(Math.abs(fiveLines - 5) < 0.05, 'fixture must render exactly five body lines')
    assert.equal(await expand.count(), 0, 'five full lines plus the receipt fit without a toggle')

    await send(lines.join('\n'))
    await expand.waitFor()
    const preview = page.locator('[id=' + JSON.stringify(await expand.getAttribute('aria-controls')) + ']')
    const measure = () => preview.evaluate(el => {
      const lineHeight = parseFloat(getComputedStyle(el.querySelector('p')!).lineHeight)
      return { height: el.clientHeight, lineHeight, lines: el.clientHeight / lineHeight }
    })
    const folded = await measure()
    assert(Math.abs(folded.lines - 5) < 0.05, 'fold at five rendered lines')
    assert.equal(await expand.getAttribute('aria-expanded'), 'false')
    await expand.click()
    assert.equal(await collapse.getAttribute('aria-expanded'), 'true')
    assert(Math.abs((await measure()).lines - 6) < 0.05, 'the full body expands in the transcript')
    await collapse.click()
    assert(Math.abs((await measure()).lines - 5) < 0.05)

    await send('请逐项核对本周进度和需要确认的事项。'.repeat(26))
    await expand.waitFor()
    const receipt = prompt.locator('[data-input-reception]')
    const body = prompt.locator('p').first()
    assert((await body.boundingBox())!.y >= (await receipt.boundingBox())!.y + (await receipt.boundingBox())!.height)
    await page.evaluate(() => window.chatStartersLanding.setMessages(prev => [...prev, {
      id: 'answer', role: 'assistant', content: '已完成初步核对，下面是各项进展。', timestamp: Date.now(),
    }]))
    await page.getByText('已完成初步核对，下面是各项进展。', { exact: true }).waitFor()
    await page.screenshot({ path: join(run.directory, 'five-line-prompt.png') })

    await page.evaluate(() => window.chatStartersLanding.setMessages(prev => [...prev,
      ...Array.from({ length: 12 }, (_, i) => ({ id: 'history-' + i, role: 'assistant' as const,
        content: '历史记录 ' + i + '。'.repeat(30), timestamp: Date.now() + i })),
    ]))
    await send('继续')
    await page.waitForFunction(() => {
      const viewport = document.querySelector('#chat [data-slot="scroll-area-viewport"]')!
      return viewport.scrollTop > 0 && viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop < 2
    })
    assert.equal(await expand.count(), 0)
    assert.deepEqual(errors, [])
    run.json('layout.json', folded)
    run.complete(['five-lines-with-receipt', 'six-lines-fold-at-five', 'expand-and-collapse', 'wrapped-text', 'ordinary-bottom-scroll'],
      ['Live model and packaged application'])
  } finally {
    await launched.close()
    await fixture.close()
  }
})
