import { z } from 'zod'
import type { ImageGenerateInput } from '@phaneris/session-tools-core'
import type { MessageReferences } from '@phaneris/core/types'

const imageEditRegion = z.object({
  x: z.number().min(0).lt(100), y: z.number().min(0).lt(100),
  width: z.number().positive().max(100), height: z.number().positive().max(100),
}).refine(r => r.x + r.width <= 100 + 1e-8 && r.y + r.height <= 100 + 1e-8)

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
    endSeconds: z.number().nonnegative().optional(),
    occurrence: z.number().int().nonnegative().optional(),
  }),
  /** The selected pixels from the version the reader actually displayed. */
  image: z.string().max(6_000_000).optional(),
  /** Only an explicit edit request has this field. Ordinary crop quotes remain questions. */
  editRegion: imageEditRegion.optional(),
})

// Validate without mutating the snapshot. In particular, retries use the original note bytes.
const selection = readerFollowUpSchema.pick({ id: true, quote: true }).extend({
  note: z.string().refine(value => !!value.trim()),
})
export const messageReferencesSchema: z.ZodType<MessageReferences> = z.object({
  version: z.literal(1),
  items: z.array(z.discriminatedUnion('kind', [
    selection.extend({ kind: z.literal('message'), messageId: z.string().min(1), role: z.enum(['assistant', 'plan']) }).strict(),
    selection.extend({ kind: z.literal('file'), source: readerFollowUpSchema.shape.source.strict(),
      attachmentIndex: z.number().int().nonnegative().optional(), editRegion: imageEditRegion.optional() }).strict(),
  ])).min(1),
}).strict().refine(({ items }) => items.every(item => item.kind !== 'file' || !item.editRegion ||
  (item.attachmentIndex === undefined && !!item.source.artifactId && /^[a-f0-9]{64}$/.test(item.source.revision ?? ''))),
  'Region edits require a pinned original image')

const imageReference = z.object({
  referenceArtifactId: z.string().min(1), referenceRevision: z.string().regex(/^[0-9a-f]{64}$/),
})
const editReference = imageReference.extend({ editRegion: imageEditRegion })
export const FILE_FOLLOW_UP_HEADING = '**File follow-ups**'
const editPrefix = 'image_generate '
const quotePrefix = 'Image reference '

export function imageFollowUpInstruction({ source, editRegion, image, quote }: ReaderFollowUp) {
  const reference = { referenceArtifactId: source.artifactId, referenceRevision: source.revision }
  if (editRegion) return editPrefix + JSON.stringify(editReference.parse({ ...reference, editRegion }))
  if (!image || quote || !/\.(png|jpe?g|webp)$/i.test(source.path)) return
  const result = imageReference.safeParse(reference)
  if (result.success) return quotePrefix + JSON.stringify(result.data)
}

/** Match only complete file entries, skipping the verbatim quotation fences. A document
 * can itself contain an example image instruction, which must stay visible and inert. */
export function parseImageFollowUps(message: string) {
  if (!message.includes(FILE_FOLLOW_UP_HEADING) || !(message.includes(editPrefix) || message.includes(quotePrefix))) return
  const lines = message.split(/\r?\n/)
  const start = lines.findIndex((line, i) => line === FILE_FOLLOW_UP_HEADING && lines[i + 1] === '' && /^\[#\d+\] /.test(lines[i + 2] ?? ''))
  if (start < 0) return
  const hidden = new Set([start, start + 1])
  const selections: z.infer<typeof editReference>[] = []
  let fence = ''
  for (let i = start + 2; i < lines.length; i++) {
    const line = lines[i]!
    if (fence) {
      if (line === fence) fence = ''
      continue
    }
    if (/^~{3,}$/.test(line)) { fence = line; continue }
    if (lines[i - 1] !== '' || !/^\[#\d+\] .+/.test(line) || !lines[i + 2]?.startsWith('→ ')) continue
    const instruction = lines[i + 1]!
    try {
      if (instruction.startsWith(editPrefix)) {
        selections.push(editReference.parse(JSON.parse(instruction.slice(editPrefix.length))))
      } else if (instruction.startsWith(quotePrefix)) {
        imageReference.strict().parse(JSON.parse(instruction.slice(quotePrefix.length)))
      } else continue
      hidden.add(i + 1)
    } catch { /* Preserve ordinary text that only resembles a file reference. */ }
  }
  if (hidden.size > 2) return { selections, lines, hidden }
}

/** A model may omit or round a coordinate. Constrain its edit to the user's actual selection.
 * This does not authorize a tool or supply a file path. Ownership and revision are checked by the host. */
export function bindImageSelection(input: ImageGenerateInput, message: string, references?: MessageReferences): ImageGenerateInput {
  // New turns use only explicit edit selections. Never interpret text in snapshots as routing.
  const selections = references ? references.items.flatMap(item => item.kind === 'file' && item.editRegion
    ? [editReference.parse({ referenceArtifactId: item.source.artifactId, referenceRevision: item.source.revision, editRegion: item.editRegion })]
    : []) : parseImageFollowUps(message)?.selections
  if (!selections?.length) return input
  const matches = selections.filter(item => item.referenceArtifactId === input.referenceArtifactId
    && (!input.referenceRevision || item.referenceRevision === input.referenceRevision))
  const selected = matches.length === 1 ? matches[0] : matches.find(item =>
    (['x', 'y', 'width', 'height'] as const).every(key => item.editRegion[key] === input.editRegion?.[key]))
  if (!selected) throw new Error('Use the exact referenceArtifactId, referenceRevision and editRegion from the selected image.')
  return { ...input, ...selected }
}

export type ReaderFollowUp = z.infer<typeof readerFollowUpSchema>
export const submittedReaderFollowUpsSchema = z.array(readerFollowUpSchema.pick({ id: true, note: true }))
export type SubmittedReaderFollowUps = z.infer<typeof submittedReaderFollowUpsSchema>
export type ReaderSource = ReaderFollowUp['source']
export type ReaderLocation = Pick<ReaderSource, 'page' | 'line' | 'sheet' | 'cell' | 'slide' | 'paragraph' | 'seconds' | 'endSeconds' | 'occurrence'> & {
  modifiedAt?: number
  column?: number
  quote?: string
}
export const readerFollowUpChangeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('save'), item: readerFollowUpSchema, previousNote: z.string().optional() }),
  z.object({ type: z.literal('remove'), items: submittedReaderFollowUpsSchema }),
])
export type ReaderFollowUpChange = z.infer<typeof readerFollowUpChangeSchema>
export interface ReaderFollowUpState { version: number; items: ReaderFollowUp[] }
