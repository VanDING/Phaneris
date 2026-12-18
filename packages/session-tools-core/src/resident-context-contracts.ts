import { z } from 'zod'
import type { RequestContextSnapshot } from '@phaneris/core/types'

export const ResidentSourceSchema = z.object({ sessionId: z.string().min(1).max(200), messageId: z.string().min(1).max(200),
  expectedContentHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  range: z.object({ offset: z.number().int().nonnegative(), end: z.number().int().nonnegative() }).strict().refine(r => r.end > r.offset).optional(),
  quote: z.string().min(1).max(6000).optional().describe('Exact unique original text instead of numeric UTF-16 offsets. The Host resolves it into a versioned range; use a precise clause for partial correction.') }).strict().refine(s => !s.quote || !s.range, 'Use quote or range, not both')
export const ResidentContextSchema = z.object({ action: z.literal('reset') }).strict()
export type ResidentContextCommand = z.infer<typeof ResidentContextSchema>
export type ResidentSource = z.infer<typeof ResidentSourceSchema>
export interface ResidentDependencies {
  sources: Array<import('@phaneris/core/types').SourceMaterialReference & { ranges?: Array<{ offset: number; end: number }> }>
  knowledge?: import('@phaneris/core/types').KnowledgeMaterialReference[]
}
export interface ResidentSegment {
  id: string
  runOperationId: string
  inputMessageId: string
  createdAt: number
  cursor: number
  generationFloor: number
  memoryVersion: number
  dependencies: ResidentDependencies
  observedDependencies?: ResidentDependencies
  selectedInputs: string[]
  omittedItems: number
  eventIds: string[]
  materials?: Array<ResidentSource & { contentHash: string; characters: number }>
  reading?: { bytesRead: number; indexScanBytes: number; decodedRecords: number; selectedCharacters: number; rebuilds: number }
  diagnostic?: { code: string; message: string }
  requests: Array<{ providerRequestId: string; modelOperationId?: string; requestHash: string; dependencies: ResidentDependencies;
    calls?: Array<{ id: string; name: string }>; configRevision?: string; invalidation?: import('@phaneris/core/types').SessionDelegationInput['invalidation']; snapshot?: RequestContextSnapshot; disposition: 'entered' | 'committed' | 'stale' }>
}
export interface ResidentContextState { activeSegment?: ResidentSegment; resetAfter?: string }
export const ResidentEventsQuerySchema = z.object({ after: z.number().int().nonnegative().optional(), limit: z.number().int().min(1).max(100).optional() }).strict()
export interface ResidentInboxEvent {
  branchIds?: string[]
  projectId?: string | null
  eventId: string; sequence: number; workspaceId: string; delegationId: string; assistantSessionId: string; originMessageId: string
  kind: string; sessionId?: string; inputMessageId?: string; result?: { sessionId: string; messageId: string }
  request?: { sessionId: string; requestId: string; kind: 'permission' | 'ask_user' }
  createdAt: number
  phase: 'pending' | 'prepared' | 'entered' | 'handled' | 'attention' | 'delivered'
  enteredRunId?: string; delivery?: { sessionId: string; messageId: string }
}
export interface ResidentEventsPage { items: ResidentInboxEvent[]; nextAfter: number | null }
