#!/usr/bin/env bun
/** Real RPC handlers + SessionManager + old/new draft files, with isolated config/workspaces. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { verificationWorkflow } from './verification-artifacts'

await verificationWorkflow('session-drafts', async run => {
  const config = join(run.directory, 'config')
  process.env.PHANERIS_CONFIG_DIR = config
  const { saveConfig } = await import('../../packages/shared/src/config/storage')
  const { createWorkspaceAtPath } = await import('../../packages/shared/src/workspaces/storage')
  const { getSessionPath } = await import('../../packages/shared/src/sessions/storage')
  const { SessionManager } = await import('../../packages/server-core/src/sessions/SessionManager')
  const { registerSettingsHandlers } = await import('../../packages/server-core/src/handlers/rpc/settings')
  const { RPC_CHANNELS } = await import('../../packages/shared/src/protocol')
  const workspaces = ['one', 'two'].map(id => ({ id, slug: id, name: id, createdAt: 1, rootPath: join(run.directory, id) }))
  for (const workspace of workspaces) {
    mkdirSync(workspace.rootPath, { recursive: true })
    createWorkspaceAtPath(workspace.rootPath, workspace.name, { permissionMode: 'ask' }, workspace.id)
  }
  saveConfig({ workspaces, activeWorkspaceId: 'one', activeSessionId: null })
  const manager = new SessionManager()
  // Fixture bootstrap is complete; no live account/provider initialization is needed.
  ;(manager as unknown as { initGate: { markReady(): void } }).initGate.markReady()
  const handlers = new Map<string, (ctx: { workspaceId?: string }, ...args: unknown[]) => Promise<unknown>>()
  registerSettingsHandlers({ handle: (channel: string, handler: never) => handlers.set(channel, handler) } as never,
    { sessionManager: manager } as never)
  const call = (channel: string, workspaceId: string | undefined, ...args: unknown[]) => handlers.get(channel)!({ workspaceId }, ...args)
  const checks: string[] = []
  try {
    const session = await manager.createSession('one', { name: 'Legacy draft owner' })
    const root = workspaces[0]!.rootPath, dir = getSessionPath(root, session.id)
    const draft = { text: 'Legacy draft', attachments: [{ name: 'pasted.txt', path: 'pasted.txt',
      content: { type: 'text' as const, mimeType: 'text/plain', size: 5, text: 'hello' } }] }
    const oldBytes = JSON.stringify({ [session.id]: draft })
    writeFileSync(join(config, 'drafts.json'), oldBytes)
    assert.equal(await call(RPC_CHANNELS.drafts.GET, 'one', session.id), null)
    assert(!existsSync(join(dir, 'draft.json')))
    assert(!existsSync(join(config, 'drafts-backups')))
    checks.push('global-drafts-ignored')
    const blocked = await manager.createSession('one', { name: 'Invalid draft fixture' })
    const blockedPath = join(getSessionPath(root, blocked.id), 'draft.json')
    writeFileSync(blockedPath, '{bad')
    await assert.rejects(call(RPC_CHANNELS.drafts.GET, 'one', blocked.id))
    assert.equal(readFileSync(blockedPath, 'utf8'), '{bad')
    await manager.deleteSession(blocked.id)
    checks.push('invalid-draft-preserved')
    assert.deepEqual(await call(RPC_CHANNELS.drafts.GET_ALL, 'two'), {})
    await assert.rejects(call(RPC_CHANNELS.drafts.GET, 'two', session.id))
    checks.push('workspace-scoped-rpc')
    await call(RPC_CHANNELS.drafts.SET, 'one', session.id, { text: 'Session-owned draft' })
    assert.equal((await call(RPC_CHANNELS.drafts.GET, 'one', session.id) as { text: string }).text, 'Session-owned draft')
    const bundle = await manager.exportSession(session.id, 'one')
    assert(bundle?.files.some(file => file.relativePath === 'draft.json'))
    checks.push('session-draft-follows-export')
    await call(RPC_CHANNELS.drafts.DELETE, 'one', session.id)
    assert.equal(await call(RPC_CHANNELS.drafts.GET, 'one', session.id), null)
    assert.deepEqual(await call(RPC_CHANNELS.drafts.GET_ALL, 'one'), {})
    assert.equal(readFileSync(join(config, 'drafts.json'), 'utf8'), oldBytes)
    checks.push('cleared-draft-does-not-resurrect')
    await call(RPC_CHANNELS.drafts.SET, 'one', session.id, draft)
    assert.deepEqual(await call(RPC_CHANNELS.drafts.GET_ALL, 'one'), { [session.id]: draft })
    await manager.deleteSession(session.id)
    assert(!existsSync(dir))
    assert.deepEqual(await call(RPC_CHANNELS.drafts.GET_ALL, 'one'), {})
    await assert.rejects(call(RPC_CHANNELS.drafts.SET, 'one', session.id, draft))
    checks.push('deleted-session-cannot-be-recreated-by-draft-write')
    run.json('drafts.json', { checks, sessionId: session.id })
    run.complete(checks, ['live renderer composer hydration'])
  } finally { await manager.cleanup() }
})
