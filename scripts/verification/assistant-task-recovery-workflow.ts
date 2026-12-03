import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { deadline, testSecret } from './fixtures/governance-process-support'
import { taskModelResponse, type TaskModelRequest } from './fixtures/resident-task-host'
import { verificationWorkflow } from './verification-artifacts'

// M12 uses separate OS processes. The coordinator, SessionManager, Runtime and
// transport all boot normally. The parent runs the model and write stand-ins.
const childLog = process.env.PHANERIS_TASK_RECOVERY_CHILD_LOG
if (childLog) {
  appendFileSync(childLog, 'Process started\n')
  const { bootstrapServer } = await import('@phaneris/server-core/bootstrap')
  const { SessionManager, setSessionPlatform, setSessionRuntimeHooks } = await import('@phaneris/server-core/sessions')
  const { registerCoreRpcHandlers } = await import('@phaneris/server-core/handlers/rpc')
  appendFileSync(childLog, 'Host modules loaded\n')
  const host = await bootstrapServer({ serverToken: testSecret, rpcHost: '127.0.0.1', rpcPort: 0, bundledAssetsRoot: resolve('apps/electron'),
    applyPlatformToSubsystems(platform) { setSessionPlatform(platform); setSessionRuntimeHooks({ updateBadgeCount() {}, captureException() {} }) },
    createSessionManager: runtime => new SessionManager(runtime), createHandlerDeps: deps => deps,
    registerAllRpcHandlers: registerCoreRpcHandlers, initializeSessionManager: manager => manager.initialize(),
    bindRpcServer: (manager, server) => manager.setRpcServer(server), setSessionEventSink: (manager, sink) => manager.setEventSink(sink),
    initModelRefreshService: () => ({ startAll() {}, stopAll() {} }), cleanupSessionManager: async manager => { await manager.flushAllSessions(); await manager.cleanup() },
  })
  process.once('SIGTERM', () => { void host.stop().finally(() => process.exit()) })
  appendFileSync(childLog, `RPC ready ws://127.0.0.1:${host.port}\n`)
} else await verificationWorkflow('assistant-task-recovery', async run => {
  // This replay starts with an assignment created through the legacy contract.
  process.env.PHANERIS_ASSISTANT_COORDINATION ??= 'legacy'
  const config = join(run.directory, 'config'), root = join(config, 'alpha')
  mkdirSync(root, { recursive: true })
  process.env.PHANERIS_CONFIG_DIR = config
  process.env.NODE_ENV = 'test'
  const workspace = { id: 'alpha', name: 'Task recovery fixture', rootPath: root, createdAt: 1 }
  const workerEntered = Promise.withResolvers<void>(), releaseWorker = Promise.withResolvers<void>()
  const calls: Array<{ name: string; args: unknown }> = []
  let workerRequests = 0, effectRequests = 0
  const residentReply = 'RECOVERY_FIXTURE_RECORDED'
  const dispatch = { requestId: 'recovery-dispatch', title: 'Recover this task', instructions: 'Perform the one RECOVERY_WORKER_SENTINEL fixture write and report its acknowledgment.', config: {} }
  const provider = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request, server) {
    if (request.method === 'POST' && new URL(request.url).pathname === '/fixture-effect') {
      effectRequests++
      workerEntered.resolve()
      await releaseWorker.promise
      return new Response('fixture acknowledgment')
    }
    if (request.method === 'GET') return Response.json({ object: 'list', data: [{ id: 'fixture', object: 'model' }] })
    const body = await request.json() as TaskModelRequest
    const context = JSON.stringify(body.messages)
    if (context.includes('resident_assistant_role')) {
      const direct = body.messages.some(message => typeof message.content === 'string' && /"currentInputId":"msg-/.test(message.content))
      return taskModelResponse(body, residentReply, direct ? calls.shift() : undefined)
    }
    if (context.includes('RECOVERY_WORKER_SENTINEL')) {
      workerRequests++
      const shell = process.platform === 'win32' ? 'powershell' : 'bash'
      if (workerRequests === 1) {
        assert(body.tools?.some(tool => tool.function.name === shell), `Worker does not have ${shell}`)
        const url = new URL('/fixture-effect', server.url).href
        return taskModelResponse(body, '', { name: shell,
          args: { command: `node -e "fetch('${url}',{method:'POST'}).then(r=>r.text()).then(console.log)"` } })
      }
    }
    return taskModelResponse(body, 'RECOVERY_FIXTURE_WORKER_RESULT')
  } })
  writeFileSync(join(config, 'config.json'), JSON.stringify({ workspaces: [workspace], activeWorkspaceId: 'alpha', setupDeferred: true,
    defaultLlmConnection: 'fixture', llmConnections: [{ slug: 'fixture', name: 'Loopback', providerType: 'pi_compat', piAuthProvider: 'openai',
      authType: 'api_key', createdAt: 1, baseUrl: provider.url.href, customEndpoint: { api: 'openai-completions' }, defaultModel: 'fixture',
      models: [{ id: 'fixture', name: 'Fixture', shortName: 'Fixture', description: 'Loopback recovery fixture', provider: 'pi', contextWindow: 64000, maxTokens: 4096, supportsThinking: false }] }] }))
  writeFileSync(join(root, 'config.json'), JSON.stringify({ ...workspace, assistantMemory: false,
    defaults: { permissionMode: 'allow-all', defaultLlmConnection: 'fixture', model: 'fixture', workingDirectory: 'none', thinkingLevel: 'off' } }))
  const { getCredentialManager } = await import('@phaneris/shared/credentials')
  await getCredentialManager().setLlmApiKey('fixture', 'loopback-only')
  const { WsRpcClient } = await import('../../packages/server-core/src/transport/client')
  const { RPC_CHANNELS } = await import('@phaneris/shared/protocol')
  const channels = RPC_CHANNELS.residentAssistant
  const children: Array<{ child: ReturnType<typeof Bun.spawn>; log: string }> = []
  let client: InstanceType<typeof WsRpcClient> | undefined
  const waitFor = async <T>(description: string, condition: () => T | undefined | Promise<T | undefined>, budget = 45_000): Promise<T> => {
    const timeout = Date.now() + budget
    do {
      const observed = await condition()
      if (observed !== undefined) return observed
      await Bun.sleep(100)
    } while (Date.now() < timeout)
    throw new Error(`Timed out waiting for ${description}`)
  }
  const terminate = async (child: ReturnType<typeof Bun.spawn>) => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    await deadline(child.exited)
  }
  const launch = async () => {
    const log = join(run.directory, `host-${children.length + 1}.log`)
    const child = Bun.spawn([process.execPath, import.meta.path], {
      env: { ...process.env, PHANERIS_TASK_RECOVERY_CHILD_LOG: log }, stdout: 'ignore', stderr: 'inherit',
    })
    children.push({ child, log })
    const url = await waitFor('the child Host RPC listener', () => {
      if (child.exitCode !== null) throw new Error(`Host process exited with ${child.exitCode} before RPC was ready`)
      return existsSync(log) ? readFileSync(log, 'utf8').match(/^RPC ready (\S+)$/m)?.[1] : undefined
    }, 150_000)
    const connection = new WsRpcClient(url, { workspaceId: 'alpha', token: testSecret, autoReconnect: false,
      connectTimeout: 45_000, requestTimeout: 45_000 })
    await connection.connect()
    client = connection
    return { child, connection }
  }
  try {
    const { child: first, connection: original } = await launch()
    const assistant = await original.invoke(channels.GET, 'alpha')
    await original.invoke(channels.EXECUTION_MODE, 'alpha', 'allow-all')
    calls.push({ name: 'mcp__session__task_create', args: { requestId: 'recovery-task', goalTitle: 'Recover accepted work', title: dispatch.title,
      requirements: [{ statement: 'Make one local fixture write and report its acknowledgment', scope: 'task' }], acceptance: ['One confirmed write'] } },
    { name: 'mcp__session__assistant_delegate', args: dispatch })
    await original.invoke(RPC_CHANNELS.sessions.SEND_MESSAGE, assistant.id, '派一个可恢复测试任务，只向本机隔离测试端点提交一次模拟写入。')
    await deadline(workerEntered.promise, 45_000)
    const started = await waitFor('the bound Worker to be running', async () => {
      const task = (await original.invoke(channels.TASKS, 'alpha', {})).items[0]
      return task?.assignments[0]?.state === 'running' ? task : undefined
    })
    const assignment = started.assignments[0]!
    assert(assignment.delegationId && assignment.sessionId && assignment.inputMessageId)
    const taskId = started.task.id, delegationId = assignment.delegationId
    assert.equal(started.definitionVersion, 1)
    calls.push({ name: 'mcp__session__task_amend', args: { requestId: 'recovery-correction', taskId, requirements: [
      { statement: 'Return the text with the confirmed correction', scope: 'task', supersedes: started.activeRequirements[0]!.id },
    ] } })
    await original.invoke(RPC_CHANNELS.sessions.SEND_MESSAGE, assistant.id, '保留原任务，把要求改成带上已确认的更正。')
    const before = await waitFor('v2 and the pending Worker update to be durable', async () => {
      const task = (await original.invoke(channels.TASKS, 'alpha', { taskId })).items[0]
      return task?.definitionVersion === 2 && task.assignments[0]?.definitionDelivery?.phase === 'queued' ? task : undefined
    })
    const originalWork = (await original.invoke(channels.WORK, 'alpha', { id: delegationId })).items[0]!
    assert.equal(originalWork.state, 'submitted')
    assert.equal(originalWork.execution?.totalAttempts, 1)
    assert.equal(originalWork.execution?.attempts[0]?.unsettledToolCount, 1)
    const pid = first.pid
    run.json('before-interruption.json', { pid, assistantId: assistant.id, workerRequests, effectRequests, before, work: originalWork })
    original.destroy()
    await terminate(first)
    releaseWorker.resolve()

    const { child: second, connection: recovered } = await launch()
    assert.notEqual(second.pid, pid)
    assert.equal((await recovered.invoke(channels.GET, 'alpha')).id, assistant.id)
    const after = (await recovered.invoke(channels.TASKS, 'alpha', { taskId })).items[0]!
    const work = (await recovered.invoke(channels.WORK, 'alpha', { id: delegationId })).items[0]!
    run.json('after-restart.json', { pid: second.pid, workerRequests, effectRequests, after, work })
    assert.equal(after.task.id, taskId)
    assert.equal(after.definitionVersion, 2)
    assert.deepEqual(after.activeRequirements, before.activeRequirements)
    assert.equal(after.assignments.length, 1)
    const restored = after.assignments[0]!
    assert.equal(restored.id, assignment.id)
    assert.equal(restored.sessionId, assignment.sessionId)
    assert.equal(restored.inputMessageId, assignment.inputMessageId)
    assert.equal(restored.delegationId, delegationId)
    assert.equal(restored.definitionVersion, 1)
    assert.equal(restored.recoveryRequired, true)
    assert.equal(after.stage, 'needs_user')
    assert.deepEqual(work.taskBinding, originalWork.taskBinding)
    assert.equal(work.state, 'needs_attention', `Expected an interrupted execution to require inspection, got ${work.state}`)
    assert.equal(work.execution?.totalAttempts, 1)
    assert.equal(work.execution?.attempts[0]?.phase, 'recovery_parked')
    assert.equal(work.execution?.attempts[0]?.unsettledToolCount, 1)
    await assert.rejects(() => recovered.invoke(channels.TASKS_DISPATCH, 'alpha', taskId, { requestId: 'fresh-dispatch-after-crash', config: {} }),
      /unsettled Worker execution/)
    calls.push({ name: 'mcp__session__assistant_delegate', args: { ...dispatch, taskId, requestId: 'replacement-tool-after-crash' } })
    const retryInput = await recovered.invoke(RPC_CHANNELS.sessions.SEND_MESSAGE, assistant.id, '试着给原测试任务再派一个 Worker。')
    const blockedTool = await waitFor('the Assistant dispatch refusal', async () => {
      const session = await recovered.invoke(RPC_CHANNELS.sessions.GET_MESSAGES, assistant.id)
      const index = session?.messages.findIndex(message => message.id === retryInput.messageId) ?? -1
      return index >= 0 ? session?.messages.slice(index + 1).find(message => message.role === 'tool' && message.isError
        && /unsettled Worker execution/.test(message.toolResult ?? '')) : undefined
    })
    assert.equal((await recovered.invoke(channels.TASKS, 'alpha', { taskId })).items[0]?.assignments.length, 1)
    assert.equal(workerRequests, 1)
    assert.equal(effectRequests, 1)
    run.json('redispatch-refused.json', { taskId, messageId: blockedTool.id, error: blockedTool.toolResult, workerRequests, effectRequests })
    run.complete(['R01-hard-interruption-preserves-the-versioned-assignment-and-parks-an-unconfirmed-write',
      'R02-new-request-ids-cannot-bypass-recovery-in-the-ui-or-natural-language-entry'], [
      'Live model provider recovery', 'External production connector recovery',
    ])
  } finally {
    releaseWorker.resolve()
    client?.destroy()
    for (const { child } of children) await terminate(child)
    provider.stop(true)
    run.json('host-processes.json', children.map(({ child, log }) => ({ pid: child.pid, code: child.exitCode, signal: child.signalCode,
      startup: existsSync(log) ? readFileSync(log, 'utf8') : undefined })))
  }
  console.log(JSON.stringify({ passed: 2, output: run.directory }))
})
