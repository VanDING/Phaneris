const assert = require('node:assert/strict')
const { readFileSync, writeFileSync, existsSync } = require('node:fs')
const { basename, join } = require('node:path')
const { _electron } = require('playwright')
const { firstBusinessWindow } = require('./electron-windows.cjs')

async function main() {
  const directory = process.argv[2]
  const fixture = JSON.parse(readFileSync(join(directory, 'fixture.json'), 'utf8'))
  const env = { ...process.env, PHANERIS_CONFIG_DIR: fixture.config, PHANERIS_RPC_PORT: '0',
    PHANERIS_DISABLE_MESSAGING: '1', PHANERIS_TELEMETRY_ENABLED: '0', NODE_ENV: 'production' }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.VITE_DEV_SERVER_URL
  const app = await _electron.launch({
    args: [join(process.cwd(), 'apps/electron'), '--lang=en', '--user-data-dir=' + join(fixture.config, 'electron-profile')],
    env, timeout: 60_000,
  })
  try {
    const page = await firstBusinessWindow(app, { timeout: 60_000 })
    const window = await app.browserWindow(page)
    await window.evaluate(native => native.setContentSize(1400, 900))
    await page.waitForSelector('.sidebar-navigation', { state: 'attached' })
    await page.evaluate(id => globalThis.dispatchEvent(new CustomEvent('phaneris-navigate', { detail: { route: 'allSessions/session/' + id } })), fixture.sessionId)
    const cards = page.locator('[data-artifact-id]')
    await cards.nth(2).waitFor()
    assert.equal(await cards.count(), 3)
    assert.equal(await cards.locator('iframe, audio, video').count(), 0)
    await page.locator('[data-artifact-turn-content]').last().screenshot({ path: join(directory, 'chat.png') })

    const stale = await page.evaluate(({ id, first }) => globalThis.electronAPI.acceptArtifact('fixture', id, first), fixture)
    assert.equal(stale.accepted, false)
    assert.equal(stale.reason, 'revision-changed')
    assert.equal(readFileSync(fixture.destination, 'utf8'), '# Existing schedule')
    await cards.first().getByRole('button').first().click()
    const panel = page.getByTestId('artifact-workbench')
    await panel.getByText('Monday interviews', { exact: true }).waitFor()
    assert.equal(await panel.getByTestId('artifact-accept').count(), 0)
    await panel.screenshot({ path: join(directory, 'history.png') })
    await panel.getByRole('button', { name: /^(Close|关闭)$/ }).click()
    await panel.waitFor({ state: 'detached' })
    await page.waitForFunction(() => document.activeElement === document.querySelector('[data-artifact-id] button'))
    await cards.first().getByRole('button').first().click()
    await panel.getByTestId('artifact-view-latest').click()
    await panel.getByText('Friday interviews', { exact: true }).waitFor()
    await panel.getByTestId('artifact-accept').waitFor()
    await panel.screenshot({ path: join(directory, 'review.png') })

    writeFileSync(fixture.destination, '# External changes')
    await panel.getByTestId('artifact-accept').click()
    await panel.getByTestId('artifact-compare').click()
    await panel.getByTestId('artifact-comparison').waitFor()
    assert.equal(readFileSync(fixture.destination, 'utf8'), '# External changes')
    await panel.getByTestId('artifact-save-copy').click()
    const name = panel.getByTestId('artifact-copy-name')
    await name.fill(basename(fixture.destination))
    await panel.getByTestId('artifact-confirm-copy').click()
    await panel.getByRole('alert').waitFor()
    assert.equal(readFileSync(fixture.destination, 'utf8'), '# External changes')
    await name.fill('Interviews copy.md')
    await panel.getByTestId('artifact-confirm-copy').click()
    const copy = join(fixture.workspace, 'Interviews copy.md')
    await page.waitForFunction(() => document.querySelector('[data-testid="artifact-copy-result"]'))
    assert.equal(readFileSync(copy, 'utf8'), '# Friday interviews')
    assert.equal(readFileSync(fixture.destination, 'utf8'), '# External changes')
    await page.evaluate(() => globalThis.electronAPI.setThemePreferences({ mode: 'dark', colorTheme: 'default', font: 'inter' }))
    await page.locator('html[data-mode="dark"], html.dark').first().waitFor()
    await panel.screenshot({ path: join(directory, 'conflict-dark.png') })

    const agenda = cards.filter({ hasText: 'Agenda' }).first()
    await agenda.getByRole('button').first().click()
    await panel.getByText('Agenda for review', { exact: true }).waitFor()
    assert.equal(existsSync(fixture.extraPath), false)
    await panel.getByTestId('artifact-accept').click()
    await panel.getByTestId('artifact-accept').waitFor({ state: 'detached' })
    assert.equal(readFileSync(fixture.extraPath, 'utf8'), '# Agenda for review')
    const agendaId = await agenda.getAttribute('data-artifact-id')
    const retry = await page.evaluate(({ id, revision }) => globalThis.electronAPI.acceptArtifact('fixture', id, revision), { id: agendaId, revision: fixture.agenda })
    assert.equal(retry.accepted, true)
    writeFileSync(fixture.extraPath, '# Edited after acceptance')
    await agenda.getByRole('button').first().click()
    await panel.getByText('Agenda for review', { exact: true }).waitFor()
    assert.equal(await panel.getByText('Edited after acceptance', { exact: true }).count(), 0)
    assert.equal(readFileSync(fixture.extraPath, 'utf8'), '# Edited after acceptance')
    const recovered = await page.evaluate(({ id, revision }) => globalThis.electronAPI.acceptArtifact('fixture', id, revision), fixture.interrupted)
    assert.equal(recovered.accepted, true)
    assert.equal(recovered.artifact.artifact.status, 'accepted')
    assert.equal(readFileSync(fixture.interrupted.path, 'utf8'), 'Commit recovery')

    // Exercise the shared compact shell in Electron despite the production window minimum.
    await window.evaluate(native => { native.setMinimumSize(400, 600); native.setContentSize(610, 840) })
    await page.waitForFunction(() => innerWidth < 768)
    await panel.getByText('Agenda for review', { exact: true }).waitFor()
    const compact = await panel.boundingBox()
    assert(compact && compact.width > 500, 'Review should use the full compact surface')
    await panel.screenshot({ path: join(directory, 'compact.png') })

    await window.evaluate(native => native.setContentSize(1400, 900))
    const draftRoute = 'artifact/' + fixture.editable.id + '/' + fixture.editable.revision + '/' + fixture.sessionId
    const openDraft = () => page.evaluate(route => globalThis.dispatchEvent(new CustomEvent('phaneris-navigate', { detail: { route } })), draftRoute)
    await openDraft()
    await panel.getByTestId('artifact-edit').click()
    await panel.getByTestId('artifact-markdown-editor').getByRole('button', { name: /^(Source|源码)$/ }).click()
    const editor = panel.getByTestId('artifact-source-editor')
    await editor.fill('# Unsaved notes')
    await panel.getByRole('button', { name: /^(Close|关闭)$/ }).click()
    await editor.waitFor({ state: 'detached' })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('.sidebar-navigation', { state: 'attached' })
    await openDraft()
    await panel.getByTestId('artifact-edit').click()
    await panel.getByTestId('artifact-markdown-editor').getByRole('button', { name: /^(Source|源码)$/ }).click()
    assert.equal(await editor.inputValue(), '# Unsaved notes')
    await panel.getByTestId('artifact-submit').click()
    await panel.getByText('Unsaved notes', { exact: true }).waitFor()
    assert.equal(existsSync(fixture.editable.path), false)
    await panel.getByTestId('artifact-accept').click()
    await panel.getByTestId('artifact-accept').waitFor({ state: 'detached' })
    assert.equal(readFileSync(fixture.editable.path, 'utf8'), '# Unsaved notes')
  } catch (error) {
    const page = app.windows().find(window => window.url().includes('/renderer/index.html'))
    if (page) {
      await page.screenshot({ path: join(directory, 'failure.png'), timeout: 3000 }).catch(() => undefined)
      console.error((await page.locator('body').innerText({ timeout: 3000 }).catch(() => '')).slice(-2500))
    }
    throw error
  } finally { await app.close() }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
