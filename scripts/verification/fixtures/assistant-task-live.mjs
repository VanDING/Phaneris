import assert from 'node:assert/strict'
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, basename } from 'node:path'
import { createRequire } from 'node:module'
import { _electron } from 'playwright'

const require = createRequire(import.meta.url)
const { firstBusinessWindow } = require('./electron-windows.cjs')
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const env = { ...process.env, PHANERIS_CONFIG_DIR: fixture.config, PHANERIS_RPC_PORT: '0',
  PHANERIS_DISABLE_MESSAGING: '0', PHANERIS_TELEMETRY_ENABLED: '0', NODE_ENV: 'production' }
delete env.ELECTRON_RUN_AS_NODE
delete env.VITE_DEV_SERVER_URL

const scenes = [], errors = []
const record = (file, data) => writeFileSync(join(fixture.output, file), JSON.stringify(data, null, 2))
const app = await _electron.launch({ ...(fixture.executable ? { executablePath: fixture.executable } : {}),
  args: fixture.executable ? [] : [join(fixture.root, 'apps/electron')],
  cwd: fixture.root, env, timeout: 120_000 })
try {
  const page = await firstBusinessWindow(app, { timeout: 120_000 })
  page.on('pageerror', error => errors.push(error.message))
  await page.waitForFunction(() => document.documentElement.dataset.themeStatus === 'ready')
  const surface = page.locator('[data-session-kind="resident_assistant"]')
  const composer = surface.locator('[contenteditable="true"]').first()
  const openAssistant = async () => {
    if (!await composer.isVisible()) await page.getByTestId('resident-brand-entry').click()
    await composer.waitFor({ state: 'visible' })
  }
  const sessionId = await page.evaluate(async workspaceId => (
    await window.electronAPI.getResidentAssistantMetadata(workspaceId)
  ).id, fixture.workspaceId)
  const getSession = id => page.evaluate(id => window.electronAPI.getSessionMessages(id), id)
  const tasks = () => page.evaluate(id => window.electronAPI.getAssistantTasks(id, { limit: 10 }), fixture.workspaceId)
  const work = id => page.evaluate(({ workspaceId, id }) => window.electronAPI.getAssistantWork(workspaceId, id ? { id } : { limit: 10 }),
    { workspaceId: fixture.workspaceId, id })
  const shot = async file => {
    await openAssistant()
    await page.screenshot({ path: join(fixture.output, file) })
  }
  const send = async text => {
    await openAssistant()
    await composer.fill(text)
    await composer.press('Enter')
    await until('user input submission', 15000, async () => (await getSession(sessionId)).messages.find(
      message => message.role === 'user' && message.content === text))
  }
  async function until(label, maxMs, check) {
    const deadline = Date.now() + maxMs
    while (Date.now() < deadline) {
      const value = await check()
      if (value) return value
      await new Promise(done => setTimeout(done, 600))
    }
    throw new Error('Timed out waiting for ' + label)
  }
  const transcript = async () => (await getSession(sessionId)).messages
    .filter(message => !message.hidden && ['user', 'assistant', 'error'].includes(message.role) && message.content?.trim())
    .map(message => ({ role: message.role, content: message.content }))

  await send('你好')
  await until('assistant greeting', 120000, async () => {
    const session = await getSession(sessionId)
    const rejected = session.messages.find(message => message.role === 'error')
    if (rejected) throw new Error('Assistant request failed: ' + rejected.content.slice(0, 280))
    return !session.isProcessing && session.messages.some(message => message.role === 'assistant' && message.content?.trim())
  })
  assert.equal((await tasks()).total, 0)
  record('live-greeting.json', await transcript())
  await shot('live-after-greeting.png')
  scenes.push('LM01-real-model-greeting-creates-no-task')

  await send('帮我做一个鹈鹕骑自行车的自包含 HTML 页面，文件名 pelican.html。用内联 SVG 画出鹈鹕、自行车和风景。请把交付范围告诉 Worker：只写并登记最终文件，不启动浏览器或本地 HTTP 服务，我会自己打开验收。沿用当前默认模型和思考设置。')
  const initial = await until('one Task and a linked, running Worker', 240000, async () => {
    const page = await tasks()
    assert(page.total <= 1, 'The same clear request must not create extra Tasks')
    const entry = page.items[0]
    const assignment = entry?.assignments.findLast(item => item.delegationId)
    if (!assignment?.delegationId) return
    const receipt = (await work(assignment.delegationId)).items[0]
    if (['failed', 'cancelled', 'result_ready', 'needs_attention'].includes(receipt.state))
      throw new Error('The first Worker attempt settled before the edit was submitted: ' + JSON.stringify(receipt))
    if (receipt.state === 'submitted' && receipt.runtime?.isProcessing) return { entry, assignment, receipt }
  })
  const { entry, assignment, receipt } = initial
  const taskId = entry.task.id
  assert.equal(entry.assignments.filter(item => item.delegationId).length, 1)
  assert.equal(entry.ready?.ready, true)
  assert.equal(entry.ready.definitionVersion, entry.definitionVersion)
  assert.deepEqual(receipt.taskBinding, { taskId, assignmentId: assignment.id, definitionVersion: entry.definitionVersion })
  assert.equal(assignment.sessionId, receipt.sessionId)
  assert.equal(assignment.inputMessageId, receipt.inputMessageId)
  assert.deepEqual(assignment.requirementIds, entry.activeRequirements.map(requirement => requirement.id))
  record('live-task.json', initial)
  await shot('live-after-delegation.png')
  scenes.push('LM02-model-dispatches-one-versioned-task')

  await send('把刚才那个鹈鹕页面改成深色背景，沿用原任务和同一个文件，其他要求保持。另外现在有几项工作在跑？')
  const changed = await until('a dark-background revision on the original Task', 210000, async () => {
    const page = await tasks()
    assert.equal(page.total, 1, 'Amending the current task must not create a second Task')
    const current = page.items.find(item => item.task.id === taskId)
    if (current?.definitionVersion > entry.definitionVersion) return current
  })
  assert(changed.activeRequirements.some(requirement => /深色|dark/i.test(requirement.statement)), 'The committed change must record dark background')
  const revised = await until('the same Worker consumes its new Task definition', 420000, async () => {
    const current = (await tasks()).items.find(item => item.task.id === taskId)
    const assigned = current?.assignments.filter(item => item.delegationId)
    assert.equal(assigned?.length, 1)
    const execution = assigned[0]
    assert.equal(execution.id, assignment.id)
    assert.equal(execution.definitionVersion, entry.definitionVersion, 'The original admission version is immutable')
    const delivery = execution.definitionDelivery
    if (delivery?.phase === 'blocked') throw new Error('Worker revision blocked: ' + delivery.error)
    return delivery?.phase === 'consumed' && delivery.version === changed.definitionVersion && delivery.input ? { current, delivery } : undefined
  })
  const worker = await getSession(revised.delivery.input.sessionId)
  const revisionInput = worker.messages.find(message => message.id === revised.delivery.input.messageId)
  assert(revisionInput?.content.includes(taskId) && /深色|dark/i.test(revisionInput.content), 'The Worker input must refer to the same Task and include the dark-background correction')
  record('live-mixed.json', { ...revised, revisionInput, assistantText: await transcript() })
  await shot('live-after-mixed.png')
  scenes.push('LM03-the-original-worker-consumes-the-amended-task')

  const final = await until('the revised Worker result and final HTML Artifact', 420000, async () => {
    const receipt = (await work(assignment.delegationId)).items[0]
    if (['failed', 'needs_attention', 'cancelled'].includes(receipt.state)) throw new Error('Worker failed: ' + receipt.error)
    if (receipt.state !== 'result_ready') return
    const current = (await tasks()).items.find(item => item.task.id === taskId)
    const candidate = current?.assignments.find(item => item.id === assignment.id)?.result
    if (candidate?.definitionVersion !== changed.definitionVersion || candidate.manifestRevision !== receipt.outputManifest?.revision) return
    const output = receipt.outputManifest?.outputs.find(file => file.role === 'final' && basename(file.sourcePath) === 'pelican.html')
    return output && { receipt, output }
  })
  const artifact = await page.evaluate(({ workspaceId, output }) =>
    window.electronAPI.getArtifact(workspaceId, output.artifactId, output.revision), { workspaceId: fixture.workspaceId, output: final.output })
  assert(artifact.activePath, 'The final Artifact revision must have an openable path')
  const html = readFileSync(artifact.activePath)
  assert.equal(createHash('sha256').update(html).digest('hex'), final.output.revision)
  assert(html.length >= 1000, 'The output must contain the requested page rather than a placeholder')
  copyFileSync(artifact.activePath, join(fixture.output, 'pelican.html'))

  const { screenshot, ...rendered } = await app.evaluate(async ({ BrowserWindow }, path) => {
    const window = new BrowserWindow({ show: false, width: 960, height: 720,
      webPreferences: { sandbox: true, nodeIntegration: false } })
    try {
      await window.loadFile(path)
      const dom = await window.webContents.executeJavaScript(`({
        text: document.body?.innerText.slice(0, 600), title: document.title,
        graphics: document.querySelectorAll('svg path, svg circle, svg ellipse, svg polygon, svg line, canvas').length,
        external: performance.getEntriesByType('resource').filter(entry => /^https?:/.test(entry.name)).map(entry => entry.name)
      })`)
      const image = await window.webContents.capturePage()
      const bitmap = image.toBitmap()
      let dark = 0, count = 0
      for (let offset = 0; offset + 3 < bitmap.length; offset += 64) {
        const luminance = (bitmap[offset] + bitmap[offset + 1] + bitmap[offset + 2]) / 3
        if (luminance < 105) dark++
        count++
      }
      return { ...dom, darkFraction: dark / count, screenshot: image.toPNG().toString('base64') }
    } finally { window.destroy() }
  }, artifact.activePath)
  writeFileSync(join(fixture.output, 'live-pelican-browser.png'), Buffer.from(screenshot, 'base64'))
  record('live-artifact.json', { artifact: final.output, path: artifact.activePath, result: final.receipt.result, rendered })
  assert(rendered.graphics >= 8, 'The version must render a substantive illustration')
  assert(rendered.darkFraction >= 0.45, 'The opened revision must visibly render a dark background')
  assert.deepEqual(rendered.external, [], 'The delivered HTML must render without external resources')
  assert.deepEqual(errors, [])
  scenes.push('LM04-the-delivered-artifact-opens-as-an-illustrated-dark-page')
  record('live-evidence.json', { scenes, errors, sessionId, taskId, assignmentId: assignment.id })
} catch (error) {
  record('live-debug.json', { scenes, message: String(error) })
  throw error
} finally { await app.close().catch(() => {}) }
