import { useCallback, useLayoutEffect, useRef } from 'react'
import type { AnnotationV1 } from '@phaneris/core'
import {
  createTextSelectionAnnotation,
  extractAnnotationSelectedText,
  hasExistingTextRangeAnnotation,
} from './annotation-core'
import type { ActiveAnnotationDetail, AnchoredSelection } from './interaction-state-machine'
import { clearDomSelection } from './selection-restore'

export interface AnnotationMutationHandlers {
  onAddAnnotation?: (messageId: string, annotation: AnnotationV1) => void | Promise<void>
  onRemoveAnnotation?: (messageId: string, annotationId: string) => void | Promise<void>
  onUpdateAnnotation?: (messageId: string, annotationId: string, patch: Partial<AnnotationV1>) => void | Promise<void>
}

type MutationOptions = AnnotationMutationHandlers & {
  messageId?: string
  sessionId?: string
  content: string
  annotations?: AnnotationV1[]
  canAnnotate: boolean
  pendingSelection: AnchoredSelection | null
  activeAnnotationDetail: ActiveAnnotationDetail | null
  markSubmitSuccess: () => void
  markDeleteSuccess: () => void
  closeSelectionMenu: () => void
}

export function useAnnotationMutations(options: MutationOptions) {
  const latest = useRef(options)
  useLayoutEffect(() => { latest.current = options })
  const working = useRef(false)

  const saveFollowUp = useCallback(async (draft: string) => {
    const {
      messageId, sessionId, content, annotations, canAnnotate, pendingSelection, activeAnnotationDetail,
      closeSelectionMenu, markSubmitSuccess, onAddAnnotation, onUpdateAnnotation,
    } = latest.current
    if (!messageId || working.current) return null
    const note = draft.trim()
    let annotationId: string
    let selectedText: string

    working.current = true
    try {
      if (activeAnnotationDetail) {
        const existing = annotations?.find(item => item.id === activeAnnotationDetail.annotationId)
        if (!existing || !onUpdateAnnotation) {
          closeSelectionMenu()
          return null
        }

        const updatedAt = Date.now()
        const meta = { ...existing.meta }
        delete meta.followUp
        if (note) meta.followUp = { text: note, updatedAt }

        annotationId = existing.id
        selectedText = extractAnnotationSelectedText(existing, content)
        await onUpdateAnnotation(messageId, annotationId, {
          body: [
            { type: 'highlight' },
            ...(note ? [{ type: 'note', text: note, format: 'plain' } as const] : []),
            ...existing.body.filter(body => body.type !== 'highlight' && body.type !== 'note'),
          ],
          intent: note ? 'comment' : 'highlight',
          updatedAt,
          meta,
        })
      } else {
        if (!canAnnotate || !onAddAnnotation || !pendingSelection) return null
        if (hasExistingTextRangeAnnotation(annotations, pendingSelection.start, pendingSelection.end, pendingSelection.selectedText)) {
          closeSelectionMenu()
          return null
        }

        const annotation = createTextSelectionAnnotation(messageId, pendingSelection, note, sessionId)
        annotationId = annotation.id
        selectedText = pendingSelection.selectedText
        await onAddAnnotation(messageId, annotation)
      }

      const current = latest.current
      if (messageId === current.messageId && activeAnnotationDetail === current.activeAnnotationDetail
        && pendingSelection === current.pendingSelection) {
        markSubmitSuccess()
        if (pendingSelection) clearDomSelection()
      }
      return note ? { messageId, annotationId, note, selectedText } : null
    } catch {
      // The persistence callback surfaces the error. Keep the editor and draft open.
      return null
    } finally {
      working.current = false
    }
  }, [])

  const handleDeleteActiveAnnotation = useCallback(async () => {
    const { messageId, activeAnnotationDetail, onRemoveAnnotation, markDeleteSuccess } = latest.current
    if (!messageId || !activeAnnotationDetail || !onRemoveAnnotation || working.current) return

    working.current = true
    try {
      await onRemoveAnnotation(messageId, activeAnnotationDetail.annotationId)
      if (messageId === latest.current.messageId && activeAnnotationDetail === latest.current.activeAnnotationDetail) {
        markDeleteSuccess()
      }
    } catch {
      // The persistence callback surfaces the error.
    } finally {
      working.current = false
    }
  }, [])

  const addBlockHighlight = useCallback(async (target: EventTarget | null) => {
    const { messageId, sessionId, annotations, onAddAnnotation, canAnnotate } = latest.current
    if (!canAnnotate || !messageId || !onAddAnnotation || working.current || !(target instanceof Element)) return
    const block = target.closest<HTMLElement>('[data-ca-block-path]')
    const path = block?.dataset.caBlockPath
    if (!path) return

    const blockId = block?.dataset.caBlockId || undefined
    const exists = annotations?.some(annotation => {
      const selector = annotation.target.selectors.find(item => item.type === 'block')
      if (!selector) return false
      return blockId && selector.blockId ? selector.blockId === blockId : selector.path === path
    })
    if (exists) return

    const createdAt = Date.now()
    working.current = true
    try {
      await onAddAnnotation(messageId, {
        id: `ann-${createdAt}-${Math.random().toString(36).slice(2, 8)}`,
        schemaVersion: 1,
        createdAt,
        intent: 'highlight',
        body: [{ type: 'highlight' }],
        target: {
          source: { sessionId: sessionId ?? '', messageId },
          selectors: [{
            type: 'block',
            blockType: (block?.dataset.caBlockType || 'paragraph') as Extract<
              AnnotationV1['target']['selectors'][number], { type: 'block' }
            >['blockType'],
            path,
            ...(blockId ? { blockId } : {}),
          }],
        },
        style: { color: 'yellow' },
      })
    } catch {
      // The persistence callback surfaces the error.
    } finally {
      working.current = false
    }
  }, [])

  return { saveFollowUp, handleDeleteActiveAnnotation, addBlockHighlight }
}
