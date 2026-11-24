/**
 * Router — routes inbound messages from platform adapters to sessions.
 *
 * Looks up the ChannelBinding for (platform, channelId).
 * If found → access-control gate, then resolves any `IncomingAttachment.localPath`
 * entries to `FileAttachment`s via `readFileAttachment()` and forwards to
 * SessionManager.
 * If not found → delegates to Commands for /bind, /new, etc. (Commands
 * applies its own pre-binding access gate.)
 */

import type { ISessionManager } from '@phaneris/server-core/handlers'
import { readFileAttachment } from '@phaneris/shared/utils'
import type { FileAttachment } from '@phaneris/shared/protocol'
import {
  evaluateBindingAccess,
  executeRejection,
  type AccessRejectReason,
} from './access-control'
import type { BindingStore } from './binding-store'
import type { Commands } from './commands'
import type { PendingSendersStore } from './pending-senders'
import type {
  IncomingMessage,
  MessagingConfig,
  MessagingLogger,
  PlatformAdapter,
} from './types'

const NOOP_LOGGER: MessagingLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => NOOP_LOGGER,
}

export interface RouterDeps {
  /** Reads the workspace's current MessagingConfig. Called per-message
   *  so config edits take effect without restart. */
  getWorkspaceConfig: () => MessagingConfig
  /** Optional pending-senders store; rejected attempts are recorded here so
   *  the Settings UI can surface them with one-click "Allow" buttons. */
  pendingStore?: PendingSendersStore
  replayPending?: (adapter: PlatformAdapter, binding: import('./types').ChannelBinding) => Promise<void>
}

export class Router {
  private readonly deps: RouterDeps
  private readonly recentRejectReplies = new Map<string, number>()

  constructor(
    private readonly sessionManager: ISessionManager,
    private readonly bindingStore: BindingStore,
    private readonly commands: Commands,
    private readonly log: MessagingLogger = NOOP_LOGGER,
    deps: RouterDeps = { getWorkspaceConfig: () => ({ enabled: false, platforms: {} }) },
  ) {
    this.deps = deps
  }

  async route(adapter: PlatformAdapter, msg: IncomingMessage): Promise<void> {
    // Threads (Telegram supergroup forum topics) participate in the binding
    // lookup key, so two topics in the same supergroup route to different
    // sessions even though they share `chat.id`.
    const binding = this.bindingStore.findByChannel(msg.platform, msg.channelId, msg.threadId)

    if (binding) {
      const verdict = evaluateBindingAccess({
        msg,
        workspaceConfig: this.deps.getWorkspaceConfig(),
        binding,
      })
      if (!verdict.allow) {
        await this.handleReject(adapter, msg, verdict.reason, {
          bindingId: binding.id,
          sessionId: binding.sessionId,
        })
        return
      }

      if (/^\s*\/pending(?:@\w+)?\s*$/i.test(msg.text) && this.deps.replayPending) {
        await this.deps.replayPending(adapter, binding)
        return
      }
      const reply = /^\s*\/(answer|skip)(?:@\w+)?\s+(\S+)(?:\s+([\s\S]*))?\s*$/i.exec(msg.text)
      if (reply) {
        const [, action, requestId, text = ''] = reply
        const request = this.sessionManager.getPendingInputRequests(binding.sessionId)
          .find(event => event.type === 'ask_user_request' && event.request.requestId === requestId)
        const cancelled = action.toLowerCase() === 'skip'
        let response = 'This question is no longer pending.'
        if (request?.type === 'ask_user_request') {
          const values = text.split(/\r?\n/).map(value => value.trim())
          if (!cancelled && (values.length !== request.request.questions.length || values.some(value => !value))) {
            response = `Provide one answer per question on separate lines, or send /skip ${requestId}.`
          } else {
            const answers = []
            for (const [index, question] of request.request.questions.entries()) {
              if (cancelled) break
              const value = values[index]!
              const selected = question.options?.find(option => option.label === value)
              const numbers = !selected && question.options?.length && /^#(\d+(?:\s*,\s*\d+)*)$/.exec(value)
              if (numbers) {
                const choices = [...new Set(numbers[1]!.split(',').map(number => Number(number.trim())))]
                const labels = choices.flatMap(number => {
                  const option = question.options?.[number - 1]
                  return option ? [option.label] : []
                })
                if (labels.length !== choices.length || labels.length > 1 && !question.multiSelect) break
                answers.push({ id: question.id, selected: labels })
              } else {
                answers.push({ id: question.id, selected: selected ? [selected.label] : [], ...(selected ? {} : { custom: value }) })
              }
            }
            if (!cancelled && answers.length !== request.request.questions.length) {
              response = 'Use an offered option number and select multiple options only when the question allows it.'
            } else if (this.sessionManager.respondToAskUser(binding.sessionId, requestId!, { answers, cancelled })) {
              response = cancelled ? 'Question skipped.' : 'Answer delivered.'
            }
          }
        }
        await adapter.sendText(msg.channelId, response, { threadId: msg.threadId })
        return
      }

      try {
        const fileAttachments = this.resolveAttachments(msg)
        this.log.info('routing inbound chat message to session', {
          event: 'message_routed',
          platform: msg.platform,
          channelId: msg.channelId,
          threadId: msg.threadId,
          sessionId: binding.sessionId,
          bindingId: binding.id,
          attachmentCount: fileAttachments?.length ?? 0,
        })
        await this.sessionManager.submitInput(binding.sessionId, { text: msg.text, attachments: fileAttachments,
          clientInputId: JSON.stringify([msg.platform, binding.id, msg.channelId, msg.threadId, msg.senderId, msg.messageId]) },
          { kind: 'direct_user', channel: 'messaging' }).accepted
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Unknown error'
        this.log.error('failed to route inbound chat message', {
          event: 'message_route_failed',
          platform: msg.platform,
          channelId: msg.channelId,
          threadId: msg.threadId,
          sessionId: binding.sessionId,
          bindingId: binding.id,
          error: err,
        })
        await adapter.sendText(
          msg.channelId,
          `Failed to send message to session: ${errorMsg}`,
          { threadId: msg.threadId },
        )
      }
      return
    }

    this.log.info('routing inbound chat message to command handler', {
      event: 'message_unbound',
      platform: msg.platform,
      channelId: msg.channelId,
      threadId: msg.threadId,
      messageId: msg.messageId,
    })
    await this.commands.handle(adapter, msg)
  }

  /**
   * Common reject path for both bound (this file) and pre-binding (Commands)
   * gating. Delegates to the shared `executeRejection` so text and button
   * paths behave identically.
   */
  async handleReject(
    adapter: PlatformAdapter,
    msg: IncomingMessage,
    reason: AccessRejectReason,
    extra?: { bindingId?: string; sessionId?: string },
  ): Promise<void> {
    await executeRejection(
      adapter,
      msg,
      reason,
      {
        recentRejectReplies: this.recentRejectReplies,
        ...(this.deps.pendingStore ? { pendingStore: this.deps.pendingStore } : {}),
      },
      this.log,
      extra,
    )
  }

  /**
   * Convert adapter-emitted `IncomingAttachment[]` into the session's
   * `FileAttachment[]` shape. Adapters that download the blob to disk
   * populate `localPath`; we wrap it with `readFileAttachment()` which
   * handles image→base64 / pdf→base64 / text→utf-8 encoding.
   *
   * Attachments without a `localPath`, or whose file can't be read, are
   * silently skipped — the upstream adapter already logged/notified on
   * download failure, so re-surfacing here would double up.
   */
  private resolveAttachments(msg: IncomingMessage): FileAttachment[] | undefined {
    if (!msg.attachments?.length) return undefined
    const built: FileAttachment[] = []
    for (const a of msg.attachments) {
      if (!a.localPath) continue
      const att = readFileAttachment(a.localPath) as FileAttachment | null
      if (!att) continue
      if (a.fileName) att.name = a.fileName
      built.push(att)
    }
    return built.length > 0 ? built : undefined
  }
}
