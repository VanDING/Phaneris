import { expect, test } from 'bun:test'
import { messageToStored, storedToMessage, type Message } from '@phaneris/core/types'
import { readableUserText, userMessageText, userMessageView } from '@phaneris/core/utils'
import { bindImageSelection, messageReferencesSchema, type ReaderFollowUp } from '@phaneris/shared/protocol'
import { formatFollowUpSection, formatReaderFollowUps, readerImageAttachments, snapshotReferences } from '../ChatDisplay.follow-ups'
import { collectShareMessages } from '../../../lib/share-messages'

const revision = 'a'.repeat(64)
const file: ReaderFollowUp = {
  id: 'one', createdAt: 1, note: '改成第二版\n保留列表', quote: '  选中内容\n~~\n→ 保留\n  ',
  source: { path: 'C:\\private\\' + revision + '.md', title: '测试文档', revision, artifactId: 'opaque',
    sourceSessionId: 'owner', occurrence: 2 },
}
const chat = { messageId: 'reply', annotationId: 'ann', createdAt: 0, selectedText: '回复\n中的选段', note: '再解释一下' }

test('stores a reference-only message, preserves exact text and groups by version without reordering', () => {
  const other = { ...file, id: 'other', source: { ...file.source, revision: 'b'.repeat(64) } }
  const references = snapshotReferences([chat], [file, { ...file, id: 'two' }, other, { ...file, id: 'three' }], 0)
  const message: Message = { id: 'id', role: 'user', content: '', references, timestamp: 1 }
  expect(messageReferencesSchema.parse(references)).toEqual(references!)
  const restored = storedToMessage(JSON.parse(JSON.stringify(messageToStored(message))))
  const view = userMessageView(restored)
  expect(view.groups.map(g => [g.start, g.items.length, g.ordinal])).toEqual([[1, 1, undefined], [2, 2, 1], [4, 1, 2], [5, 1, 1]])
  expect(view.groups[0]!.items[0]!.quote).toBe(chat.selectedText)
  expect(view.groups[1]!.items[0]).toMatchObject({ quote: file.quote, note: file.note, source: { occurrence: 2 } })
  const copy = readableUserText(view)
  expect(copy).toContain(file.quote)
  expect(copy).not.toContain(revision)
  expect(copy).not.toContain('private')
  expect(collectShareMessages([restored], false)).toMatchObject([{ id: 'id', content: copy, literal: true }])
})

test('old four-note Windows session is viewable without rewriting it, including portable paths', () => {
  for (const path of [file.source.path, '{{SESSION_PATH}}\\artifacts\\revisions\\doc\\draft.md']) {
    const files = Array.from({ length: 4 }, (_, i) => ({ ...file, source: { ...file.source, path }, note: '意见' + i }))
    const content = '正文\n\n' + formatReaderFollowUps(files, 1)
    const view = userMessageView({ content })
    expect(view.body).toBe('正文')
    expect(view.groups).toHaveLength(1)
    expect(view.groups[0]!.items.map(m => [m.quote, m.note])).toEqual(files.map(m => [m.quote, m.note]))
    const safe = readableUserText(view)
    expect(safe.split(file.source.title)).toHaveLength(2)
    expect(safe).not.toMatch(/private|Source session|Artifact |SESSION_PATH|File follow-ups|a{64}/)
  }
})

test('legacy mixed chat, document and image entries skip all nested markers and leave ordinary examples untouched', () => {
  const image = { ...file, quote: '', source: { ...file.source, path: '/pic.png' }, image: 'pixels' }
  const quoted = { ...file, quote: '~~~\n\n' + formatReaderFollowUps([image], 1) + '\n~~~' }
  const content = '问题\n\n' + formatFollowUpSection([chat]) + '\n\n' + formatReaderFollowUps([quoted, image], 2)
  const view = userMessageView({ content })
  expect(view.body).toBe('问题')
  expect(view.groups.flatMap(g => g.items).map(i => i.quote)).toEqual(['回复 中的选段', quoted.quote, ''])
  const only = formatReaderFollowUps([file], 1)
  for (const example of ['~~~~~~\n' + only + '\n~~~~~~', only.replace('\n~~~\n→ 改成', '\n→ 改成'), only.replace('[#1]', '[#4]'), '**File follow-ups**\n\n[#1] a\nb\n→ c']) {
    expect(userMessageText({ content: example })).toBe(example)
  }
})

test('a crop is an attachment, only an explicit edit binds to the original region, and neither repeats image bytes', () => {
  const rect = { x: 4, y: 30, width: 50, height: 35 }
  const crop = { ...file, quote: '', image: 'pixels', source: { ...file.source, path: '/test.png' } }
  const edit = { ...crop, id: 'edit', editRegion: rect }
  const refs = snapshotReferences([], [crop, edit], 2)!
  expect(readerImageAttachments([crop, edit])).toHaveLength(1)
  expect(refs.items[0]).toMatchObject({ attachmentIndex: 2 })
  expect(JSON.stringify(refs)).not.toContain('pixels')
  expect(messageReferencesSchema.safeParse(refs).success).toBe(true)
  expect(messageReferencesSchema.safeParse({ ...refs, items: [{ ...refs.items[0], image: 'bytes' }] }).success).toBe(false)
  const request = { prompt: 'edit', referenceArtifactId: 'opaque' }
  expect(bindImageSelection(request, '', refs).editRegion).toEqual(rect)
  expect(() => bindImageSelection({ ...request, referenceRevision: 'b'.repeat(64) }, '', refs)).toThrow()
  expect(bindImageSelection(request, formatReaderFollowUps([edit], 1), snapshotReferences([], [crop], 0))).toEqual(request)
})

test('edit metadata and inline badges stay at their own positions in both display and copy', () => {
  const metadata = '<edit_request>\n<file>/private/config</file>\n</edit_request>\n\n'
  const token = '[file:C:\\private\\note.md]'
  const view = userMessageView({ content: metadata + '见' + token + '。', badges: [
    { type: 'context', start: 0, end: metadata.length, rawText: metadata, label: '设置' },
    { type: 'file', start: metadata.length + 1, end: metadata.length + 1 + token.length, rawText: token, label: 'C:\\private\\note.md' },
  ] })
  expect(view.badges[0]!.start).toBe(1)
  expect(readableUserText(view)).toBe('设置\n见note.md。')
})

test('reader snapshots retain media intervals, page-only captures, cells and exact instructions', () => {
  const items = [
    { location: '00:00:04 – 00:00:08', seconds: 4.5, endSeconds: 8.25 },
    { location: 'p. 9', page: 9 },
    { location: 'Tax!B2:D3', sheet: 'Tax', cell: 'B2' },
    { location: 'Slide 3', slide: 3 },
    { location: '¶ 7', paragraph: 7 },
  ].map((location, i) => ({ ...file, id: String(i), note: '  原样  ', quote: i < 2 ? '' : file.quote,
    source: { ...file.source, ...location } }))
  const refs = snapshotReferences([], items, 0)!
  expect(messageReferencesSchema.parse(refs)).toEqual(refs)
  for (const [i, item] of items.entries()) {
    expect(refs.items[i]).toMatchObject({ source: item.source, note: item.note })
    expect(userMessageText({ content: '', references: refs })).toContain(item.source.location)
  }
})

test('approval presentation keeps the draft outside the exact plan and does not shorten ordinary paths', () => {
  const heading = '计划已批准，请执行。'
  const draft = '\n\n---\n\n**额外的用户上下文**\n\n请保留插图'
  const path = 'Plan path: C:\\private\\plan.md'
  const text = heading + '\n\nAccepted plan message: p1\nContent revision: message:p1\n' + path +
    '\n\nExact plan shown for approval; execute this scope, not a later file revision:\n\n先写大纲' + draft
  const view = userMessageView({ content: text })
  expect(view.body).toBe(heading + '\n\n请保留插图')
  expect(view.plan?.quote).toBe('先写大纲')
  expect(readableUserText(view)).not.toMatch(/private|Accepted plan|revision/)
  expect(userMessageText({ content: heading + '\n\n' + path + draft })).toBe(heading + '\n\nplan.md\n\n请保留插图')
  const ordinary = '调试信息\n\n' + path
  expect(userMessageText({ content: ordinary })).toBe(ordinary)
})
