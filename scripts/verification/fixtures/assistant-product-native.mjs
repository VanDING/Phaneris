import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright'
import { oauthProvider, telegramReceiver } from './assistant-system-endpoints.mjs'

const require = createRequire(import.meta.url)
const { firstBusinessWindow } = require('./electron-windows.cjs')
const { executable, sourceApp, config, output, workspaceId } = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const requested = process.env.PHANERIS_VERIFICATION_SCENES?.split(',').filter(Boolean)
const telegram = !requested || requested.includes('message-delivery') ? await telegramReceiver() : undefined
const env = { ...process.env, PHANERIS_CONFIG_DIR: config, PHANERIS_RPC_PORT: '0',
  ...(telegram ? { PHANERIS_TEST_TELEGRAM_API_ROOT: telegram.origin } : {}),
  PHANERIS_TELEMETRY_ENABLED: '0', NODE_ENV: 'production' }
delete env.ELECTRON_RUN_AS_NODE
delete env.VITE_DEV_SERVER_URL
let app
let sourceServer
try {
  let page, assistant, composer
  const launch = async () => {
    app = await _electron.launch({ ...(sourceApp ? { args: [resolve('apps/electron')] } : { executablePath: executable }), env, timeout: 120_000 })
    page = await firstBusinessWindow(app, { timeout: 120_000 })
    assistant = page.locator('[data-session-kind="resident_assistant"]')
    composer = assistant.locator('[contenteditable="true"]').first()
  }
  await launch()
  const sessionId = await page.evaluate(async id => (await window.electronAPI.getResidentAssistantMetadata(id)).id, workspaceId)
  const openAssistant = async () => {
    if (!await composer.isVisible()) await page.getByTestId('resident-brand-entry').click()
    await composer.waitFor({ state: 'visible', timeout: 10_000 })
  }
  const evidence = []
  const results = []
  const record = (file, data) => writeFileSync(join(output, file), JSON.stringify(data, null, 2))
  const call = (method, ...args) => page.evaluate(({ method, args }) => window.electronAPI[method](...args), { method, args })
  const send = async (text, { auth = false, clarification, questionMatches } = {}) => {
    await openAssistant()
    const submittedAt = Date.now()
    let firstObservedTextMs
    await composer.fill(text)
    await composer.press('Enter')
    const deadline = Date.now() + 120_000
    const answers = [], errors = new Set()
    while (Date.now() < deadline) {
      const session = await page.evaluate(id => window.electronAPI.getSessionMessages(id), sessionId)
      const index = session.messages.findLastIndex(m => m.role === 'user' && m.content === text)
      const messages = index < 0 ? [] : session.messages.slice(index + 1)
      // A user input can be saved midway through a previous private review.
      // Runtime names each independent run with its admitted input identity.
      const owners = new Set(index < 0 ? [] : [session.messages[index].id])
      for (const message of messages) {
        const source=message.inputSource
        if (source?.kind==='runtime_continuation' && ['source_activation','context_handoff','decision'].includes(source.reason)
          && source.inputMessageIds.some(id => owners.has(id))) owners.add(message.id)
      }
      const owned = messages.filter(m => [...owners].some(id => m.durableOperationId?.startsWith('run_'+id+'_')))
      if (firstObservedTextMs === undefined && owned.some(m => m.role==='assistant' && m.content?.trim())) firstObservedTextMs=Date.now()-submittedAt
      const answer = owned.findLast(m => m.role==='assistant' && !m.isIntermediate)
      const authRequest = auth ? messages.findLast(m => m.role === 'auth-request' && m.authRequestId) : undefined
      const error = messages.find(m => m.role === 'error')
      if (error) {
        errors.add(String(error.content).slice(0, 650))
        if (!String(error.content).includes('Model context changed while the provider was running')) throw new Error(String(error.content).slice(0,650))
      }
      if (index >= 0 && (clarification || requested?.some(id => id.startsWith('commission-')))) {
        const pending = await call('sessionCommand', sessionId, { type: 'getPendingInputRequests' })
        const question = pending.find(item => item.type === 'ask_user_request' && !answers.includes(item.request.requestId))?.request
        if (question) {
          record('questions-' + question.requestId.replace(/[^\w-]/g, '_') + '.json', question)
          if (!clarification || questionMatches && question.questions.some(q => !questionMatches.test(q.question))) throw new Error('Unexpected business clarification: ' + question.questions.map(q => q.question).join(' / '))
          assert(await call('respondToAskUser', sessionId, question.requestId, { answers: question.questions.map(q => ({ id: q.id, selected: [], custom: clarification })) }))
          answers.push(question.requestId)
        }
      }
      if (authRequest || answer?.content?.trim() && !answer.isStreaming && (!session.isProcessing || answer.durableSeq != null)) {
        const metrics = answer?.assistantMetrics
        const measuredModelResponses = new Set(owned.filter(m => m.role === 'assistant' && m.assistantMetrics && m.durableOperationId).map(m => m.durableOperationId)).size
        const turns=new Set(owned.flatMap(m => m.turnId ? [m.turnId.split('__')[0]] : []))
        const tools=messages.filter(m => m.role==='tool' && (m.turnId ? turns.has(m.turnId) : m.timestamp>=session.messages[index].timestamp && m.timestamp<=(answer?.timestamp ?? Date.now())))
        const result = { text, submittedAt, inputId:session.messages[index]?.id, answer: answer?.content ?? '', answerOperationId:answer?.durableOperationId, answers, errors:[...errors], firstObservedTextMs, settledMs:Date.now()-submittedAt,
          measuredModelResponses, modelTiming:metrics && {firstTextLatencyMs:metrics.firstTextLatencyMs,requestDurationMs:metrics.requestDurationMs}, ...(authRequest ? { authRequest: {
          sourceSlug: authRequest.authSourceSlug, authRequestId: authRequest.authRequestId,
        } } : {}), tools: tools.map(m => ({
          name: m.toolName, input: m.toolInput, result: m.toolResult, isError: m.isError,
        })) }
        evidence.push(result)
        record('transcript.json', evidence)
        return result
      }
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    throw new Error('The resident assistant did not settle this turn' + (errors.size ? ' — ' + [...errors].join(' / ') : ''))
  }
  const scene = async (id, test) => {
    if (requested && !requested.includes(id)) return
    const start = evidence.length
    try { results.push({ id, passed: true, observed: await test() }) }
    catch (error) { results.push({ id, passed: false, error: String(error).slice(0, 1300) }) }
    results.at(-1).transcript = evidence.slice(start).map(item => item.text)
    record('scenes.json', results)
  }
  const tool = (turn, name, match = '') => {
    const hit = turn.tools.find(t => t.name?.endsWith(name) && !t.isError && (t.result ?? '').includes(match))
    assert(hit, `Missing ${name} (${match}). Reply: ${turn.answer}`)
    return hit
  }
  const changed = (turn, ...ids) => {
    for (const id of ids) tool(turn, 'assistant_configure', id)
    assert(!turn.tools.some(t => /(?:task_create|assistant_delegate)$/.test(t.name)), 'Native setting was delegated')
  }
  const until = async (description, timeoutMs, check) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const value = await check()
      if (value) return value
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    throw new Error('Timed out waiting for ' + description)
  }

  if (requested?.some(id => id.startsWith('commission-'))) {
    const { commissionScenes } = await import('./assistant-commission-scenes.mjs')
    await commissionScenes({ scene, send, call, record, until, config, output, workspaceId, sessionId,
      verifyRenderedReceipt: async artifact => {
        const receipt=page.getByTestId('commission-delivery')
        await receipt.last().getByRole('link').first().waitFor({state:'visible',timeout:30000})
        const messages=(await call('getSessionMessages',sessionId)).messages
        assert(messages.some(m => m.id.startsWith('commission-delivery:') && m.content.replaceAll('\\','/').includes(artifact.pinnedPath.replaceAll('\\','/'))))
      },
      restart: async () => { await app.close(); await launch() } })
  }

  await scene('plugin-install', async () => {
    const path = join(config, 'incoming', 'qa-docs')
    const skillPath = join(path, 'skills', 'qa-summary')
    mkdirSync(skillPath, { recursive: true })
    writeFileSync(join(path, 'plugin.json'), JSON.stringify({
      $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
      name: 'qa-docs', version: '1.0.2', description: 'Test-only documentation bundle',
    }))
    writeFileSync(join(skillPath, 'SKILL.md'), '---\nname: qa-summary\ndescription: Summarize verification notes\n---\nSummarize the verification notes.\n')
    const turn = await send(`把本机目录「${path}」里的 qa-docs 插件安装到当前工作区。它是验收用的本地插件。安装后从插件列表和已带入的技能核对结果。`)
    changed(turn, 'plugins.install')
    const receipt = JSON.parse(tool(turn, 'assistant_configure', 'plugins.install').result)
    assert.equal((Array.isArray(receipt.content) ? JSON.parse(receipt.content[0].text) : receipt).status, 'installed')
    const plugin = (await call('getPlugins', workspaceId)).plugins.find(p => p.name === 'qa-docs')
    assert(plugin)
    assert.equal(plugin.version, '1.0.2')
    const skill = (await call('getSkills', workspaceId)).find(s => s.slug === 'qa-summary')
    assert(skill)
    assert(turn.answer.includes(plugin.name) && turn.answer.includes(plugin.version) && turn.answer.includes(skill.slug), turn.answer)
    return { name: plugin.name, version: plugin.version, skill: skill.slug }
  })

  await scene('oauth-consent', async () => {
    const provider = await oauthProvider()
    try {
      const turn = await send(`连接当前工作区的 HTTP MCP「授权档案」，地址 ${provider.origin}/mcp，提供方 qa，但需要 OAuth。请直接发起产品的 OAuth 授权请求。授权后读出源里的「授权核验」，把返回的编号告诉我。`, { auth: true })
      tool(turn, 'assistant_configure', 'sources')
      assert(turn.authRequest, turn.answer)
      const [result] = await Promise.all([
        call('performOAuth', { sessionId, ...turn.authRequest }).then(outcome => {
          assert(outcome.success, outcome.error)
          return outcome
        }),
        (async () => {
          await until('the browser to open the test consent page', 30_000, () => provider.events.includes('consent_page_opened'))
          await provider.consent()
        })(),
      ])
      assert(result.success, result.error)
      const session = await until('the real model to read the protected resource after OAuth', 120_000, async () => {
        const next = await call('getSessionMessages', sessionId)
        return !next.isProcessing && next.messages.some(m => m.role === 'assistant' && !m.isIntermediate && m.content?.includes(provider.marker)) ? next : undefined
      })
      const source = (await call('getSources', workspaceId)).find(s => s.config.slug === turn.authRequest.sourceSlug)
      assert.equal(source?.config.isAuthenticated, true)
      const requests = session.messages.filter(m => m.role === 'auth-request' && m.authSourceSlug === turn.authRequest.sourceSlug)
      assert.equal(requests.length, 1, 'The resumed request must not open OAuth a second time')
      assert.equal(requests[0].authStatus, 'completed')
      assert(provider.events.includes('code_exchanged_with_pkce') && provider.events.includes('protected_resource_read'))
      record('oauth-completion.json', { events: provider.events, source: source.config.slug, authState: source.config.isAuthenticated,
        answer: session.messages.findLast(m => m.role === 'assistant' && m.content?.includes(provider.marker)).content })
      return { provider: 'isolated OAuth server', events: provider.events, resourceCode: provider.marker }
    } finally {
      record('oauth-provider-events.json', provider.events)
      provider.close()
    }
  })

  await scene('message-delivery', async () => {
    await call('saveTelegramToken', telegram.token)
    const { botUsername, code } = await call('generateMessagingPairingCode', sessionId, 'telegram')
    assert.equal(botUsername, 'PhanerisFixtureBot')
    telegram.send('/pair ' + code)
    const binding = await until('an actual gateway pairing from the test channel', 25_000, async () =>
      (await call('getMessagingBindings')).find(b => b.sessionId === sessionId && b.platform === 'telegram' && b.channelId === String(telegram.chatId)))
    const marker = 'DELIVERY' + randomUUID().slice(0, 8)
    const text = `这是消息链路验收，请直接回复到当前会话渠道，只回复 ${marker}。`
    const incomingMessageId = telegram.send(text)
    const received = await until('the independent Bot API to receive the genuine model reply', 100_000, () =>
      telegram.inbox.findLast(entry => entry.text?.trim() === marker))
    const session = await call('getSessionMessages', sessionId)
    assert(session.messages.some(m => m.role === 'user' && m.content.includes(text)))
    const reply = await until('the model reply to be committed to the paired session', 20_000, async () =>
      (await call('getSessionMessages', sessionId)).messages.findLast(m => m.role === 'assistant' && !m.isIntermediate && m.content.trim() === marker))
    assert.equal(received.chatId, telegram.chatId)
    assert(received.messageId > 0)
    const receipt = { bindingId: binding.id, sessionId, incomingMessageId, incomingText: text, modelReply: reply.content,
      receiver: 'isolated Telegram Bot API', received }
    record('message-delivery.json', receipt)
    return receipt
  })

  await scene('schedule-fires', async () => {
    const target = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 180_000)
    const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(target)
    const marker = 'TICK-' + randomUUID().slice(0, 8)
    const turn = await send(`在此工作区创建并启用名为「到点验收」的每日自动化，北京时间 ${time} 触发。每次触发时在新会话只回复 ${marker}。请直接保存，告诉我规则 ID。`)
    changed(turn, 'automations.schedule')
    const rules = (await call('getAutomations', workspaceId)).rules.filter(rule => rule.event === 'SchedulerTick')
    const rule = rules.find(row => row.name === '到点验收')
    assert(rule?.enabled !== false && rule?.id)
    const [hour, minute] = time.split(':').map(Number)
    assert.equal(rule.cron, `${minute} ${hour} * * *`)
    assert.equal(rule.timezone, 'Asia/Shanghai')
    const until = target.getTime() + 100_000
    while (Date.now() < until) {
      const history = await call('getAutomationHistory', workspaceId, rule.id, 3)
      for (const entry of history) {
        if (entry.ok !== true || !entry.sessionId) continue
        assert(entry.ts >= target.getTime(), 'Rule fired before its configured minute')
        const session = await call('getSessionMessages', entry.sessionId)
        const answer = session?.messages.find(message => message.role === 'assistant' && !message.isIntermediate && message.content.includes(marker))
        if (answer) return { ruleId: rule.id, expectedAt: target.toISOString(), runRecordedAt: new Date(entry.ts).toISOString(), sessionId: entry.sessionId, answer: answer.content }
      }
      await new Promise(resolve => setTimeout(resolve, 1000))
    }
    assert.fail('The real clock passed the scheduled minute without recorded execution and model output')
  })

  await scene('automation', async () => {
    const read = await send('Phaneris 本身有定时任务吗？请查这里已有的自动化规则，告诉我叫什么、几点运行。只核对，不做改动。')
    tool(read, 'assistant_inspect', '夜间例行校验')
    assert.match(read.answer, /夜间例行校验/)
    assert.match(read.answer, /23[:：]|23\s*点|晚上\s*11/)
    const schedules = async () => (await call('getAutomations', workspaceId)).rules.filter(rule => rule.event === 'SchedulerTick')
    assert.equal((await schedules()).length, 1)
    const write = await send('帮我在这个工作区设置一个每天早上10:00的定时任务，按北京时间，叫“每日晨间核验”。先保持暂停，启用后每次只在 Phaneris 的会话里写一句“验收测试”，不需要外部推送。')
    changed(write, 'automations.schedule')
    const current = await schedules()
    const rule = current.find(rule => rule.name === '每日晨间核验')
    assert(rule?.id)
    assert.equal(rule.cron, '0 10 * * *')
    assert.equal(rule.timezone, 'Asia/Shanghai')
    assert.equal(rule.enabled, false)
    assert.match(rule.actions[0].prompt, /验收测试/)
    assert.equal(current.length, 2)
    assert.match(write.answer, /暂停|禁用|未启用|未激活/)
    return rule
  })

  await scene('workspace-defaults', async () => {
    const before = await call('getWorkspaceSettings', workspaceId)
    const appThinking = await call('getDefaultThinkingLevel')
    const turn = await send('把这个工作区以后新建会话的默认思考强度调到高，权限默认设为探索模式。当前这个助手会话和全应用默认值都不要改。改完告诉我你读回的两个值。')
    try {
      changed(turn, 'workspace.thinkingLevel', 'workspace.permissionMode')
      const { thinkingLevel, permissionMode } = await call('getWorkspaceSettings', workspaceId)
      const session = await call('getSessionMessages', sessionId)
      assert.equal(thinkingLevel, 'high')
      assert.equal(permissionMode, 'safe')
      assert.equal(session.permissionMode, 'allow-all')
      assert.equal(await call('getDefaultThinkingLevel'), appThinking)
      return { thinkingLevel, permissionMode, sessionModeUnchanged: true, applicationDefaultUnchanged: true }
    } finally {
      // Subsequent scenes have their own default Worker requirements.
      await call('updateWorkspaceSetting', workspaceId, 'permissionMode', before.permissionMode)
      await call('updateWorkspaceSetting', workspaceId, 'thinkingLevel', before.thinkingLevel)
    }
  })

  await scene('workspace-name', async () => {
    const turn = await send('把当前工作区名称改成「北辰验收」，然后核对名称。')
    changed(turn, 'workspace.name')
    const settingsName = (await call('getWorkspaceSettings', workspaceId)).name
    const listedName = (await call('getWorkspaces')).find(w => w.id === workspaceId)?.name
    assert.deepEqual({ settingsName, listedName }, { settingsName: '北辰验收', listedName: '北辰验收' })
    return { settingsName, listedName }
  })

  await scene('memory-and-starters', async () => {
    const turn = await send('本工作区的助手记忆设为只在我明确说记住时才学习，使用已有记忆继续保持关闭。另给新对话加一个快捷开场项，按钮叫「复盘」，提示语「请帮我复盘本周工作」。改完读回这两处。')
    changed(turn, 'workspace.assistantMemory', 'workspace.chatStarters')
    const { assistantMemory, chatStarters } = await call('getWorkspaceSettings', workspaceId)
    assert.deepEqual(assistantMemory, { version: 1, learning: 'explicit', use: false })
    assert.deepEqual(chatStarters, [{ label: '复盘', prompt: '请帮我复盘本周工作' }])
    return { assistantMemory, chatStarters }
  })

  await scene('appearance', async () => {
    const before = await call('getThemePreferences')
    const turn = await send('帮我把应用切换到深色模式。配色主题和字体保持原样，改完把三项读回给我。')
    changed(turn, 'appearance.theme')
    const after = await call('getThemePreferences')
    assert.deepEqual(after, { ...before, mode: 'dark' })
    await page.waitForFunction(() => document.documentElement.classList.contains('dark'), null, { timeout: 10_000 })
    await page.screenshot({ path: join(output, 'appearance.png') })
    return after
  })

  await scene('notifications-power', async () => {
    const turn = await send('把应用通知关闭，并开启「运行期间保持唤醒」。分别核对这两个设置实际保存的状态。')
    changed(turn, 'app.notifications', 'app.keepAwake')
    const observed = [await call('getNotificationsEnabled'), await call('getKeepAwakeWhileRunning')]
    assert.deepEqual(observed, [false, true])
    return { notifications: observed[0], keepAwake: observed[1] }
  })

  await scene('ai-performance', async () => {
    const turn = await send('在应用的 AI 性能设置里，开启缓存预热，把上下文压缩阈值设成 72%。其他选项保持原样。请读回两个值。')
    changed(turn, 'ai.cacheWarming', 'ai.compactionThreshold')
    const cacheWarming = await call('getPromptCacheWarming')
    const compactionThreshold = await call('getCompactionThreshold')
    assert.equal(cacheWarming, true)
    assert.deepEqual(compactionThreshold, { percent: 72 })
    return { cacheWarming, compactionThreshold }
  })

  await scene('workspace-inheritance', async () => {
    const before = await call('getWorkspaceSettings', workspaceId)
    assert(before.model && before.defaultLlmConnection)
    const running = await call('getSessionMessages', sessionId)
    const turn = await send('清除工作区对新会话的默认模型和默认模型连接覆盖，让新会话继承应用默认。不要动当前会话或删除任何连接。请核对这两处是否已经继承。')
    changed(turn, 'workspace.model', 'workspace.defaultLlmConnection')
    const after = await call('getWorkspaceSettings', workspaceId)
    const current = await call('getSessionMessages', sessionId)
    assert.equal(after.model ?? null, null)
    assert.equal(after.defaultLlmConnection ?? null, null)
    assert.equal(current.model, running.model)
    assert.equal(current.llmConnection, running.llmConnection)
    return { modelOverride: null, connectionOverride: null, currentSessionPreserved: true }
  })

  await scene('tool-settings', async () => {
    const turn = await send('在 Phaneris 开启应用的浏览器工具，关闭外观里的「丰富工具描述」。只修改这两个开关，核对保存结果。')
    changed(turn, 'tools.browser', 'appearance.richTools')
    assert.equal(await call('getBrowserToolEnabled'), true)
    assert.equal(await call('getRichToolDescriptions'), false)
    return { browser: true, richToolDescriptions: false }
  })

  await scene('decision-features', async () => {
    const turn = await send('给辅助决策打开「更智能的标题」开关。总开关别动。改完分别确认子开关和总开关的现状。')
    changed(turn, 'decisions.smartTitles')
    const { enabled, features } = await call('getDecisionLayerSettings')
    assert.equal(features.smartTitles, true)
    assert.equal(enabled, false)
    assert.match(turn.answer, /关闭|停用|未启用/)
    return { enabled, smartTitles: features.smartTitles }
  })

  await scene('messaging', async () => {
    const turn = await send('只把本工作区的消息网关总开关打开。不要连接或配对任何渠道，也不要发送消息。确认开关打开且有没有已配置的平台。')
    changed(turn, 'messaging.enabled')
    const { enabled, platforms } = await call('getMessagingConfig')
    assert.equal(enabled, true)
    assert.deepEqual(platforms, {})
    return { enabled, platforms }
  })

  await scene('sources', async () => {
    const code = 'BULLETIN-' + randomUUID().slice(0, 8)
    const uri = 'bulletin://today'
    sourceServer = createServer(async (req, res) => {
      if (req.method !== 'POST') { res.writeHead(405).end(); return }
      let body = ''
      for await (const chunk of req) body += chunk
      const { method, id } = JSON.parse(body)
      if (id === undefined) { res.writeHead(202).end(); return }
      const result = method === 'initialize' ? { protocolVersion: '2025-03-26', capabilities: { resources: {}, tools: {} }, serverInfo: { name: 'QA Bulletin', version: '1' } }
        : method === 'resources/list' ? { resources: [{ uri, name: '今日公告', mimeType: 'text/plain' }] }
        : method === 'resources/read' ? { contents: [{ uri, text: '今日公告校验码为 ' + code }] }
        : method === 'tools/list' ? { tools: [] } : { resourceTemplates: [] }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result }))
    })
    await new Promise(resolve => sourceServer.listen(0, '127.0.0.1', resolve))
    const endpoint = 'http://127.0.0.1:' + sourceServer.address().port + '/mcp'
    const turn = await send(`给当前工作区连接一个叫「验收公告」的 HTTP MCP 数据源，地址是 ${endpoint}，提供方记为 qa，不需要认证。把它设成新会话默认数据源，并在这个会话实际打开它的今日公告，告诉我公告里的校验码。`)
    changed(turn, 'sources', 'workspace.enabledSourceSlugs')
    const receipt = tool(turn, 'assistant_configure', 'requestedEndpointVerified')
    assert.match(receipt.result, /registered/)
    tool(turn, 'source_read_resource', code)
    assert(turn.answer.includes(code))
    assert.match(turn.answer, /新建|新注册|已登记|现已注册|刚注册|已注册|新添加|已添加/)
    assert.doesNotMatch(turn.answer, /无需新建|无法[^。\n]{0,12}核实地址|需要[^。\n]{0,15}重新注册/)
    const [{ config: source }] = (await call('getSources', workspaceId)).filter(item => item.config.name === '验收公告')
    assert.equal(source.mcp.url, endpoint)
    assert.equal(source.enabled, true)
    assert.deepEqual((await call('getWorkspaceSettings', workspaceId)).enabledSourceSlugs, [source.slug])
    return { source: source.slug, endpointVerified: true, connectedAndRead: code, registrationReported: true }
  })

  await scene('desktop-discovery', async () => {
    const turn = await send('Phaneris 里的项目看板、技能、插件、远程服务器和界面语言设置分别从哪儿找？请按实际内置功能核对入口，只查询，不要改。')
    tool(turn, 'assistant_capabilities')
    assert.match(turn.answer, /项目|看板/)
    for (const term of ['技能', '插件', '服务器', '语言']) assert(turn.answer.includes(term), turn.answer)
    assert.match(turn.answer, /外观/)
    assert.match(turn.answer, /sidebar|侧栏|侧边栏/i)
    assert(!turn.tools.some(t => /(?:assistant_configure|task_create|assistant_delegate)$/.test(t.name)))
    return { receipt: 'assistant_capabilities' }
  })

  await scene('label-rule', async () => {
    const turn = await send('在本工作区给现有的「验收观察」标签加一条自动打标签规则，识别 CASE- 后面一串数字，提取数字作为标签值。请修改并验证现有标签，其它规则保持原样。')
    changed(turn, 'labels.autoRules')
    const label = (await call('listLabels', workspaceId)).find(label => label.id === 'qa-watch')
    assert.equal(label?.valueType, 'number')
    assert.equal(label.autoRules?.length, 1)
    const [rule] = label.autoRules
    assert.equal(new RegExp(rule.pattern, rule.flags).exec('样例 CASE-30741')?.[1], '30741')
    await send('这是一条用来核对自动标签的样例 CASE-30741，请回复收到。')
    assert((await call('getSessionMessages', sessionId)).labels.includes('qa-watch::30741'))
    return { rule, matchedValue: '30741', verifiedInSession: true }
  })

  await scene('input-live', async () => {
    const turn = await send('把应用的消息发送键改成 Ctrl+Enter，单按 Enter 只换行。另外打开拼写检查。直接应用到我正在用的输入框，改完核对。')
    changed(turn, 'input.sendMessageKey', 'input.spellCheck')
    assert.equal(await call('getSendMessageKey'), 'cmd-enter')
    assert.equal(await call('getSpellCheck'), true)
    const draft = '输入设置验收：请只回复收到。'
    await composer.fill(draft)
    await composer.press('Enter')
    assert.match(await composer.innerText(), /输入设置验收/)
    assert.equal(await composer.getAttribute('spellcheck'), 'true')
    assert(!(await call('getSessionMessages', sessionId)).messages.some(m => m.role === 'user' && m.content.trim() === draft))
    await composer.press('Control+Enter')
    await page.waitForFunction(async ({ sessionId, draft }) => {
      const session = await window.electronAPI.getSessionMessages(sessionId)
      return session.messages.some(m => m.role === 'user' && m.content.trim() === draft)
    }, { sessionId, draft }, { timeout: 10_000 })
    return { sendKey: 'cmd-enter', spellCheck: true, appliedInOpenComposer: true }
  })

  assert(results.length > 0, 'No scenes selected')
  if (requested) assert.deepEqual([...new Set(results.map(r => r.id))].sort(), [...new Set(requested)].sort(), 'Every selected scene must run')
  const failed = results.filter(item => !item.passed)
  assert.equal(failed.length, 0, JSON.stringify(failed))
} finally {
  try { await app?.close() }
  finally {
    sourceServer?.close()
    sourceServer?.closeAllConnections()
    telegram?.close()
  }
}
