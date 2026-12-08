import { useMemo } from 'react'
import { atom, useAtomValue, useStore } from 'jotai'
import { useTranslation } from 'react-i18next'
import { toast } from '@phaneris/ui/ui/toast'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { useAppShellContext } from '@/context/AppShellContext'
import type { SessionStatusId } from '@/config/session-status-config'
import { commitBatchSessionChanges, summarizeSelectedSessions, toggleBatchLabel } from '@/lib/session-batch-actions'
import type { SessionActionResult } from './useCommitSessionAction'
import { useSessionSelectionStore } from './useSession'
import { clearMultiSelect, removeFromSelection } from './useMultiSelect'

const sessionBatchPendingAtom = atom(false)
const quiet = { silent: true }

export function useSessionBatchActions() {
  const { t } = useTranslation()
  const store = useStore()
  const { state, setState } = useSessionSelectionStore()
  const { selectedIds } = state
  const {
    onArchiveSession, onSessionStatusChange, onSessionLabelsChange, onFlagSession, onUnflagSession, onDeleteSessions,
  } = useAppShellContext()
  const metadata = useAtomValue(sessionMetaMapAtom)
  const selected = useMemo(() => [...selectedIds].flatMap(id => {
    const row = metadata.get(id)
    return row ? [row] : []
  }), [selectedIds, metadata])
  const summary = useMemo(() => summarizeSelectedSessions(selected), [selected])

  async function commit<T extends { id: string }>(
    changes: readonly T[],
    apply: (change: T) => SessionActionResult,
    message?: 'multiSelect.archived' | 'multiSelect.updated',
  ) {
    if (!changes.length || store.get(sessionBatchPendingAtom)) return
    store.set(sessionBatchPendingAtom, true)
    try {
      const { succeeded, failed } = await commitBatchSessionChanges(changes, apply)
      if (message === 'multiSelect.archived' && succeeded.length) {
        setState(current => current.selectedIds === selectedIds ? removeFromSelection(current, succeeded) : current)
      }
      const description = message && succeeded.length
        ? t(message, { count: succeeded.length, total: changes.length }) : undefined
      if (failed.length) {
        toast.error(t('multiSelect.failed', { count: failed.length, total: changes.length }), { description })
      } else if (description) {
        toast.success(description)
      }
    } finally {
      store.set(sessionBatchPendingAtom, false)
    }
  }

  return {
    ...summary,
    selectedIds,
    clearMultiSelect: () => setState(clearMultiSelect),
    handleBatchSetStatus: (status: SessionStatusId) =>
      commit([...selectedIds].map(id => ({ id })), ({ id }) => onSessionStatusChange(id, status, quiet)),
    handleBatchToggleLabel: (labelId: string) => {
      if (!onSessionLabelsChange) return
      return commit(toggleBatchLabel(selected, labelId, summary.appliedLabelIds.has(labelId)),
        ({ id, labels }) => onSessionLabelsChange(id, labels, quiet))
    },
    handleBatchArchive: () =>
      commit([...selectedIds].map(id => ({ id })), ({ id }) => onArchiveSession(id, quiet), 'multiSelect.archived'),
    handleBatchFlag: (flag: boolean) => commit(
      selected.filter(session => Boolean(session.isFlagged) !== flag),
      ({ id }) => (flag ? onFlagSession : onUnflagSession)(id, quiet),
      'multiSelect.updated',
    ),
    handleBatchDelete: async () => {
      if (await onDeleteSessions([...selectedIds])) {
        setState(current => current.selectedIds === selectedIds ? clearMultiSelect(current) : current)
      }
    },
  }
}
