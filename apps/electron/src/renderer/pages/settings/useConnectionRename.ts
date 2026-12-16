/** Inline connection name editing on the models page. */
import { useCallback, useState } from 'react'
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
      if (connection) {
        const result = await window.electronAPI.saveLlmConnection({ ...connection, name: trimmedName })
        if (result.success) {
          refreshLlmConnections?.()
        } else {
          console.error('Failed to rename connection:', result.error)
        }
      }
    } catch (error) {
      console.error('Failed to rename connection:', error)
    }
    setRenameDialogOpen(false)
    setRenamingConnection(null)
    setRenameValue('')
  }, [renamingConnection, renameValue, refreshLlmConnections])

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
