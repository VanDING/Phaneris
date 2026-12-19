/**
 * Transport error-code preservation + capability introspection tests.
 *
 * Spins up a real WsRpcServer + WsRpcClient and verifies that:
 * 1. Handler-thrown `CodedError` values surface on the receiver with `err.code`
 *    set to the original ErrorCode string.
 * 2. `instanceof CodedError` does NOT hold on the receiver (the transport
 *    reconstructs a plain Error; class identity is lost across the wire).
 * 3. `hasClientCapability` / `findClientsWithCapability` reflect the handshake.
 */

import { describe, it, expect, afterEach } from 'bun:test'
import { WsRpcServer } from '../server'
import { WsRpcClient } from '../client'
import { CLIENT_BROWSER_INVOKE } from '../capabilities'
import { CodedError, RPC_CHANNELS, type Session } from '@phaneris/shared/protocol'
import { SessionReadStore } from '../../handlers/rpc/session-read-store'
import { readSessionSnapshot } from '../session-read-client'

const TEST_TOKEN = 'test-token-with-enough-entropy-to-pass'

const teardown: Array<() => void | Promise<void>> = []

afterEach(async () => {
  for (const fn of teardown.splice(0).reverse()) {
    try { await fn() } catch { /* best-effort */ }
  }
})

async function startPair(opts?: { clientCapabilities?: string[]; workspaceId?: string }) {
  const server = new WsRpcServer({
    host: '127.0.0.1',
    port: 0,
    requireAuth: true,
    validateToken: async (t) => t === TEST_TOKEN,
    serverId: 'test',
  })
  await server.listen()
  teardown.push(() => server.close())

  const client = new WsRpcClient(`ws://127.0.0.1:${server.port}`, {
    token: TEST_TOKEN,
    workspaceId: opts?.workspaceId ?? 'ws-a',
    clientCapabilities: opts?.clientCapabilities ?? [],
    autoReconnect: false,
  })
  client.connect()
  teardown.push(() => client.destroy())

  // Wait for handshake to complete.
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('client never connected')), 2000)
    const off = client.onConnectionStateChanged((state) => {
      if (state.status === 'connected') {
        clearTimeout(t); off(); resolve()
      } else if (state.status === 'failed' || state.status === 'disconnected') {
        clearTimeout(t); off(); reject(new Error(`status=${state.status}`))
      }
    })
  })

  return { server, client }
}

describe('Transport — protocol negotiation', () => {
  it.each(['1.0', '2.1', '2.0', undefined])('rejects server protocol %s before sending a request', async (version) => {
    let requests = 0
    const server = Bun.serve({
      hostname: '127.0.0.1', port: 0,
      fetch(req, server) {
        if (!server.upgrade(req)) return new Response(null, { status: 400 })
      },
      websocket: {
        message(ws, data) {
          const message = JSON.parse(data.toString())
          if (message.type !== 'handshake') { requests++; return }
          ws.send(JSON.stringify({ id: message.id, type: 'handshake_ack', clientId: 'fixture', protocolVersion: version,
            registeredChannels: version === '2.0' ? undefined : [] }))
        },
      },
    })
    teardown.push(() => server.stop(true))
    const client = new WsRpcClient('ws://127.0.0.1:' + server.port, { autoReconnect: false, connectTimeout: 2_000 })
    teardown.push(() => client.destroy())
    await expect(client.invoke('verification:probe')).rejects.toThrow(/Incompatible server protocol/)
    expect(client.getConnectionState().lastError?.kind).toBe('protocol')
    expect(requests).toBe(0)
  })
})

describe('Transport — error code preservation', () => {
  it('reads a single 20 MiB message over bounded binary RPC chunks', async () => {
    const { server, client } = await startPair()
    const reads = new SessionReadStore()
    const session = { id: 'large-session', workspaceId: 'ws-a', messages: [{ id: 'm', role: 'assistant', content: '中'.repeat(7 * 1024 * 1024), timestamp: 1 }] } as Session
    server.handle(RPC_CHANNELS.sessions.READ_MESSAGES, (ctx, id: string, cursor?: { readId: string; offset: number }) => cursor ? reads.read(ctx, id, cursor.readId, cursor.offset) : reads.start(ctx, session))
    server.handle(RPC_CHANNELS.sessions.CLOSE_MESSAGES_READ, (ctx, id: string, readId: string) => reads.close(ctx, id, readId))
    expect(await readSessionSnapshot(client, session.id)).toEqual(session)
  }, 20_000)
  it('rejects oversized replies without disconnecting the client', async () => {
    const { server, client } = await startPair()
    server.handle('large', () => 'x'.repeat(20 * 1024 * 1024))
    server.handle('small', () => 'ok')
    await expect(client.invoke('large')).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' })
    expect(await client.invoke('small')).toBe('ok')
  })
  it('preserves `err.code` from server handler → client invoke', async () => {
    const { server, client } = await startPair()
    server.handle('explode', async () => {
      throw new CodedError('BROWSER_INSTANCE_NOT_OWNED', 'nope')
    })

    let caught: unknown
    try {
      await client.invoke('explode')
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(Error)
    expect((caught as { code?: string }).code).toBe('BROWSER_INSTANCE_NOT_OWNED')
    // Class identity lost over the wire — receiver must branch on `.code`.
    expect(caught instanceof CodedError).toBe(false)
  })

  it('preserves `err.code` from client handler → server invokeClient', async () => {
    const { server, client } = await startPair({ clientCapabilities: [CLIENT_BROWSER_INVOKE] })

    client.handleCapability(CLIENT_BROWSER_INVOKE, () => {
      throw new CodedError('BROWSER_REMOTE_EVALUATE_BLOCKED', 'denied')
    })

    // Find the client id from server.
    const clientIds = server.findClientsWithCapability(CLIENT_BROWSER_INVOKE)
    expect(clientIds).toHaveLength(1)
    const clientId = clientIds[0]!

    let caught: unknown
    try {
      await server.invokeClient(clientId, CLIENT_BROWSER_INVOKE, { v: 1 })
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(Error)
    expect((caught as { code?: string }).code).toBe('BROWSER_REMOTE_EVALUATE_BLOCKED')
  })

  it('falls back to HANDLER_ERROR when handler throws a plain Error', async () => {
    const { server, client } = await startPair()
    server.handle('plain', async () => { throw new Error('boom') })

    let caught: unknown
    try {
      await client.invoke('plain')
    } catch (err) {
      caught = err
    }
    expect((caught as { code?: string }).code).toBe('HANDLER_ERROR')
  })
})

describe('Transport — capability introspection', () => {
  it('hasClientCapability returns true only for advertised capabilities', async () => {
    const { server } = await startPair({ clientCapabilities: [CLIENT_BROWSER_INVOKE] })
    const ids = server.findClientsWithCapability(CLIENT_BROWSER_INVOKE)
    expect(ids).toHaveLength(1)
    expect(server.hasClientCapability(ids[0]!, CLIENT_BROWSER_INVOKE)).toBe(true)
    expect(server.hasClientCapability(ids[0]!, 'unknown-cap')).toBe(false)
    expect(server.hasClientCapability('not-a-real-id', CLIENT_BROWSER_INVOKE)).toBe(false)
  })

  it('findClientsWithCapability filters by workspaceId', async () => {
    const { server } = await startPair({ clientCapabilities: [CLIENT_BROWSER_INVOKE], workspaceId: 'ws-a' })
    expect(server.findClientsWithCapability(CLIENT_BROWSER_INVOKE, { workspaceId: 'ws-a' })).toHaveLength(1)
    expect(server.findClientsWithCapability(CLIENT_BROWSER_INVOKE, { workspaceId: 'ws-other' })).toHaveLength(0)
  })
})
