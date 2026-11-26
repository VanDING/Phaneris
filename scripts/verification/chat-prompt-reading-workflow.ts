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
    const editor = page.locator('#chat [contenteditable="true"]').first()
    const round = page.locator('.chat-current-round')
    const prompt = round.locator('.chat-user-turn')
    const preview = prompt.locator('.chat-prompt-preview')
    const viewport = page.locator('.chat-transcript [data-slot="scroll-area-viewport"]').first()
    const response = round.locator('[data-search-root="response"]')
    const send = async (text: string) => {
      await editor.fill(text)
      await editor.press('Enter')
      await prompt.getByText(text.split('\n')[0]!, { exact: false }).first().waitFor()
    }
    const bounds = async () => {
      const [view, header] = await Promise.all([viewport.boundingBox(), prompt.boundingBox()])
      assert(view && header)
      return { top: Math.round(header.y - view.y), bottom: view.y + view.height, headerBottom: header.y + header.height }
    }

    await send('First question')
    assert.equal(await prompt.getByRole('button').count(), 0)
    assert.equal((await bounds()).top, 0)

    const longPrompt = ['请汇总本周交付情况，列出已完成的工作和需要我确认的问题。', ...Array.from({ length: 50 }, (_, index) => '第 ' + (index + 1) + ' 项：请核对本周进度与上周计划，并标明变更原因。'), '最后，请附上完整的核对记录。'].join('\n')
    await send(longPrompt)
    const expand = prompt.getByRole('button', { name: '展开全文' })
    await expand.waitFor()
    assert.equal((await bounds()).top, 0)
    const collapsed = await preview.evaluate(el => el.clientHeight)
    await expand.click()
    await preview.evaluate(el => { el.scrollTop = el.scrollHeight })
    assert(await preview.evaluate(el => el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1))
    assert((await preview.innerText()).includes('最后，请附上完整的核对记录。'))
    await prompt.getByRole('button', { name: '收起全文' }).click()
    assert.equal(await preview.evaluate(el => el.scrollTop), 0)

    const answer = ['## 本周交付情况', '本周已完成资料整理和首轮核对。以下是各项工作的核对记录。', ...Array.from({ length: 80 }, (_, i) => '记录 ' + (i + 1) + '：本周进度已核对，交付内容与排期一致。')].join('\n\n')
    await page.evaluate(text => window.chatStartersLanding.setMessages(prior => [...prior,
      { id: 'answer', role: 'assistant', content: text, timestamp: Date.now(), isStreaming: true },
    ]), answer.slice(0, 400))
    await response.waitFor()
    const beforeStream = await viewport.evaluate(el => el.scrollTop)
    await page.evaluate(text => window.chatStartersLanding.setMessages(prior => prior.map(m =>
      m.id === 'answer' ? { ...m, content: text, isStreaming: false } : m)), answer)
    await response.getByText('记录 80：', { exact: false }).waitFor({ state: 'attached' })
    const answerBox = await response.boundingBox()
    const card = await round.locator('[data-share-message-role="assistant"] .share-selection-content > div').boundingBox()
    const reading = await bounds()
    assert(answerBox && card)
    run.json('layout.json', { collapsedPromptPreview: collapsed, responseBody: answerBox, responseCard: card, transcript: reading })
    await page.screenshot({ path: join(run.directory, 'prompt-and-answer.png') })
    assert.equal(answerBox.height, 540)
    assert(card.y >= reading.headerBottom - 1 && card.y + card.height <= reading.bottom,
      'the complete default answer card must fit below the prompt: ' + JSON.stringify({ card, reading }))
    assert.equal(await viewport.evaluate(el => el.scrollTop), beforeStream)
    await response.hover()
    await page.mouse.wheel(0, 350)
    await page.waitForFunction(() => document.querySelector('.chat-current-round [data-search-root="response"]')!.scrollTop > 0)
    assert.equal((await bounds()).top, 0)

    // Multiple cards make the outer transcript scroll independently of the answer body.
    await page.evaluate(() => window.chatStartersLanding.setMessages(prior => [...prior,
      ...Array.from({ length: 32 }, (_, i) => ({ id: 'info-' + i, role: 'info' as const, content: 'Activity ' + i, timestamp: Date.now() + i })),
    ]))
    await round.getByText('Activity 31', { exact: true }).waitFor({ state: 'attached' })
    await viewport.evaluate(el => { el.scrollTop = el.scrollHeight })
    assert.equal((await bounds()).top, 0)
    await viewport.evaluate(el => { el.scrollTop = 0 })
    await page.evaluate(() => window.chatStartersLanding.setMessages(prior => [...prior,
      { id: 'status-last', role: 'info', content: 'Last update', timestamp: Date.now() },
    ]))
    await round.getByText('Last update').waitFor({ state: 'attached' })
    assert.equal(await viewport.evaluate(el => el.scrollTop), 0, 'an update must not pull the reader out of history')
    await send('Next question')
    assert.equal((await bounds()).top, 0)
    assert.equal(await page.locator('.chat-current-round').count(), 1)
    assert((await page.locator('.chat-user-turn').last().innerText()).endsWith('Next question'))
    await page.evaluate(() => window.chatStartersLanding.setMessages(prior => [...prior, {
      id: 'with-files', role: 'user', content: '请核对这批附件。', timestamp: Date.now(),
      attachments: Array.from({ length: 32 }, (_, i) => ({
        id: 'file-' + i, type: 'text', name: '资料-' + i + '.txt', mimeType: 'text/plain', size: 10, storedPath: '/fixture/' + i + '.txt',
      })),
    }]))
    await expand.waitFor()
    const instruction = await prompt.getByText('请核对这批附件。', { exact: true }).boundingBox()
    const clip = await preview.boundingBox()
    assert(instruction && clip && instruction.y >= clip.y && instruction.y + instruction.height <= clip.y + clip.height)
    await expand.click()
    await preview.evaluate(el => { el.scrollTop = el.scrollHeight })
    const lastFile = await prompt.getByRole('button', { name: /资料-31\.txt/ }).boundingBox()
    const expandedBox = await preview.boundingBox()
    assert(lastFile && expandedBox && lastFile.y + lastFile.height <= expandedBox.y + expandedBox.height + 1)
    assert.deepEqual(errors, [])
    run.complete(['short-prompt', 'long-prompt-disclosure', 'full-answer-card', 'streaming-position', 'nested-and-transcript-scroll', 'history-reading', 'next-prompt-anchor', 'attachment-heavy-prompt'], ['Live model and packaged application'])
  } finally {
    await launched.close()
    await fixture.close()
  }
})
