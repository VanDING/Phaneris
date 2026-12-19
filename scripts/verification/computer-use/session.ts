/** A real admission, Pi child, loopback model, session log and SQLite. No user desktop or provider access. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Database } from 'bun:sqlite'

const fixture = mkdtempSync(join(tmpdir(), 'phaneris-window-test-'))
const root = resolve(import.meta.dir, '../../..')
process.env.PHANERIS_CONFIG_DIR = join(fixture, 'config')
process.env.HOME = process.env.USERPROFILE = fixture
process.env.NODE_ENV = 'test'
const { saveConfig } = await import('../../../packages/shared/src/config/storage')
const { createWorkspaceAtPath } = await import('../../../packages/shared/src/workspaces/storage')
const { SessionManager, setSessionPlatform } = await import('../../../packages/server-core/src/sessions/SessionManager')
const { createDurableRuntime } = await import('../../../packages/server-core/src/durable-runtime')
const { OBSERVE, ACT } = await import('../../../packages/shared/src/agent/computer-use')
const quiet = () => {}
setSessionPlatform({
  appRootPath: root,
  isPackaged: false,
  nodeRuntimePath: process.execPath,
  logger: { debug: quiet, info: quiet, warn: quiet, error: console.error },
} as any)

// Validate negative origins, mixed scale, monitor gaps and window staleness without OS input.
const { physicalPoint, previewBox, previewPoint, matchesImageSize } = await import('../../../apps/electron/src/main/computer-use/geometry')
{
  const rect: [number, number, number, number] = [-1920, -400, 800, 640]
  const layout = JSON.stringify({
    display: 'd2',
    dpi: 144,
    outer: rect,
    frame: rect,
    displays: [
      { id: 'd1', dpi: 96, xywh: [0, 0, 1920, 1080] },
      { id: 'd2', dpi: 144, xywh: [-1920, -400, 1600, 1200] },
    ],
  })
  assert.deepEqual(physicalPoint({ rect, layout }, [0, 0]), [-1920, -400])
  assert.deepEqual(physicalPoint({ rect, layout }, [1, 1]), [-1121, 239])
  assert.equal(physicalPoint({ rect: [0, 0, 800, 640], layout }, [0, 0]), undefined)
  assert.equal(physicalPoint({ rect, layout }, [NaN, 1]), undefined)
  const framed = JSON.stringify({ ...JSON.parse(layout), frame: [-1912, -400, 784, 632] })
  assert.deepEqual(previewBox(framed), [-1912, -400, 784, 632])
  assert.deepEqual(previewPoint({ rect, layout: framed }, [0.5, 0.5]), {
    path: [[392 / 784, 320 / 632]], size: [784, 632],
  })
  assert.equal(previewPoint({ rect, layout: framed }, [0, 0]), undefined)
  assert(matchesImageSize(1280, 84, 3840, 253))
  assert(!matchesImageSize(1280, 86, 3840, 253))
  assert(!matchesImageSize(1280, 0, 3840, 253))
  const gap: [number, number, number, number] = [-400, 0, 500, 220]
  assert.equal(
    physicalPoint({ rect: gap, layout: JSON.stringify({ ...JSON.parse(layout), outer: gap }) }, [0.6, 0.8]),
    undefined,
  )
}

// A busy desktop has a bounded wait, never an input queue that outlives its turn.
const { waitForInputGap } = await import('../../../apps/electron/src/main/computer-use/input-gap')
{
  let time = 0
  let live = true
  const changes: boolean[] = []
  const run = (probe: () => Promise<boolean>) => waitForInputGap(
    probe, () => live, value => changes.push(value), () => time, async ms => { time += ms },
  )
  assert(await run(async () => true))
  assert.equal(changes.length, 0)
  assert(await run(async () => time >= 500))
  assert.equal(time, 500)
  assert.deepEqual(changes.splice(0), [true, false])
  assert(!await run(async () => false))
  assert.equal(time, 3500)
  assert.deepEqual(changes.splice(0), [true, false])
  assert(!await run(async () => {
    if (time === 3500) return false
    live = false
    return true
  }))
  assert.deepEqual(changes.splice(0), [true, false])
  assert(!await run(async () => { throw Error('A cancelled action must never probe') }))
  live = true
  assert(!await run(async () => { time += 3001; return true }))
  assert.equal(changes.length, 0)
}

const { ObservationDelta } = await import('../../../apps/electron/src/main/computer-use/observation')
{
  const delta = new ObservationDelta()
  const rows = Array.from({ length: 5 }, (_, i) => ({ role: 'Edit', label: 'Title ' + i, ref: 'e' + (i + 1), value: 'private draft' }))
  assert.deepEqual(delta.project('a', rows, 'w1', true), { rows })
  const changed = rows.map((row, i) => i === 1 ? { ...row, value: 'updated draft' } : row)
  assert.deepEqual(delta.project('b', changed, 'w1', true), { changedSince: 'a', rows: [changed[1]] })
  assert(!JSON.stringify(delta).includes('draft'))
  assert.deepEqual(delta.project('c', changed, 'w1', true), { changedSince: 'b', rows: [] })
  assert.deepEqual(delta.project('d', changed, 'w2', true), { rows: changed })
  const moved = changed.toReversed()
  assert.deepEqual(delta.project('e', moved, 'w2', true), { rows: moved })
  delta.reset()
  assert.deepEqual(delta.project('f', moved, 'w2', true), { rows: moved })
}
const { PrivilegedExecutionBroker } = await import(
  '../../../packages/server-core/src/services/privileged-execution-broker'
)
{
  const broker = new PrivilegedExecutionBroker({ warn: quiet } as any)
  const audit: string[] = []
  broker.auditEvent = (event, details) => audit.push(JSON.stringify([event, details]))
  let valid = true
  const binding = {
    sessionId: 'local',
    runId: 'turn',
    requestId: 'op',
    identity: 'private-target',
    deadline: Date.now() + 10000,
  }
  const grant = broker.createWindowLease(binding, () => valid)
  assert(grant)
  assert(grant.connected())
  assert(!broker.createWindowLease(binding, () => true))
  valid = false
  assert(!grant.valid())
  grant.close()
  assert(!broker.createWindowLease({ ...binding, deadline: Date.now() - 10 }, () => true))
  assert(!audit.join('').includes(binding.identity))
  assert.equal(audit.length, 3)
}
const requests: any[] = [],
  events: any[] = [],
  calls: string[] = []
const readMarker = randomUUID(),
  writeMarker = randomUUID(),
  observationId = randomUUID()
const queue: { name: string; args: object }[] = []
const provider = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(req) {
    const body = (await req.json()) as any
    requests.push(body)
    const call = queue.shift()
    const chunk = (delta: object, finish_reason: string | null = null) =>
      'data: ' +
      JSON.stringify({
        id: 'test-' + requests.length,
        object: 'chat.completion.chunk',
        created: 1,
        model: 'fixture',
        choices: [{ index: 0, delta, finish_reason }],
        ...(finish_reason ? { usage: { prompt_tokens: 1000, completion_tokens: 20, total_tokens: 1020 } } : {}),
      }) +
      '\n\n'
    const content = call
      ? {
          tool_calls: [
            {
              index: 0,
              id: 'call-' + requests.length,
              type: 'function',
              function: { name: call.name, arguments: JSON.stringify(call.args) },
            },
          ],
        }
      : { content: 'Window test completed.' }
    return new Response(
      chunk({ role: 'assistant' }) + chunk(content) + chunk({}, call ? 'tool_calls' : 'stop') + 'data: [DONE]\n\n',
      { headers: { 'Content-Type': 'text/event-stream' } },
    )
  },
})
const ws = join(fixture, 'workspace')
const workspace = { id: 'fixture', slug: 'fixture', createdAt: 1, name: 'Window test', rootPath: ws }
mkdirSync(ws, { recursive: true })
createWorkspaceAtPath(ws, workspace.name, { permissionMode: 'ask' }, workspace.id)
saveConfig({
  workspaces: [workspace],
  activeWorkspaceId: workspace.id,
  activeSessionId: null,
  defaultLlmConnection: 'fixture',
  llmConnections: [
    {
      slug: 'fixture',
      name: 'Window fixture',
      providerType: 'pi_compat',
      authType: 'api_key',
      createdAt: 1,
      baseUrl: provider.url.href,
      customEndpoint: { api: 'openai-completions' },
      defaultModel: 'pi/fixture',
      models: [
        {
          id: 'fixture',
          name: 'Fixture',
          shortName: 'Fixture',
          description: 'Local model',
          provider: 'pi',
          contextWindow: 128000,
          maxTokens: 4096,
        },
      ],
    },
  ],
})
const runtime = createDurableRuntime(),
  manager = new SessionManager(runtime)
let prompts = 0
manager.setEventSink((_name, _target, ...args) => {
  events.push(args)
  for (const event of args as any[])
    if (event?.type === 'permission_request') {
      const { sessionId, request } = event
      prompts++
      assert.match(request.requestId, /^pi-window-/)
      assert.equal(manager.respondToPermission(sessionId, request.requestId, true, true), false)
      assert.equal(manager.respondToPermission(sessionId, request.requestId, true, true, undefined, true), true)
    }
})
let closed = 0
const deadline = setTimeout(() => {
  console.error('Window turn timed out', calls, requests.length)
  process.exit(1)
}, 60_000)
try {
  await runtime.admin.start([ws], () => {})
  const session = await manager.createSession(workspace.id, {
    name: 'Window check',
    model: 'pi/fixture',
    llmConnection: 'fixture',
    permissionMode: 'ask',
  })
  const id = session.id
  assert.equal(manager.computerSession(id)?.workspaceId, workspace.id)
  function submit(write: boolean, clientInputId = randomUUID()) {
    return manager.submitComputerInput(
      id,
      { text: 'Exercise the attached form.', options: { clientInputId } },
      (inputId, runId) => ({
        grant: { write, vision: false },
        available: () => true,
        describe: async () => ({ target: 'w1', role: 'Edit', effect: 'fill' }),
        close: () => {
          closed++
        },
        async run(input, identity) {
          assert.ok(inputId)
          assert.equal(identity.runOperationId, runId)
          if ('action' in input) {
            assert(input.action === 'fill')
            assert.equal(input.value, writeMarker)
            if (process.platform === 'win32') {
              const binding = manager.computerSession(id)!.binding
              const request = (run: string, context: string) =>
                manager.computerAdminLease(id, context, run, identity.operationId, 'fixture', Date.now() + 5000)
              assert(!request('different-run', binding))
              assert(!request(runId, 'changed'))
              const lease = request(runId, binding)
              assert(lease)
              assert(lease.valid())
              lease.close()
              assert(!lease.valid())
            }
            calls.push(input.action)
            return { isError: false, content: 'Field verified.' }
          }
          calls.push('observe')
          return {
            isError: false,
            content: 'Observed.',
            computerView: { text: JSON.stringify({ readMarker, observationId, ref: 'e1' }) },
          }
        },
      }),
    )
  }
  const action = { name: ACT, args: { action: 'fill', observationId, ref: 'e1', value: writeMarker } }
  queue.push({ name: OBSERVE, args: {} }, action)
  const clientId = randomUUID()
  const first = submit(true, clientId)
  assert.throws(() => submit(true))
  assert((await first.accepted).accepted)
  await first.finished
  assert.throws(() => submit(true, clientId), /already submitted/)
  const tools = (body: any) => body?.tools?.map((tool: any) => tool.function?.name ?? tool.name) ?? []
  if (calls.length !== 2)
    console.error({
      fixture,
      calls,
      requests: requests.map((x) => [
        tools(x).filter((s: string) => s.includes('computer')),
        JSON.stringify(x.messages.at(-1)).slice(-240),
      ]),
      events: events
        .flat()
        .map((x) => (x?.type === 'error' ? x.error : x?.type))
        .slice(-18),
    })
  assert.deepEqual(calls, ['observe', 'fill'])
  assert.equal(closed, 1)
  assert.equal(prompts, 1)
  assert(tools(requests[0]).includes(ACT))
  assert(JSON.stringify(requests[1]).includes(readMarker))
  assert(!JSON.stringify(requests[2]).includes(readMarker))
  assert.equal(
    runtime.queries.events(ws, { sessionId: id }).filter((e) => e.type === 'tool_outcome_committed').length,
    2,
  )
  queue.push({ name: OBSERVE, args: {} })
  await submit(false).finished
  assert(!tools(requests.at(-1)).includes(ACT))
  assert(tools(requests.at(-1)).includes(OBSERVE))
  await manager.submitInput(id, { text: 'An ordinary turn.' }, { kind: 'direct_user', channel: 'rpc' }).finished
  assert(!tools(requests.at(-1)).some((s: string) => [ACT, OBSERVE].includes(s)))
  assert(!JSON.stringify(requests.at(-1)).includes(readMarker))
  assert.equal(closed, 2)
  assert(!JSON.stringify(requests).includes(writeMarker))
  manager.setSessionPermissionMode(id, 'allow-all')
  const proof = join(ws, 'window-result.txt')
  queue.push({ name: OBSERVE, args: {} }, action, { name: 'write', args: { path: proof, content: 'verified' } })
  await submit(true).finished
  assert.equal(readFileSync(proof, 'utf8'), 'verified')
  assert.equal(prompts, 1)
  assert.equal(closed, 3)
  const sql = new Database(join(ws, 'runtime/runtime.db'))
  sql.exec(
    "CREATE TRIGGER fail_t2 BEFORE INSERT ON runtime_events WHEN NEW.event_type='tool_outcome_committed' BEGIN SELECT RAISE(ABORT, 'injected T2 failure'); END",
  )
  const before = requests.length
  queue.push({ name: OBSERVE, args: {} })
  await submit(true).finished
  assert.equal(requests.length, before + 1, 'Uncommitted observation must not be sent')
  assert.equal(closed, 4)
  sql.close()
  await manager.flushSession(id)
  for (const marker of [readMarker, writeMarker, observationId]) {
    assert(!JSON.stringify(events).includes(marker), 'Sensitive value in events')
    for (const entry of readdirSync(fixture, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue
      assert(!readFileSync(join(entry.parentPath, entry.name)).includes(marker), 'Sensitive value in ' + entry.name)
    }
  }
  console.log('PASS: SessionManager → Pi → T1/T2, private model view, write/read/plain turns, disk and event scan')
} finally {
  clearTimeout(deadline)
  provider.stop(true)
  await manager.cleanup()
  await runtime.close()
}
