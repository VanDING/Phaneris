import type { TFunction } from 'i18next'
import { toast } from '@phaneris/ui/ui/toast'
import { confirmDialog } from '@/components/ConfirmDialogHost'

const pending = new Set<string>()

export async function deleteSourceWithConfirmation(workspaceId: string, source: { slug: string; name: string }, t: TFunction) {
  const key = JSON.stringify([workspaceId, source.slug])
  if (pending.has(key)) return false
  pending.add(key)
  try {
    if (!(await confirmDialog({
      title: t('sourceInfo.confirmDelete', { name: source.name }),
      description: t('sourceInfo.confirmDeleteDescription'),
      confirmLabel: t('common.delete'),
    }))) return false
    await window.electronAPI.deleteSource(workspaceId, source.slug)
    toast.success(t('sourceInfo.deletedSource', { name: source.name }))
    return true
  } catch (error) {
    console.error('[Sources] Delete failed:', error)
    toast.error(t('sourceInfo.failedToDelete'))
    return false
  } finally {
    pending.delete(key)
  }
}
