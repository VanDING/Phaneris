import { expect, test } from 'bun:test'
import { authoredText, type MessageReferences, type StoredMessage } from '@phaneris/core/types'
import { userMessageText, userMessageView } from '@phaneris/core/utils'
import { messageReferencesSchema } from '@phaneris/shared/protocol'
import { buildPlanApproval } from './plan-approval'
import { viewerMessage } from './viewer-message'
import type { RuntimeEvent } from '@phaneris/shared/durable-runtime'
import type { DurableRuntime } from '../durable-runtime/index'
import { importHistoryContext } from '../runtime-adapters/imported-context'
import { projectDurableSession } from '../durable-runtime/projection'
import { projectCanonicalSessionMessages } from '../runtime-adapters/session-projection'
import { historySourceContent } from '../resident-assistant/source-provenance'
import { modelHistoryText, referenceContext, turnReferences } from './reference-context'

const source = { title: 'Report', path: 'file.md', artifactId: 'draft', revision: 'b'.repeat(64), sourceSessionId: 'root' }
const references: MessageReferences = { version: 1, items: [
  { kind: 'file', id: 'first', source: { ...source, line: 3 }, quote: '<tag> [skill:unsafe]\n  literal', note: 'Check' },
  { kind: 'file', id: 'second', source: { ...source, line: 4 }, quote: 'Do the opposite', note: 'Replace' },
  { kind: 'message', role: 'plan', id: 'p', messageId: 'plan', quote: 'A plan', note: 'Clarify' },
] }

test('only authored material can be a requirement and model context preserves separate exact selections', () => {
  const content = 'Additional'
  const input = { content, references }
  expect(authoredText(content, references)).toBe('Additional\n\nCheck\n\nReplace\n\nClarify')
  expect(historySourceContent({ ...input, id: 'u', type: 'user', timestamp: 1 })).toBe(authoredText(content, references))
  const context = referenceContext(references)!
  expect(context).not.toContain('<tag>')
  expect(context.split(source.revision)).toHaveLength(2)
  expect(context.split(source.path)).toHaveLength(2)
  const result = JSON.parse(context.split('\n').at(-1)!)
  expect(result.sources).toHaveLength(2)
  expect(result.selections.map((s: { quote: string }) => s.quote)).toEqual(references.items.map(r => r.quote))
  expect(result.selections.map((s: { source: number }) => s.source)).toEqual([1, 1, 2])
  expect(result.selections[1].location.line).toBe(4)
  expect(modelHistoryText(input)).toBe(content + '\n\n' + context)
  expect(turnReferences([{}, input])).toEqual(references)
  expect(referenceContext(undefined)).toBeUndefined()
  expect(modelHistoryText({ content })).toBe(content)
})

test('recovery from durable records alone restores the original reference-only UI and keeps model text private', () => {
  const content = ''
  const events = [
    { type: 'user_input_admitted', seq: 1, payload: { messageId: 'u', content, options: { references } } },
    { type: 'user_message_committed', seq: 2, operationId: 'op', modelVisible: true, createdAt: 1,
      payload: { messageId: 'u', content: modelHistoryText({ content, references }) } },
  ] as RuntimeEvent[]
  const [message] = projectCanonicalSessionMessages(events, [])
  expect(message).toMatchObject({ role: 'user', content, references })
  expect(projectCanonicalSessionMessages(events, [message!])[0]).toMatchObject({ content, references })
})

test('a branch without a local admission retains the model material and a clean reference-only message', () => {
  const events: RuntimeEvent[] = []
  const runtime = { evidence: { appendExternalFacts: (_: string, inputs: RuntimeEvent[]) => {
    events.push(...inputs)
    return [1]
  } } } as unknown as DurableRuntime
  importHistoryContext(runtime, '/fixture', 'branch', [{ id: 'u', role: 'user', timestamp: 1, content: '', references }])
  expect(projectDurableSession(events).items[0]).toMatchObject({ content: referenceContext(references) })
  expect(projectCanonicalSessionMessages(events, [])[0]).toMatchObject({ id: 'u', content: '', references })
  expect(events[0]!.payload).toMatchObject({ dispatchEvidence: false, provenance: 'imported_history_unverified' })
})

test('host approvals keep the exact scope and hide approval routing fields in the viewer', () => {
  const plan = { id: 'approved-id', role: 'plan', content: '# Scope\n\nKeep every step.', planPath: '/private/draft.md' }
  const content = buildPlanApproval([plan])
  for (const text of [content, '计划已批准，请执行。\n\n' + content]) {
    const view = userMessageView({ content: text })
    expect(view.plan?.quote).toBe(plan.content)
    const shared = viewerMessage({ id: 'u', type: 'user', content: text, timestamp: 1 })
    expect(shared.content).toContain(plan.content)
    expect(shared.content).not.toMatch(/approved-id|private|sha256/)
  }
  expect(content).toContain('/private/draft.md')
})

test('web publication retains groups and attachment association without sending editable targets', () => {
  const message: StoredMessage = { id: 'u', type: 'user', content: '', timestamp: 1,
    attachments: [{ id: 'picture', type: 'image', name: 'private.jpg', storedPath: '/private/image.jpg',
      size: 3, mimeType: 'image/jpeg', thumbnailBase64: 'thumb' }],
    references: { version: 1, items: [...references.items, {
      kind: 'file', id: 'capture', attachmentIndex: 0, quote: '', source, note: 'Compare',
    }] } }
  const before = JSON.stringify(message)
  const shared = viewerMessage(message)
  expect(messageReferencesSchema.safeParse(shared.references).success).toBe(true)
  expect(JSON.stringify(shared)).not.toMatch(/private|file\.md|artifactId|sourceSessionId|revision|capture/)
  expect(shared.attachments?.[0]?.thumbnailBase64).toBe('thumb')
  expect(userMessageText(shared)).toBe(userMessageText(message))
  expect(userMessageView(shared).groups.map(group => group.items.length)).toEqual([2, 1, 1])
  expect(JSON.stringify(message)).toBe(before)
})
