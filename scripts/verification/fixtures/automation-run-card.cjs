const assert = require('node:assert/strict')
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

/** Runs against the native fixture's disposable workspace and loopback model. */
exports.verifyAutomationRunCard = async function verifyAutomationRunCard(page, workspace, output) {
  const id = 'c4ad01'
  const name = '每周交接核对'
  const launchPrompt = '核对本周交接。\n  <原始记录>\n' + '保留每个字及换行。'.repeat(250) + '\n'
  const currentPrompt = '从下次运行起，同时核对验收记录。'
  const path = join(workspace, 'automations.json')
  const config = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { automations: {} }
  const otherRules = config.automations.LabelRemove ?? []
  const saveRules = rules => writeFileSync(path, JSON.stringify({
    ...config, automations: { ...config.automations, LabelRemove: [...otherRules, ...rules] },
  }))
  const rule = { id, name, matcher: '^verification-fixture-only$', actions: [{ type: 'prompt', prompt: launchPrompt }] }
  saveRules([rule])
  const route = value => page.evaluate(route => window.dispatchEvent(new CustomEvent('phaneris-navigate', { detail: { route } })), value)
  await route('automations/automation/' + id)
  await page.getByRole('button', { name, exact: true }).click()
  await page.getByRole('menuitem', { name: /运行测试|Run Test/i }).click()
  await page.getByText(/测试通过|Test passed/i).first().waitFor()
  const [entry] = await page.evaluate(id => window.electronAPI.getAutomationHistory('fixture', id, 1), id)
  assert(entry?.ok && entry.sessionId)
  const sessionRoute = 'allSessions/session/' + entry.sessionId
  await route(sessionRoute)
  const card = page.getByRole('article', { name, exact: true })
  const disclosure = card.getByRole('button', { name: /本次指令|Run instructions/i })
  const settings = card.getByRole('button', { name: /自动化设置|Automation settings/i })
  await disclosure.waitFor()
  assert.equal(await disclosure.getAttribute('aria-expanded'), 'false')
  assert.equal(await card.locator('pre').count(), 0)
  await card.getByText(/测试运行|Test run/i, { exact: true }).waitFor()
  assert(Number.isFinite(Date.parse(await card.locator('time').getAttribute('datetime'))))
  await card.screenshot({ path: join(output, 'automation-run-card.png') })

  // Rename the original and create a namesake. Both the prompt and the target must stay unambiguous.
  const renamed = { ...rule, name: '交接核对（已更新）', actions: [{ type: 'prompt', prompt: currentPrompt }] }
  const namesake = { ...rule, id: 'c4ad02', actions: [{ type: 'prompt', prompt: '另一条同名规则' }] }
  saveRules([renamed, namesake])
  await disclosure.press('Enter')
  assert.equal(await card.locator('pre').textContent(), launchPrompt)
  await card.getByRole('button', { name: /收起指令|Collapse instructions/i }).press('Space')
  assert.equal(await disclosure.getAttribute('aria-expanded'), 'false')
  await settings.click()
  await page.getByRole('button', { name: renamed.name, exact: true }).waitFor()
  await page.getByText(currentPrompt, { exact: true }).waitFor()

  await route(sessionRoute)
  await disclosure.waitFor()
  assert.equal(await disclosure.getAttribute('aria-expanded'), 'false')
  saveRules([namesake])
  await page.waitForFunction(() => document.querySelector('article button[disabled]'))
  assert(await settings.isDisabled())
  await disclosure.click()
  assert.equal(await card.locator('pre').textContent(), launchPrompt)
  const followup = '下一项需要谁确认？'
  const editor = page.locator('[contenteditable="true"]').first()
  await editor.fill(followup)
  await editor.press('Enter')
  const reply = page.locator('[data-share-message-role="user"]').filter({ hasText: followup })
  await reply.waitFor()
  assert.equal(await reply.getByRole('article').count(), 0)
  saveRules([])
  return ['native automation test opens a fresh chat with a collapsed run card',
    'run card retains the complete submitted instructions across rule changes',
    'settings open the existing rule by ID and do not select a namesake after deletion',
    'ordinary follow-ups in the automation chat retain their user message bubble']
}
