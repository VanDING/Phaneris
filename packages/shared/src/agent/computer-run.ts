import { canonicalToolArgsHash, durableToolOperationId } from '../durable-runtime/identity.ts'
import type {
  DurableToolExecutionIdentity,
  DurableToolPrepareRequest,
  DurableToolPrepareResponse,
} from '../durable-runtime/types.ts'
import { ACT, computerInput, type ComputerTurn, type ComputerPolicy } from './computer-use.ts'
import type { PiProxyToolResult } from './backend/pi/protocol.ts'

/** Per-run, single-use authority. Never serialized into a session or sent to Pi. */
export class ComputerRun {
  private approved?: { id: string; hash: string }
  private issued?: DurableToolPrepareResponse
  private claimed = false
  private closed = false
  private modelKey?: string
  private seen = new Set<string>()

  constructor(
    private readonly runId: string,
    private readonly turn: ComputerTurn,
  ) {}
  get grant() {
    return this.closed ? undefined : this.turn.grant
  }
  private valid() {
    return !this.closed && this.turn.available()
  }
  checkModel(runId: string, provider: string, model: string) {
    const key = JSON.stringify([provider, model])
    if (this.runId !== runId || !this.valid() || this.issued || (this.modelKey && key !== this.modelKey))
      throw new Error('Window observation expired or not yet committed.')
    this.modelKey = key
  }
  async describe(name: string, callId: string, args: unknown, modeVersion: number) {
    const input = computerInput(name, args, this.turn.grant)
    const id = durableToolOperationId(this.runId, callId)
    if (!this.valid() || !this.modelKey || !input || this.seen.has(id) || this.issued || this.approved) return
    const hash = canonicalToolArgsHash(name, args)
    this.seen.add(id)
    const facts = await this.turn.describe(input)
    if (!facts || !this.valid()) return
    const { target, role, effect } = facts
    const scope = ['fill', 'replace', 'append', 'navigate'].includes(effect)
    const policy: ComputerPolicy | undefined =
      'action' in input
        ? {
            ...facts,
            description: [target, facts.summary ?? effect, role, input.action].join(' · '),
            rememberKey: scope
              ? JSON.stringify(['computer', this.runId, modeVersion, target, effect, input.action])
              : undefined,
          }
        : undefined
    return {
      policy,
      bind: () => {
        if (!this.valid() || this.approved || this.issued || hash !== canonicalToolArgsHash(name, args)) return false
        this.approved = { id, hash }
        return true
      },
    }
  }
  preparedFor(req: DurableToolPrepareRequest) {
    return (
      this.valid() &&
      req.runOperationId === this.runId &&
      !this.issued &&
      this.approved?.id === durableToolOperationId(this.runId, req.providerToolCallId) &&
      this.approved.hash === canonicalToolArgsHash(req.toolName, req.args)
    )
  }
  commit(req: DurableToolPrepareRequest, response: DurableToolPrepareResponse) {
    if (
      !this.preparedFor(req) ||
      !response.created ||
      response.recoveryMode !== 'never_auto_retry' ||
      response.operationId !== this.approved?.id ||
      response.canonicalArgsHash !== this.approved.hash
    )
      throw new Error('Window dispatch is stale.')
    this.issued = response
    this.claimed = false
    this.approved = undefined
  }
  async execute(
    name: string,
    args: unknown,
    id: DurableToolExecutionIdentity,
    signal: AbortSignal,
  ): Promise<PiProxyToolResult> {
    const input = computerInput(name, args, this.turn.grant)
    if (
      !input ||
      !this.valid() ||
      this.claimed ||
      signal.aborted ||
      id.runOperationId !== this.runId ||
      this.issued?.operationId !== id.operationId ||
      this.issued.canonicalArgsHash !== canonicalToolArgsHash(name, args) ||
      this.issued.canonicalArgsHash !== id.canonicalArgsHash ||
      this.issued.idempotencyKey !== id.idempotencyKey
    )
      return { isError: true, content: 'Window action was not dispatched.' }
    this.claimed = true
    try {
      return await this.turn.run(input, id, signal)
    } catch {
      return {
        isError: true,
        content: 'Window operation interrupted.',
        ...(name === ACT ? { computerUnknown: true as const } : {}),
      }
    }
  }
  settle(id: string) {
    if (this.issued?.operationId !== id) return
    this.turn.settled?.(id)
    this.issued = undefined
  }
  close() {
    if (this.closed) return
    this.closed = true
    this.turn.close()
  }
}
