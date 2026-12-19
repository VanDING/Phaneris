/**
 * M-1: session→workspace ownership enforcement at the RPC layer.
 *
 * Every sessions:* handler that takes a sessionId must reject access when the
 * calling client's claimed workspace (ctx.workspaceId) does not match the
 * session's workspace, and must validate the sessionId format first. Clients
 * without a claimed workspace (null) keep the previous behavior.
 */

import { describe, expect, it } from 'bun:test'
import { RPC_CHANNELS } from '@phaneris/shared/protocol'
import type { HandlerFn, RequestContext, RpcServer } from '../../transport/types'
import type { ISessionManager } from '../session-manager-interface'
import type { PlatformServices } from '../../runtime/platform'
import type { IOAuthFlowStore } from '../oauth-flow-store-interface'
import { registerSessionsHandlers } from './sessions'

const NOOP_LOGGER = {
  info() {},
  warn() {},
  error() {},
  debug() {},
}

const SESSIONS = [
  { id: 'session-a', workspaceId: 'ws-1', messages: [] },
  { id: 'session-b', workspaceId: 'ws-2' },
]

function createHarness() {
  const handlers = new Map<string, HandlerFn>()

  const server: RpcServer = {
    handle(channel, handler) {
      handlers.set(channel, handler)
    },
    push() {},
    async invokeClient() {
      return undefined
    },
    hasClientCapability() { return false },
    findClientsWithCapability() { return [] },
  }

  const base = {
    getSessions: () => SESSIONS,
    getSessionWorkspaceId: (id: string) => SESSIONS.find(session => session.id === id)?.workspaceId ?? null,
    getSession: async (id: string) => SESSIONS.find(s => s.id === id) ?? null,
    getSessionPath: (id: string) => (SESSIONS.some(s => s.id === id) ? `/sessions/${id}` : null),
    getRecoveryEvidence: (sessionId: string, toolOperationId: string) => ({ sessionId, toolOperationId }),
    reconcileTool: (request: unknown) => request,
    queryAndReconcileTool: (sessionId: string, toolOperationId: string, actor: unknown) => ({ sessionId, toolOperationId, actor }),
    reconcileModel: (request: unknown) => request,
    waitForInit: async () => {},
  }

  // Any other ISessionManager method the handlers could reach (deleteSession,
  // sendMessage, …) must never be invoked in the rejection tests — if one IS
  // reached, the ownership guard regressed and the proxy fails loudly.
  const sessionManager = new Proxy(base, {
    get(target, prop, receiver) {
      if (Reflect.has(target, prop)) return Reflect.get(target, prop, receiver)
      return () => {
        throw new Error(`Unexpected sessionManager.${String(prop)} call — ownership guard did not reject`)
      }
    },
  }) as unknown as ISessionManager

  registerSessionsHandlers(server, {
    sessionManager,
    platform: {
      appRootPath: '/app',
      resourcesPath: '/res',
      isPackaged: false,
      appVersion: 'test',
      // Unused by the handlers under test; shape only.
      imageProcessor: {} as unknown as PlatformServices['imageProcessor'],
      logger: NOOP_LOGGER,
      isDebugMode: false,
    },
    oauthFlowStore: {} as unknown as IOAuthFlowStore,
  })

  const getMessages = handlers.get(RPC_CHANNELS.sessions.READ_MESSAGES)
  const getRecoveryEvidence = handlers.get(RPC_CHANNELS.sessions.GET_RECOVERY_EVIDENCE)
  const reconcileTool = handlers.get(RPC_CHANNELS.sessions.RECONCILE_TOOL)
  const queryReconcileTool = handlers.get(RPC_CHANNELS.sessions.QUERY_RECONCILE_TOOL)
  const reconcileModel = handlers.get(RPC_CHANNELS.sessions.RECONCILE_MODEL)
  const sendMessage = handlers.get(RPC_CHANNELS.sessions.SEND_MESSAGE)
  const deleteSession = handlers.get(RPC_CHANNELS.sessions.DELETE)
  const command = handlers.get(RPC_CHANNELS.sessions.COMMAND)
  const getFiles = handlers.get(RPC_CHANNELS.sessions.GET_FILES)
  const setNotes = handlers.get(RPC_CHANNELS.sessions.SET_NOTES)
  const exportSession = handlers.get(RPC_CHANNELS.sessions.EXPORT)

  return { getMessages, getRecoveryEvidence, reconcileTool, queryReconcileTool, reconcileModel, sendMessage, deleteSession, command, getFiles, setNotes, exportSession }
}

function ctx(workspaceId: string | null): RequestContext {
  return { clientId: 'client-1', workspaceId, webContentsId: 1 }
}

describe('sessions RPC workspace ownership (M-1)', () => {
  it('allows access to sessions in the calling client workspace', async () => {
    const { getMessages, getRecoveryEvidence, reconcileTool, queryReconcileTool, reconcileModel, getFiles } = createHarness()

    await expect(getMessages!(ctx('ws-1'), 'session-a')).resolves.toMatchObject({ format: 'session-jsonl-v1' })
    await expect(getRecoveryEvidence!(ctx('ws-1'), 'session-a', 'tool-op-1')).resolves.toEqual({
      sessionId: 'session-a',
      toolOperationId: 'tool-op-1',
    })
    await expect(reconcileTool!(ctx('ws-1'), 'session-a', {
      toolOperationId: 'tool-op-1',
      decision: 'manual_abandon',
      reason: 'Operator accepts uncertainty',
      evidence: [],
      actor: { type: 'administrator', id: 'forged' },
    })).resolves.toMatchObject({
      sessionId: 'session-a',
      actor: { type: 'user', id: 'client-1' },
    })
    await expect(queryReconcileTool!(ctx('ws-1'), 'session-a', 'tool-op-1')).resolves.toEqual({
      sessionId: 'session-a',
      toolOperationId: 'tool-op-1',
      actor: { type: 'user', id: 'client-1' },
    })
    await expect(reconcileModel!(ctx('ws-1'), 'session-a', {
      modelOperationId: 'model-op-1', decision: 'manual_abandon', reason: 'acknowledged', evidence: [],
      actor: { type: 'administrator', id: 'forged' },
    })).resolves.toMatchObject({ sessionId: 'session-a', actor: { type: 'user', id: 'client-1' } })
    // GET_FILES reaches scanSessionDirectory('/sessions/session-a') which
    // does not exist → caught → empty tree.
    await expect(getFiles!(ctx('ws-1'), 'session-a')).resolves.toEqual([])
  })

  it('rejects access to sessions in another workspace', async () => {
    const { getMessages, getRecoveryEvidence, reconcileTool, queryReconcileTool, reconcileModel, sendMessage, deleteSession, command, setNotes, exportSession } = createHarness()

    await expect(getMessages!(ctx('ws-1'), 'session-b')).rejects.toThrow(/does not belong to workspace ws-1/)
    await expect(getRecoveryEvidence!(ctx('ws-1'), 'session-b', 'tool-op-1')).rejects.toThrow(/does not belong to workspace ws-1/)
    await expect(reconcileTool!(ctx('ws-1'), 'session-b', {})).rejects.toThrow(/does not belong to workspace ws-1/)
    await expect(queryReconcileTool!(ctx('ws-1'), 'session-b', 'tool-op-1')).rejects.toThrow(/does not belong to workspace ws-1/)
    await expect(reconcileModel!(ctx('ws-1'), 'session-b', {})).rejects.toThrow(/does not belong to workspace ws-1/)
    await expect(sendMessage!(ctx('ws-1'), 'session-b', 'hello')).rejects.toThrow(/does not belong to workspace ws-1/)
    await expect(deleteSession!(ctx('ws-1'), 'session-b')).rejects.toThrow(/does not belong to workspace ws-1/)
    await expect(command!(ctx('ws-1'), 'session-b', { type: 'flag' })).rejects.toThrow(/does not belong to workspace ws-1/)
    await expect(setNotes!(ctx('ws-1'), 'session-b', 'notes')).rejects.toThrow(/does not belong to workspace ws-1/)
    await expect(exportSession!(ctx('ws-1'), 'session-b')).rejects.toThrow(/does not belong to workspace ws-1/)
  })

  it('denies access when the client has no claimed workspace', async () => {
    const { getMessages } = createHarness()

    await expect(getMessages!(ctx(null), 'session-b')).rejects.toThrow(/bound workspace/)
  })

  it('rejects path-traversal session ids before use', async () => {
    const { getMessages, deleteSession } = createHarness()

    await expect(getMessages!(ctx('ws-1'), '../../etc/passwd')).rejects.toThrow(/path traversal/)
    await expect(deleteSession!(ctx(null), '../../etc/passwd')).rejects.toThrow(/path traversal/)
  })
})
