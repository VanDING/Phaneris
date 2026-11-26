import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { WorkspaceEventBus } from '../../packages/shared/src/automations/event-bus'
import { WebhookHandler } from '../../packages/shared/src/automations/handlers/webhook-handler'
import { AUTOMATIONS_HISTORY_FILE, AUTOMATIONS_RETRY_QUEUE_FILE } from '../../packages/shared/src/automations/constants'
import type { WebhookAction } from '../../packages/shared/src/automations/types'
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
  const server = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    fetch(request) {
      const route = new URL(request.url).pathname
      const key = request.headers.get('idempotency-key')
      deliveries.push({ route, key })
      effects.add(key ?? String(deliveries.length))
      return new Response(null, { status: 503 })
    },
  })
  const actions: WebhookAction[] = [
    { type: 'webhook', url: new URL('/default', server.url).href },
    { type: 'webhook', url: new URL('/idempotent', server.url).href, retryPolicy: 'idempotent' },
  ]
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
    assert.equal(queued.length, 1)
    assert.equal(deliveries.filter(item => item.route === '/default').length, 1)
    const retry = queued[0]
    assert.match(retry.id, /^[a-f0-9-]+$/)
    const before = deliveries.filter(item => item.route === '/idempotent')
    assert.equal(before.length, 3)
    assert(before.every(item => item.key === retry.id))

    // Set the persisted deadline to due, then start a fresh scheduler on disk.
    await writeFile(queuePath, JSON.stringify({ ...retry, nextRetryAt: 0 }) + '\n')
    const { RetryScheduler } = await import('../../packages/shared/src/automations/retry-scheduler')
    const recovered = new RetryScheduler({ workspaceRootPath: root })
    recovered.start()
    try {
      await Reflect.get(recovered, 'tick').call(recovered)
      assert.equal(deliveries.length, 5)
      assert.equal(deliveries.at(-1)?.key, retry.id)
      assert.equal(effects.size, 2)
      const history = (await readFile(join(root, AUTOMATIONS_HISTORY_FILE), 'utf8')).trim().split('\n').map(line => JSON.parse(line))
      assert(history.some(entry => entry.webhook.url.endsWith('/default') && entry.webhook.outcome === 'unknown'))
      run.json('webhook.json', { deliveries, history })
    } finally { recovered.dispose() }
  } finally { handler.dispose(); bus.dispose(); server.stop(true) }

  const enteredA = Promise.withResolvers<void>(), releaseA = Promise.withResolvers<void>()
  const enteredB = Promise.withResolvers<void>(), releaseB = Promise.withResolvers<void>()
  const host = await createResidentTaskHost(join(run.directory, 'host'), async body => {
    const input = JSON.stringify(body.messages.filter(message => message.role === 'user').at(-1))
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
        options: import('@phaneris/shared/protocol').SendMessageOptions) => {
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
  } finally { cli.destroy(); releaseA.resolve(); releaseB.resolve(); await host.close() }

  const { createPhanerisToolSearch } = await import('../../packages/pi-agent-server/src/tool-discovery')
  type SearchPort = Parameters<typeof createPhanerisToolSearch>[0]
  const catalog = ['docs__read', 'docs__list', 'docs__edit', 'calendar__list'].map(name => ({
    name, exposure: 'deferred', description: name, parameters: { type: 'object' },
  })) as unknown as ReturnType<SearchPort['getAllTools']>
  let active: string[] = []
  const search = createPhanerisToolSearch({
    getAllTools: () => catalog,
    getActiveTools: () => active,
    setActiveTools: names => { active = [...names] },
  })
  await Reflect.apply(search.execute, search, ['directory', { query: '' }])
  assert.deepEqual(active, [])
  await Reflect.apply(search.execute, search, ['exact', { query: 'docs__read' }])
  run.json('tools.json', { active })
  assert.deepEqual(active, ['docs__read'])
  run.complete(['webhook-write-retry-contract', 'cli-waits-for-own-input', 'cli-replays-own-terminal-after-reconnect', 'exact-tool-name-loads-only-one'])
})
