import type { Message, StoredAttachment } from '@phaneris/core/types'
import type { SendMessageOptions } from '@phaneris/shared/protocol'
import type { DurableRuntime, RuntimeScope, RuntimeInputReceipt } from '../durable-runtime/index.js'
import type { QueuedSessionInput } from './session-runtime-view.js'

export type SessionRecoverySnapshot = { revision: object; events: ReturnType<DurableRuntime['queries']['events']> }

/** Give the desktop event loop a turn between bounded SQLite/JSON batches.
 * Never combine pages from different database revisions. A concurrent commit
 * sends the caller back to its synchronous authoritative restore path. */
export async function readSessionRecoverySnapshot(runtime: DurableRuntime, scope: RuntimeScope): Promise<SessionRecoverySnapshot | undefined> {
  const { workspaceRootPath: root, sessionId } = scope
  const revision = runtime.queries.readRevision(root)
  const events: SessionRecoverySnapshot['events'] = []
  const limit = 256
  let afterSeq = 0
  for (;;) {
    const page = runtime.queries.events(root, { sessionId, afterSeq, limit })
    events.push(...page)
    if (page.length < limit) return { revision, events }
    const next = page.at(-1)?.seq
    if (next === undefined || next <= afterSeq) throw new Error('Session event cursor did not advance')
    afterSeq = next
    await new Promise<void>(resolve => setImmediate(resolve))
    if (runtime.queries.readRevision(root) !== revision) return undefined
  }
}

/** Compatibility storage supplies candidates; only Host decides whether they can be delivered. */
export function recoverSessionQueue(runtime: DurableRuntime, scope: RuntimeScope, messages: Message[],
  snapshot?: SessionRecoverySnapshot) {
  const possible = messages.filter(message => message.role === 'user'
    && (!message.delegationInput || message.delegationInput.submittedAt !== undefined)
    && message.inputReception?.disposition !== 'rejected'
    && (message.isQueued === true || message.inputReception?.disposition === 'unknown'
      || (message.inputReception?.disposition === 'saved' && (message.inputSource?.kind === 'direct_user'
        || message.inputSource?.kind === 'runtime_continuation' && message.inputSource.reason === 'context_handoff'))))
  if (!possible.length) return runtime.execution.recoverQueued(scope, [])

  // Share the synchronous restore read only for candidate discovery. The host
  // independently checks current dispatch receipts and consumption before enqueue.
  let events: ReturnType<DurableRuntime['queries']['events']> = []
  try {
    events = snapshot && snapshot.revision === runtime.queries.readRevision(scope.workspaceRootPath)
      ? snapshot.events : runtime.queries.events(scope.workspaceRootPath, { sessionId: scope.sessionId })
  } catch { /* Native input history remains usable during storage recovery. */ }
  const admissions = new Map(events
    .filter(event => event.type === 'user_input_admitted').map(event => {
      const payload = event.payload as { messageId: string; options?: SendMessageOptions; attachments?: StoredAttachment[] }
      return [payload.messageId, payload] as const
    }))
  const committedInputs = new Set(events.filter(event => event.type === 'user_message_committed')
    .map(event => (event.payload as { messageId: string }).messageId))
  const candidates = possible.filter(message => message.isQueued === true || message.inputReception?.disposition === 'unknown'
    || (admissions.has(message.id) && !committedInputs.has(message.id))).map(message => ({
    message: message.content, messageId: message.id, storedAttachments: message.attachments ?? admissions.get(message.id)?.attachments,
    options: admissions.get(message.id)?.options ?? (message.references ? { references: message.references, badges: message.badges,
      skillSlugs: message.skillSlugs, hidden: message.hidden } : message.hidden ? { hidden: true } : undefined),
    reception: message.inputReception as RuntimeInputReceipt | undefined,
  } satisfies QueuedSessionInput & { reception?: RuntimeInputReceipt }))
  if (!candidates.length) return runtime.execution.recoverQueued(scope, candidates)
  const byId = new Map(messages.map(message => [message.id, message]))
  const recovered = runtime.execution.recoverQueued(scope, candidates, inputId => {
    const input = byId.get(inputId)
    if (!input) return
    input.isQueued = false
    input.inputReception = { disposition: 'unknown', reason: 'delivery_unconfirmed_after_restart' }
  })
  if (recovered.held) {
    const id = `recovery-inputs:${scope.sessionId}`
    if (!messages.some(message => message.id === id)) messages.push({ id, role: 'warning', timestamp: Date.now(),
      content: 'Some inputs have uncertain delivery. Review their original messages and existing effects before continuing the affected work.' })
  }
  return recovered
}
