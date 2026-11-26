import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createResidentTaskHost, taskModelResponse } from './fixtures/resident-task-host'
import { verificationWorkflow } from './verification-artifacts'

// A configured source, a different URI, a failed read and another Worker’s
// successful read must each leave this assignment’s exact resource unverified.
await verificationWorkflow('worker-resource-receipts', async run => {
  const wanted = 'bulletin://current'
  const fail = 'bulletin://temporarily-unavailable'
  const wrong = 'bulletin://wrong-response'
  const empty = 'bulletin://empty'
  const large = 'bulletin://large'
  const requests: string[] = []
  const workerCalls = new Map<string, { name: string; args: unknown }>()
  let configure: { name: string; args: unknown } | undefined
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
    if (request.method !== 'POST') return new Response(null, { status: 405 })
    const { id, method, params } = await request.json() as { id?: number; method: string; params?: { uri: string } }
    if (id === undefined) return new Response(null, { status: 202 })
    if (method === 'resources/read') {
      const uri = params!.uri
      requests.push(uri)
      if (uri === fail) return Response.json({ jsonrpc: '2.0', id, error: { code: -32000, message: 'Unavailable' } })
      const contents = uri === empty ? [] : [{ uri: uri === wrong ? 'bulletin://different-document' : uri,
        text: uri === large ? 'A long synthetic resource line for evidence verification.\n'.repeat(1800) : `Verified response for ${uri}` }]
      return Response.json({ jsonrpc: '2.0', id, result: { contents } })
    }
    const result = method === 'initialize' ? { protocolVersion: '2025-03-26', capabilities: { resources: {}, tools: {} }, serverInfo: { name: 'Bulletins', version: '1' } }
      : method === 'resources/list' ? { resources: [{ uri: wanted, name: 'Current bulletin' }] }
      : method === 'tools/list' ? { tools: [] } : { resourceTemplates: [] }
    return Response.json({ jsonrpc: '2.0', id, result })
  } })
  const host = await createResidentTaskHost(run.directory, body => {
    const input = body.messages.filter(message => message.role === 'user').map(message => JSON.stringify(message.content)).findLast(content => content?.includes('[Delegated work '))
    const id = input && [...workerCalls.keys()].find(key => input.includes(`\\n\\n${key}\\n\\n`))
    const next = id ? workerCalls.get(id) : configure
    if (id) workerCalls.delete(id)
    if (next === configure) configure = undefined
    if (next) assert(body.tools?.some(tool => tool.function.name === next.name), next.name)
    return taskModelResponse(body, 'Independent section completed.', next)
  })
  let hostOpen = true
  try {
    configure = { name: 'mcp__session__assistant_configure', args: { id: 'sources', value: {
      action: 'connect_http_mcp', name: 'Bulletins', provider: 'fixture', url: server.url.href, authType: 'none',
    } } }
    await host.sendMain(host.goal)
    const result = (await host.manager.getSession(host.assistant.id))!.messages.findLast(message => message.toolName?.endsWith('assistant_configure'))!
    assert(result && !result.isError)
    const envelope = JSON.parse(result.toolResult!)
    const sourceSlug: string = (Array.isArray(envelope.content) ? JSON.parse(envelope.content[0].text) : envelope).saved.slug
    const dispatch = async (id: string, uri: string, readUri?: string) => {
      if (readUri) workerCalls.set(id, { name: 'mcp__session__source_read_resource', args: { sourceSlug, uri: readUri } })
      const receipt = await host.dispatch(id, { requiredResources: [{ sourceSlug, uri }], config: { workingDirectory: 'none', enabledSourceSlugs: [sourceSlug] } })
      await host.until(async () => ['result_ready', 'failed'].includes((await host.work(receipt.id)).state))
      const work = await host.work(receipt.id)
      assert.equal(work.state, 'result_ready', work.error)
      assert(!workerCalls.has(id), `The designated Worker did not call its tool: ${id}`)
      return work
    }
    const correct = await dispatch('read-current-bulletin', wanted, wanted)
    assert.equal(correct.requiredResources?.[0]?.status, 'read')
    assert(correct.requiredResources?.[0]?.operationId)
    const skipped = await dispatch('skip-current-bulletin', wanted)
    assert.equal(skipped.requiredResources?.[0]?.status, 'unverified')
    const other = await dispatch('read-a-different-bulletin', wanted, 'bulletin://other')
    assert.equal(other.requiredResources?.[0]?.status, 'unverified')
    const failed = await dispatch('read-unavailable-bulletin', fail, fail)
    assert.equal(failed.requiredResources?.[0]?.status, 'unverified')
    const mismatched = await dispatch('read-mismatched-bulletin', wrong, wrong)
    assert.equal(mismatched.requiredResources?.[0]?.status, 'unverified')
    const absent = await dispatch('read-empty-bulletin', empty, empty)
    assert.equal(absent.requiredResources?.[0]?.status, 'unverified')
    const preview = await dispatch('read-large-bulletin', large, large)
    assert.equal(preview.requiredResources?.[0]?.status, 'read')
    const toolMessage = (await host.manager.getSession(preview.sessionId!))!.messages.find(message => message.toolName?.endsWith('source_read_resource'))
    assert.equal(JSON.parse(toolMessage?.toolResult ?? '{}').details?.phanerisResult?.modelView?.kind, 'preview')
    assert.deepEqual(requests, [wanted, 'bulletin://other', fail, wrong, empty, large])
    await host.restart()
    assert.deepEqual((await host.work(correct.id)).requiredResources, correct.requiredResources)
    run.json('resource-receipts.json', { requests, correct: correct.requiredResources, skipped: skipped.requiredResources,
      other: other.requiredResources, failed: failed.requiredResources, mismatched: mismatched.requiredResources, absent: absent.requiredResources, preview: preview.requiredResources })
    const scenes = ['exact-read', 'configured-but-unread', 'wrong-uri', 'failed-read-with-independent-result', 'mismatched-response', 'empty-response', 'previewed-result', 'reload']
    const executable = process.env.PHANERIS_VERIFY_ELECTRON_EXECUTABLE
    if (executable) {
      await host.close(); hostOpen = false
      run.json('native-worker-fixture.json', { executable, output: run.directory, config: host.config, sessions: [
        { sessionId: correct.sessionId, uri: wanted, status: 'read' },
        { sessionId: skipped.sessionId, uri: wanted, status: 'unverified' },
      ] })
      const child = Bun.spawn(['node', join(import.meta.dir, 'fixtures/worker-resource-native.cjs'), join(run.directory, 'native-worker-fixture.json')], { stdout: 'pipe', stderr: 'pipe' })
      const timeout = setTimeout(() => child.kill(), 120_000)
      try {
        const [out, err, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
        run.json('native-worker-process.json', { exitCode, out, err })
        assert.equal(exitCode, 0, err.slice(-4000))
        scenes.push('packaged-worker-resource-status')
      } finally { clearTimeout(timeout) }
    }
    run.complete(scenes, ['Third-party MCP providers', ...(executable ? ['Signed installers'] : ['Packaged Electron rendering'])])
  } finally { if (hostOpen) await host.close(); server.stop(true) }
})
