import { isFilePathTarget } from './linkify'

export type ResolvedMarkdownLinkTarget =
  | { kind: 'file'; path: string }
  | { kind: 'url'; url: string }

function normalizeFileUrlPath(path: string): string {
  return /^\/[A-Za-z]:\//.test(path) ? path.slice(1) : path
}

/**
 * Percent-decode a bare file path so a link destination with %20 (the only
 * CommonMark-legal way to encode a space in a bare destination) resolves to the
 * real on-disk path. No-op when there's no '%'; falls back to the raw string if
 * the value isn't valid percent-encoding (#944).
 */
function decodeFilePath(path: string): string {
  if (!path.includes('%')) return path
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

/** Remove editor-style source locations without confusing a Windows drive colon. */
function stripSourceLocation(target: string): string {
  return target
    .replace(/#L\d+(?:C\d+)?$/i, '')
    .replace(/:(\d+)(?::\d+)?$/, '')
}

/**
 * `isFilePathTarget` intentionally uses a conservative markdown-link regex.
 * Normalize platform syntax only for classification, while returning the
 * original path to Electron. This covers Windows drive/UNC paths, encoded or
 * literal spaces, and clickable `:line[:column]` source references.
 */
function resolveBareFilePath(target: string): string | null {
  // Markdown URI normalization percent-encodes Windows backslashes. Decode
  // before checking the drive, otherwise E:%5C... looks like a URL scheme.
  const withoutLocation = stripSourceLocation(decodeFilePath(target))
  const windowsDrivePath = /^[A-Za-z]:[\\/]/.test(withoutLocation)

  // Explicit filesystem roots are independent of language and extension.
  if (windowsDrivePath || /^(?:\/|~\/|\.\.?\/|\\\\)/.test(withoutLocation)) {
    return withoutLocation
  }
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(withoutLocation)) return null

  const classificationTarget = withoutLocation
    .replace(/\\/g, '/')
    .replace(/ /g, '%20')

  if (!isFilePathTarget(classificationTarget)) return null
  return withoutLocation
}

function resolveFileUrlPath(target: string): string | null {
  if (!/^file:/i.test(target)) return null

  try {
    const parsed = new URL(target)
    if (parsed.protocol !== 'file:') return null

    const pathname = decodeURIComponent(parsed.pathname || '')
    if (!pathname && !parsed.hostname) return null

    if (parsed.hostname) {
      const hostname = decodeURIComponent(parsed.hostname)
      return normalizeFileUrlPath(`//${hostname}${pathname}`)
    }

    return normalizeFileUrlPath(pathname)
  } catch {
    return null
  }
}

/**
 * Resolve markdown link targets for click dispatch.
 *
 * - Raw filesystem paths are routed through onFileClick
 * - Explicit file:// URLs are normalized to filesystem paths and also routed through onFileClick
 * - Everything else is treated as a URL and routed through onUrlClick
 */
export function resolveMarkdownLinkTarget(target: string, preserveLocation = false): ResolvedMarkdownLinkTarget {
  const trimmed = target.trim()
  const location = preserveLocation ? decodeFilePath(trimmed).match(/(#L\d+(?:C\d+)?|#page=\d+|:\d+(?::\d+)?)$/i)?.[0] : undefined
  const suffix = location === undefined ? '' : location.startsWith(':')
    ? '#L' + location.slice(1).replace(':', 'C') : location

  const fileUrlPath = resolveFileUrlPath(trimmed)
  if (fileUrlPath) {
    return { kind: 'file', path: fileUrlPath + suffix }
  }

  const bareFilePath = resolveBareFilePath(preserveLocation ? trimmed.replace(/#page=\d+$/i, '') : trimmed)
  if (bareFilePath) {
    return { kind: 'file', path: bareFilePath + suffix }
  }

  return { kind: 'url', url: trimmed }
}

/**
 * Backward-compatible classifier for tests and existing callers that only need the kind.
 */
export function classifyMarkdownLinkTarget(target: string): 'file' | 'url' {
  return resolveMarkdownLinkTarget(target).kind
}
