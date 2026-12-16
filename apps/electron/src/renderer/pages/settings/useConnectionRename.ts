/** Inline connection name editing on the models page. */
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@phaneris/ui/ui/toast'
import type { LlmConnectionWithStatus } from '../../../shared/types'

export interface ConnectionRename {
  renameDialogOpen: boolean
  setRenameDialogOpen: (open: boolean) => void
  renamingConnection: { slug: string; name: string } | null
  renameValue: string
  setRenameValue: (value: string) => void
  handleRenameClick: (connection: LlmConnectionWithStatus) => void
  handleRenameSubmit: () => Promise<void>
}

export function useConnectionRename(refreshLlmConnections?: () => void): ConnectionRename {
  const { t } = useTranslation()
  const [renameDialogOpen, setRenameDialogOpen] = useState(false)
  const [renamingConnection, setRenamingConnection] = useState<{ slug: string; name: string } | null>(null)
  const [renameValue, setRenameValue] = useState('')

  const handleRenameClick = useCallback((connection: LlmConnectionWithStatus) => {
    setRenamingConnection({ slug: connection.slug, name: connection.name })
    setRenameValue(connection.name)
    // Let the inline field take focus before the menu finishes closing.
    setRenameDialogOpen(true)
  }, [])

  const handleRenameSubmit = useCallback(async () => {
    if (!renamingConnection || !window.electronAPI) return
    const trimmedName = renameValue.trim()
    if (!trimmedName || trimmedName === renamingConnection.name) {
      setRenameDialogOpen(false)
      return
    }
    try {
      // Get the full connection, update name, and save
      const connection = await window.electronAPI.getLlmConnection(renamingConnection.slug)
      if (!connection) throw new Error('Connection unavailable')
      const result = await window.electronAPI.saveLlmConnection({ ...connection, name: trimmedName })
      if (!result.success) throw new Error(result.error)
      void refreshLlmConnections?.()
    } catch (error) {
      console.error('Failed to rename connection:', error)
      toast.error(t('toast.failedToSaveSetting', { setting: t('settings.ai.renameConnection') }))
      return
    }
    setRenameDialogOpen(false)
    setRenamingConnection(null)
    setRenameValue('')
  }, [renamingConnection, renameValue, refreshLlmConnections, t])

  return {
    renameDialogOpen,
    setRenameDialogOpen,
    renamingConnection,
    renameValue,
    setRenameValue,
    handleRenameClick,
    handleRenameSubmit,
  }
}
