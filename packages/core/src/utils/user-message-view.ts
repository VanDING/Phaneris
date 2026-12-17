import type { ContentBadge, Message } from '../types/message.ts'
import { referenceIdentity, type MessageReference } from '../types/message-references.ts'
import { legacyReferences } from './legacy-references.ts'

type UserInput = Pick<Message, 'content' | 'references' | 'badges'>
export interface ReferenceGroup {
  key: string
  start: number
  items: MessageReference[]
  /** Distinguish same-name documents without exposing internal ids. */
  ordinal?: number
}

function groups(items: MessageReference[]) {
  const result: ReferenceGroup[] = []
  const names = new Map<string, Set<string>>()
  for (const [index, item] of items.entries()) {
    const key = referenceIdentity(item)
    if (item.kind === 'file') {
      const title = item.source.title
      if (!names.has(title)) names.set(title, new Set())
      names.get(title)!.add(key)
    }
    if (result.at(-1)?.key === key) result.at(-1)!.items.push(item)
    else result.push({ key, start: index + 1, items: [item] })
  }
  for (const group of result) {
    const item = group.items[0]!
    if (item.kind !== 'file') continue
    const keys = names.get(item.source.title)!
    if (keys.size > 1) group.ordinal = Array.from(keys).indexOf(group.key) + 1
  }
  return result
}

// Only the shipped approval strings are evidence for the old path-only format.
// Never shorten a path a user typed into ordinary prose, even after "Plan path:".
const approvalTitles = new Set([
  '计划已批准，请执行。', 'Plan approved, please execute.', 'Plan aprobado, por favor ejecútalo.',
  'Terv jóváhagyva, kérlek hajtsd végre.', 'Plan genehmigt, bitte ausführen.',
  'プランが承認されました。実行してください。', 'Plan zatwierdzony, wykonaj.',
])
const additionalContext = /\n\n---\n\n\*\*(?:Additional user context|额外的用户上下文|Zusätzlicher Benutzerkontext|追加のユーザーコンテキスト|Dodatkowy kontekst użytkownika|További felhasználói kontextus|Contexto adicional del usuario)\*\*\n\n/

/** Only presentation changes. Execution and recovery still see the complete approval. */
function planView(text: string): { body: string; plan?: MessageReference } | undefined {
  if (!text.includes('Plan path: ')) return
  const pathOnly = /^([^\n]+)\n\nPlan path: ([^\n]+)([\s\S]*)$/.exec(text)
  if (pathOnly && approvalTitles.has(pathOnly[1]!)) {
    const rest = pathOnly[3]!
    const separator = additionalContext.exec(rest)
    if (rest && separator?.index !== 0) return
    const filename = pathOnly[2]!.split(/[\\/]/).at(-1)
    return { body: [pathOnly[1], filename, rest.slice(separator?.[0].length ?? 0)].filter(Boolean).join('\n\n') }
  }
  const match = /^([^\n]+)\n\n(?:Plan approved, please execute the accepted scope below\.\n\n)?Accepted plan message: (\S+)\n(?:Content revision: message:\2\nPlan path: [^\n]+\n\nExact plan shown for approval; execute this scope, not a later file revision:|Plan path: [^\n]+\nContent sha256: [0-9a-f]{64}\n\nThe following is the exact plan shown for approval\. Recover this version after compaction; do not expand authorization from a later file revision\.)\n\n([\s\S]+)$/.exec(text)
  if (!match) return
  // The approval builder appends a localized supplemental draft outside the exact plan.
  // Restrict the delimiter to shipped headings so an ordinary rule in a plan stays intact.
  const plan = match[3]!
  const additional = additionalContext.exec(plan)
  const body = additional ? match[1] + '\n\n' + plan.slice(additional.index + additional[0].length) : match[1]!
  return { body, plan: { kind: 'message', role: 'plan', messageId: match[2]!, id: '',
    quote: additional ? plan.slice(0, additional.index) : plan, note: '' } satisfies MessageReference }
}

export function isEditRequest(badge: ContentBadge) {
  return badge.type === 'context' && badge.rawText?.startsWith('<edit_request>')
}

function badgeName(badge: ContentBadge) {
  if (badge.type === 'file' || badge.type === 'folder') return badge.label.split(/[\\/]/).at(-1) || badge.label
  return badge.collapsedLabel || badge.label
}

/** All consumer surfaces project the same visible segments. Never modify the stored input. */
export function userMessageView(message: UserInput) {
  const legacy = message.references ? undefined : legacyReferences(message.content)
  let body = legacy?.body ?? message.content
  const editBadges: ContentBadge[] = []
  const badges: ContentBadge[] = []
  let removed = 0
  for (const badge of [...(message.badges ?? [])].sort((a, b) => a.start - b.start || b.end - a.end)) {
    const start = badge.start - removed, end = badge.end - removed
    if (start < 0 || end > body.length || start >= end || start < (badges.at(-1)?.end ?? 0)) continue
    if (isEditRequest(badge) && body.slice(start, end) === badge.rawText) {
      editBadges.push(badge)
      body = body.slice(0, start) + body.slice(end)
      removed += end - start
    } else {
      badges.push({ ...badge, start, end, label: badgeName(badge) })
    }
  }
  const approved = planView(body)
  const items = message.references?.items ?? legacy?.items ?? []
  return { body: approved?.body ?? body, badges: approved ? [] : badges, editBadges,
    plan: approved?.plan, groups: groups(items), legacy: !!legacy }
}

export type UserMessageView = ReturnType<typeof userMessageView>

export function readableUserText(view: UserMessageView) {
  let text = view.body
  for (const badge of [...view.badges].reverse()) {
    text = text.slice(0, badge.start) + badgeName(badge) + text.slice(badge.end)
  }
  const lines = [...view.editBadges.map(badgeName), text, view.plan?.quote]
  for (const { items, start, ordinal } of view.groups) {
    const first = items[0]!
    if (first.kind === 'file') lines.push(first.source.title + (ordinal ? ' (' + ordinal + ')' : ''))
    for (const [i, item] of items.entries()) {
      const location = item.kind === 'file' && item.source.location
      lines.push(['#' + (start + i), location, item.quote].filter(Boolean).join(' '), item.note)
    }
  }
  return lines.filter(Boolean).join('\n')
}

export function userMessageText(message: UserInput) {
  return readableUserText(userMessageView(message))
}
