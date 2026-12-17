import { createBackendFromConnection, type BackendHostRuntimeContext, type CoreBackendConfig } from '@phaneris/shared/agent/backend'
import { getLlmConnections } from '@phaneris/shared/config'
import { validateCallLlmSettings } from '@phaneris/shared/config/llm-connections'
import { PiRuntimeDriver, type bindPiRuntime } from './pi-driver'

/** A separate credential owner, with no visible session, parent history or
 * registered callbacks. Its model requests still use the parent's accounting. */
export function createCallLlmDispatcher(options: {
  workspace: CoreBackendConfig['workspace']
  sessionId: string
  hostRuntime: BackendHostRuntimeContext
  runtime: ReturnType<typeof bindPiRuntime>
  retain: (driver: PiRuntimeDriver) => () => Promise<void>
}): NonNullable<CoreBackendConfig['queryCallLlmConnection']> {
  return async (slug, request, signal) => {
    signal?.throwIfAborted()
    const target = validateCallLlmSettings({ connectionSlug: slug, model: request.model }, getLlmConnections())
    if (!target) throw new Error('A global call_llm connection and model are required.')
    const auxiliary = new PiRuntimeDriver(createBackendFromConnection(slug, {
      workspace: options.workspace, model: target.model, miniModel: target.model,
      utilitySessionId: options.sessionId, isHeadless: true, skipConfigWatcher: true,
      ...options.runtime,
    }, options.hostRuntime))
    const release = options.retain(auxiliary)
    try {
      const ready = await auxiliary.controls.postInit()
      if (ready.authWarning || !ready.authInjected) throw new Error(ready.authWarning || 'Cannot authenticate the global call_llm connection.')
      if (!auxiliary.controls.queryLlm) throw new Error('This connection cannot run call_llm.')
      return await auxiliary.controls.queryLlm({ ...request, model: target.model, exactModel: true }, signal)
    } finally { await release() }
  }
}
