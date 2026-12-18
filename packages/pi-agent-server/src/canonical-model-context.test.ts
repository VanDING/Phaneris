import { describe, expect, test } from 'bun:test';
import type { Model } from '@earendil-works/pi-ai/compat';
import { canonicalContextToPiMessages } from './canonical-model-context.ts';

const model = { api: 'openai-responses', provider: 'openai', id: 'gpt-test' } as Model<any>;

describe('canonical model context', () => {
  test('rebuilds a provider-safe tool exchange from committed facts', () => {
    const messages = canonicalContextToPiMessages({
      cursor: 4,
      items: [
        { kind: 'user', eventId: 'e1', seq: 1, operationId: 'r1', content: 'inspect' },
        { kind: 'assistant', eventId: 'e2', seq: 2, operationId: 'r1', content: 'checking' },
        { kind: 'tool_call', eventId: 'e3', seq: 3, operationId: 'r1', toolOperationId: 't1', toolCallId: 'call1', toolName: 'Read', args: { path: 'a' } },
        { kind: 'tool_outcome', eventId: 'e4', seq: 4, operationId: 'r1', toolOperationId: 't1', toolCallId: 'call1', toolName: 'Read', result: { text: 'ok' }, isError: false },
      ],
    }, model);

    expect(messages.map(message => message.role)).toEqual(['user', 'assistant', 'toolResult']);
    expect(messages[1]).toMatchObject({
      role: 'assistant',
      stopReason: 'toolUse',
      content: [
        { type: 'text', text: 'checking' },
        { type: 'toolCall', id: 'call1', name: 'Read', arguments: { path: 'a' } },
      ],
    });
    expect(messages[2]).toMatchObject({ role: 'toolResult', toolCallId: 'call1', isError: false });
  });

  test('does not include an accepted current run excluded by Runtime Host', () => {
    const messages = canonicalContextToPiMessages({
      cursor: 2,
      items: [{ kind: 'user', eventId: 'old', seq: 1, operationId: 'old-run', content: 'old' }],
    }, model);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ role: 'user', content: 'old' });
  });
});

import { SessionManager } from '@earendil-works/pi-coding-agent'
import type { DurableCanonicalModelContext } from '@phaneris/shared/durable-runtime/types'
import { convergeCanonicalContext, recordConversationCompaction, fitConversation } from './canonical-model-context'

function transcript(text: string[], scope = 'ws/assistant/project') : DurableCanonicalModelContext {
  return { cursor: 1, resident: { segmentId: 'run', contextText: '', conversationScope: scope },
    items: text.map((content, i) => ({ kind: i % 2 ? 'assistant' : 'user', eventId: 'message:' + i, operationId: 'source:' + i, seq: i+1, content })) }
}

test('two Pi summaries cover exactly their public prefixes across a late delivery, private review and restart', () => {
  let journal = SessionManager.inMemory()
  const original = ['first-choice', 'second-choice', 'annual-correction', 'public-v2']
  const first = transcript(original)
  convergeCanonicalContext(journal, first, model)
  function compact(view: DurableCanonicalModelContext, keep: number, name: string) {
    const kept = journal.getBranch().filter(m=>m.type==='message')[keep]!
    const id = journal.appendCompaction(name, kept.id, 8000)
    recordConversationCompaction(journal, id, view)
  }
  const current = () => JSON.stringify(journal.buildSessionProjection().messages)
  compact(first, 2, 'summary-one')
  const review = transcript([])
  delete review.resident!.conversationScope
  convergeCanonicalContext(journal, review, model)
  journal.appendMessage({ role:'user', content:'internal-review', timestamp: 1 })
  const next = transcript([...original, 'do-not-send', 'late-delivery'])
  convergeCanonicalContext(journal, next, model)
  expect(current()).not.toContain('internal-review')
  expect(current()).toContain('summary-one')
  expect(current()).not.toContain('second-choice')
  expect(current().split('annual-correction')).toHaveLength(2)
  compact(next, 2, 'summary-two')
  journal = SessionManager.inMemory(undefined, undefined, [journal.getHeader()!, ...journal.getEntries()])
  const after = transcript([...original, 'do-not-send', 'late-delivery', 'revise-client'])
  convergeCanonicalContext(journal, after, model)
  expect(current()).not.toContain('summary-one')
  expect(current()).not.toContain('annual-correction')
  for (const text of ['summary-two','do-not-send','late-delivery','revise-client']) expect(current().split(text)).toHaveLength(2)
  const changed = transcript(['withdrawn', ...original.slice(1), 'do-not-send', 'late-delivery'])
  convergeCanonicalContext(journal, changed, model)
  expect(current()).not.toContain('summary-')
  expect(current()).toContain('withdrawn')
  convergeCanonicalContext(journal, transcript([], 'new-scope'), model)
  expect(current()).not.toContain('withdrawn')
})

test('drafts stay complete until measured pressure and only visible originals advance coverage', () => {
  const context = transcript(['x'.repeat(4000),'y'.repeat(4001),'z'.repeat(30000),'last correction'])
  expect(fitConversation(context, 100000)).toBe(context)
  const bounded = fitConversation(context, 3500)
  expect(JSON.stringify(bounded)).toContain('Find message message:2')
  expect(JSON.stringify(bounded)).toContain('last correction')
  const manager = SessionManager.inMemory()
  convergeCanonicalContext(manager, context, model)
  manager.appendMessage({ role:'user', content:'undelivered input', timestamp: 123 })
  const unsafe = manager.appendCompaction('unsafe-summary', null, 9000)
  recordConversationCompaction(manager, unsafe, context)
  convergeCanonicalContext(manager, context, model)
  const result = JSON.stringify(manager.buildSessionProjection().messages)
  expect(result).not.toContain('unsafe-summary')
  expect(result).not.toContain('undelivered input')
  expect(result).toContain('y'.repeat(4001))
})
