import type { AnnotationV1 } from '@phaneris/core/types'
import type { MessageAnnotationCommand } from '@phaneris/shared/protocol'

const MAX_ANNOTATIONS_PER_MESSAGE = 200
const MAX_ANNOTATION_JSON_BYTES = 32 * 1024

function validateSize(annotation: AnnotationV1): void {
  if (Buffer.byteLength(JSON.stringify(annotation), 'utf8') > MAX_ANNOTATION_JSON_BYTES) {
    throw new Error('Annotation exceeds the size limit')
  }
}

function sameHighlight(first: AnnotationV1, second: AnnotationV1): boolean {
  const firstRange = first.target.selectors.find(selector => selector.type === 'text-position')
  const secondRange = second.target.selectors.find(selector => selector.type === 'text-position')
  if (firstRange && secondRange) return firstRange.start === secondRange.start && firstRange.end === secondRange.end

  const firstBlock = first.target.selectors.find(selector => selector.type === 'block')
  const secondBlock = second.target.selectors.find(selector => selector.type === 'block')
  if (!firstBlock || !secondBlock) return false
  return firstBlock.blockId && secondBlock.blockId
    ? firstBlock.blockId === secondBlock.blockId : firstBlock.path === secondBlock.path
}

export function changeMessageAnnotations(
  existing: AnnotationV1[],
  sessionId: string,
  command: MessageAnnotationCommand,
): AnnotationV1[] | undefined {
  const { messageId } = command
  if (command.type === 'addAnnotation') {
    const { annotation } = command
    if (!annotation?.id || !annotation.target?.selectors?.length || annotation.target.source?.messageId !== messageId) {
      throw new Error('Invalid annotation target')
    }
    if (existing.some(item => item.id === annotation.id)) return undefined
    if (existing.length >= MAX_ANNOTATIONS_PER_MESSAGE) throw new Error('This message has reached the annotation limit')
    const next: AnnotationV1 = {
      ...annotation,
      schemaVersion: 1,
      target: { ...annotation.target, source: { ...annotation.target.source, sessionId, messageId } },
    }
    validateSize(next)
    if (existing.some(item => sameHighlight(item, next))) throw new Error('This passage already has an annotation')
    return [...existing, next]
  }

  const index = existing.findIndex(item => item.id === command.annotationId)
  if (command.type === 'removeAnnotation') {
    return index === -1 ? undefined : existing.filter(item => item.id !== command.annotationId)
  }
  if (index === -1) throw new Error('Annotation no longer exists')

  const { patch } = command
  if ((patch.target?.source?.messageId && patch.target.source.messageId !== messageId)
    || patch.target?.selectors?.length === 0) throw new Error('Invalid annotation target')

  const current = existing[index]!
  const updated: AnnotationV1 = {
    ...current,
    ...patch,
    id: current.id,
    schemaVersion: current.schemaVersion,
    target: {
      ...current.target,
      ...patch.target,
      source: { ...current.target.source, ...patch.target?.source, sessionId, messageId },
    },
    updatedAt: Date.now(),
  }
  validateSize(updated)
  const next = existing.slice()
  next[index] = updated
  return next
}
