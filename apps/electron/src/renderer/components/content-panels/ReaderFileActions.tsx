import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, Download, ExternalLink, FolderOpen, MoreHorizontal } from '@phaneris/ui/icons'
import { toast } from '@phaneris/ui/ui/toast'
import { canOpenFileWithDefaultApplication } from '../../../shared/file-reader-policy'
import { getClientPlatform } from '@/platform/client'
import { revealCurrentFile, transferFile, type FileActionTarget } from '@/platform/file-actions'
import { useTransportConnectionState } from '@/hooks/useTransportConnectionState'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { SessionHeaderIconButton } from '@/components/app-shell/SessionHeaderIconButton'

export function ReaderFileActions({ file, sourcePath, revealPath, directory = false, onCopyFailure, children }: {
  file?: FileActionTarget
  sourcePath: string
  revealPath?: string
  directory?: boolean
  onCopyFailure?: () => void
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const transport = useTransportConnectionState()
  const desktop = getClientPlatform().hasCapability('native-file')
  const local = desktop && transport?.mode === 'local'
  const copy = file?.copy || !local
  const transferable = file?.size === undefined || file.size <= 50 * 1024 * 1024
  const external = file && desktop && (directory ? local : canOpenFileWithDefaultApplication(file.name) && (!copy || transferable))
  const [busy, setBusy] = useState(false)
  const invoke = async (operation: () => Promise<void>) => {
    setBusy(true)
    try { await operation() }
    catch (error) { toast.error(t('toast.failedToOpenFile'), { description: String(error) }) }
    finally { setBusy(false) }
  }
  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(sourcePath)
      toast.success(t('toast.pathCopied'))
    } catch {
      onCopyFailure?.()
      toast.error(t('toast.copyFailed'))
    }
  }
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><SessionHeaderIconButton tooltip={t('common.moreActions')} disabled={busy}><MoreHorizontal /></SessionHeaderIconButton></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      {external && <DropdownMenuItem onSelect={() => void invoke(() => transferFile({ ...file, copy }, 'external'))}>
        <ExternalLink />{t(copy ? 'fileReader.openLocalCopy' : 'filePreview.openExternal')}
      </DropdownMenuItem>}
      {file && !directory && transferable && (!external || copy) && <DropdownMenuItem onSelect={() => void invoke(() => transferFile(file, 'download'))}>
        <Download />{t(local ? 'artifact.saveCopy' : 'fileReader.download')}
      </DropdownMenuItem>}
      {local && revealPath && <DropdownMenuItem onSelect={() => void invoke(() => revealCurrentFile(revealPath))}>
        <FolderOpen />{t('fileReader.reveal')}
      </DropdownMenuItem>}
      <DropdownMenuItem onSelect={() => void copyPath()}><Copy />{t('common.copyPath')}</DropdownMenuItem>
      {children}
    </DropdownMenuContent>
  </DropdownMenu>
}
