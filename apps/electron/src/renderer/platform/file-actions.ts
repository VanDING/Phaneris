import { resolveFileFormat } from '@phaneris/shared/artifacts/browser'
import { getClientPlatform } from './client'

export interface FileActionTarget {
  path: string
  name: string
  mimeType?: string
  copy?: boolean
  size?: number
}

export async function openCurrentFileExternally(path: string): Promise<void> {
  await getClientPlatform().files.openFile(path)
}

export async function revealCurrentFile(path: string): Promise<void> {
  await getClientPlatform().files.showInFolder(path)
}

export async function transferFile(file: FileActionTarget, action: 'external' | 'download'): Promise<void> {
  if (action === 'external' && !file.copy) {
    await openCurrentFileExternally(file.path)
    return
  }
  const format = resolveFileFormat(file.name, file.mimeType)
  const bytes = new Uint8Array(await getClientPlatform().files.readFileBinary(file.path))
  if (action === 'external') {
    await window.electronAPI.openFileCopy(file.name, bytes)
    return
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: file.mimeType ?? format.mimeType }))
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
