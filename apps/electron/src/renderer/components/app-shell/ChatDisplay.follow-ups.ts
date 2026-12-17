/**
 * Pure helpers for follow-up annotations.
 *
 * Kept separate from `ChatDisplay.tsx` so they can be unit-tested without
 * pulling in React or the rest of the renderer. `ChatDisplay.tsx`
 * re-imports these — do not duplicate the logic there.
 *
 * snapshotReferences keeps the original text and offsets. Only the tooltip
 * may shorten it. Markdown helpers below reproduce the legacy wire format
 * for compatibility tests and are never used for new submissions.
 */

import { normalizeFollowUpText } from '@phaneris/ui/annotations/follow-up-state'
import { FILE_FOLLOW_UP_HEADING, imageFollowUpInstruction, parseImageFollowUps, type FileAttachment, type ReaderFollowUp } from '@phaneris/shared/protocol'

export type PendingFollowUpAnnotation = {
  messageId: string
  role?: 'assistant' | 'plan'
  annotationId: string
  note: string
  selectedText: string
  createdAt: number
  color?: string
  meta?: Record<string, unknown>
}

/** Snapshot only the submitted material. Image bytes use the attachment channel. */
export function snapshotReferences(chat: PendingFollowUpAnnotation[], files: ReaderFollowUp[], attachmentCount: number):
  import('@phaneris/core/types').MessageReferences | undefined {
  if (!chat.length && !files.length) return
  let index = attachmentCount
  return { version: 1, items: [
    ...chat.map(item => ({ kind: 'message' as const, role: item.role ?? 'assistant', messageId: item.messageId,
      id: item.annotationId, quote: item.selectedText, note: item.note })),
    ...files.map(({ id, quote, note, source, image, editRegion }) => ({
      kind: 'file' as const, id, quote, note, source: { ...source },
      ...(editRegion ? { editRegion: { ...editRegion } } : image ? { attachmentIndex: index++ } : {}),
    })),
  ] }
}

/** Legacy transcript fixture format. New submissions use snapshotReferences.
 * A file quotation can contain Markdown, source code or the chat annotation
 * delimiters. Preserve it verbatim, outside the chat annotation normalizer. */
export function formatReaderFollowUps(items: ReaderFollowUp[], firstIndex: number) {
  if (!items.length) return ''
  const body = items.map((item, i) => {
    const { source, note, quote } = item
    const instruction = imageFollowUpInstruction(item)
    if (instruction) {
      const title = [source.title, source.location].filter(Boolean).join(' · ').replace(/[\r\n]+/g, ' ')
      return ['[#' + (firstIndex + i) + '] ' + title, instruction, '→ ' + note].join('\n')
    }
    const heading = ['[#' + (firstIndex + i) + '] ' + source.title, source.location, source.revision, source.modifiedAt && new Date(source.modifiedAt).toISOString()].filter(Boolean).join(' · ')
    const fence = '~'.repeat((quote.match(/~+/g) ?? []).reduce((size, run) => Math.max(size, run.length + 1), 3))
    return [heading, source.path, source.artifactId && 'Artifact ' + source.artifactId,
      source.sourceSessionId && 'Source session ' + source.sourceSessionId,
      quote && [fence, quote, fence].join('\n'), '→ ' + note].filter(Boolean).join('\n')
  }).join('\n\n')
  return FILE_FOLLOW_UP_HEADING + '\n\n' + body
}

/** The transcript keeps the pinned IDs for replay. Don't show raw routing data in the bubble. */
export function displayImageFollowUps(text: string) {
  const parsed = parseImageFollowUps(text)
  return parsed ? parsed.lines.filter((_, i) => !parsed.hidden.has(i)).join('\n') : text
}

export function readerImageAttachments(items: ReaderFollowUp[]): FileAttachment[] {
  return items.flatMap(item => {
    if (!item.image || item.editRegion) return []
    const name = item.source.title + '-' + item.id + '.jpg'
    return [{ type: 'image', mimeType: 'image/jpeg', path: name, name, base64: item.image,
      size: Math.floor(item.image.length * 3 / 4) - (item.image.match(/=*$/)?.[0].length ?? 0) }]
  })
}

/**
 * Whitespace-normalize + truncate for the hover tooltip shown on the
 * chip's index badge. Never use this transform for the submitted selection.
 */
export function truncateForChipTooltip(text: string, maxLength: number): string {
  const normalized = normalizeFollowUpText(text)
  if (normalized.length <= maxLength) return normalized
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`
}

/**
 * Reproduce the old chat annotation section for legacy round-trip tests.
 */
export function formatFollowUpSection(
  followUps: PendingFollowUpAnnotation[],
  options?: { includeTopSeparator?: boolean },
): string {
  if (followUps.length === 0) return ''

  const includeTopSeparator = options?.includeTopSeparator ?? true

  const items = followUps.map((followUp, idx) => {
    const quoteText = normalizeFollowUpText(followUp.selectedText)
    return [
      `> [#${idx + 1}] ${quoteText}`,
      `→ ${followUp.note}`,
    ].join('\n')
  })

  const body = ['**Follow-ups**', items.join('\n\n---\n\n')].join('\n\n')
  return includeTopSeparator ? `---\n\n${body}` : body
}

/**
 * Re-parse a message that already contains a `**Follow-ups**` section and
 * rebuild it in canonical form. Used when the user edits a sent message —
 * we want to normalize whitespace / re-number / repair spacing without
 * losing the quote/note pairs.
 *
 * The regex uses lazy `[\s\S]*?` for quotes, so arbitrarily long quotes
 * are handled correctly. Whitespace in quotes/notes is collapsed, matching
 * what `normalizeFollowUpText` produces — so a round-trip is a no-op for
 * quotes that passed through `formatFollowUpSection`.
 */
export function normalizeFollowUpsMarkdown(message: string): string {
  const normalizedInput = message.replace(/\r\n/g, '\n')
  const files = normalizedInput.indexOf(FILE_FOLLOW_UP_HEADING + '\n\n[#')
  if (files >= 0 && (!files || normalizedInput[files - 1] === '\n')) {
    const before = normalizedInput.slice(0, files).trimEnd()
    return (before ? normalizeFollowUpsMarkdown(before) + '\n\n' : '') + normalizedInput.slice(files)
  }
  const headingMatch = /(?:\*\*Follow-ups\*\*|Follow-up annotations:)/i.exec(normalizedInput)
  if (!headingMatch || headingMatch.index == null) return message

  const headingIndex = headingMatch.index
  const beforeHeading = normalizedInput.slice(0, headingIndex).trimEnd()
  const hasTrailingSeparator = /(?:^|\n)\s*---\s*$/.test(beforeHeading)
  const sectionText = normalizedInput.slice(headingIndex)

  // Remove heading and optional leading separator so we can parse items robustly.
  const body = sectionText
    .replace(/^\s*(?:---\s*)?(?:\*\*Follow-ups\*\*|Follow-up annotations:)\s*/i, '')

  const itemRegex = />?\s*\[#(\d+)\]\s*([\s\S]*?)\s*→\s*([\s\S]*?)(?=(?:\s*---\s*>?\s*\[#\d+\])|$)/g
  const parsedItems: Array<{ quote: string; note: string }> = []

  for (const match of body.matchAll(itemRegex)) {
    const quote = match[2]?.replace(/\s+/g, ' ').trim()
    const note = match[3]?.replace(/\s+/g, ' ').trim()
    if (!quote || !note) continue
    parsedItems.push({ quote, note })
  }

  if (parsedItems.length === 0) {
    return message
  }

  const rebuiltItems = parsedItems.map((item, idx) => [
    `> [#${idx + 1}] ${item.quote}`,
    `→ ${item.note}`,
  ].join('\n'))

  const includeTopSeparator = beforeHeading.length > 0 && !hasTrailingSeparator
  const rebuiltBody = ['**Follow-ups**', rebuiltItems.join('\n\n---\n\n')].join('\n\n')
  const rebuiltSection = includeTopSeparator
    ? `---\n\n${rebuiltBody}`
    : rebuiltBody

  return beforeHeading.length > 0 ? `${beforeHeading}\n\n${rebuiltSection}` : rebuiltSection
}
