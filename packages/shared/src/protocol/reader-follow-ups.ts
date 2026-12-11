import { z } from 'zod'

export const readerFollowUpSchema = z.object({
  id: z.string().min(1),
  createdAt: z.number().int().nonnegative(),
  note: z.string().trim().min(1),
  quote: z.string(),
  source: z.object({
    title: z.string().min(1),
    path: z.string().min(1),
    sourceSessionId: z.string().optional(),
    artifactId: z.string().optional(),
    revision: z.string().optional(),
    modifiedAt: z.number().optional(),
    location: z.string().optional(),
    page: z.number().int().positive().optional(),
    line: z.number().int().positive().optional(),
    sheet: z.string().optional(),
    cell: z.string().optional(),
    slide: z.number().int().positive().optional(),
    paragraph: z.number().int().positive().optional(),
    seconds: z.number().nonnegative().optional(),
    occurrence: z.number().int().nonnegative().optional(),
  }),
  /** The selected pixels from the version the reader actually displayed. */
  image: z.string().max(6_000_000).optional(),
})

export type ReaderFollowUp = z.infer<typeof readerFollowUpSchema>
export const submittedReaderFollowUpsSchema = z.array(readerFollowUpSchema.pick({ id: true, note: true }))
export type SubmittedReaderFollowUps = z.infer<typeof submittedReaderFollowUpsSchema>
export type ReaderSource = ReaderFollowUp['source']
export type ReaderLocation = Pick<ReaderSource, 'page' | 'line' | 'sheet' | 'cell' | 'slide' | 'paragraph' | 'seconds' | 'occurrence'> & {
  column?: number
  quote?: string
}
export const readerFollowUpChangeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('save'), item: readerFollowUpSchema, previousNote: z.string().optional() }),
  z.object({ type: z.literal('remove'), items: submittedReaderFollowUpsSchema }),
])
export type ReaderFollowUpChange = z.infer<typeof readerFollowUpChangeSchema>
export interface ReaderFollowUpState { version: number; items: ReaderFollowUp[] }
