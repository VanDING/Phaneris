/** Production Source pool against a stateless-only server and a restarting stdio server. */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { McpClientPool } from '../../../packages/shared/src/mcp/mcp-pool'
import { CraftMcpClient } from '../../../packages/shared/src/mcp/client'
import { validateStdioMcpConnection } from '../../../packages/shared/src/mcp/validation'

export async function verifyStatelessSource(fixture: string) {
  const fromPi = createRequire(import.meta.resolve('@earendil-works/pi-mcp'))
  const fromLegacy = createRequire(import.meta.resolve('@modelcontextprotocol/sdk/client/stdio.js'))
  for (const parent of [fromPi, fromLegacy]) assert.equal(parent('cross-spawn/package.json').version, '7.1.2')

  const pool = new McpClientPool()
  const seen: string[] = []
  const received: Array<{ name: string; op: string; header: string | null }> = []
  const timeout = AbortSignal.timeout(8000)
  const waitUntil = async (condition: () => boolean) => {
    while (!condition()) { timeout.throwIfAborted(); await Bun.sleep(10) }
  }
  let currentTool = 'echo'
  let notify: ((method: string, extra?: Record<string, unknown>) => void) | undefined
  let closed = false, pendingCall = false, cancelledCall = false
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(req) {
    if (req.method !== 'POST') return new Response(null, { status: 405 })
    if (req.headers.get('authorization') !== 'Bearer fixture') return new Response(null, { status: 401 })
    const { id, method, params } = await req.json() as { id: number; method: string; params: any }
    seen.push(method)
    const result = (value: unknown) => Response.json({ jsonrpc: '2.0', id, result: value })
    if (method === 'initialize') return Response.json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Stateless only' } })
    assert.equal(req.headers.get('Mcp-Method'), method)
    switch (method) {
      case 'server/discover': return result({ supportedVersions: ['2026-07-28'], capabilities: { tools: { listChanged: true }, resources: {}, prompts: {} }, instructions: 'Source fixture' })
      case 'subscriptions/listen': return new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          notify = (event, extra) => controller.enqueue(new TextEncoder().encode('event: message\ndata: ' + JSON.stringify({ jsonrpc: '2.0', method: event,
            params: { _meta: { 'io.modelcontextprotocol/subscriptionId': id }, ...extra } }) + '\n\n'))
          notify('notifications/subscriptions/acknowledged', { notifications: { toolsListChanged: true } })
        }, cancel() { closed = true },
      }), { headers: { 'Content-Type': 'text/event-stream' } })
      case 'tools/list': return result(params.cursor ? { tools: [{ name: 'second', inputSchema: { type: 'object' } }] } : {
        nextCursor: '2', tools: [{ name: currentTool, inputSchema: { type: 'object', properties: { label: { type: 'string', 'x-mcp-header': 'Label' } } } }],
      })
      case 'tools/call': {
        const label = params.arguments.label
        if (label === 'pending') {
          pendingCall = true
          return new Promise<Response>(resolve => {
            req.signal.addEventListener('abort', () => { cancelledCall = true; resolve(new Response(null, { status: 204 })) }, { once: true })
          })
        }
        received.push({ name: label, op: params._meta['craft/durable-operation'].operationId, header: req.headers.get('Mcp-Param-Label') })
        assert.deepEqual(Object.keys(params.arguments), ['label'])
        assert.equal(req.headers.get('Mcp-Name'), currentTool)
        return result({ structuredContent: [label] })
      }
      case 'resources/list': return result(params.cursor ? { resources: [{ uri: 'test:b', name: 'b' }] } : { resources: [{ uri: 'test:a', name: 'a' }], nextCursor: '2' })
      case 'resources/templates/list': return result({ resourceTemplates: [] })
      case 'resources/read': return result({ contents: [{ uri: params.uri, text: 'read' }] })
      case 'prompts/list': return result(params.cursor ? { prompts: [{ name: 'p2' }] } : { prompts: [{ name: 'p1' }], nextCursor: '2' })
      case 'prompts/get': return result({ messages: [{ role: 'user', content: { type: 'text', text: params.arguments.value } }] })
      default: return Response.json({ jsonrpc: '2.0', id, error: { code: -32601, message: method } })
    }
  } })
  try {
    const headers = { Authorization: 'Bearer fixture' }
    await pool.connect('fixture', { type: 'http', url: server.url.href, headers })
    await waitUntil(() => !!notify)
    assert.deepEqual(pool.getTools('fixture').map(t => t.name), ['echo', 'second'])
    assert.deepEqual((await pool.listResources('fixture')).resources.map(r => r.name), ['a', 'b'])
    assert.match(await pool.readResource('fixture', 'test:a'), /read/)
    assert.deepEqual((await pool.listPrompts('fixture')).prompts.map(p => p.name), ['p1', 'p2'])
    assert.match(await pool.getPrompt('fixture', 'p2', { value: 'selected' }), /selected/)
    await Promise.all(['left', 'right'].map(async label => {
      const output = await pool.callTool('mcp__fixture__echo', { label }, { durableTool: {
        operationId: label, runOperationId: 'run', idempotencyKey: label, canonicalArgsHash: 'hash', recoveryMode: 'safe_replay',
      } })
      assert.deepEqual(output.structuredContent, [label])
    }))
    assert.deepEqual(received.map(r => [r.name, r.op, r.header]).sort(), [['left','left','left'], ['right','right','right']])
    const controller = new AbortController()
    const pending = pool.callTool('mcp__fixture__echo', { label: 'pending' }, { signal: controller.signal })
    await waitUntil(() => pendingCall)
    controller.abort()
    assert((await pending).isError)
    await waitUntil(() => cancelledCall)
    currentTool = 'updated'
    notify!('notifications/tools/list_changed')
    await waitUntil(() => pool.isProxyTool('mcp__fixture__updated'))
    assert(!pool.isProxyTool('mcp__fixture__echo'))
    const count = received.length
    assert((await pool.callTool('mcp__fixture__echo', {})).isError)
    await pool.disconnect('fixture')
    assert(!pool.isProxyTool('mcp__fixture__updated'))
    assert.equal(received.length, count)
    await waitUntil(() => closed)
    const before = seen.length
    const forced = new CraftMcpClient({ transport: 'http', protocol: '2026-07-28', url: server.url.href, headers })
    try { await forced.listTools() } finally { await forced.close() }
    assert.equal(seen[before], 'server/discover')
    assert.equal(seen.filter(m => m === 'initialize').length, 1)
  } finally { await pool.disconnectAll(); server.stop(true) }

  // Reject discovery on the process that saw initialize; a fresh stateless child must succeed.
  const program = `
    if (process.argv.at(-1) !== 'Source argument with spaces') process.exit(2)
    let legacy = false
    require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
      const { method, id } = JSON.parse(line)
      if (method === 'initialize') legacy = true
      const result = method === 'server/discover' && !legacy
        ? { supportedVersions: ['2026-07-28'], capabilities: { tools: {} } }
        : method === 'tools/list' ? { tools: [{ name: 'stdio_echo', inputSchema: { type: 'object' } }] } : undefined
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...(result ? { result } : { error: { code: -32601, message: 'unsupported' } }) }) + '\\n')
    })`
  const windowsShim = process.platform === 'win32'
  const command = windowsShim ? join(fixture, 'local MCP launcher.cmd') : process.execPath
  const args = windowsShim ? [] : ['-e', program]
  if (windowsShim) {
    writeFileSync(join(fixture, 'stdio source.cjs'), program)
    writeFileSync(command, `@echo off\r\n"${process.execPath}" "%~dp0stdio source.cjs" %*\r\n`)
  }
  args.push('Source argument with spaces')
  const stdio = await validateStdioMcpConnection({ command, args, timeout: 8000 })
  assert.equal(stdio.success, true, stdio.error)
  assert.deepEqual(stdio.tools, ['stdio_echo'])
  const forcedStdio = new CraftMcpClient({ transport: 'stdio', command, args, protocol: '2026-07-28' })
  try { assert.deepEqual((await forcedStdio.listTools()).map(tool => tool.name), ['stdio_echo']) }
  finally { await forcedStdio.close() }
  return { windowsShim, crossSpawn: '7.1.2', methods: [...new Set(seen)], received, streamClosed: closed, cancelledCall, stdioTools: stdio.tools }
}
