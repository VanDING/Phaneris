/**
 * One row in the transcript. Extracted from ChatDisplay (2,306 lines) because it
 * is the component the memo comparator exists for: during streaming the whole
 * list re-renders on every delta, and only an unchanged, non-streaming message
 * may skip it.
 */
import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { useAtomValue, useStore } from 'jotai'
import type { AutomationInputSource } from '@phaneris/core/types'
import type { Message, Session } from '../../../shared/types'
import { AutomationRunCard, UserMessageBubble } from '@phaneris/ui'
import type { MessageReference } from '@phaneris/core/types'
import { DelegatedTaskInputCard } from '@phaneris/ui/chat'
import { automationsAtom } from '@/atoms/automations'
import { chatFocusRequestAtom } from '@/atoms/content-panel-ui'
import { ensureSessionMessagesLoadedAtom, sessionAtomFamily } from '@/atoms/sessions'
import { navigate, routes } from '@/lib/navigate'
import { AlertTriangle, CheckCircle2, CircleAlert, ExternalLink, Info } from '@phaneris/ui/icons'
import { cn } from '@/lib/utils'
import { ThinkingIndicator } from '@phaneris/ui'
import { Markdown, CollapsibleMarkdownProvider, StreamingMarkdown, type RenderMode } from '@/components/markdown'
import { ErrorMessage } from './ChatErrorMessage'

interface MessageBubbleProps {
  message: Message
  onOpenArtifact?: (output: NonNullable<NonNullable<Message['commission']>['outputs']>[number]) => void
  commissionHistory?: readonly Message[]
  onOpenFile: (path: string) => void
  onOpenUrl: (url: string) => void
  sessionId?: string
  /**
   * Markdown render mode for assistant messages
   * @default 'minimal'
   */
  renderMode?: RenderMode
  /**
   * Callback to pop out message into a separate window
   */
  onPopOut?: (message: Message) => void
  /** Compact mode - reduces padding for popover embedding */
  compactMode?: boolean
  foldUserMessage?: boolean
  revealReferences?: boolean
  onOpenReference?: (item: MessageReference) => void
  /** Retry the exact input associated with this row. */
  onRetry?: () => void
}

function WorkspaceAutomationCard({ message, source }: { message: Message; source: AutomationInputSource }) {
  const rules = useAtomValue(automationsAtom)
  const ruleId = source.automationId
  const matches = ruleId ? rules.filter(candidate => candidate.id === ruleId) : []
  return (
    <AutomationRunCard
      message={message}
      source={source}
      onOpenSettings={matches.length === 1 ? () => navigate(routes.view.automations({ automationId: ruleId })) : null}
    />
  )
}

function WorkspaceDelegatedInputCard({ message, onFileClick }: Pick<MessageBubbleProps, 'message'> & {
  onFileClick: MessageBubbleProps['onOpenFile']
}) {
  const store = useStore()
  const source = message.inputSource
  if (source?.kind !== 'delegation') return null
  const openOrigin = async () => {
    const { assistantSessionId, delegationId, originMessageId } = source
    const findReply = (session: Session | null) => session?.messages.findLast(reply => !reply.hidden
      && reply.assistantTaskDispatches?.some(task => task.delegationId === delegationId))
    const cached = findReply(store.get(sessionAtomFamily(assistantSessionId)))
    const reply = cached ?? findReply(await store.set(ensureSessionMessagesLoadedAtom, assistantSessionId).catch(() => null))
    store.set(chatFocusRequestAtom, { sessionId: assistantSessionId, messageId: reply?.id ?? originMessageId,
      dispatchId: reply ? delegationId : undefined, nonce: Date.now() })
    navigate(routes.view.allSessions(assistantSessionId))
  }
  return <DelegatedTaskInputCard message={message} onFileClick={onFileClick} onOpenOrigin={() => void openOrigin()} />
}

export function MessageBubble({
  message,
  onOpenFile,
  onOpenArtifact,
  commissionHistory,
  onOpenUrl,
  sessionId,
  renderMode = 'minimal',
  onPopOut,
  compactMode,
  foldUserMessage,
  revealReferences,
  onOpenReference,
  onRetry,
}: MessageBubbleProps) {
  const { t } = useTranslation()

  if (message.role === 'user') {
    return (
      <>
        {message.inputSource?.kind === 'automation' ? (
          <WorkspaceAutomationCard message={message} source={message.inputSource} />
        ) : message.inputSource?.kind === 'delegation' ? (
          <WorkspaceDelegatedInputCard message={message} onFileClick={onOpenFile} />
        ) : (
          <UserMessageBubble
            messageId={message.id}
            content={message.content}
            references={message.references}
            onOpenReference={onOpenReference}
            revealReferences={revealReferences}
            attachments={message.attachments}
            badges={message.badges}
            isQueued={message.isQueued}
            inputReception={message.inputReception}
            onUrlClick={onOpenUrl}
            onFileClick={onOpenFile}
            compactMode={compactMode}
            foldLongText={foldUserMessage}
          />
        )}
        {onRetry && <div className="flex justify-end"><button type="button" className="craft-control text-meta" onClick={onRetry}>{t('common.retry')}</button></div>}
      </>
    )
  }

  // === ASSISTANT MESSAGE: Left-aligned gray bubble with markdown rendering ===
  if (message.role === 'assistant') {
    return (
      <div className="flex justify-start group">
        <div className="relative max-w-[90%] bg-background shadow-minimal rounded-shape-lg pl-6 pr-4 py-3 break-words min-w-0 select-text">
          {/* Pop-out button - visible on hover */}
          {onPopOut && !message.isStreaming && (
            <button
              onClick={() => onPopOut(message)}
              data-touch-reveal="true"
              className="craft-row-actions absolute top-2 right-2 p-1.5 rounded-md opacity-0 group-hover:opacity-100 transition-opacity hover:bg-foreground/5"
              title={t("sidebarMenu.openInNewWindow")}
            >
              <ExternalLink className="w-4 h-4 text-muted-foreground hover:text-foreground" />
            </button>
          )}
          {/* Use StreamingMarkdown for block-level memoization during streaming.
              Both branches carry the same reading class so the transcript does
              not resize when a streamed answer settles. */}
          {message.isStreaming ? (
            <StreamingMarkdown
              content={message.content}
              isStreaming={true}
              mode={renderMode}
              className="text-reading"
              onUrlClick={onOpenUrl}
              onFileClick={onOpenFile}
            />
          ) : (
            <CollapsibleMarkdownProvider>
              <Markdown
                mode={renderMode}
                onUrlClick={onOpenUrl}
                onFileClick={onOpenFile}
                id={message.id}
                className="text-reading"
                collapsible
              >
                {message.content}
              </Markdown>
            </CollapsibleMarkdownProvider>
          )}
        </div>
      </div>
    )
  }

  // === ERROR MESSAGE: Red bordered bubble with warning icon and collapsible details ===
  if (message.role === 'error') {
    return <ErrorMessage message={message} onOpenUrl={onOpenUrl} sessionId={sessionId} onRetry={onRetry} />
  }

  // === STATUS MESSAGE: Matches ProcessingIndicator layout for visual consistency ===
  if (message.role === 'status') {
    return (
      <div className="flex items-center gap-2 px-3 py-1 -mb-1 text-body text-muted-foreground">
        {/* Spinner in same location as TurnCard chevron */}
        <div className="w-3 h-3 flex items-center justify-center shrink-0">
          <ThinkingIndicator className="size-3" />
        </div>
        <span>{message.content}</span>
      </div>
    )
  }

  // === INFO MESSAGE: Icon and color based on level ===
  if (message.role === 'info') {
    if (message.commission?.kind === 'delivery') {
      const outputs = message.commission.outputs ?? []
      return <section data-testid="commission-delivery" className="space-y-3 rounded-shape-lg border border-border px-4 py-3">
        <div className="font-medium text-body">{t('fileReader.deliveryComplete')}</div>
        {message.content && <Markdown mode={renderMode} onUrlClick={onOpenUrl} onFileClick={onOpenFile}>{message.content}</Markdown>}
        {outputs.length > 0 && <ul className="divide-y divide-border rounded-shape-md border border-border">
          {outputs.map(output => <li key={output.artifactId + ':' + output.revision}>
            <button type="button" disabled={!onOpenArtifact} onClick={() => onOpenArtifact?.(output)}
              className="craft-control flex w-full items-center justify-between gap-3 rounded-shape-sm px-3 py-2 text-start hover:bg-muted">
              <span className="min-w-0 break-words">{output.title}</span>
              <span className="shrink-0 text-meta text-muted-foreground">{output.revision.slice(0, 8)}</span>
            </button>
          </li>)}
        </ul>}
        {!!commissionHistory?.length && <details className="text-meta text-muted-foreground">
          <summary className="cursor-pointer">{t('fileReader.taskHistory')}</summary>
          <ul className="space-y-1 px-2 py-2">{commissionHistory.map(item => <li key={item.id}>{item.content}</li>)}</ul>
        </details>}
      </section>
    }
    if (message.id.startsWith('commission-delivery:')) {
      return <div data-testid="commission-delivery" className="text-reading">
        <Markdown mode={renderMode} onUrlClick={onOpenUrl} onFileClick={onOpenFile} id={message.id}>{message.content}</Markdown>
      </div>
    }
    // Compaction complete message - render as horizontal rule with centered label
    // This persists after reload to show where context was compacted
    if (message.statusType === 'compaction_complete') {
      return (
        <div className="flex items-center gap-3 my-12 px-3">
          <div className="flex-1 h-px bg-border" />
          <span className="text-body text-text-secondary select-none">
            Conversation Compacted
          </span>
          <div className="flex-1 h-px bg-border" />
        </div>
      )
    }

    const level = message.infoLevel || 'info'
    const config = {
      info: { icon: Info, className: 'text-muted-foreground' },
      warning: { icon: AlertTriangle, className: 'text-info' },
      error: { icon: CircleAlert, className: 'text-destructive' },
      success: { icon: CheckCircle2, className: 'text-success' },
    }[level]
    const Icon = config.icon

    return (
      <div className={cn('flex items-center gap-2 px-3 py-1 text-body select-none', config.className)}>
        <div className="w-3 h-3 flex items-center justify-center shrink-0">
          <Icon className="w-3 h-3" />
        </div>
        <span>{message.content}</span>
        {onRetry && <button type="button" className="craft-control text-meta" onClick={onRetry}>{t('common.retry')}</button>}
      </div>
    )
  }

  // === WARNING MESSAGE: Info themed bubble ===
  if (message.role === 'warning') {
    return (
      <div className="flex justify-start">
        <div className="craft-bubble bg-info/10 rounded-shape-lg pl-5 pr-4 pt-2 pb-2.5 break-words select-none">
          <div className="text-meta text-info-text mb-0.5 font-semibold">
            Warning
          </div>
          <p className="text-body text-info">{message.content}</p>
        </div>
      </div>
    )
  }

  return null
}

/**
 * MemoizedMessageBubble - Prevents re-renders of non-streaming messages
 *
 * During streaming, the entire message list gets updated on each delta.
 * This wrapper skips re-renders for messages that haven't changed,
 * significantly improving performance for long conversations.
 */
export const MemoizedMessageBubble = React.memo(MessageBubble, (prev, next) => {
  // Always re-render streaming messages (content is changing)
  if (prev.message.isStreaming || next.message.isStreaming) {
    return false
  }
  // Skip re-render if key props unchanged
  return (
    prev.message.id === next.message.id &&
    prev.message.content === next.message.content &&
    prev.message.references === next.message.references &&
    prev.message.badges === next.message.badges &&
    prev.revealReferences === next.revealReferences &&
    prev.onOpenReference === next.onOpenReference &&
    prev.message.role === next.message.role &&
    prev.message.inputSource === next.message.inputSource &&
    prev.message.delegationInput === next.message.delegationInput &&
    prev.message.timestamp === next.message.timestamp &&
    prev.message.commission === next.message.commission &&
    prev.commissionHistory === next.commissionHistory &&
    prev.message.inputReception === next.message.inputReception &&
    prev.message.isQueued === next.message.isQueued &&
    prev.foldUserMessage === next.foldUserMessage &&
    prev.sessionId === next.sessionId &&
    prev.compactMode === next.compactMode
  )
})
