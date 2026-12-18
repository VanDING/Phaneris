import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, Copy } from '@phaneris/ui/icons'
import type { MessageReference } from '@phaneris/core/types'
import { readableUserText, type UserMessageView } from '@phaneris/core/utils'
import { cn } from '../../lib/utils'
import { ActionTooltip } from '../tooltip'
import { FileKindIcon } from '../icons/FileKindIcon'

function Excerpt({ quote, reveal }: { quote: string; reveal?: boolean }) {
  const { t } = useTranslation()
  const id = useId()
  const ref = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflow, setOverflow] = useState(false)
  const toggleLabel = t(expanded ? 'chat.collapseMessage' : 'chat.expandMessage')
  useEffect(() => {
    const node = ref.current
    if (!node || reveal || expanded || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setOverflow(node.scrollHeight > node.clientHeight + 1))
    observer.observe(node)
    return () => observer.disconnect()
  }, [quote, reveal, expanded])
  return <div className="flex items-start gap-1 text-text-secondary">
    <div ref={ref} id={id} className={cn('min-w-0 flex-1 whitespace-pre-wrap border-s-2 border-border ps-2 text-label [overflow-wrap:anywhere]',
      !expanded && !reveal && 'line-clamp-2')}>{quote}</div>
    {!reveal && (overflow || expanded) && (
      <ActionTooltip label={toggleLabel}>
        <button type="button" aria-controls={id} aria-expanded={expanded} aria-label={toggleLabel}
          className="craft-control shrink-0 rounded-shape-sm p-1 hover:bg-foreground/5 focus-visible:ring-1 focus-visible:ring-ring"
          onClick={() => setExpanded(!expanded)}>
          <ChevronDown className={cn('size-3.5', expanded && 'rotate-180')} />
        </button>
      </ActionTooltip>
    )}
  </div>
}

export function MessageSelections({ view, reveal, onOpen, renderImage }: {
  renderImage: (index: number, title: string) => ReactNode
  view: UserMessageView
  reveal?: boolean
  onOpen?: (item: MessageReference) => void
}) {
  const { t } = useTranslation()
  const [copy, setCopy] = useState<'done' | 'failed'>()
  useEffect(() => {
    if (!copy) return
    const timer = setTimeout(() => setCopy(undefined), 2000)
    return () => clearTimeout(timer)
  }, [copy])

  const copyText = async () => {
    try { await navigator.clipboard.writeText(readableUserText(view)); setCopy('done') }
    catch { setCopy('failed') }
  }
  return <div className={cn('relative min-w-0 space-y-3 [overflow-wrap:anywhere]', view.body && 'mt-2.5 border-t border-border pt-2')}>
    <ActionTooltip label={t('common.copyAll')}>
      <button type="button" onClick={copyText} aria-label={t('common.copyAll')}
        className="craft-control absolute end-0 rounded-shape-sm p-1 text-text-secondary hover:bg-foreground/5 focus-visible:ring-1 focus-visible:ring-ring">
        {copy === 'done' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </button>
    </ActionTooltip>
    {copy && <span role="status" className={copy === 'failed' ? 'text-meta text-destructive' : 'sr-only'}>
      {t(copy === 'done' ? 'common.copied' : 'chat.references.copyFailed')}</span>}
    {view.plan && <div className="pe-6"><Excerpt quote={view.plan.quote} reveal={reveal} /></div>}
    {view.groups.map(({ start, items, ordinal }) => {
      const first = items[0]!
      return <section key={start} data-message-selections="" className="min-w-0 space-y-2">
        <div className="flex min-h-6 items-center gap-1.5 pe-6 text-label font-medium">
          {first.kind === 'file' && <FileKindIcon name={first.source.title} className="size-3.5 shrink-0" />}
          <span className="min-w-0">{first.kind === 'file' ? first.source.title : t(first.role === 'plan' ? 'chat.question.planReview' : 'chat.imageShare.answer')}
            {ordinal && ' (' + ordinal + ')'}</span>
          {items.length > 1 && <span className="shrink-0 text-meta font-normal text-text-secondary">{t('chat.references.count', { count: items.length })}</span>}
        </div>
        {items.map((item, i) => {
          const index = '#' + (start + i)
          // Never open a path parsed from a pasted legacy example.
          const canOpen = onOpen && (item.kind === 'message' ? !!item.messageId :
            !view.legacy || !!(item.source.artifactId && item.source.revision && item.source.sourceSessionId))
          return <div key={index} className="flex items-start gap-2">
            {canOpen ? (
              <ActionTooltip label={t('chat.references.open')}>
                <button type="button" className="craft-control shrink-0 rounded-shape-xs px-1 text-label font-medium text-text-secondary hover:bg-foreground/5 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                  aria-label={t('chat.references.open') + ' ' + index} onClick={() => onOpen(item)}>{index}</button>
              </ActionTooltip>
            ) : <span className="shrink-0 px-1 text-label text-text-secondary">{index}</span>}
            <div className="min-w-0 flex-1 space-y-1">
              {item.kind === 'file' && (item.editRegion || item.source.location) && (
                <div className="text-meta text-text-secondary">
                  {item.source.location || t('imageFlow.editRegion')}
                </div>
              )}
              {item.kind === 'file' && item.attachmentIndex !== undefined && renderImage(item.attachmentIndex, item.source.title)}
              {item.quote && <Excerpt quote={item.quote} reveal={reveal} />}
              <div className="whitespace-pre-wrap text-body">{item.note}</div>
            </div>
          </div>
        })}
      </section>
    })}
  </div>
}
