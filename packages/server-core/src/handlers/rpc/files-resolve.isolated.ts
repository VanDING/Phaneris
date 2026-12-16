import { afterAll, beforeAll, expect, it, mock } from 'bun:test'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RPC_CHANNELS } from '@phaneris/shared/protocol'
import type { HandlerFn, RpcServer } from '../../transport'
import type { HandlerDeps } from '../handler-deps'
import { registerFilesHandlers } from './files'

let root: string
const selection = await import('@phaneris/shared/config/workspace-selection')
mock.module('@phaneris/shared/config/workspace-selection', () => ({ ...selection,
  getWorkspaceByNameOrId: (id: string) => id === 'file-rpc-workspace'
    ? { id, name: 'File RPC workspace', rootPath: root, createdAt: 1 } : null,
}))
beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'craft-file-rpc-')))
  await writeFile(join(root, '报告.md'), 'session file')
})
afterAll(() => rm(root, { recursive: true, force: true }))

it('resolves conversation links in that session directory and rejects other workspace sessions', async () => {
  const handlers = new Map<string, HandlerFn>()
  let queriedSession: string | undefined
  registerFilesHandlers({
    handle: (channel, handler) => { handlers.set(channel, handler) },
    push() {},
    async invokeClient() { return undefined },
    hasClientCapability() { return false },
    findClientsWithCapability() { return [] },
  } satisfies RpcServer, {
    sessionManager: {
      waitForInit: async () => {},
      getSessionLocation: (sessionId: string) => {
        queriedSession = sessionId
        if (sessionId === 'current') return { workspaceId: 'file-rpc-workspace', workingDirectory: root }
        if (sessionId === 'foreign') return { workspaceId: 'other-workspace', workingDirectory: root }
        return undefined
      },
    },
  } as unknown as HandlerDeps)
  const resolve = handlers.get(RPC_CHANNELS.file.RESOLVE)!
  const ctx = { webContentsId: 1, clientId: 'test', workspaceId: 'file-rpc-workspace' }
  const target = await resolve(ctx, '报告.md', 'current')
  expect(target).toMatchObject({ path: join(root, '报告.md'), type: 'file' })
  expect(queriedSession).toBe('current')
  await expect(resolve(ctx, '报告.md', 'foreign')).rejects.toThrow('current workspace')
  await expect(resolve(ctx, '报告.md', 'missing')).rejects.toThrow('current workspace')
})
