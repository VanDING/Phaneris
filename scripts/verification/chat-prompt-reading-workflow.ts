import assert from 'node:assert/strict'
import { join } from 'node:path'
import { buildFixturePage } from './fixture-bundle'
import { verificationWorkflow } from './verification-artifacts'
import { launchWorkflowBrowser } from './workflow-browser'

await verificationWorkflow('chat-prompt-reading', async run => {
  const fixture = await buildFixturePage({ runDirectory: run.directory, entry: 'scripts/verification/fixtures/chat-starters-landing.tsx' })
  const launched = await launchWorkflowBrowser()
  const page = await launched.browser.newPage({ viewport: { width: 1160, height: 890 }, timezoneId: 'Asia/Shanghai' })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.clock.setFixedTime(new Date('2026-12-07T20:00:00+08:00'))
    await page.addInitScript(() => { Math.random = () => 0 })
    await page.goto(fixture.url + '?transcript')
    await page.waitForFunction(() => window.chatStartersLanding?.ready)
    await page.evaluate(() => document.fonts.ready)

    const landing = page.getByTestId('new-session-landing')
    const greeting = landing.getByRole('button')
    await greeting.getByText('晚上好，Mika。', { exact: true }).waitFor()
    const outline = landing.locator('svg')
    const initialMark = await outline.elementHandle()
    assert(await outline.locator('path').evaluateAll(paths => paths.length === 5 && paths.every(path => {
      const style = getComputedStyle(path)
      return style.fill === 'none' && style.animationName === 'craft-hero-trace' && style.animationIterationCount === '1'
    })), 'the outline traces once without fills')
    const editor = page.locator('#chat [contenteditable="true"]').first()
    await greeting.click()
    assert(await editor.evaluate(el => el === document.activeElement), 'the greeting focuses the composer')
    await editor.fill('保留这段草稿。')
    const localizedEvening = {
      en: 'Good evening, Mika.',
      es: '¡Buenas noches, Mika!',
      de: 'Guten Abend, Mika.',
      hu: 'Szép estét, Mika!',
      ja: 'Mikaさん、こんばんは。',
      pl: 'Dobry wieczór, Mika.',
      'zh-Hans': '晚上好，Mika。',
    }
    for (const [language, line] of Object.entries(localizedEvening)) {
      await page.evaluate(code => window.chatStartersLanding.changeLanguage(code), language)
      await greeting.getByText(line, { exact: true }).waitFor()
      assert.equal(await editor.textContent(), '保留这段草稿。')
    }
    await editor.fill('')
    assert.equal((await greeting.innerText()).trim(), '晚上好，Mika。')
    assert(await outline.evaluate((mark, initial) => mark === initial, initialMark), 'draft and language updates keep the logo mounted')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert(await landing.locator('path').evaluateAll(paths => paths.length === 5 && paths.every(path => {
      const style = getComputedStyle(path)
      return style.fill === 'none' && style.animationName === 'none'
    })), 'reduced motion shows all five unfilled paths without animation')
    await page.screenshot({ path: join(run.directory, 'new-session-hero.png') })
    const tools = page.locator('.composer-toolbar')
    const model = page.locator('.composer-model-send')
    const sources = tools.getByRole('button', { name: '选择数据源' })
    await sources.waitFor()
    assert.equal((await tools.innerText()).trim(), '', 'the wide toolbar has no repeated labels')
    await sources.hover()
    await page.getByRole('tooltip').getByText('数据源', { exact: true }).waitFor()
    await page.setViewportSize({ width: 390, height: 410 })
    const more = tools.getByRole('button', { name: '更多操作' })
    await more.waitFor()
    assert.equal(await tools.getByRole('button').count(), 1)
    assert(await model.getByText('Fixture', { exact: true }).isVisible())
    assert(await model.getByText('中等', { exact: true }).isVisible())
    await more.press('Enter')
    await page.getByRole('menuitem', { name: '选择数据源' }).click()
    await page.getByRole('listbox').getByText('GitHub', { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '更多操作')
    await editor.fill('多行草稿。\n'.repeat(8))
    assert(await greeting.isVisible(), 'the greeting still fits above a tall composer in a compact pane')
    await editor.fill('')
    await page.setViewportSize({ width: 1160, height: 890 })
    await sources.waitFor()

    const prompt = page.locator('[data-share-message-role="user"]').last()
    const expand = prompt.getByRole('button', { name: '展开全文' })
    const collapse = prompt.getByRole('button', { name: '收起全文' })
    const lines = ['请核对本周交付清单。', '检查每项工作的负责人。', '标出仍然缺少的材料。', '列出需要确认的变更。', '最后给出下一步建议。', '补充说明见附件。']
    const send = async (value: string) => {
      const count = await page.locator('[data-share-message-role="user"]').count()
      await editor.fill(value)
      await editor.press('Enter')
      await page.waitForFunction(n => document.querySelectorAll('[data-share-message-role="user"]').length === n + 1, count)
    }
    await send(lines.slice(0, 5).join('\n'))
    assert.equal(await landing.count(), 0, 'the landing disappears when the first message enters the transcript')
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
    run.complete(['localized-greeting-draft-and-first-send', 'responsive-composer-tools', 'five-lines-with-receipt', 'six-lines-fold-at-five', 'expand-and-collapse', 'wrapped-text', 'ordinary-bottom-scroll'],
      ['Live model and packaged application'])
  } finally {
    await launched.close()
    await fixture.close()
  }
})
