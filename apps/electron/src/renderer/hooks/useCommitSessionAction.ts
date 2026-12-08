import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@phaneris/ui/ui/toast'
import type { SessionCommand } from '../../shared/types'

export type SessionActionOptions = { silent?: boolean }
export type SessionActionResult = boolean | void | Promise<boolean | void>

type SessionMetadataCommand = Extract<SessionCommand, {
  type: 'flag' | 'unflag' | 'archive' | 'unarchive' | 'setSessionStatus' | 'setLabels'
}>

export function useCommitSessionAction() {
  const { t } = useTranslation()
  return useCallback(async (sessionId: string, command: SessionMetadataCommand, options?: SessionActionOptions) => {
    try {
      await window.electronAPI.sessionCommand(sessionId, command)
      return true
    } catch (error) {
      console.warn('Could not update chat', { sessionId, command: command.type, error })
      if (!options?.silent) toast.error(t('toast.sessionUpdateFailed'))
      return false
    }
  }, [t])
}
