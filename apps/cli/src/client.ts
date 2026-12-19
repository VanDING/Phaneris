/**
 * CliRpcClient — Minimal WebSocket RPC client for CLI usage.
 *
 * Minimal session transport. The CLI may resume an active command with the
 * server's retained event sequence.
 */

import {
  PROTOCOL_VERSION,
  isCurrentHandshakeAck,
  type MessageEnvelope,
  type RpcResult,
} from '@phaneris/shared/protocol'
import {
  serializeEnvelope,
  deserializeEnvelope,
  RpcRequestExchange,
} from '@phaneris/server-core/transport'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CliClientOptions {
  token?: string
  workspaceId?: string
  requestTimeout?: number
  connectTimeout?: number
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

export class CliRpcClient {
  private ws: WebSocket | null = null
  private exchange = new RpcRequestExchange()
  private listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  private _clientId: string | null = null
  private _connected = false
  private _destroyed = false
  private lastSeq = 0
  private resumed = false

  private readonly url: string
  private readonly token: string | undefined
  private readonly workspaceId: string | undefined
  private readonly requestTimeout: number
  private readonly connectTimeout: number

  constructor(url: string, opts?: CliClientOptions) {
    this.url = url
    this.token = opts?.token
    this.workspaceId = opts?.workspaceId
    this.requestTimeout = opts?.requestTimeout ?? 10_000
    this.connectTimeout = opts?.connectTimeout ?? 10_000
  }

  /** Connect to the server and complete the handshake. Returns the assigned clientId. */
  async connect(resume = false): Promise<string> {
    if (this._destroyed) throw new Error('Client destroyed')

    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Connection timeout (${this.connectTimeout}ms)`))
        this.ws?.close()
      }, this.connectTimeout)

      this.ws = new WebSocket(this.url)

      this.ws.onopen = () => {
        const handshake: MessageEnvelope = {
          id: crypto.randomUUID(),
          type: 'handshake',
          protocolVersion: PROTOCOL_VERSION,
          workspaceId: this.workspaceId,
          token: this.token,
          ...(resume && this._clientId ? { reconnectClientId: this._clientId, lastSeq: this.lastSeq } : {}),
        }
        this.ws!.send(serializeEnvelope(handshake))
      }

      this.ws.onmessage = (event) => {
        const raw = typeof event.data === 'string' ? event.data : String(event.data)
        let envelope: MessageEnvelope
        try {
          envelope = deserializeEnvelope(raw)
        } catch {
          return
        }

        if (envelope.type === 'handshake_ack') {
          clearTimeout(timer)
          if (!isCurrentHandshakeAck(envelope)) {
            this.ws?.close(4004, 'Incompatible server protocol')
            reject(Object.assign(new Error('Incompatible server protocol'), { code: 'PROTOCOL_VERSION_UNSUPPORTED' }))
            return
          }
          this.resumed = envelope.reconnected === true && envelope.stale !== true
          if (!this.resumed) this.lastSeq = 0
          this._clientId = envelope.clientId
          this._connected = true
          // Switch to normal message handler
          this.ws!.onmessage = (e) => {
            this.onMessage(typeof e.data === 'string' ? e.data : String(e.data))
          }
          resolve(this._clientId!)
        } else if (envelope.type === 'error') {
          clearTimeout(timer)
          const err = new Error(envelope.error?.message ?? 'Connection rejected')
          ;(err as Error & { code?: string; data?: unknown }).code = envelope.error?.code
          reject(err)
        }
      }

      this.ws.onerror = () => {
        if (!this._connected) {
          clearTimeout(timer)
          reject(new Error('WebSocket connection error'))
        }
      }

      this.ws.onclose = () => {
        if (!this._connected) {
          clearTimeout(timer)
          reject(new Error('WebSocket closed before handshake'))
        }
        this._connected = false
        this.exchange.disconnect(() => new Error('Disconnected'))
      }
    })
  }

  async resume(): Promise<boolean> {
    await this.connect(true)
    return this.resumed
  }

  /** Send an RPC request and await the response. */
  async invoke<Channel extends string>(channel: Channel, ...args: unknown[]): Promise<RpcResult<Channel>> {
    if (!this._connected || !this.ws) {
      throw new Error(`Not connected (channel: ${channel})`)
    }

    return this.exchange.request(channel, args, { timeoutMs: this.requestTimeout,
      write: wire => { this.ws!.send(wire) } })
  }

  /** Subscribe to push events on a channel. Returns an unsubscribe function. */
  on(channel: string, callback: (...args: unknown[]) => void): () => void {
    let set = this.listeners.get(channel)
    if (!set) {
      set = new Set()
      this.listeners.set(channel, set)
    }
    set.add(callback)

    return () => {
      set!.delete(callback)
      if (set!.size === 0) this.listeners.delete(channel)
    }
  }

  /** Close the connection and reject all pending requests. */
  destroy(): void {
    this._destroyed = true
    this.exchange.disconnect(() => new Error('Client destroyed'))
    this.ws?.close()
    this.ws = null
    this._connected = false
  }

  get isConnected(): boolean {
    return this._connected
  }

  get clientId(): string | null {
    return this._clientId
  }

  // -------------------------------------------------------------------------
  // Internal message routing
  // -------------------------------------------------------------------------

  private onMessage(raw: string): void {
    let envelope: MessageEnvelope
    try {
      envelope = deserializeEnvelope(raw)
    } catch {
      return
    }

    switch (envelope.type) {
      case 'response': {
        this.exchange.accept(envelope)
        break
      }

      case 'event': {
        if (envelope.seq !== undefined) {
          if (envelope.seq <= this.lastSeq) return
          this.lastSeq = envelope.seq
        }
        if (envelope.channel) {
          const set = this.listeners.get(envelope.channel)
          if (set) {
            for (const cb of set) {
              try {
                cb(...(envelope.args ?? []))
              } catch {
                // Listener errors shouldn't break the client
              }
            }
          }
        }
        break
      }
    }
  }
}
