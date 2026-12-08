import { getRegisteredExtension, resolveFileFormat } from '@phaneris/shared/artifacts/browser'

/** Use the filename the OS will see, independently of supplied MIME metadata. */
export function canOpenFileWithDefaultApplication(name: string): boolean {
  if (!name || /[\\/:*?"<>|\x00-\x1f]/.test(name) || /[. ]$/.test(name)) return false
  const format = resolveFileFormat(name)
  // Source files, installer packages and unrecognized extensions may launch code
  // or shortcuts directly when opened through the system association.
  return format.id !== 'unknown' && format.id !== 'installer' && format.id !== 'source-code' &&
    !['svg', 'html', 'htm'].includes(getRegisteredExtension(name))
}
