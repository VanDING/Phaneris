import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AUTOMATIONS_HISTORY_FILE, HISTORY_FIELD_MAX_LENGTH } from '@phaneris/shared/automations/constants'
import type { SessionHistoryPage } from '@phaneris/shared/protocol'
import { projectLegacyAutomationRun } from './legacy-automation-run'

const content = '本次执行\n' + '原始指令'.repeat(600)
const receipt = { id: 'abcd12', ok: true, sessionId: 'run', prompt: content.slice(0, HISTORY_FIELD_MAX_LENGTH) }
const input = { id: 'first', role: 'user' as const, content, timestamp: 123 }
const session: SessionHistoryPage = {
  id: 'run', workspaceId: 'w', workspaceName: 'Workspace', isProcessing: false, lastMessageAt: 234,
  triggeredBy: { automationName: '早报', timestamp: 120 },
  messages: [input, { ...input, id: 'followup', content: '补充问题', timestamp: 234 }],
}
let rootPath: string
const resolveWorkspace = () => ({ rootPath })
beforeEach(() => { rootPath = mkdtempSync(join(tmpdir(), 'automation-card-history-')) })
afterEach(() => { rmSync(rootPath, { recursive: true, force: true }) })

test('restores the exact rule for an old test from a matching receipt without writing back or truncating the input', async () => {
  writeFileSync(join(rootPath, AUTOMATIONS_HISTORY_FILE), 'invalid line\n' + JSON.stringify(receipt))
  const inputs: SessionHistoryPage[] = [session,
    { ...session, messages: [{ ...input, inputSource: { kind: 'automation' } }] },
    { ...session, messages: [{ ...input, inputSource: { kind: 'direct_user', channel: 'legacy' } }] },
  ]
  for (const original of inputs) {
    const read = await projectLegacyAutomationRun(original, resolveWorkspace)
    expect(read?.messages[0]).toMatchObject({ content, inputSource: {
      kind: 'automation', automationId: receipt.id, automationName: '早报', triggeredAt: 120,
    } })
    expect(read?.messages[1]).toBe(original.messages[1])
  }
  expect(session.messages[0]).toBe(input)
  expect(input).not.toHaveProperty('inputSource')
})

test('never labels a later user message or resolves conflicting history by name', async () => {
  const write = (...rows: typeof receipt[]) => writeFileSync(join(rootPath, AUTOMATIONS_HISTORY_FILE), rows.map(r => JSON.stringify(r)).join('\n'))
  for (const rows of [[], [{ ...receipt, sessionId: 'another' }], [{ ...receipt, prompt: 'different' }],
    [receipt, { ...receipt, id: 'other' }]]) {
    write(...rows)
    expect(await projectLegacyAutomationRun(session, resolveWorkspace)).toBe(session)
  }
  write(receipt)
  const partial: SessionHistoryPage = { ...session, older: { source: 'host', before: input.id, generation: 'older' } }
  expect(await projectLegacyAutomationRun(partial, resolveWorkspace)).toBe(partial)
  const direct: SessionHistoryPage = { ...session, messages: [{ ...input, inputSource: { kind: 'direct_user', channel: 'rpc' } }] }
  expect(await projectLegacyAutomationRun(direct, resolveWorkspace)).toBe(direct)
})
