// Production main, preload, local IPC, Pi, real driver and a disposable, dual-window WPF process.
// Only fixture selection and the local model are stubbed. Exercise the actual session permission UI.
const assert = require('node:assert/strict')
const { _electron } = require('playwright')
const { createServer } = require('node:http')
const { mkdtempSync, writeFileSync, mkdirSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { firstBusinessWindow } = require('../fixtures/electron-windows.cjs')

;(async () => {
  const root = resolve(__dirname, '../../..')
  const config = mkdtempSync(join(tmpdir(), 'phaneris-window-app-'))
  const ws = join(config, 'workspace')
  mkdirSync(ws)
  const { fixture } = await import('./fixture.mjs')
  const f = await fixture()
  const draft = '桌面草稿验证'
  const vision = process.env.PHANERIS_TEST_VISION === '1'
  let stage = 0,
    error
  const provider = createServer(async (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(
        JSON.stringify({
          object: 'list',
          data: [
            {
              id: 'fixture',
              object: 'model',
              input_modalities: vision ? ['text', 'image'] : ['text'],
              supportsImages: vision,
            },
          ],
        }),
      )
    }
    const parts = []
    for await (const part of req) parts.push(part)
    const body = JSON.parse(Buffer.concat(parts))
    const tools = body.tools?.map((t) => t.function?.name || t.name) ?? []
    const primary = tools.includes('mcp__session__computer_act')
    const event = (delta, finish_reason = null) =>
      'data: ' +
      JSON.stringify({
        id: 'test-' + stage,
        object: 'chat.completion.chunk',
        created: 1,
        model: 'fixture',
        choices: [{ index: 0, delta, finish_reason }],
        ...(finish_reason ? { usage: { prompt_tokens: 1000, completion_tokens: 20, total_tokens: 1020 } } : {}),
      }) +
      '\n\n'
    let call
    try {
      if (primary && stage === 0)
        call = { name: 'mcp__session__computer_observe', args: vision ? { screenshot: true } : {} }
      if (primary && stage === 1) {
        const view = JSON.stringify(body.messages.filter((m) => m.role === 'tool'))
        const plain = view.replaceAll('\\"', '"')
        assert(plain.includes('Draft title'), plain.slice(0, 240))
        assert.equal(JSON.stringify(body.messages).includes('data:image/'), vision)
        assert.equal(plain.includes('approximateImageXYWH'), vision)
        const observationId = plain.match(/"observationId":"([^"]+)"/)[1]
        const ref = plain.match(/"ref":"(e\d+)","actions":\["fill"/)[1]
        call = { name: 'mcp__session__computer_act', args: { observationId, ref, action: 'fill', value: draft } }
      }
      if (primary && stage === 2) assert(JSON.stringify(body.messages.at(-1)).includes('verified by readback'))
      if (primary) stage++
    } catch (e) {
      error = e
    }
    const delta = call
      ? {
          tool_calls: [
            {
              index: 0,
              id: 'app-call-' + stage,
              type: 'function',
              function: { name: call.name, arguments: JSON.stringify(call.args) },
            },
          ],
        }
      : { content: 'Window check complete.' }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.end(event({ role: 'assistant' }) + event(delta) + event({}, call ? 'tool_calls' : 'stop') + 'data: [DONE]\n\n')
  })
  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve))
  writeFileSync(
    join(config, 'config.json'),
    JSON.stringify({
      workspaces: [{ id: 'fixture', slug: 'fixture', name: 'Window test', rootPath: ws, createdAt: 1 }],
      activeWorkspaceId: 'fixture',
      activeSessionId: null,
      setupDeferred: true,
      uiLanguage: 'en',
      defaultLlmConnection: 'fixture',
      llmConnections: [
        {
          slug: 'fixture',
          name: 'Local test',
          providerType: 'pi_compat',
          authType: 'api_key',
          createdAt: 1,
          baseUrl: 'http://127.0.0.1:' + provider.address().port + '/',
          customEndpoint: { api: 'openai-completions', supportsImages: vision },
          defaultModel: 'pi/fixture',
          models: [
            {
              id: 'fixture',
              name: 'Fixture',
              shortName: 'Fixture',
              description: 'Local test',
              provider: 'pi',
              supportsImages: vision,
              contextWindow: 128000,
              maxTokens: 4096,
            },
          ],
        },
      ],
    }),
  )
  const env = {
    ...process.env,
    PHANERIS_CONFIG_DIR: config,
    PHANERIS_RPC_PORT: '0',
    PHANERIS_DISABLE_MESSAGING: '1',
    PHANERIS_TELEMETRY_ENABLED: '0',
    NODE_ENV: 'production',
  }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.VITE_DEV_SERVER_URL
  delete env.PHANERIS_SERVER_URL
  let app
  try {
    const executablePath = process.env.PHANERIS_TEST_PACKAGED_EXE
    app = await _electron.launch({
      executablePath,
      args: [...(executablePath ? [] : [join(root, 'apps/electron')]), '--user-data-dir=' + join(config, 'profile')],
      cwd: root,
      env,
      timeout: 60_000,
    })
    assert.equal(await app.evaluate(({ app }) => app.isPackaged), !!executablePath)
    const page = await firstBusinessWindow(app, { timeout: 45_000 })
    page.on('pageerror', (e) => console.error('Page error', e.message))
    const win = await app.browserWindow(page)
    await win.evaluate((w) => {
      w.show()
      w.focus()
    })
    const id = await page.evaluate(
      async (ask) =>
        (
          await window.electronAPI.createSession('fixture', {
            name: 'Window test',
            model: 'pi/fixture',
            llmConnection: 'fixture',
            permissionMode: ask ? 'ask' : 'allow-all',
          })
        ).id,
      vision,
    )
    await page.reload()
    await page.waitForFunction(() => !!window.electronAPI)
    const sessionLink = page.getByText('Window test', { exact: true }).first()
    await sessionLink.waitFor({ timeout: 12_000 })
    await page.evaluate(
      (id) =>
        window.dispatchEvent(
          new CustomEvent('phaneris-navigate', {
            detail: { route: 'allSessions/session/' + id },
            bubbles: true,
          }),
        ),
      id,
    )
    await app.evaluate(
      ({ Menu, dialog, desktopCapturer }, { id, vision }) => {
        const sources = desktopCapturer.getSources.bind(desktopCapturer)
        desktopCapturer.getSources = async (opts) => {
          const windows = (await sources(opts)).filter((source) => source.name === 'Phaneris test form')
          const matches = windows.filter((source) => source.id === 'window:' + id + ':0')
          if (matches.length !== 1) throw new Error('Fixture not visible to Electron')
          return matches
        }
        const make = Menu.buildFromTemplate.bind(Menu)
        Menu.buildFromTemplate = (items) => {
          const fixture = items.find((i) => i.label === 'Phaneris test form')
          return fixture ? { popup: () => fixture.click() } : make(items)
        }
        globalThis.approvals = []
        dialog.showMessageBox = async (_window, o) => {
          globalThis.approvals.push([o?.message, !!o?.checkboxLabel])
          throw Error('Unexpected second permission prompt')
        }
      },
      { id: f.a, vision },
    )
    assert.equal((await page.evaluate((id) => window.computerUse.state(id), id))?.phase, 'available')
    const picker = page.getByRole('button', { name: /^(应用窗口|App window)$/ }).last()
    await picker.click({ timeout: 10_000 })
    await page.getByText('Fixture.exe', { exact: true }).waitFor({ timeout: 8000 })
    assert(await page.evaluate((id) => window.computerUse.selected(id), id))
    const attached = await page.evaluate((id) => window.computerUse.state(id), id)
    assert.equal(attached.vision, vision)
    assert.match(attached.recipient, /Local test/)
    const filesButton = page.getByRole('button', { name: /^(选择投递文件|Choose files)$/ })
    if (vision) {
      const file = join(f.dir, 'picker-fixture.txt')
      writeFileSync(file, 'fixture')
      await app.evaluate(({ dialog }, path) => {
        const original = dialog.showOpenDialog.bind(dialog)
        dialog.showOpenDialog = async (...args) => {
          if (!args[1]?.properties?.includes('noResolveAliases')) return original(...args)
          dialog.showOpenDialog = original
          return { canceled: false, filePaths: [path] }
        }
      }, file)
      await filesButton.click({ timeout: 5000 })
      const clear = page.getByRole('button', { name: /^(清除选中的投递文件|Clear selected files)$/ })
      await clear.waitFor({ timeout: 5000 })
      const selected = await page.evaluate((id) => window.computerUse.state(id), id)
      assert.equal(selected.files, 1)
      assert(selected.titles.includes('picker-fixture.txt'))
      assert(!selected.titles.includes(f.dir))
      await clear.click()
      await filesButton.waitFor({ timeout: 5000 })
      assert.equal((await page.evaluate((id) => window.computerUse.state(id), id)).files, 0)
    } else assert.equal(await filesButton.count(), 0)
    const composer = page.locator('[contenteditable="true"][role="textbox"]').last()
    await composer.fill('Fill the attached draft title.', { timeout: 5000 })
    await composer.press('Enter')
    const state = () => page.evaluate((id) => window.computerUse.state(id), id)
    await page
      .getByRole('button', { name: /^(暂停|Pause)$/ })
      .last()
      .click({ timeout: 8000 })
    assert.equal((await state()).phase, 'paused')
    if (process.env.PHANERIS_TEST_WINDOW_PREVIEW) {
      const area = await page.getByText('Fixture.exe', { exact: true }).boundingBox()
      if (area) {
        const x = Math.max(0, area.x - 56)
        const y = Math.max(0, area.y - 32)
        await page.screenshot({
          path: process.env.PHANERIS_TEST_WINDOW_PREVIEW,
          clip: { x, y, width: 800, height: 210 },
          animations: 'disabled',
        })
      }
    }
    await page
      .getByRole('button', { name: /^(继续|Resume)$/ })
      .last()
      .click({ timeout: 5000 })
    if (vision) {
      const cards = page.locator('[data-tutorial="permission-banner"]:visible')
      const card = cards.last()
      await card.waitFor({ timeout: 20000 })
      assert.equal(await cards.count(), 1)
      assert(!(await card.innerText()).includes(draft))
      await card.locator('[data-tutorial="permission-allow-button"]').click({ timeout: 5000 })
    }
    const end = Date.now() + 40_000
    while ((await state()).phase !== 'available') {
      if (Date.now() >= end) throw new Error('Window access did not end')
      await new Promise((resolve) => setTimeout(resolve, 120))
    }
    if (error) throw error
    assert.deepEqual(await app.evaluate(() => globalThis.approvals), [])
    assert.equal(stage, 3)
    const actual = await f.check()
    assert.equal(actual.text, draft)
    assert.equal(actual.bLength, 0)
    assert.equal(actual.clicks + actual.bClicks, 0)
    const marker = await app.evaluate(({ app }) => app.getPath('userData'))
    assert.equal(require('node:fs').existsSync(join(marker, 'window-write.pending')), false)
    await page
      .getByRole('button', { name: /^(应用窗口|App window)$/ })
      .last()
      .click({ timeout: 8000 })
    await page.getByText('Fixture.exe', { exact: true }).waitFor({ timeout: 6000 })
    await app.evaluate(({ powerMonitor }) => powerMonitor.emit('lock-screen'))
    assert.equal((await state()).phase, 'available')
    assert.equal(await page.evaluate((id) => window.computerUse.selected(id), id), false)
    console.log('PASS: Electron main + preload + IPC + Pi + WPF background fill', {
      packaged: !!executablePath,
      vision,
    })
  } catch (e) {
    console.error(
      'Stage',
      stage,
      'config',
      config,
      'approval steps',
      await app?.evaluate(() => globalThis.approvals).catch(() => []),
    )
    throw e
  } finally {
    f.child.stdin.end()
    provider.close()
    if (app) await app.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
