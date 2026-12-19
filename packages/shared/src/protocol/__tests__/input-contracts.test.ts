import { describe, expect, test } from 'bun:test'
import { RPC_CHANNELS as c } from '../channels'
import { RPC_INPUT_CONTRACTS, validateRpcArguments } from '../input-contracts'
import type { RpcArguments } from '../method-contracts'

const upload = { type: 'image', path: 'scan.png', name: 'scan.png', mimeType: 'image/png', size: 3, base64: 'YWJj', thumbnailBase64: 'YWJj' } as const
const storedPath = 'attachments/scan.png'
const planning = { startAt: null, dueAt: null, statusId: 'todo', progress: null, isMilestone: false, parentId: null, dependencyIds: ['parent'] }
const badge = { type: 'file', label: 'scan', rawText: '@scan', filePath: upload.path, start: 0, end: 5 } as const
const endpoint = { api: 'openai-completions' as const, supportsImages: true, imageModelIds: ['image'] }
const start = { totalBytes: 3, chunkCount: 1, channel: c.sessions.IMPORT, args: ['w', null, 'fork'], largeArgIndex: 1, checksum: '0'.repeat(64) }

// Exercise the last legal position of every centrally checked call. Keep these
// wire examples independent of the validators, including cleared planning fields.
const calls = {
  [c.messaging.ALLOW_PENDING_SENDER]: ['telegram', 'u', { reason: 'not-on-binding-allowlist', bindingId: 'b' }],
  [c.messaging.DISMISS_PENDING_SENDER]: ['telegram', 'u', { reason: 'not-owner' }],
  [c.messaging.SET_PLATFORM_ACCESS_MODE]: ['telegram', 'owner-only'],
  [c.tasks.CREATE]: ['w', { yaml: 'id: task', operationId: 'op', attachToExistingSession: 's', planning }],
  [c.residentAssistant.GET]: ['w'],
  [c.residentAssistant.CONTEXT]: ['w', { action: 'reset' }],
  [c.residentAssistant.EVENTS]: ['w', { after: 0, limit: 100 }],
  [c.residentAssistant.DISPATCH]: ['w', { requestId: 'r', title: 'Review', instructions: 'Read the draft', config: {} }],
  [c.residentAssistant.WORK]: ['w', { view: 'deliverables', limit: 20, cursor: { createdAt: 1, id: 'd' } }],
  [c.residentAssistant.CONTROL]: ['w', { action: 'pause', commandId: 'op', id: 'd', expectedSeq: 0 }],
  [c.residentAssistant.ORIGINALS]: ['w', 's', { offset: 0, limit: 50 }],
  [c.residentAssistant.EXECUTION_MODE]: ['w', 'safe'],
  [c.residentAssistant.CANCEL_WORK]: ['w', 'd'],
  [c.residentAssistant.OUTPUT_VISIBILITY]: ['w', { delegationId: 'd', expectedRevision: 1, key: 'output', visible: true }],
  [c.residentAssistant.TASKS]: ['w', { limit: 50, beforeTaskId: 't' }],
  [c.residentAssistant.TASKS_CONTROL]: ['w', { requestId: 'r', taskIds: ['t'], action: 'resume' }],
  [c.residentAssistant.TASKS_DISPATCH]: ['w', 't', { requestId: 'r', config: { permissionMode: 'ask' } }],
  [c.residentAssistant.TASKS_VERIFY]: ['w', { requestId: 'r', taskId: 't', verdict: 'accepted' }],
  [c.residentAssistant.TASKS_RETRY_DELIVERY]: ['w', { requestId: 'r', taskId: 't', eventId: 'e' }],
  [c.assistantMemory.SUPPRESSION_EXPORT]: ['w', { limit: 100 }],
  [c.assistantMemory.SUPPRESSION_MERGE]: ['w', { formatVersion: 1, workspaceId: 'w', requestId: 'r',
    entries: [{ memoryId: 'm', source: { sessionId: 's', messageId: 'a' } }] }],
  [c.drafts.READER_FOLLOW_UPS]: ['s', { type: 'remove', items: [{ id: 'a', note: 'review' }] }],
  [c.sessions.SEND_MESSAGE]: ['s', '@scan', [{ ...upload, storedPath }], [{
    id: 'a', type: 'image', name: upload.name, mimeType: upload.mimeType, size: upload.size, storedPath,
  }], { skillSlugs: ['review'], clientInputId: 'input', optimisticMessageId: 'visible', hidden: false,
    badges: [badge], thinkingLevel: 'medium', readerFollowUps: [{ id: 'a', note: 'review' }],
    references: { version: 1, items: [{ kind: 'file', id: 'a', quote: '', note: 'review', attachmentIndex: 0,
      source: { title: upload.name, path: storedPath } }] } }],
  [c.sessions.CREATE]: ['w', { permissionMode: 'ask' }],
  [c.sessions.DELETE]: ['s'],
  [c.sessions.CANCEL]: ['s', false],
  [c.sessions.KILL_SHELL]: ['s', 'shell'],
  [c.sessions.RESPOND_TO_PERMISSION]: ['s', 'r', true, false, { rememberForMinutes: 10 }],
  [c.sessions.RESPOND_TO_CREDENTIAL]: ['s', 'r', { type: 'credential', cancelled: false, headers: { Example: 'value' } }],
  [c.sessions.RESPOND_TO_ASK_USER]: ['s', 'r', { answers: [], cancelled: true }],
  [c.sessions.COMMAND]: ['s', { type: 'markRead' }],
  [c.sessions.READ_MESSAGES]: ['s', { readId: 'read', offset: 1 }],
  [c.sessions.READ_HISTORY]: ['s', { source: 'file', before: 1, generation: 'g' }],
  [c.sessions.CLOSE_MESSAGES_READ]: ['s', 'read'],
  [c.sessions.GET_RECOVERY_EVIDENCE]: ['s', 'tool'],
  [c.sessions.GET_RELIABILITY]: ['s'],
  [c.sessions.GET_FILE_NET_CHANGES]: ['s'],
  [c.sessions.RECONCILE_TOOL]: ['s', { toolOperationId: 'tool', decision: 'manual_abandon', reason: 'cancel', evidence: [] }],
  [c.sessions.QUERY_RECONCILE_TOOL]: ['s', 'tool'],
  [c.sessions.RECONCILE_MODEL]: ['s', { modelOperationId: 'model', decision: 'manual_abandon', reason: 'cancel', evidence: [] }],
  [c.sessions.GET_FILES]: ['s', 'working'],
  [c.sessions.WATCH_FILES]: ['s', 'session'],
  [c.sessions.UNWATCH_FILES]: ['working'],
  [c.sessions.GET_NOTES]: ['s'],
  [c.sessions.SET_NOTES]: ['s', 'note'],
  [c.sessions.EXPORT]: ['s'],
  [c.sessions.IMPORT]: ['w', {}, 'fork'],
  [c.sessions.EXPORT_REMOTE_TRANSFER]: ['s'],
  [c.sessions.IMPORT_REMOTE_TRANSFER]: ['w', { sourceSessionId: 's', summary: 'transfer' }],
  [c.file.RESOLVE]: ['notes.txt', 's', 'folder'],
  [c.file.READ]: ['notes.txt'],
  [c.file.READ_DATA_URL]: [upload.path],
  [c.file.READ_PREVIEW_DATA_URL]: [upload.path, 64],
  [c.file.READ_BINARY]: [upload.path],
  [c.file.OPEN_DIALOG]: [],
  [c.file.READ_ATTACHMENT]: [upload.path],
  [c.file.READ_USER_ATTACHMENT]: [upload.path],
  [c.file.STORE_ATTACHMENT]: ['s', upload],
  [c.file.GENERATE_THUMBNAIL]: [upload.base64, upload.mimeType],
  [c.plugins.LIST]: ['w'],
  [c.plugins.ANALYZE_INSTALL]: ['w', 'folder'],
  [c.plugins.INSTALL]: ['w', 'plan'],
  [c.plugins.ANALYZE_UNINSTALL]: ['w', 'plugin'],
  [c.plugins.UNINSTALL]: ['w', 'plan'],
  [c.credentials.HEALTH_CHECK]: [],
  [c.transfer.START]: [start],
  [c.transfer.CHUNK]: [{ transferId: 'id', index: 0, data: 'YWJj' }],
  [c.transfer.COMMIT]: [{ transferId: 'id' }],
  [c.transfer.ABORT]: [{ transferId: 'id' }],
  [c.sources.SAVE_CREDENTIALS]: ['w', 'source', 'value'],
  [c.oauth.STATUS]: [{ flowId: 'flow' }],
  [c.llmConnections.SAVE]: [{ slug: 'custom', name: 'Custom', providerType: 'pi_compat', authType: 'api_key',
    createdAt: 1, modelSelectionMode: 'manual', customEndpoint: endpoint }],
  [c.llmConnections.GET_API_KEY]: ['custom'],
  [c.llmConnections.DELETE]: ['custom'],
  [c.llmConnections.SET_DEFAULT]: ['custom'],
} satisfies { [Channel in keyof typeof RPC_INPUT_CONTRACTS]: RpcArguments<Channel> }

describe('RPC input contracts', () => {
  for (const [channel, args] of Object.entries(calls)) {
    test(channel, () => {
      const wire = JSON.parse(JSON.stringify(args))
      expect(validateRpcArguments(channel, wire)).toBe(wire)
      expect(() => validateRpcArguments(channel, [...wire, 'extra'])).toThrow(/Invalid RPC arguments/)
    })
  }

  test('optional positions can be omitted or skipped in JSON', () => {
    const send = c.sessions.SEND_MESSAGE
    for (const args of [['s', 'hello'], ['s', 'hello', null, null, { clientInputId: 'id' }]]) {
      expect(validateRpcArguments(send, args)).toBe(args)
    }
    expect(validateRpcArguments(c.sessions.UNWATCH_FILES, [])).toEqual([])
    expect(validateRpcArguments(c.file.RESOLVE, ['file', null, 'folder'])).toEqual(['file', null, 'folder'])
  })

  test('new strict objects reject undeclared keys, including nested options', () => {
    for (const channel of [c.sessions.RESPOND_TO_PERMISSION, c.sessions.RESPOND_TO_CREDENTIAL, c.tasks.CREATE,
      c.messaging.ALLOW_PENDING_SENDER, c.messaging.DISMISS_PENDING_SENDER, c.transfer.START, c.transfer.CHUNK,
      c.transfer.COMMIT, c.transfer.ABORT, c.oauth.STATUS, c.sessions.SEND_MESSAGE, c.file.STORE_ATTACHMENT]) {
      const args = calls[channel]
      const last = args.at(-1)
      if (typeof last !== 'object' || !last) throw new Error('Expected object argument for ' + channel)
      const invalid = [...args.slice(0, -1), { ...last, unexpected: true }]
      expect(() => validateRpcArguments(channel, invalid)).toThrow(/Unrecognized key/)
    }
    expect(() => validateRpcArguments(c.tasks.CREATE, ['w', { yaml: '', planning: { ...planning, unexpected: true } }])).toThrow(/Unrecognized key/)
    expect(() => validateRpcArguments(c.sessions.SEND_MESSAGE, ['s', '', null, null, { badges: [{ ...badge, unexpected: true }] }])).toThrow(/Unrecognized key/)
    expect(() => validateRpcArguments(c.llmConnections.SAVE, [{ ...calls[c.llmConnections.SAVE][0], customEndpoint: { ...endpoint, unexpected: true } }])).toThrow(/Unrecognized key/)
  })
})
