/** Same history, three storage states. Reopen the runtime and manager for every cold read. */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { verificationWorkflow } from './verification-artifacts'

await verificationWorkflow('session-performance', async run => {
  process.env.PHANERIS_CONFIG_DIR = join(run.directory, 'config')
  process.env.PHANERIS_DURABLE_SESSION_READ = 'canonical'
  delete process.env.PHANERIS_DURABLE_SESSION_CANARY
  const { saveConfig } = await import('../../packages/shared/src/config/storage')
  const { createWorkspaceAtPath } = await import('../../packages/shared/src/workspaces/storage')
  const { createSession, loadSession, saveSession, getSessionPath } = await import('../../packages/shared/src/sessions/storage')
  const { readFileHistoryPage } = await import('../../packages/server-core/src/sessions/session-history-page')
  const { SessionManager } = await import('../../packages/server-core/src/sessions/SessionManager')
  const { createDurableRuntime } = await import('../../packages/server-core/src/durable-runtime')
  const { projectCanonicalSessionMessages } = await import('../../packages/server-core/src/runtime-adapters/session-projection')
  const { messageToStored } = await import('@phaneris/core/types')
  const rootPath = join(run.directory, 'workspace')
  mkdirSync(rootPath)
  const workspace = { id: 'perf-cold', slug: 'perf-cold', name: 'Cold reads', rootPath, createdAt: 1 }
  createWorkspaceAtPath(rootPath, workspace.name, { permissionMode: 'ask' })
  saveConfig({ workspaces: [workspace], activeWorkspaceId: workspace.id, activeSessionId: null })
  const stress = process.env.PHANERIS_PERF_LARGE_HISTORY === '1'
  const turns = stress ? 800 : 42
  const sessionCount = stress ? 1000 : 2
  const durable = await createSession(rootPath, { name: 'Committed history' })
  const file = await createSession(rootPath, { name: 'Product history' })
  if (stress) {
    const { writeSessionJsonl } = await import('../../packages/shared/src/sessions/jsonl')
    const template = loadSession(rootPath, file.id)!
    for (let i = 2; i < sessionCount; i++) {
      const id = 'cold-sibling-' + i
      const path = getSessionPath(rootPath, id)
      mkdirSync(path, { recursive: true })
      writeSessionJsonl(join(path, 'session.jsonl'), { ...template, id, name: id, lastUsedAt: i })
    }
  }
  const sessionId = durable.id
  let sequences: number[] = []
  const writer = createDurableRuntime()
  try {
    for (let i = 0; i < turns; i++) {
      const turnId = 'turn-' + i, runOperationId = 'run-' + i
      writer.commands.acceptRun({ workspaceRootPath: rootPath, sessionId, turnId, operationId: runOperationId,
        userMessageId: 'user-' + i, userMessage: 'Inspect ' + i })
      const tool = { sessionId, turnId, runOperationId, providerToolCallId: 'call-' + i, toolName: 'Read', args: { path: 'fixture.txt' } }
      const prepared = await writer.effects.prepareTool(rootPath, tool)
      await writer.effects.commitToolOutcome(rootPath, { ...tool, operationId: prepared.operationId,
        canonicalArgsHash: prepared.canonicalArgsHash, result: 'Tool result ' + i, isError: false })
      const request = { sessionId, turnId, runOperationId, providerRequestId: 'req-' + i,
        provider: 'loopback', model: 'offline', canonicalRequestHash: 'hash-' + i }
      const model = await writer.effects.prepareModel(rootPath, request)
      await writer.effects.commitModelOutcome(rootPath, { ...request, operationId: model.operationId,
        stopReason: 'stop', content: [{ type: 'text', text: 'Response ' + i }], text: 'Response ' + i,
        usage: { inputTokens: 10, outputTokens: 2, costUsd: 0.01 } })
      writer.commands.completeRun(rootPath, runOperationId, 'complete')
    }
    const facts = writer.queries.events(rootPath, { sessionId })
    sequences = facts.map(event => { assert(event.seq !== undefined); return event.seq })
    const messages = projectCanonicalSessionMessages(facts, []).map(messageToStored)
    assert.equal(messages.length, turns * 3)
    for (const { id } of [file, durable]) await saveSession({ ...loadSession(rootPath, id)!, messages })
  } finally { await writer.close() }

  type Entry = { messagesLoaded: boolean; tokenUsage?: { totalTokens: number; full?: { input: number } } }
  type Host = { loadSessionsFromDisk(): void; sessions: Map<string, Entry>; applyDurableUsageProjection(entry: Entry): void }
  const samples: Array<{ state: string; headersMs: number; firstMs: number; allMs: number; loaded?: boolean; source: string; pageSize: number;
    fullReads: number; eventRows: number; usageReads: number; shadow?: { sameMessages: boolean; sameUsage: boolean; sameUnread: boolean; sameBoundary: boolean } }> = []
  const repeats: Array<{ oldUsageMs: number; hotUsageMs: number; oldContextMs: number; cursorMs: number }> = []
  const read = async (id: string, state: string) => {
    const runtime = createDurableRuntime()
    let manager: InstanceType<typeof SessionManager> | undefined
    try {
      let fullReads = 0, eventRows = 0, usageReads = 0
      const restored: number[] = []
      let yielded = false
      const changed = {}
      const queries: typeof runtime.queries = {
        ...runtime.queries,
        readRevision(root) {
          return state === 'changed-during-recovery' && yielded ? changed : runtime.queries.readRevision(root)
        },
        events(root, options) {
          const rows = runtime.queries.events(root, options)
          if (options?.limit !== 1) {
            if (!restored.length) setImmediate(() => { yielded = true })
            else assert(yielded, 'Other work must run between history pages')
            restored.push(...rows.map(event => { assert(event.seq !== undefined); return event.seq }))
            if (options?.limit !== undefined) assert(options.limit <= 256)
          }
          if (options?.limit === undefined) fullReads++
          eventRows += rows.length
          return rows
        },
        usage(root, options) { usageReads++; return runtime.queries.usage(root, options) },
      }
      manager = new SessionManager({ ...runtime, queries })
      const host = manager as unknown as Host
      const scanStart = performance.now()
      host.loadSessionsFromDisk()
      const headersMs = performance.now() - scanStart
      assert.equal(host.sessions.size, sessionCount)
      assert.equal(host.sessions.get(id)?.messagesLoaded, false)
      const started = performance.now()
      const latest = await manager.getSessionHistoryPage(id)
      const firstMs = performance.now() - started
      assert(latest?.older)
      const loaded = host.sessions.get(id)?.messagesLoaded
      if (state === 'product') assert.equal(loaded, false)
      const messages = [...latest.messages]
      let cursor = latest.older
      for (let page = 1; ; page++) {
        assert(page <= Math.ceil(turns / 20), 'Pagination failed to advance')
        const previous = await manager.getSessionHistoryPage(id, cursor)
        assert(previous)
        messages.unshift(...previous.messages)
        if (!previous.older) break
        cursor = previous.older
      }
      const allMs = performance.now() - started
      assert.equal(messages.length, turns * 3)
      assert.equal(new Set(messages.map(m => m.id)).size, messages.length)
      for (let i = 0; i < turns; i++) {
        assert.equal(messages[3 * i]?.content, 'Inspect ' + i)
        assert.equal(messages[3 * i + 1]?.toolResult, 'Tool result ' + i)
        assert.equal(messages[3 * i + 2]?.content, 'Response ' + i)
      }
      assert.equal(await manager.getSessionHistoryPage(id, { ...latest.older, generation: 'stale' }), null)
      let shadow
      if (id === sessionId) {
        assert.equal(runtime.queries.usage(rootPath, { sessionId }).length, turns)
        if (state === 'changed-during-recovery') {
          assert.equal(fullReads, 1, 'A concurrent commit must discard the partial read')
          assert.deepEqual(restored, [...sequences.slice(0, 256), ...sequences])
        } else {
          assert.equal(fullReads, 0, 'Lazy recovery must avoid unbounded synchronous reads')
          assert.deepEqual(restored, sequences, 'Recover every event exactly once in order')
        }
        // A read-only shadow can reject a candidate. Never substitute the file
        // for the live result or replay migrations and effects during comparison.
        const path = join(getSessionPath(rootPath, id), 'session.jsonl')
        const revision = queries.readRevision(rootPath)
        const candidate = await readFileHistoryPage(path)
        assert(candidate?.older)
        const wire = (value: unknown) => JSON.parse(JSON.stringify(value) ?? 'null') as unknown
        shadow = {
          sameMessages: isDeepStrictEqual(wire(candidate.messages), wire(latest.messages)),
          sameUsage: isDeepStrictEqual(wire(candidate.header.tokenUsage), wire(latest.tokenUsage)),
          sameUnread: candidate.header.hasUnread === latest.hasUnread && candidate.header.lastReadMessageId === latest.lastReadMessageId,
          sameBoundary: latest.older.before === candidate.messages[0]?.id,
        }
        assert.equal(queries.readRevision(rootPath), revision)
        if (state === 'missing-last-response') assert.equal(shadow.sameMessages, false)
        const entry = host.sessions.get(id)!
        const usage = structuredClone(entry.tokenUsage)
        if (entry.tokenUsage?.full) entry.tokenUsage.full.input = -1
        const { projectDurableUsage } = await import('../../packages/server-core/src/runtime-adapters/session-projection')
        const measure = (f: () => unknown) => {
          const start = performance.now()
          for (let i = 0; i < 100; i++) f()
          return performance.now() - start
        }
        const before = usageReads
        const oldUsageMs = measure(() => projectDurableUsage(runtime.queries.usage(rootPath, { sessionId })))
        const hotUsageMs = measure(() => host.applyDurableUsageProjection(entry))
        assert.deepEqual(entry.tokenUsage, usage)
        assert.equal(usageReads, before)
        const oldContextMs = measure(() => queries.getCanonicalModelContext(rootPath, id).cursor)
        const cursorMs = measure(() => queries.getCanonicalSessionCursor(rootPath, id))
        assert.equal(queries.getCanonicalSessionCursor(rootPath, id), queries.getCanonicalModelContext(rootPath, id).cursor)
        repeats.push({ oldUsageMs, hotUsageMs, oldContextMs, cursorMs })
      }
      samples.push({ state, headersMs, firstMs, allMs, loaded, source: latest.older.source, pageSize: latest.messages.length,
        fullReads, eventRows, usageReads, shadow })
    } finally {
      if (manager) await manager.cleanup()
      else await runtime.close()
    }
  }
  for (let i = 0; i < 5; i++) {
    await read(file.id, 'product')
    await read(sessionId, 'committed')
  }
  const full = loadSession(rootPath, sessionId)!
  await saveSession({ ...full, messages: full.messages.slice(0, -1) })
  await read(sessionId, 'missing-last-response')
  await read(sessionId, 'changed-during-recovery')
  run.json('cold-reads.json', { turns, sessionCount, samples, repeats })
  const { DirectoryChanges, SessionDirectoryReads } = await import('../../packages/server-core/src/handlers/rpc/session-directory')
  const directory = join(run.directory, 'tree')
  for (const folder of ['empty', 'nested', '.git', 'dist', '.files']) {
    mkdirSync(join(directory, folder), { recursive: true })
    if (folder !== 'empty') writeFileSync(join(directory, folder, 'z.txt'), 'sample')
  }
  writeFileSync(join(directory, 'session.jsonl'), 'internal')
  writeFileSync(join(directory, 'b.txt'), 'abc')
  const trees = new SessionDirectoryReads()
  const initial = trees.list(sessionId, 'session', directory)
  assert.equal(trees.list(sessionId, 'session', directory), initial)
  const other = trees.list(sessionId, 'working', directory)
  trees.invalidate(sessionId, 'session', directory)
  const fresh = trees.list(sessionId, 'session', directory)
  assert.notEqual(fresh, initial)
  assert.deepEqual(await initial, await fresh)
  assert.deepEqual((await fresh).map(item => item.name), ['dist', 'nested', 'b.txt'])
  assert.deepEqual((await other).map(item => item.name), ['.files', 'nested', 'b.txt'])
  writeFileSync(join(directory, 'a.txt'), 'new')
  assert.deepEqual((await trees.list(sessionId, 'session', directory)).map(item => item.name), ['dist', 'nested', 'a.txt', 'b.txt'])
  const watch = new DirectoryChanges(directory)
  const first = await trees.list(sessionId, 'session', directory, watch)
  writeFileSync(join(directory, 'nested', 'z.txt'), 'changed')
  watch.record('change', ['nested', 'z.txt'])
  watch.notify()
  const changed = await trees.list(sessionId, 'session', directory, watch)
  assert.equal(changed[0], first[0])
  assert.notEqual(changed[1], first[1])
  assert.deepEqual(changed, await trees.list(sessionId, 'session', directory))
  writeFileSync(join(directory, 'dist', 'added.txt'), 'new')
  watch.record('rename', [])
  watch.notify()
  const renamed = await trees.list(sessionId, 'session', directory, watch)
  assert.notEqual(renamed[0], changed[0])
  assert.deepEqual(renamed, await trees.list(sessionId, 'session', directory))
  run.complete(['product-window', 'committed-pages', 'missing-response', 'stale-cursors', 'usage-parity',
    'shadow-window', 'revision-invalidation', 'bounded-event-pages', 'changed-during-recovery', 'directory-scope', 'directory-read-sharing'],
    ['OS cold cache', 'provider requests', 'desktop rendering'])
})
