/** Server-owned connection settings for the optional decide tool. */

import { RPC_CHANNELS } from '@phaneris/shared/protocol'
import { isDecisionProviderId, type DecisionProviderId } from '@phaneris/shared/decisions/types'
import type { RpcServer } from '@phaneris/server-core/transport'
import type { HandlerDeps } from '../handler-deps'

export const HANDLED_CHANNELS = [
  RPC_CHANNELS.decisions.SET_SETTINGS,
  RPC_CHANNELS.decisions.GET_STATUS,
  RPC_CHANNELS.decisions.SET_API_KEY,
  RPC_CHANNELS.decisions.DELETE_API_KEY,
  RPC_CHANNELS.decisions.TEST,
  RPC_CHANNELS.decisions.PROBE_SERVER,
] as const

function assertProvider(provider: unknown): asserts provider is DecisionProviderId {
  if (!isDecisionProviderId(provider)) {
    throw new Error(`Invalid decision provider: ${String(provider)}`)
  }
}

export function registerDecisionsHandlers(server: RpcServer, deps: HandlerDeps): void {
  server.handle(RPC_CHANNELS.decisions.SET_SETTINGS, async (_ctx, patch: Record<string, unknown>) => {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new Error('Decision settings patch must be an object')
    }
    const { setDecideModelSettings } = await import('@phaneris/shared/config/storage')
    return setDecideModelSettings(patch)
  })

  server.handle(RPC_CHANNELS.decisions.GET_STATUS, async () => {
    const { getDecideModelStatus } = await import('@phaneris/shared/decisions')
    return getDecideModelStatus()
  })

  server.handle(RPC_CHANNELS.decisions.SET_API_KEY, async (_ctx, provider: string, apiKey: string) => {
    assertProvider(provider)
    if (typeof apiKey !== 'string' || !apiKey.trim()) {
      throw new Error('API key must not be empty')
    }
    const { getCredentialManager } = await import('@phaneris/shared/credentials')
    await getCredentialManager().setDecisionApiKey(provider, apiKey.trim())
  })

  server.handle(RPC_CHANNELS.decisions.DELETE_API_KEY, async (_ctx, provider: string) => {
    assertProvider(provider)
    const { getCredentialManager } = await import('@phaneris/shared/credentials')
    return getCredentialManager().deleteDecisionApiKey(provider)
  })

  // Local servers (Laya, custom): GET {baseUrl}/health so the Settings card can say whether
  // the server is up and which checkpoints it loaded. Never throws; no key is sent.
  server.handle(RPC_CHANNELS.decisions.PROBE_SERVER, async (_ctx, options?: { baseUrl?: string }) => {
    const { probeConfiguredDecisionServer } = await import('@phaneris/shared/decisions')
    return probeConfiguredDecisionServer(undefined, {
      baseUrlOverride: typeof options?.baseUrl === 'string' ? options.baseUrl : undefined,
    })
  })

  server.handle(RPC_CHANNELS.decisions.TEST, async (_ctx, options?: { settings?: Record<string, unknown>; apiKey?: string }) => {
    const { testDecisionConnection } = await import('@phaneris/shared/decisions')
    return testDecisionConnection({
      settings: options?.settings as import('@phaneris/shared/decisions').DecideModelSettingsPatch | undefined,
      apiKey: typeof options?.apiKey === 'string' ? options.apiKey : undefined,
    })
  })
}
