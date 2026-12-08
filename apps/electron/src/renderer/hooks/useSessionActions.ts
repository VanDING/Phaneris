import type { SessionActionResult } from '@/hooks/useCommitSessionAction'
import { useCallback } from "react"
import { useTranslation } from "react-i18next"
import { toast } from '@phaneris/ui/ui/toast'

interface UseSessionActionsOptions {
  onFlag?: (sessionId: string) => SessionActionResult
  onUnflag?: (sessionId: string) => SessionActionResult
  onArchive?: (sessionId: string) => SessionActionResult
  onUnarchive?: (sessionId: string) => SessionActionResult
  onDelete: (sessionId: string, skipConfirmation?: boolean) => Promise<boolean>
}

export function useSessionActions({
  onFlag,
  onUnflag,
  onArchive,
  onUnarchive,
  onDelete,
}: UseSessionActionsOptions) {
  const { t } = useTranslation()

  const handleFlagWithToast = useCallback(async (sessionId: string) => {
    if (!onFlag || await onFlag(sessionId) === false) return
    toast(t('toast.sessionFlagged'), {
      description: t('toast.sessionFlaggedDesc'),
      action: onUnflag ? {
        label: t('toast.undo'),
        onClick: () => onUnflag(sessionId),
      } : undefined,
    })
  }, [onFlag, onUnflag, t])

  const handleUnflagWithToast = useCallback(async (sessionId: string) => {
    if (!onUnflag || await onUnflag(sessionId) === false) return
    toast(t('toast.sessionFlagRemoved'), {
      description: t('toast.sessionFlagRemovedDesc'),
      action: onFlag ? {
        label: t('toast.undo'),
        onClick: () => onFlag(sessionId),
      } : undefined,
    })
  }, [onFlag, onUnflag, t])

  const handleArchiveWithToast = useCallback(async (sessionId: string) => {
    if (!onArchive || await onArchive(sessionId) === false) return
    toast(t('toast.sessionArchived'), {
      description: t('toast.sessionArchivedDesc'),
      action: onUnarchive ? {
        label: t('toast.undo'),
        onClick: () => onUnarchive(sessionId),
      } : undefined,
    })
  }, [onArchive, onUnarchive, t])

  const handleUnarchiveWithToast = useCallback(async (sessionId: string) => {
    if (!onUnarchive || await onUnarchive(sessionId) === false) return
    toast(t('toast.sessionRestored'), {
      description: t('toast.sessionRestoredDesc'),
      action: onArchive ? {
        label: t('toast.undo'),
        onClick: () => onArchive(sessionId),
      } : undefined,
    })
  }, [onArchive, onUnarchive, t])

  const handleDeleteWithToast = useCallback(async (sessionId: string): Promise<boolean> => {
    // Confirmation dialog is shown by handleDeleteSession in App.tsx
    // We await so toast only shows after successful deletion (if user confirmed)
    const deleted = await onDelete(sessionId)
    if (deleted) {
      toast(t('toast.sessionDeleted'))
    }
    return deleted
  }, [onDelete, t])

  return {
    handleFlagWithToast,
    handleUnflagWithToast,
    handleArchiveWithToast,
    handleUnarchiveWithToast,
    handleDeleteWithToast,
  }
}
