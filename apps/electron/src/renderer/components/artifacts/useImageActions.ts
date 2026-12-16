import { useCallback, type RefObject } from 'react'
import { useSetAtom, useStore, type Atom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { readerFollowUpSchema } from '@phaneris/shared/protocol'
import { toast } from '@phaneris/ui/ui/toast'
import { accessReaderDraftAtom } from '@/atoms/reader-follow-ups'
import type { RichTextInputHandle } from '@/components/ui/rich-text-input'

interface ImageActionsOptions {
  workspaceId?: string
  sessionId?: string
  inputDraft?: Atom<string>
  inputValue?: string
  onInputChange?: (value: string) => void
  textareaRef: RefObject<RichTextInputHandle | null>
}

/** Bind the cards to the same reader draft and text composer as the current chat. */
export function useImageActions({ workspaceId, sessionId, inputDraft, inputValue, onInputChange, textareaRef }: ImageActionsOptions) {
  const { t } = useTranslation()
  const store = useStore()
  const accessReaderDraft = useSetAtom(accessReaderDraftAtom)
  const onReuse = useCallback(async (params: Record<string, unknown>) => {
    if (!onInputChange || !params.prompt) return
    const draft = inputDraft ? store.get(inputDraft) : inputValue
    // Keep the user's draft and require Send. Never replay a paid call or reuse its destination.
    const { prompt, referenceArtifactId, referenceRevision, editRegion, size, quality, aspectRatio, background, outputFormat } = params
    if (editRegion) {
      if (!workspaceId || !sessionId || typeof referenceArtifactId !== 'string' || typeof referenceRevision !== 'string') {
        return toast.error(t('fileReader.followUpFailed'))
      }
      try {
        const { artifact, activePath } = await window.electronAPI.getArtifact(workspaceId, referenceArtifactId, referenceRevision, sessionId)
        const item = readerFollowUpSchema.parse({
          id: crypto.randomUUID(), createdAt: Date.now(), quote: '', note: prompt, editRegion,
          source: { title: artifact.title, path: activePath, sourceSessionId: sessionId,
            artifactId: artifact.id, revision: referenceRevision, location: t('imageFlow.editRegion') },
        })
        await accessReaderDraft({ workspaceId, sessionId }, { type: 'save', item })
        toast.info(t('fileReader.savedInChat'))
      } catch { toast.error(t('fileReader.followUpFailed')) }
      return
    }
    const options = Object.fromEntries(Object.entries({ referenceArtifactId, referenceRevision, size, quality,
      aspectRatio, background, outputFormat }).filter(([, value]) => value != null && value !== 'auto'))
    const content = [t('imageFlow.regenerate'), String(prompt), Object.keys(options).length ? JSON.stringify(options) : '']
    onInputChange([draft, content.filter(Boolean).join('\n')].filter(Boolean).join('\n\n'))
    requestAnimationFrame(() => textareaRef.current?.focus())
  }, [accessReaderDraft, inputDraft, inputValue, onInputChange, workspaceId, sessionId, store, t, textareaRef])
  return {
    owner: workspaceId && sessionId ? { workspaceId, sessionId } : undefined,
    onReuse: onInputChange ? onReuse : undefined,
  }
}
