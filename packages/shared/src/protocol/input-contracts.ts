/** Runtime checks at the untrusted RPC boundary. */
import { z } from 'zod'
import { RPC_CHANNELS as c } from './channels'
import type { SendMessageOptions, FileAttachment, FileAttachmentInput, CredentialResponse, PermissionResponseOptions, TaskCreateRequest, TaskPlanningInput } from './dto'
import type { ContentBadge } from '@phaneris/core/types'
import { LlmConnectionSchema } from '../config/schemas'
import { THINKING_LEVEL_IDS } from '../agent/thinking-levels'
import { MemorySuppressionQuerySchema, MemorySuppressionMergeSchema } from './assistant-memory'
import { AssistantDispatchSchema, AssistantWorkQuerySchema } from '@phaneris/session-tools-core/delegation-contracts'
import { ResidentContextSchema, ResidentEventsQuerySchema } from '@phaneris/session-tools-core/resident-context-contracts'
import { TaskOutputVisibilitySchema } from '@phaneris/session-tools-core/task-result-contracts'
import { DelegationTaskControlSchema, DelegationTaskDispatchSchema, DelegationTaskQuerySchema, DelegationTaskRetryDeliverySchema, DelegationTaskVerifySchema } from '@phaneris/session-tools-core/task-delegation-contracts'
import { WorkerControlSchema } from '@phaneris/session-tools-core/worker-control-contracts'
import { SessionHistoryQuerySchema } from '@phaneris/session-tools-core/session-history-contracts'
import { messageReferencesSchema, readerFollowUpChangeSchema, submittedReaderFollowUpsSchema } from './reader-follow-ups'

const text = z.string()
const id = text.min(1)
const object = z.record(z.string(), z.unknown())
const strings = z.array(text)
// A ZodType<T> annotation alone doesn't catch an omitted optional DTO key.
// Every field, including optional ones, must be accounted for in a strict shape.
type FieldsOf<T> = { [K in keyof T]-?: z.ZodType<T[K]> }
const upload = z.object({
  type: z.enum(['image', 'text', 'pdf', 'office', 'audio', 'unknown']), path: text, name: text,
  mimeType: text, size: z.number().nonnegative(), base64: text.optional(), text: text.optional(),
  thumbnailBase64: text.optional(),
} satisfies FieldsOf<FileAttachmentInput>).strict()
const attachment = z.object({
  ...upload.shape, storedPath: text.min(1).optional(), markdownPath: text.min(1).optional(),
} satisfies FieldsOf<FileAttachment>).strict()
const sendOptions: z.ZodType<SendMessageOptions> = z.object({
  skillSlugs: strings.optional(), clientInputId: text.min(1).max(512).optional(), optimisticMessageId: text.optional(), hidden: z.boolean().optional(),
  badges: z.array(z.object({
    type: z.enum(['source', 'skill', 'context', 'command', 'file', 'folder']),
    label: text, rawText: text, start: z.number().int(), end: z.number().int(),
    iconDataUrl: text.optional(), collapsedLabel: text.optional(), filePath: text.optional(),
  } satisfies FieldsOf<ContentBadge>).strict()).optional(),
  thinkingLevel: z.enum(THINKING_LEVEL_IDS).optional(),
  readerFollowUps: submittedReaderFollowUpsSchema.optional(),
  references: messageReferencesSchema.optional(),
} satisfies FieldsOf<SendMessageOptions>).strict()
const credential: z.ZodType<CredentialResponse> = z.object({
  type: z.literal('credential'), cancelled: z.boolean(), value: text.optional(), username: text.optional(),
  password: text.optional(), headers: z.record(z.string(), text).optional(),
} satisfies FieldsOf<CredentialResponse>).strict()
const scope = z.enum(['session', 'working']).optional()
// JSON represents skipped optional positional parameters as null. Only
// positions declared by the active method can appear in a frame.
const tuple = <Items extends [z.ZodType, ...z.ZodType[]] | []>(...items: Items): z.ZodTuple<Items, null> => {
  const checked = items.map(item => item.isOptional() ? item.nullable() : item)
  return (checked.length ? z.tuple(checked as [z.ZodType, ...z.ZodType[]]) : z.tuple([])) as z.ZodTuple<Items, null>
}
const pendingRequest = tuple(id, id, z.discriminatedUnion('reason', [
  z.object({ reason: z.literal('not-owner'), bindingId: id.optional() }).strict(),
  z.object({ reason: z.literal('not-on-binding-allowlist'), bindingId: id }).strict(),
]))
export const RPC_INPUT_CONTRACTS = {
  [c.messaging.ALLOW_PENDING_SENDER]: pendingRequest,
  [c.messaging.DISMISS_PENDING_SENDER]: pendingRequest,
  [c.messaging.SET_PLATFORM_ACCESS_MODE]: tuple(id, z.enum(['open', 'owner-only'])),
  [c.tasks.CREATE]: tuple(id, z.object({
    yaml: text, operationId: text.min(1).max(256).optional(), orchestratorSessionId: text.optional(), attachToExistingSession: text.optional(),
    planning: z.object({ startAt: text.nullish(), dueAt: text.nullish(), statusId: text.optional(),
      progress: z.number().nullish(), isMilestone: z.boolean().optional(), parentId: text.nullish(), dependencyIds: strings.optional(),
    } satisfies FieldsOf<TaskPlanningInput>).strict().optional(),
  } satisfies FieldsOf<TaskCreateRequest>).strict()),
  [c.residentAssistant.GET]: tuple(id),
  [c.residentAssistant.CONTEXT]: tuple(id, ResidentContextSchema),
  [c.residentAssistant.EVENTS]: tuple(id, ResidentEventsQuerySchema),
  [c.residentAssistant.DISPATCH]: tuple(id, AssistantDispatchSchema),
  [c.residentAssistant.WORK]: tuple(id, AssistantWorkQuerySchema),
  [c.residentAssistant.CONTROL]: tuple(id, WorkerControlSchema),
  [c.residentAssistant.ORIGINALS]: tuple(id, id, SessionHistoryQuerySchema),
  [c.residentAssistant.EXECUTION_MODE]: tuple(id, z.enum(['safe', 'ask', 'allow-all'])),
  [c.residentAssistant.CANCEL_WORK]: tuple(id, id),
  [c.residentAssistant.OUTPUT_VISIBILITY]: tuple(id, TaskOutputVisibilitySchema),
  [c.residentAssistant.TASKS]: tuple(id, DelegationTaskQuerySchema),
  [c.residentAssistant.TASKS_CONTROL]: tuple(id, DelegationTaskControlSchema),
  [c.residentAssistant.TASKS_DISPATCH]: tuple(id, id, DelegationTaskDispatchSchema),
  [c.residentAssistant.TASKS_VERIFY]: tuple(id, DelegationTaskVerifySchema),
  [c.residentAssistant.TASKS_RETRY_DELIVERY]: tuple(id, DelegationTaskRetryDeliverySchema),
  [c.assistantMemory.SUPPRESSION_EXPORT]: tuple(id, MemorySuppressionQuerySchema),
  [c.assistantMemory.SUPPRESSION_MERGE]: tuple(id, MemorySuppressionMergeSchema),
  [c.drafts.READER_FOLLOW_UPS]: tuple(id, readerFollowUpChangeSchema.optional()),
  [c.sessions.SEND_MESSAGE]: tuple(id, text, z.array(attachment).optional(), z.array(object).optional(), sendOptions.optional()),
  [c.sessions.CREATE]: tuple(id, object.optional()),
  [c.sessions.DELETE]: tuple(id),
  [c.sessions.CANCEL]: tuple(id, z.boolean().optional()),
  [c.sessions.KILL_SHELL]: tuple(id, id),
  [c.sessions.RESPOND_TO_PERMISSION]: tuple(id, id, z.boolean(), z.boolean(), z.object({
    rememberForMinutes: z.number().finite().int().min(1).max(60).optional(),
  } satisfies FieldsOf<PermissionResponseOptions>).strict().optional()),
  [c.sessions.RESPOND_TO_CREDENTIAL]: tuple(id, id, credential),
  [c.sessions.RESPOND_TO_ASK_USER]: tuple(id, id, object),
  [c.sessions.COMMAND]: tuple(id, object),
  [c.sessions.READ_MESSAGES]: tuple(id, object.optional()),
  [c.sessions.READ_HISTORY]: tuple(id, z.discriminatedUnion('source', [
    z.object({ source: z.literal('file'), before: z.number().int().positive(), generation: text.max(256) }),
    z.object({ source: z.literal('host'), before: id.max(1024), generation: text.max(256) }),
  ]).optional()),
  [c.sessions.CLOSE_MESSAGES_READ]: tuple(id, id),
  [c.sessions.GET_RECOVERY_EVIDENCE]: tuple(id, id.optional()),
  [c.sessions.GET_RELIABILITY]: tuple(id),
  [c.sessions.GET_FILE_NET_CHANGES]: tuple(id),
  [c.sessions.RECONCILE_TOOL]: tuple(id, object),
  [c.sessions.QUERY_RECONCILE_TOOL]: tuple(id, id),
  [c.sessions.RECONCILE_MODEL]: tuple(id, object),
  [c.sessions.GET_FILES]: tuple(id, scope),
  [c.sessions.WATCH_FILES]: tuple(id, scope),
  [c.sessions.UNWATCH_FILES]: tuple(scope),
  [c.sessions.GET_NOTES]: tuple(id),
  [c.sessions.SET_NOTES]: tuple(id, text),
  [c.sessions.EXPORT]: tuple(id),
  [c.sessions.IMPORT]: tuple(id, z.unknown(), z.enum(['move', 'fork'])),
  [c.sessions.EXPORT_REMOTE_TRANSFER]: tuple(id),
  [c.sessions.IMPORT_REMOTE_TRANSFER]: tuple(id, object),
  [c.file.RESOLVE]: tuple(text, id.optional(), text.optional()),
  [c.file.READ]: tuple(text),
  [c.file.READ_DATA_URL]: tuple(text),
  [c.file.READ_PREVIEW_DATA_URL]: tuple(text, z.number().positive().optional()),
  [c.file.READ_BINARY]: tuple(text),
  [c.file.OPEN_DIALOG]: tuple(),
  [c.file.READ_ATTACHMENT]: tuple(text),
  [c.file.READ_USER_ATTACHMENT]: tuple(text),
  [c.file.STORE_ATTACHMENT]: tuple(id, upload),
  [c.file.GENERATE_THUMBNAIL]: tuple(text, text),
  [c.plugins.LIST]: tuple(id),
  [c.plugins.ANALYZE_INSTALL]: tuple(id, text),
  [c.plugins.INSTALL]: tuple(id, text),
  [c.plugins.ANALYZE_UNINSTALL]: tuple(id, id),
  [c.plugins.UNINSTALL]: tuple(id, id),
  [c.credentials.HEALTH_CHECK]: tuple(),
  [c.transfer.START]: tuple(z.object({ totalBytes: z.number().int().nonnegative(), chunkCount: z.number().int().positive(),
    channel: id, args: z.array(z.unknown()), largeArgIndex: z.number().int().nonnegative(), checksum: text.optional() }).strict()),
  [c.transfer.CHUNK]: tuple(z.object({ transferId: id, index: z.number().int().nonnegative(), data: text.min(1) }).strict()),
  [c.transfer.COMMIT]: tuple(z.object({ transferId: id }).strict()),
  [c.transfer.ABORT]: tuple(z.object({ transferId: id }).strict()),
  [c.sources.SAVE_CREDENTIALS]: tuple(id, id, text),
  [c.oauth.STATUS]: tuple(z.object({flowId:id}).strict()),
  [c.llmConnections.SAVE]: tuple(LlmConnectionSchema),
  [c.llmConnections.GET_API_KEY]: tuple(id),
  [c.llmConnections.DELETE]: tuple(id),
  [c.llmConnections.SET_DEFAULT]: tuple(id),
} as const satisfies Readonly<Record<string, z.ZodType<unknown[]>>>

export type RpcSchemaArguments<Channel extends keyof typeof RPC_INPUT_CONTRACTS> = z.output<(typeof RPC_INPUT_CONTRACTS)[Channel]>

export function validateRpcArguments(channel: string, args: unknown): unknown[] {
  if (!Array.isArray(args)) throw new Error(`Invalid RPC arguments for ${channel}: expected array`)
  const contract = (RPC_INPUT_CONTRACTS as Readonly<Record<string, z.ZodType<unknown[]>>>)[channel]
  if (contract) {
    const result = contract.safeParse(args)
    if (!result.success) throw new Error(`Invalid RPC arguments for ${channel}: ${result.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`)
  }
  // Validate without stripping fields, coercing values or replacing existing domain validation.
  return args
}
