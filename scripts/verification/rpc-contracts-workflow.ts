import assert from 'node:assert/strict'
import { verificationWorkflow } from './verification-artifacts.ts'
import { WsRpcServer } from '../../packages/server-core/src/transport/server.ts'
import { WsRpcClient } from '../../packages/server-core/src/transport/client.ts'
import { RPC_CHANNELS, validateRpcArguments } from '@phaneris/shared/protocol'
import { registerSessionsHandlers } from '../../packages/server-core/src/handlers/rpc/sessions.ts'
import type { HandlerDeps } from '../../packages/server-core/src/handlers/handler-deps.ts'

await verificationWorkflow('rpc-contracts', async run => {
  run.checkArguments()
  const scenes: string[] = []
  let effects = 0
  const submitted: unknown[] = []
  const server = new WsRpcServer()
  const manager = {
    getSessions: () => [{ id: 'session-one', workspaceId: 'workspace-one' }],
    getSessionWorkspaceId: (id: string) => id === 'session-one' ? 'workspace-one' : null,
    submitInput(_id: string, input: { text: string; options: { clientInputId: string } }) {
      effects++
      submitted.push(input)
      return { accepted: Promise.resolve({ accepted: true, messageId: input.options.clientInputId }), finished: Promise.resolve() }
    },
  }
  const logger = { info() {}, warn() {}, error() {}, debug() {} }
  registerSessionsHandlers(server, { sessionManager: manager, platform: { logger } } as unknown as HandlerDeps)
  server.handle('verification:binary', (_ctx, data: Uint8Array) => data)
  server.handle('verification:timeout', async () => { await Bun.sleep(90); effects++; return true })
  await server.listen()
  const client = new WsRpcClient(`ws://127.0.0.1:${server.port}`, { workspaceId: 'workspace-one', autoReconnect: false, requestTimeout: 40 })
  const other = new WsRpcClient(`ws://127.0.0.1:${server.port}`, { workspaceId: 'workspace-other', autoReconnect: false })
  try {
    await client.connect(); await other.connect()
    await assert.rejects(client.invoke(RPC_CHANNELS.sessions.SEND_MESSAGE, 'session-one', { illegal: true }))
    assert.equal(effects, 0)
    scenes.push('invalid-message-before-effect')
    await assert.rejects(client.invoke(RPC_CHANNELS.sessions.SEND_MESSAGE, 'session-one', 'hello', 'bad-attachments'))
    assert.equal(effects, 0)
    scenes.push('invalid-attachments-before-effect')
    await assert.rejects(other.invoke(RPC_CHANNELS.sessions.SEND_MESSAGE, 'session-one', 'hello'), /does not belong/)
    assert.equal(effects, 0)
    scenes.push('workspace-ownership')
    assert.deepEqual(await client.invoke(RPC_CHANNELS.sessions.SEND_MESSAGE, 'session-one', 'hello', undefined, undefined, { clientInputId: 'message-one' }), { accepted: true, messageId: 'message-one' })
    assert.deepEqual(submitted[0], { text: 'hello', attachments: null, storedAttachments: null, options: { clientInputId: 'message-one' } })
    assert.equal(effects, 1)
    await assert.rejects(client.invoke(RPC_CHANNELS.sessions.SEND_MESSAGE, 'session-one', 'hello', null, null, { futureOption: 'retired' }), /Invalid RPC arguments/)
    assert.equal(effects, 1)
    await assert.rejects(client.invoke(RPC_CHANNELS.sessions.SEND_MESSAGE, 'session-one', 'hello', null, null, { clientInputId: 'message-one' }, 'trailing'), /Invalid RPC arguments/)
    assert.equal(effects, 1)
    scenes.push('optional-positions-and-rejected-unknown-fields')
    const file = { type: 'text', path: 'a.txt', name: 'a.txt', mimeType: 'text/plain', size: 1, text: 'a' }
    const request = ['session-one', 'hello', [file], null, { optimisticMessageId: 'visible', clientInputId: 'stable' }]
    assert.deepEqual(validateRpcArguments(RPC_CHANNELS.sessions.SEND_MESSAGE, request), request)
    assert.throws(() => validateRpcArguments(RPC_CHANNELS.sessions.SEND_MESSAGE, ['s', 'text', [{ ...file, unknownField: true }]]))
    scenes.push('current-attachment-and-message-identity')
    // The renderer adds paths from file:storeAttachment before submitting the turn.
    const image = { type: 'image', name: 'scan.png', path: 'scan.png', mimeType: 'image/png', size: 3, base64: 'YWJj', thumbnailBase64: 'YWJj' }
    const office = { type: 'office', name: 'plan.docx', path: 'plan.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 3, base64: 'YWJj' }
    const stored = [
      { id: 'one', type: image.type, name: image.name, mimeType: image.mimeType, size: image.size, storedPath: 'attachments/one_scan.png' },
      { id: 'two', type: office.type, name: office.name, mimeType: office.mimeType, size: office.size, storedPath: 'attachments/two_plan.docx', markdownPath: 'attachments/two_plan.md' },
    ]
    const attachments = [
      { ...image, storedPath: stored[0]!.storedPath },
      { ...office, storedPath: stored[1]!.storedPath, markdownPath: stored[1]!.markdownPath },
    ]
    const options = { clientInputId: 'message-two' }
    const receipt = await client.invoke(RPC_CHANNELS.sessions.SEND_MESSAGE, 'session-one', 'review', attachments, stored, options)
    assert.deepEqual(receipt, { accepted: true, messageId: 'message-two' })
    assert.deepEqual(submitted[1], { text: 'review', attachments, storedAttachments: stored, options })
    for (const field of ['storedPath', 'markdownPath']) {
      assert.throws(() => validateRpcArguments(RPC_CHANNELS.file.STORE_ATTACHMENT, ['session-one', { ...image, [field]: 'unexpected' }]), /Unrecognized key/)
      await assert.rejects(client.invoke(RPC_CHANNELS.sessions.SEND_MESSAGE, 'session-one', 'hello', [{ ...image, [field]: 42 }]), /Invalid RPC arguments/)
    }
    assert.equal(effects, 2)
    scenes.push('processed-image-and-office-paths-only-on-send')
    for (const channel of [RPC_CHANNELS.messaging.ALLOW_PENDING_SENDER, RPC_CHANNELS.messaging.DISMISS_PENDING_SENDER]) {
      for (const key of [null, {}, { reason: 'not-on-binding-allowlist' }, { reason: 'retired' }]) {
        assert.throws(() => validateRpcArguments(channel, ['telegram', 'u', key]))
      }
      assert.throws(() => validateRpcArguments(channel, ['telegram', 'u']))
      const scoped = ['telegram', 'u', { reason: 'not-on-binding-allowlist', bindingId: 'b' }]
      assert.deepEqual(validateRpcArguments(channel, scoped), scoped)
    }
    scenes.push('messaging-requests-require-exact-scope')
    const bytes = new Uint8Array([0, 1, 128, 255])
    assert.deepEqual(await client.invoke('verification:binary', bytes), bytes)
    scenes.push('binary-codec-compatibility')
    await assert.rejects(client.invoke('verification:timeout'), /timeout/i)
    await Bun.sleep(130)
    assert.equal(effects, 3, 'timeout abandons response; effect happens once without automatic retry')
    scenes.push('timeout-does-not-retry-or-cancel-effect')
    assert.deepEqual(await client.invoke('verification:binary', bytes), bytes)
    scenes.push('late-response-does-not-poison-next-request')
    run.json('rpc-contracts.json', { scenes, effects })
    run.complete(scenes, ['native preload IPC', 'live remote TLS'])
  } finally { client.destroy(); other.destroy(); server.close() }
})
