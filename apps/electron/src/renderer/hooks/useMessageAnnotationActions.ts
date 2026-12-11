import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnnotatableMarkdownDocumentProps } from '@phaneris/ui'
import { toast } from '@phaneris/ui/ui/toast'
import type { MessageAnnotationCommand } from '@phaneris/shared/protocol'

type Actions = Pick<AnnotatableMarkdownDocumentProps, 'onAddAnnotation' | 'onRemoveAnnotation' | 'onUpdateAnnotation'>

export function useMessageAnnotationActions(sessionId?: string): Actions {
  const { t } = useTranslation()
  return useMemo(() => {
    if (!sessionId) return {}
    const change = async (command: MessageAnnotationCommand, errorKey: string) => {
      try { await window.electronAPI.sessionCommand(sessionId, command) }
      catch (error) {
        toast.error(t(errorKey), { description: error instanceof Error ? error.message : String(error) })
        throw error
      }
    }
    return {
      onAddAnnotation: (messageId, annotation) => change({ type: 'addAnnotation', messageId, annotation }, 'toast.couldNotSaveHighlight'),
      onUpdateAnnotation: (messageId, annotationId, patch) => change({ type: 'updateAnnotation', messageId, annotationId, patch }, 'toast.couldNotUpdateHighlight'),
      onRemoveAnnotation: (messageId, annotationId) => change({ type: 'removeAnnotation', messageId, annotationId }, 'toast.couldNotRemoveHighlight'),
    }
  }, [sessionId, t])
}
