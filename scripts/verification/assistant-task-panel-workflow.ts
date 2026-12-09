import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { verificationWorkflow } from './verification-artifacts'

await verificationWorkflow('assistant-task-panel', async run => {
  const config = join(run.directory, 'config'), root = join(config, 'alpha')
  mkdirSync(root, { recursive: true })
  process.env.PHANERIS_CONFIG_DIR = config
  process.env.NODE_ENV = 'test'
  const workspace = { id: 'alpha', name: 'Panel workspace', rootPath: root, createdAt: 1 }
  const observations = join(run.directory, 'assistant-task-context.jsonl')
  const workerRequests = join(run.directory, 'worker-requests.jsonl')

  const provider = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, async fetch(request) {
    if (request.method === 'GET') return Response.json({ object: 'list', data: [{ id: 'fixture', object: 'model' }] })
    const body = await request.json().catch(() => ({})) as { model?: string; tools?: Array<{function:{name:string}}>; messages?: Array<{ role?: string; content?: string | Array<{ text?: string }> }> }
    const prompt = (body.messages ?? []).map(message => typeof message.content === 'string' ? message.content
      : message.content?.map(part => part.text).join('\n')).join('\n')
    const context = prompt.match(/<resident_tasks>\s*([\s\S]*?)\s*<\/resident_tasks>/)?.[1]
    if (context) appendFileSync(observations, JSON.stringify(JSON.parse(context)) + '\n')
    const chunk = (delta: object, finish: string | null = null) => 'data: ' + JSON.stringify({ id: 'panel-fixture', object: 'chat.completion.chunk',
      model: body.model ?? 'fixture', choices: [{ index: 0, delta, finish_reason: finish }] }) + '\n\n'
    const headers = { 'Content-Type': 'text/event-stream' }
    const messages=body.messages ?? []
    const audit=messages.findLastIndex(m=>m.role==='user' && JSON.stringify(m.content).includes('验收标记'))
    if (audit>=0 && body.tools?.some(t=>t.function.name==='mcp__session__task_query')) {
      const result=messages.slice(audit+1).findLast(m=>m.role==='tool')
      if (!result) {
        const call={index:0,id:'query-'+crypto.randomUUID(),type:'function',function:{name:'mcp__session__task_query',arguments:'{"limit":20}'}}
        return new Response(chunk({role:'assistant'})+chunk({tool_calls:[call]},'tool_calls')+'data: [DONE]\n\n',{headers})
      }
      const raw=typeof result.content==='string'?result.content:result.content?.map(p=>p.text).join('\n')
      const response=JSON.parse(raw ?? '{}')
      const page=response.content?.[0]?.text ? JSON.parse(response.content[0].text) : response
      if (Array.isArray(page.items)) appendFileSync(observations,JSON.stringify({definitions:page.items.map((item:any)=>({
        id:item.task.id,stage:item.stage,control:item.control,
      }))})+'\n')
    }
    if (!prompt.includes('resident_assistant_role') && prompt.includes('Task: 核对 11 月差旅报销明细')) {
      appendFileSync(workerRequests, JSON.stringify({ at: Date.now() }) + '\n')
      const response = new ReadableStream<Uint8Array>({
        start(controller) { controller.enqueue(new TextEncoder().encode(chunk({ role: 'assistant' }) + chunk({ content: '核对中' }))) },
      })
      return new Response(response, { headers })
    }
    return new Response(chunk({ role: 'assistant' }) + chunk({ content: 'PANEL_FIXTURE_REPLY' }) + chunk({}, 'stop') + 'data: [DONE]\n\n', { headers })
  } })
  const connection = { slug: 'fixture', name: 'Loopback', providerType: 'pi_compat', piAuthProvider: 'openai', authType: 'api_key', createdAt: 1,
    baseUrl: provider.url.href, customEndpoint: { api: 'openai-completions' }, defaultModel: 'fixture',
    models: [{ id: 'fixture', name: 'Fixture', shortName: 'Fixture', description: 'Test-only loopback', provider: 'pi',
      contextWindow: 64000, maxTokens: 4096, supportsThinking: false }] }
  writeFileSync(join(config, 'config.json'), JSON.stringify({ workspaces: [workspace], activeWorkspaceId: 'alpha', setupDeferred: true, notificationsEnabled: false,
    defaultLlmConnection: 'fixture', llmConnections: [connection], appearance: { mode: 'light', colorTheme: 'default', font: 'inter' } }))
  writeFileSync(join(root, 'config.json'), JSON.stringify({ ...workspace,
    defaults: { permissionMode: 'guarded', defaultLlmConnection: 'fixture', model: 'fixture', workingDirectory: 'none' } }))
  const { getCredentialManager } = await import('@phaneris/shared/credentials')
  await getCredentialManager().setLlmApiKey('fixture', 'loopback-only')

  const { AssistantTaskStore } = await import('../../packages/server-core/src/assistant-tasks/store')
  const { registerCurrentArtifact, createArtifactDraft, submitArtifact, acceptArtifact } = await import('@phaneris/shared/artifacts')
  const { ensureSessionDir, saveSession } = await import('@phaneris/shared/sessions')
  const assistantId = 'panel-assistant', originId = 'msg-panel-expenses', interviewId = 'panel-worker-interviews'
  const now = Date.now(), tokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, contextTokens: 0, costUsd: 0 }
  await saveSession({ id: assistantId, name: 'Assistant', workspaceRootPath: root, sessionKind: 'resident_assistant',
    hidden: true, permissionMode: 'guarded', createdAt: now - 5000, lastUsedAt: now - 2000, workingDirectory: 'none', tokenUsage,
    messages: [
      { id: originId, type: 'user', content: '核对 11 月差旅报销明细。核对报销金额与发票，汇总待确认项目。', timestamp: now - 5000, inputSource: { kind: 'direct_user', channel: 'rpc' } },
      { id: 'panel-seed-reply', type: 'assistant', turnId: 'panel-direct-turn', content: '已记录任务，请查阅对话简报。', timestamp: now - 4000 },
      { id: 'panel-unrelated', type: 'user', content: 'PANEL_UNRELATED_MORE_RECENT_REQUEST', timestamp: now - 3000, inputSource: { kind: 'direct_user', channel: 'rpc' } },
      { id: 'panel-later-reply', type: 'assistant', content: 'PANEL_UNRELATED_REPLY', timestamp: now - 2000 },
    ] })
  await saveSession({ id: interviewId, name: '整理本周客户访谈纪要', workspaceRootPath: root, createdAt: now - 1000,
    lastUsedAt: now, tokenUsage, messages: [
      { id: 'panel-interview-input', type: 'user', content: '整理本周客户访谈纪要', timestamp: now - 1000 },
      { id: 'panel-interview-todo', type: 'tool', content: '', timestamp: now, toolName: 'TodoWrite', toolStatus: 'completed',
        toolInput: { todos: [
          { content: '汇总原始访谈笔记', status: 'completed' },
          { content: '正在提炼访谈反馈', status: 'in_progress' },
          { content: '核对纪要与材料', status: 'pending' },
        ] } },
    ] })

  const assistantRoot = ensureSessionDir(root, assistantId)
  const scope = { workspaceId: workspace.id, workspaceRootPath: root, contentRootPath: assistantRoot, allowedRoots: [assistantRoot] }
  const brief = createArtifactDraft(scope, { sessionId: assistantId, turnId: 'panel-direct-turn', kind: 'document', sourcePath: '对话简报.md', initialText: '# 对话简报' })
  submitArtifact(scope, brief.artifact.id, { sessionId: assistantId, expectedRevision: brief.artifact.draftRevision! })
  acceptArtifact(scope, brief.artifact.id, assistantId)

  const store = new AssistantTaskStore(workspace)
  try {
    const task = (key: string, title: string, statement: string, inputId = 'msg-panel-' + key) =>
      store.create({ requestId: 'panel-' + key, goalTitle: title, title, requirements: [{ statement, scope: 'task' }],
        acceptance: ['核对交付内容'] }, inputId)
    // The store lists newest Tasks first, so seed in the reverse of the approved demo.
    const resume = task('resume', '简历诊断与优化', '已交付简历分析报告。')
    const sessionId = 'panel-worker-output', sessionRoot = ensureSessionDir(root, sessionId)
    const files = [
      ['简历分析报告.html', '<!doctype html><h1>PANEL_PINNED_RESULT</h1>'],
      ['客户访谈提纲.md', '# 客户访谈提纲\n\n- 汇总反馈'],
      ['项目文档链接清单.csv', '文档,状态\n项目说明,可访问'],
    ]
    const outputs = files.map(([name, content], index) => {
      const path = join(sessionRoot, name!)
      const register = () => registerCurrentArtifact({ workspaceId: workspace.id, workspaceRootPath: root, contentRootPath: sessionRoot,
        allowedRoots: [sessionRoot] }, { sessionId, sourcePath: path, title: name }).artifact
      writeFileSync(path, content!)
      const pinned = register(), revision = pinned.currentRevision!
      if (index === 0) {
        writeFileSync(path, '<!doctype html><h1>PANEL_LATER_FILE</h1>')
        assert.notEqual(register().currentRevision, revision)
      }
      return { id: 'panel-output-' + index, key: 'panel-file-' + index, role: 'final' as const, title: pinned.title,
        artifactId: pinned.id, revision, sourcePath: path, mimeType: pinned.mimeType, size: pinned.revisions.find(item => item.id === revision)!.size }
    })
    const result = { definitionVersion: resume.definitionVersion, manifestRevision: 1, source: { sessionId, messageId: 'panel-result' }, outputs }
    const assignment = (id: string, projection: typeof resume, state: 'running' | 'queued' | 'completed', extra: object = {}) =>
      store.recordAssignment({ id: 'asg-panel-' + id, taskId: projection.task.id, definitionVersion: projection.definitionVersion,
        requirementIds: projection.activeRequirements.map(item => item.id), state, createdAt: now, updatedAt: now, ...extra })
    assignment('resume', resume, 'completed', { sessionId, result })
    store.recordVerification({ requestId: 'panel-resume-accept', taskId: resume.task.id, verdict: 'accepted', results: [] },
      resume.definitionVersion, 'asg-panel-resume', result)

    const archive = task('archive', '归档项目资料', '等待执行名额，轮到后自动开始。')
    assignment('archive', archive, 'queued', { waitingFor: { reason: 'capacity', owner: 'scheduler' } })
    const expenses = task('expenses', '核对 11 月差旅报销明细', '核对报销金额与发票，汇总待确认项目。', originId)
    store.applyReady({ taskId: expenses.task.id, definitionVersion: expenses.definitionVersion, ready: true, missing: [], authority: [], checkedAt: now })
    const interviews = task('interviews', '整理本周客户访谈纪要', '正在提炼访谈反馈')
    assignment('interviews', interviews, 'running', { sessionId: interviewId, inputMessageId: 'panel-interview-input' })
    const blocked = task('blocked', '双联知识卡片与问候推送', '制作双联知识卡片')
    const blockerId = 'panel-blocker'
    await saveSession({ id: blockerId, name: '11 月 21 日的双联知识推送', workspaceRootPath: root,
      createdAt: now - 1000, lastUsedAt: now, messages: [], tokenUsage })
    assignment('blocked', blocked, 'queued', { waitingFor: { reason: 'file_scope', owner: 'worker', sessionId: blockerId } })
    const review = task('review', '复核访谈提纲', '请确认访谈问题是否齐全。')
    assignment('review', review, 'completed', { sessionId, result: { ...result, outputs: [outputs[1]] } })
    const seeded = [blocked, interviews, expenses, archive, resume, review]
    const [watch] = store.acceptCommission('panel-watch', 'panel-project', { action: 'intake', goal: '等待上一期回执',
      items: [{ kind: 'watch', purpose: '等待上一期回执', authorizationQuote: '等待回执', materials: [{ kind: 'project_artifacts', count: 1 }] }] })
    store.endWatch(watch!.inputId, watch!.position, 'expired', '等待已到期')
    run.json('task-store-records.json', { taskIds: seeded.map(item => item.task.id),
      titles: seeded.map(item => item.task.title), files: files.map(file => file[0]), outputs, assistantId, originId })
  } finally { store.close() }

  const input = join(run.directory, 'input.json')
  writeFileSync(input, JSON.stringify({ root: resolve('.'), config, output: run.directory, workspaceId: 'alpha',
    executable: process.env.PHANERIS_VERIFICATION_EXECUTABLE }))
  const child = Bun.spawn(['node', 'scripts/verification/fixtures/assistant-task-panel.cjs', input], { stdout: 'pipe', stderr: 'pipe' })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  provider.stop(true)
  writeFileSync(join(run.directory, 'native.log'), out + err)
  assert.equal(code, 0, (out + err).slice(-8000))
  const result = JSON.parse(readFileSync(join(run.directory, 'board-evidence.json'), 'utf8')) as { scenes: string[] }
  for (const shot of ['board-collapsed.png', 'board-expanded.png', 'board-panel.png']) {
    const file = join(run.directory, shot)
    assert(existsSync(file) && readFileSync(file).byteLength > 20_000, 'Missing screenshot ' + shot)
  }
  run.complete(result.scenes, ['External model providers', 'Physical touch hardware', 'Signed installer distribution'])
  console.log(JSON.stringify({ passed: result.scenes.length, output: run.directory }))
})
