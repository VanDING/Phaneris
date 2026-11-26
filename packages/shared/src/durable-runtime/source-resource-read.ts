import { createHash } from 'node:crypto'
import { z } from 'zod'

const returnedText = z.object({ type: z.string(), text: z.string().optional() })
const toolResult = z.object({ content: z.union([z.string(), z.array(returnedText)]).optional(), contentBlocks: z.array(returnedText).optional() })
const readReference = z.object({ sourceSlug: z.string(), sourceVersion: z.string().regex(/^[a-f0-9]{64}$/),
  resultHash: z.string().regex(/^[a-f0-9]{64}$/) })
const readEnvelope = z.object({ reference: readReference.passthrough(), content: z.string() })

export const SOURCE_RESOURCE_READ_TOOL = 'mcp__session__source_read_resource'
export const sourceResourceReadSchema = readReference.extend({ sourceSlug: z.string().regex(/^[a-z0-9-]+$/).max(200),
  uri: z.string().min(1).max(2048), targetReturned: z.literal(true) })
export type SourceResourceRead = z.infer<typeof sourceResourceReadSchema>

export function verifiedResourceRead(sourceSlug: string, uri: string, result: unknown): SourceResourceRead | undefined {
  const reference = verifiedReadEnvelope(sourceSlug, result)
  if (reference?.targetReturned === true && reference.uri === uri) {
    return { sourceSlug, uri, sourceVersion: reference.sourceVersion, resultHash: reference.resultHash, targetReturned: true }
  }
}

export function verifiedReadEnvelope(slug: string, result: unknown) {
  const parsed = toolResult.safeParse(result)
  const texts = typeof result === 'string' ? [result] : parsed.success ? [
    ...(typeof parsed.data.content === 'string' ? [parsed.data.content] : parsed.data.content?.flatMap(block => block.type === 'text' && block.text ? [block.text] : []) ?? []),
    ...parsed.data.contentBlocks?.flatMap(block => block.type === 'text' && block.text ? [block.text] : []) ?? [],
  ] : []
  for (const text of texts) {
    let raw: unknown
    try { raw = JSON.parse(text) } catch { continue }
    const envelope = readEnvelope.safeParse(raw)
    if (envelope.success && envelope.data.reference.sourceSlug === slug
      && createHash('sha256').update(envelope.data.content).digest('hex') === envelope.data.reference.resultHash) {
      return envelope.data.reference
    }
  }
}
