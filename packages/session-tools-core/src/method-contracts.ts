import { z } from 'zod'

const id = z.string().trim().min(1).max(200)
const revision = z.number().int().positive()
const condition = z.string().trim().min(1).max(480)
export const LearnedMethodSelectionSchema = z.object({ id, revision, reason: condition }).strict()
export const MethodCommandSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('propose'),
      taskId: id,
      sourceMessageId: id,
      methodId: id.optional(),
      reviewId: id.optional(),
      quote: z.string().trim().min(1).max(2000),
      name: z.string().trim().min(1).max(120),
      applies: condition,
      excludes: condition,
      body: z.string().trim().min(1).max(6000),
      learnRequestQuote: condition.optional(),
      expectedRevision: revision.optional(),
    })
    .strict(),
  z.object({ action: z.literal('grant_publication'), authorityQuote: condition }).strict(),
  z.object({ action: z.literal('revoke_publication'), authorityQuote: condition }).strict(),
  z.object({ action: z.literal('no_candidate'), reason: condition }).strict(),
  z.object({ action: z.literal('search'), query: condition, projectId: id.optional() }).strict(),
  z
    .object({ action: z.literal('list'), state: z.enum(['candidate', 'active', 'disabled', 'publishing', 'superseded']).optional() })
    .strict(),
  z.object({ action: z.literal('inspect'), id, revision: revision.optional() }).strict(),
  z.object({ action: z.literal('publish'), id, revision, authorityQuote: condition.optional() }).strict(),
  z.object({ action: z.literal('disable'), id, revision, authorityQuote: condition }).strict(),
])
export type MethodCommand = z.infer<typeof MethodCommandSchema>
export type MethodProposal = Extract<MethodCommand, { action: 'propose' }>
