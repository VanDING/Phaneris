/**
 * Registry.allowPendingSender — branches on the pending entry's `reason`.
 * Regression for PR #348 review item "Block #5: pending requests conflate
 * workspace-owner rejects and binding allow-list rejects".
 *
 * Rules under test:
 *  - 'not-owner' reject → adds to platform owners
 *  - 'not-on-binding-allowlist' reject → appends to binding's
 *    allowedSenderIds, does NOT touch workspace owners
 *  - Stale binding (deleted between reject and Allow) → throws and
 *    auto-dismisses the pending entry
 *  - Promotion to owner via 'not-owner' clears all pending rows for
 *    that sender (binding rows are superseded by inherit)
 */

import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { CredentialManager } from '@phaneris/shared/credentials'
import type { ISessionManager } from '@phaneris/server-core/handlers'
import { MessagingGatewayRegistry } from '../registry'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'reg-allow-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function stubSessionManager(): ISessionManager {
  return { setAutomationBinder: () => {} } as unknown as ISessionManager
}

function stubCredentialManager(): CredentialManager {
  return {
    get: async () => null,
    set: async () => {},
    delete: async () => {},
  } as unknown as CredentialManager
}

function makeRegistry() {
  const registry = new MessagingGatewayRegistry({
    sessionManager: stubSessionManager(),
    credentialManager: stubCredentialManager(),
    getMessagingDir: (workspaceId: string) =>
      join(dir, 'workspaces', workspaceId, 'messaging'),
    whatsapp: { workerEntry: '/dev/null' },
  })
  return { registry, workspaceId: 'ws-test' }
}

// Tests reach into the registry's private workspace map. The shape is
// stable enough that a loose `any` for the gateway is acceptable here —
// trying to spell out the full type pulls in BindingStore / PendingStore
// transitively via ReturnType<...>, which TS rejects as circular.
function getInternalState(registry: MessagingGatewayRegistry, workspaceId: string): any {
  const r = registry as any
  return r.workspaces.get(workspaceId) ?? r.bootstrapWorkspace(workspaceId)
}

describe('MessagingGatewayRegistry.allowPendingSender — reason branching', () => {
  it("'not-owner' reject is promoted to platform owner", () => {
    const { registry, workspaceId } = makeRegistry()
    const state = getInternalState(registry, workspaceId)!
    state.gateway.getPendingStore().recordRejection({
      platform: 'telegram',
      senderId: 'stranger',
      senderName: 'Bob',
      reason: 'not-owner',
    })

    const result = registry.allowPendingSender(workspaceId, 'telegram', 'stranger', { reason: 'not-owner' })

    expect(result.owners.some((o: { userId: string }) => o.userId === 'stranger')).toBe(true)
    // Pending row is dismissed.
    const pending = state.gateway.getPendingStore().list('telegram')
    expect(pending.find((p: { userId: string }) => p.userId === 'stranger')).toBeUndefined()
  })

  it("promotes a rejected WeCom group sender to a WeCom owner", () => {
    const { registry, workspaceId } = makeRegistry()
    const state = getInternalState(registry, workspaceId)!
    state.gateway.getPendingStore().recordRejection({
      platform: 'wecom',
      senderId: 'wecom-user-2',
      senderName: 'Group Member',
      reason: 'not-owner',
      channelId: 'group-1',
    })

    const result = registry.allowPendingSender(workspaceId, 'wecom', 'wecom-user-2', { reason: 'not-owner' })

    expect(result.owners).toEqual([
      expect.objectContaining({ userId: 'wecom-user-2', displayName: 'Group Member' }),
    ])
    expect(registry.getPlatformOwners(workspaceId, 'wecom')).toEqual(result.owners)
    expect(state.gateway.getPendingStore().list('wecom')).toHaveLength(0)
  })

  it("'not-on-binding-allowlist' reject appends to binding allow-list, NOT workspace owners", () => {
    const { registry, workspaceId } = makeRegistry()
    const state = getInternalState(registry, workspaceId)!
    const store = state.gateway.getBindingStore()
    const binding = store.bind('ws-test', 'sess-A', 'telegram', 'chat-A', undefined, {
      accessMode: 'allow-list',
      allowedSenderIds: ['alice'],
    })
    state.gateway.getPendingStore().recordRejection({
      platform: 'telegram',
      senderId: 'bob',
      senderName: 'Bob',
      reason: 'not-on-binding-allowlist',
      bindingId: binding.id,
      sessionId: binding.sessionId,
    })

    const result = registry.allowPendingSender(workspaceId, 'telegram', 'bob', {
      reason: 'not-on-binding-allowlist',
      bindingId: binding.id,
    })

    // Workspace owners list is untouched.
    expect(result.owners.find((o: { userId: string }) => o.userId === 'bob')).toBeUndefined()
    expect(registry.getPlatformOwners(workspaceId, 'telegram')).toHaveLength(0)
    // Binding's allow-list now includes bob.
    const reloaded = store.getAll().find((x: { id: string }) => x.id === binding.id)!
    expect(reloaded.config.accessMode).toBe('allow-list')
    expect(reloaded.config.allowedSenderIds).toContain('bob')
    expect(reloaded.config.allowedSenderIds).toContain('alice')
    expect(result.bindingId).toBe(binding.id)
  })

  it("'not-on-binding-allowlist' with stale binding dismisses pending and throws", () => {
    const { registry, workspaceId } = makeRegistry()
    const state = getInternalState(registry, workspaceId)!
    state.gateway.getPendingStore().recordRejection({
      platform: 'telegram',
      senderId: 'bob',
      reason: 'not-on-binding-allowlist',
      bindingId: 'binding-that-no-longer-exists',
    })

    expect(() =>
      registry.allowPendingSender(workspaceId, 'telegram', 'bob', {
        reason: 'not-on-binding-allowlist',
        bindingId: 'binding-that-no-longer-exists',
      }),
    ).toThrow(/Binding no longer exists/)

    // Pending entry was auto-dismissed.
    const pending = state.gateway.getPendingStore().list('telegram')
    expect(pending).toHaveLength(0)
  })

  it("keeps explicit binding decisions independent of owner approval", () => {
    const { registry, workspaceId } = makeRegistry()
    const state = getInternalState(registry, workspaceId)!
    const store = state.gateway.getBindingStore()
    const binding = store.bind('ws-test', 'sess-A', 'telegram', 'chat-A', undefined, {
      accessMode: 'allow-list',
      allowedSenderIds: ['alice'],
    })
    // Bob has TWO pending rows: one workspace-level, one binding-level.
    state.gateway.getPendingStore().recordRejection({
      platform: 'telegram',
      senderId: 'bob',
      reason: 'not-owner',
    })
    state.gateway.getPendingStore().recordRejection({
      platform: 'telegram',
      senderId: 'bob',
      reason: 'not-on-binding-allowlist',
      bindingId: binding.id,
    })
    expect(state.gateway.getPendingStore().list('telegram')).toHaveLength(2)

    // A stale client must not promote the first request on the list.
    expect(() => registry.allowPendingSender(workspaceId, 'telegram', 'bob', undefined as never)).toThrow('scope')
    expect(registry.getPlatformOwners(workspaceId, 'telegram')).toEqual([])
    registry.allowPendingSender(workspaceId, 'telegram', 'bob', { reason: 'not-owner' })

    expect(state.gateway.getPendingStore().list('telegram')).toMatchObject([
      { userId: 'bob', reason: 'not-on-binding-allowlist', bindingId: binding.id },
    ])
  })

  it('dismiss targets one exact request for a sender with multiple bindings', () => {
    const { registry, workspaceId } = makeRegistry()
    const pending = getInternalState(registry, workspaceId)!.gateway.getPendingStore()
    for (const bindingId of ['a', 'b']) {
      pending.recordRejection({ platform: 'telegram', senderId: 'bob', reason: 'not-on-binding-allowlist', bindingId })
    }
    expect(registry.dismissPendingSender(workspaceId, 'telegram', 'bob', {
      reason: 'not-on-binding-allowlist', bindingId: 'b',
    })).toBe(true)
    expect(pending.list('telegram')).toMatchObject([{ userId: 'bob', bindingId: 'a' }])
  })

  it('refuses promotion for unknown sender (not in pending)', () => {
    const { registry, workspaceId } = makeRegistry()
    expect(() =>
      registry.allowPendingSender(workspaceId, 'telegram', 'never-attempted', { reason: 'not-owner' }),
    ).toThrow(/not found/)
  })
})
