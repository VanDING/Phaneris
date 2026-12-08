import type { ElectronAPI, TransportConnectionState } from '../../shared/types'

const DEFAULT_TIMEOUT_MS = 12_000

function formatTransportFailure(state: TransportConnectionState): string {
  if (state.lastError?.message) return state.lastError.message
  if (state.lastClose?.code != null) {
    const reason = state.lastClose.reason ? ` (${state.lastClose.reason})` : ''
    return `Connection closed (${state.lastClose.code})${reason}`
  }
  return 'Connection failed'
}

export async function waitForTransportConnected(
  api: Pick<ElectronAPI, 'getTransportConnectionState' | 'onTransportConnectionStateChanged'>,
  options?: { timeoutMs?: number },
): Promise<TransportConnectionState> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS
  return await new Promise<TransportConnectionState>((resolve, reject) => {
    let settled = false
    let unsubscribe: (() => void) | undefined
    let latestEventTime = -Infinity
    const timeout = setTimeout(() => {
      if (finish()) reject(new Error(`Timed out waiting for workspace connection after ${timeoutMs}ms`))
    }, timeoutMs)

    function finish(): boolean {
      if (settled) return false
      settled = true
      clearTimeout(timeout)
      unsubscribe?.()
      return true
    }

    function inspect(state: TransportConnectionState) {
      if (state.status === 'connected' && finish()) resolve(state)
      if (state.status === 'failed' && finish()) reject(new Error(formatTransportFailure(state)))
    }

    const stop = api.onTransportConnectionStateChanged(state => {
      latestEventTime = state.updatedAt
      inspect(state)
    })
    if (settled) {
      stop()
      return
    }
    unsubscribe = stop
    void api.getTransportConnectionState().then(state => {
      if (state.updatedAt >= latestEventTime) inspect(state)
    }, error => {
      if (finish()) reject(error)
    })
  })
}
