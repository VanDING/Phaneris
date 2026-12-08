import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Download, ExternalLink, FolderOpen } from '@phaneris/ui/icons'
import { toast } from '@phaneris/ui/ui/toast'
import { canOpenFileWithDefaultApplication } from '../../../shared/file-reader-policy'
import { getClientPlatform } from '@/platform/client'
import { revealCurrentFile, transferFile, type FileActionTarget } from '@/platform/file-actions'
import { useTransportConnectionState } from '@/hooks/useTransportConnectionState'
import { Button } from '@/components/ui/button'

export function ReaderFileActions({ file, directory = false }: { file: FileActionTarget; directory?: boolean }) {
  const { t } = useTranslation()
  const transport = useTransportConnectionState()
  const desktop = getClientPlatform().hasCapability('native-file')
  const local = desktop && transport?.mode === 'local'
  const copy = file.copy || !local
  const transferable = file.size === undefined || file.size <= 50 * 1024 * 1024
  const external = desktop && (directory ? local : canOpenFileWithDefaultApplication(file.name) && (!copy || transferable))
  const [busy, setBusy] = useState(false)
  const invoke = async (operation: () => Promise<void>) => {
    setBusy(true)
    try { await operation() }
    catch (error) { toast.error(t('toast.failedToOpenFile'), { description: String(error) }) }
    finally { setBusy(false) }
  }
  return <div className="ml-auto flex shrink-0 flex-wrap items-center gap-1">
    {local && !file.copy && <Button type="button" size="sm" variant="ghost" disabled={busy}
      onClick={() => void invoke(() => revealCurrentFile(file.path))}>
      <FolderOpen className="size-4" />{t('fileReader.reveal')}
    </Button>}
    {!directory && transferable && (!external || copy) && <Button type="button" size="sm" variant="outline" disabled={busy}
      onClick={() => void invoke(() => transferFile(file, 'download'))}>
      <Download className="size-4" />{t('fileReader.download')}
    </Button>}
    {external && <Button type="button" size="sm" variant="outline" disabled={busy}
      onClick={() => void invoke(() => transferFile({ ...file, copy }, 'external'))}>
      <ExternalLink className="size-4" />{t(local ? 'filePreview.openExternal' : 'fileReader.openLocalCopy')}
    </Button>}
  </div>
}
