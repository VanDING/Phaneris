import { useMemo, type ReactNode } from 'react'
import { PlatformProvider, usePlatform } from '@phaneris/ui'

/** File-backed rich blocks resolve their references beside the owning document or chat. */
export function FileReadingScope({ sessionId, sourcePath, children }: {
  sessionId?: string; sourcePath?: string; children: ReactNode
}) {
  const parent = usePlatform()
  const actions = useMemo(() => {
    const resolve = async (path: string) => {
      const target = await window.electronAPI.resolveFileTarget(path, sessionId, sourcePath)
      if (target.type !== 'file') throw new Error('Expected a file')
      return target.path
    }
    return {
      ...parent,
      onOpenFile: parent.onOpenFile ? (path: string) => parent.onOpenFile?.(path, sessionId, sourcePath) : undefined,
      onReadFile: async (path: string) => window.electronAPI.readFile(await resolve(path)),
      onReadFileDataUrl: async (path: string) => window.electronAPI.readFileDataUrl(await resolve(path)),
      onReadFileBinary: async (path: string) => window.electronAPI.readFileBinary(await resolve(path)),
    }
  }, [parent, sessionId, sourcePath])
  return <PlatformProvider actions={actions}>{children}</PlatformProvider>
}
