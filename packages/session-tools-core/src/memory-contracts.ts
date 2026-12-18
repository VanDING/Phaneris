import { z } from 'zod'

const id = z.string().min(1).max(200).regex(/^\S(?:[\s\S]*\S)?$/, 'Identifier must not have surrounding whitespace')
export const MemorySourceSchema = z.object({ sessionId: id, messageId: id }).strict()
export const MemorySuppressionQuerySchema = z.object({ limit: z.number().int().min(1).max(1000).optional(),
  cursor: z.object({ version: z.number().int().nonnegative(), offset: z.number().int().nonnegative(), limit: z.number().int().min(1).max(1000) }).strict().optional() }).strict()
export const MemorySuppressionBundleSchema = z.object({ formatVersion: z.literal(1), workspaceId: id,
  entries: z.array(z.object({ memoryId: id, source: MemorySourceSchema }).strict()).min(1).max(1000) }).strict()
export const MemorySuppressionMergeSchema = MemorySuppressionBundleSchema.extend({ requestId: id }).strict()
export type MemorySuppressionQuery = z.infer<typeof MemorySuppressionQuerySchema>
export type MemorySuppressionMerge = z.infer<typeof MemorySuppressionMergeSchema>
export interface MemorySuppressionPage {
  formatVersion: 1; workspaceId: string; version: number
  entries: Array<{ memoryId: string; source: MemorySource }>
  nextCursor: { version: number; offset: number; limit: number } | null
}
export interface MemorySuppressionMergeResult { version: number; inserted: number; affectedIds: string[] }
export type MemorySource = z.infer<typeof MemorySourceSchema>
export interface MemorySourceResult extends MemorySource { content: string; role: string; timestamp?: number; projectId?: string; contentHash: string; directUser: boolean; observation?: import('@phaneris/core/types').ToolObservationReference }
export interface MemoryChanged { workspaceId: string; id: string; version: number }
