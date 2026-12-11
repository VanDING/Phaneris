import { useEffect, useRef, useState } from 'react'
import { useSetAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { AnnotationIslandMenu, buildSelectionEntryTransition } from '@phaneris/ui'
import { toast } from '@phaneris/ui/ui/toast'
import type { ReaderFollowUp } from '@phaneris/shared/protocol'
import { accessReaderDraftAtom, submitSavedFollowUp, type ReaderOwner } from '@/atoms/reader-follow-ups'
import { useInputPreferences } from '@/hooks/useInputPreferences'

export function ReaderFollowUpMenu({ owner, item, anchor, existing, startEditing, onClose }: {
  owner: ReaderOwner; item: ReaderFollowUp; anchor: { x: number; y: number }
  existing?: boolean; startEditing?: boolean; onClose(): void
}) {
  const [editing, setEditing] = useState(Boolean(startEditing || existing))
  const [draft, setDraft] = useState(item.note)
  const [originalNote] = useState(item.note)
  const [{ sendMessageKey }] = useInputPreferences()
  const access = useSetAtom(accessReaderDraftAtom)
  const saving = useRef(false)
  const { t } = useTranslation()
  useEffect(() => {
    const outside = (event: Event) => {
      if (editing || (event.target as Element)?.closest?.('[data-ca-annotation-island]')) return
      onClose()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || saving.current) return
      event.preventDefault()
      event.stopImmediatePropagation()
      onClose()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)
    window.addEventListener('scroll', outside, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape, true)
      window.removeEventListener('scroll', outside, true)
    }
  }, [editing, onClose])
  async function change(note: string | null, send = false) {
    if (saving.current) return
    saving.current = true
    try {
      await access(owner, note === null ? { type: 'remove', items: [{ id: item.id, note: originalNote }] } :
        { type: 'save', item: { ...item, note: note.trim() }, previousNote: existing ? originalNote : undefined })
      onClose()
      if (send && !submitSavedFollowUp({ sessionId: owner.sessionId, annotationId: item.id })) toast.info(t('fileReader.savedInChat'))
    } catch (error) {
      toast.error(t('fileReader.followUpFailed'), { description: error instanceof Error ? error.message : String(error) })
    } finally { saving.current = false }
  }
  return <AnnotationIslandMenu isVisible anchor={anchor} sourceKey={item.id} replayNonce={0}
    activeView={editing ? 'confirm-follow-up' : 'compact'} mode="edit" draft={draft} onDraftChange={setDraft}
    onOpenFollowUp={() => setEditing(true)} onRequestEdit={() => setEditing(true)} onCancel={onClose}
    onSubmit={note => { if (note.trim()) void change(note) }} onDelete={existing ? () => void change(null) : undefined}
    onSubmitAndSend={note => { if (note.trim()) void change(note, true) }}
    sendMessageKey={sendMessageKey} transitionConfig={buildSelectionEntryTransition(null, null)} />
}
