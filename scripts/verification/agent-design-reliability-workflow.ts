import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { WorkspaceEventBus } from '../../packages/shared/src/automations/event-bus'
import { WebhookHandler } from '../../packages/shared/src/automations/handlers/webhook-handler'
import { AUTOMATIONS_HISTORY_FILE, AUTOMATIONS_RETRY_QUEUE_FILE } from '../../packages/shared/src/automations/constants'
import type { WebhookAction } from '../../packages/shared/src/automations/types'
import type { SendMessageOptions, SessionEvent } from '@phaneris/shared/protocol'
import { createResidentTaskHost, taskModelResponse } from './fixtures/resident-task-host'
import { verificationWorkflow } from './verification-artifacts'

// Failure cases: a receiver commits before returning an error, a recoverable
// retry crosses a restart, an older turn completes after CLI subscription, and
// finding one exact tool accidentally loads another tool's schema.
await verificationWorkflow('agent-design-reliability', async run => {
  const root = join(run.directory, 'automations')
  await mkdir(root)
  const deliveries: Array<{ route: string; key: string | null }> = []
  const effects = new Set<string>()
  let acknowledge = false
  const server = createServer((request, response) => {
    request.resume()
    request.on('end', () => {
      const route = request.url!
      const key = request.headers['idempotency-key']?.toString() ?? null
      deliveries.push({ route, key })
      effects.add(key ?? String(deliveries.length))
      if (route.endsWith('/drop') && !acknowledge) request.socket.destroy()
      else response.writeHead(acknowledge ? 204 : 503, { Connection: 'close' }).end()
    })
  })
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  const address = server.address()
  assert(address && typeof address === 'object')
  const origin = `http://127.0.0.1:${address.port}`
  const actions: WebhookAction[] = ['503', 'drop'].flatMap(mode => [
    { type: 'webhook', url: `${origin}/default/${mode}` },
    { type: 'webhook', url: `${origin}/idempotent/${mode}`, retryPolicy: 'idempotent' },
  ])
  const bus = new WorkspaceEventBus('fixture')
  const handler = new WebhookHandler({ workspaceId: 'fixture', workspaceRootPath: root }, {
    getConfig: () => null,
    getMatchersForEvent: () => [{ id: 'delivery-rule', actions }],
  })
  try {
    handler.subscribe(bus)
    await bus.emit('LabelAdd', { workspaceId: 'fixture', label: 'ready', timestamp: Date.now() })
    handler.dispose()
    const queuePath = join(root, AUTOMATIONS_RETRY_QUEUE_FILE)
    const queued = (await readFile(queuePath, 'utf8')).trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
    assert.equal(queued.length, 2)
    const checkDeliveries = (retryCount: number) => {
      for (const mode of ['503', 'drop']) {
        assert.equal(deliveries.filter(item => item.route === `/default/${mode}`).length, 1)
        const attempts = deliveries.filter(item => item.route === `/idempotent/${mode}`)
        assert.equal(attempts.length, retryCount)
        const key = attempts[0]?.key
        assert.match(key ?? '', /^[a-f0-9-]+$/)
        assert(queued.some(retry => retry.id === key))
        assert(attempts.every(item => item.key === key))
      }
      assert.equal(effects.size, 4)
    }
    checkDeliveries(3)

    // Set the persisted deadline to due, then start a fresh scheduler on disk.
    await writeFile(queuePath, queued.map(retry => JSON.stringify({ ...retry, nextRetryAt: 0 })).join('\n') + '\n')
    acknowledge = true
    const { RetryScheduler } = await import('../../packages/shared/src/automations/retry-scheduler')
    const recovered = new RetryScheduler({ workspaceRootPath: root })
    recovered.start()
    try {
      await Reflect.get(recovered, 'tick').call(recovered)
      checkDeliveries(4)
      const history = (await readFile(join(root, AUTOMATIONS_HISTORY_FILE), 'utf8')).trim().split('\n').map(line => JSON.parse(line))
      for (const mode of ['503', 'drop']) {
        assert(history.some(entry => entry.webhook.url.endsWith(`/default/${mode}`) && entry.webhook.outcome === 'unknown'))
        assert(history.some(entry => entry.webhook.url.endsWith(`/idempotent/${mode}`) && entry.webhook.statusCode === 204))
      }
      run.json('webhook.json', { deliveries, history })
    } finally { recovered.dispose() }
  } finally { handler.dispose(); bus.dispose(); await new Promise<void>(resolve => server.close(() => resolve())) }

  const enteredA = Promise.withResolvers<void>(), releaseA = Promise.withResolvers<void>()
  const enteredB = Promise.withResolvers<void>(), releaseB = Promise.withResolvers<void>()
  const enteredSteer = Promise.withResolvers<void>(), releaseSteer = Promise.withResolvers<void>()
  const consumedSteer = Promise.withResolvers<void>(), releaseSteerAnswer = Promise.withResolvers<void>()
  let steerExecutions = 0
  const host = await createResidentTaskHost(join(run.directory, 'host'), async body => {
    const input = JSON.stringify(body.messages.filter(message => message.role === 'user').at(-1))
    if (input?.includes('DESIGN_STEER_FOLLOW_UP')) {
      steerExecutions++
      consumedSteer.resolve()
      await releaseSteerAnswer.promise
      return taskModelResponse(body, 'DESIGN_STEER_OUTPUT')
    }
    if (input?.includes('DESIGN_STEER_ORIGINAL')) {
      enteredSteer.resolve()
      await releaseSteer.promise
      return taskModelResponse(body, 'DESIGN_STEER_INITIAL_RESPONSE')
    }
    if (input?.includes('DESIGN_FIXTURE_B')) {
      enteredB.resolve()
      await releaseB.promise
      return taskModelResponse(body, 'DESIGN_OUTPUT_B')
    }
    if (input?.includes('DESIGN_FIXTURE_A')) {
      enteredA.resolve()
      await releaseA.promise
      return taskModelResponse(body, 'DESIGN_OUTPUT_A')
    }
    return taskModelResponse(body, 'OK')
  })
  const { CliRpcClient } = await import('../../apps/cli/src/client')
  const cli = new CliRpcClient(Reflect.get(host.client, 'url'), { workspaceId: 'alpha', token: 'task-management-fixture-token' })
  try {
    await cli.connect()
    const { sendAndStream, parseArgs } = await import('../../apps/cli/src/index')
    const session = await host.client.invoke('sessions:create', 'alpha', { name: 'CLI completion boundary' })
    const completeA = Promise.withResolvers<void>(), completeB = Promise.withResolvers<void>()
    let completed = 0, reconnected = false
    const unlisten = host.client.on('session:event', (event: { sessionId: string; type: string }) => {
      if (event.sessionId !== session.id || event.type !== 'complete') return
      if (++completed === 1) completeA.resolve()
      else completeB.resolve()
    })
    await host.client.invoke('sessions:sendMessage', session.id, 'DESIGN_FIXTURE_A')
    await enteredA.promise
    let finished = false
    const transport = {
      on: cli.on.bind(cli),
      invoke: async (_channel: 'sessions:sendMessage', id: string, prompt: string, _attachments: undefined, _stored: undefined,
        options: SendMessageOptions) => {
        releaseA.resolve()
        await completeA.promise
        return cli.invoke('sessions:sendMessage', id, prompt, undefined, undefined, options)
      },
      get isConnected() { return cli.isConnected },
      async resume() {
        await completeB.promise
        reconnected = await cli.resume()
        return reconnected
      },
    }
    const args = { ...parseArgs(['bun', 'cli', 'send', session.id, 'DESIGN_FIXTURE_B']), sendTimeout: 10000 }
    const pending = sendAndStream(transport, session.id, 'DESIGN_FIXTURE_B', args).finally(() => { finished = true })
    await enteredB.promise
    await Bun.sleep(150)
    const finishedBeforeB = finished
    Reflect.get(cli, 'ws').close()
    await host.until(() => !cli.isConnected, 4000)
    releaseB.resolve()
    const exitCode = await pending
    unlisten()
    run.json('cli.json', { finishedBeforeB, exitCode, reconnected })
    assert.equal(finishedBeforeB, false)
    assert.equal(exitCode, 0)
    assert.equal(reconnected, true)

    const steer = await host.client.invoke('sessions:create', 'alpha', { name: 'CLI mid-stream follow-up' })
    const settled: Array<Extract<SessionEvent, { type: 'input_settled' }>> = []
    const unsubscribe = host.client.on('session:event', (event: SessionEvent) => {
      if (event.sessionId === steer.id && event.type === 'input_settled') settled.push(event)
    })
    try {
      const original = await host.client.invoke('sessions:sendMessage', steer.id, 'DESIGN_STEER_ORIGINAL', undefined, undefined, { clientInputId: 'design-steer-original' })
      await Promise.race([enteredSteer.promise, Bun.sleep(10000).then(() => { throw new Error('The original provider request did not start') })])
      const accepted = Promise.withResolvers<import('@phaneris/shared/protocol').SendMessageReceipt>()
      let finished = false
      const followUp = sendAndStream({ on: cli.on.bind(cli), get isConnected() { return cli.isConnected }, resume: cli.resume.bind(cli),
        async invoke(_channel, id, prompt, _attachments, _stored, options) {
          const receipt = await cli.invoke('sessions:sendMessage', id, prompt, undefined, undefined, options)
          accepted.resolve(receipt)
          return receipt
        },
      }, steer.id, 'DESIGN_STEER_FOLLOW_UP', args).finally(() => { finished = true })
      const receipt = await Promise.race([accepted.promise, followUp.then(code => { throw new Error(`CLI exited before admission: ${code}`) })])
      assert.equal(receipt.accepted, true)
      await host.until(() => host.durableRuntime.queries.events(host.root, { sessionId: steer.id }).some(fact => {
        if (fact.type !== 'sdk_observation') return false
        const observation = fact.payload as { event: string; data: { inputId?: string; disposition?: string } }
        return observation.event === 'input_delivery_received' && observation.data.inputId === receipt.messageId
          && observation.data.disposition === 'queued'
      }), 8000)
      releaseSteer.resolve()
      await Promise.race([consumedSteer.promise, followUp.then(code => { throw new Error(`CLI exited before the model received the follow-up: ${code}`) })])
      assert.equal(finished, false)
      releaseSteerAnswer.resolve()
      assert.equal(await followUp, 0)
      await host.until(() => settled.some(event => event.inputMessageIds.includes(receipt.messageId)))
      assert.equal(steerExecutions, 1)
      assert.equal(settled.length, 1)
      assert.equal(settled[0]!.reason, 'complete')
      assert.deepEqual(new Set(settled[0]!.inputMessageIds), new Set([original.messageId, receipt.messageId]))
      run.json('cli-steer.json', { original, receipt, settled, steerExecutions })
    } finally { unsubscribe() }
  } finally { cli.destroy(); releaseA.resolve(); releaseB.resolve(); releaseSteer.resolve(); releaseSteerAnswer.resolve(); await host.close() }

  const { createPhanerisToolSearch } = await import('../../packages/pi-agent-server/src/tool-discovery')
  type SearchPort = Parameters<typeof createPhanerisToolSearch>[0]
  const catalog = [
    ['docs__read', '读取会议纪要和讨论记录'], ['docs__list', 'List documents'],
    ['docs__edit', 'Edit a document'], ['calendar__read', 'Read a calendar event'],
  ].map(([name, description]) => ({ name, description, exposure: 'deferred', parameters: { type: 'object' } })) as unknown as ReturnType<SearchPort['getAllTools']>
  let active: string[] = []
  const search = createPhanerisToolSearch({
    getAllTools: () => catalog,
    getActiveTools: () => active,
    setActiveTools: names => { active = [...names] },
  })
  await Reflect.apply(search.execute, search, ['directory', { query: '' }])
  assert.deepEqual(active, [])
  await Reflect.apply(search.execute, search, ['exact', { query: 'docs__read' }])
  assert.deepEqual(active, ['docs__read'])
  const exact = active
  active = []
  await Reflect.apply(search.execute, search, ['chinese', { query: '会议纪要', limit: 1 }])
  assert.deepEqual(active, ['docs__read'])
  run.json('tools.json', { exact, chinese: active })
  const lookup = (query: string) => Reflect.apply(search.execute, search, ['index', { query, limit: 1 }])
  catalog[0] = { ...catalog[0]!, description: '移交文件', parameters: { type: 'object', properties: { datedArchive: { type: 'string' } } } }
  active = []
  await lookup('会议纪要')
  assert.deepEqual(active, [])
  await lookup('datedArchive')
  assert.deepEqual(active, ['docs__read'])
  Object.assign(catalog[0]!.parameters, { properties: { renewedIndex: { type: 'number' } } })
  active = []
  await lookup('datedArchive')
  assert.deepEqual(active, [])
  await lookup('renewedIndex')
  assert.deepEqual(active, ['docs__read'])
  catalog.shift()
  active = []
  await lookup('renewedIndex')
  assert.deepEqual(active, [])
  run.complete(['webhook-write-retry-contract', 'webhook-disconnect-after-commit', 'cli-waits-for-own-input', 'cli-replays-own-terminal-after-reconnect', 'cli-steered-input-settles-with-original', 'exact-tool-name-loads-only-one', 'chinese-search-finds-material-tool', 'tool-search-invalidates-edited-and-removed-definitions'])
})
