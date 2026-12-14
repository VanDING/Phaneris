import { basename, dirname } from 'node:path'
import { lstat, realpath } from 'node:fs/promises'
import { physicalPoint, type Endpoint } from './geometry'
import { runTransfer, type BoundWindow } from './process'
import type { ComputerAction } from '@phaneris/shared/agent/computer-use'
import type { Reply } from './driver'

type Pinned = { path: string; stamp: string; size: string; inode: string; modified: string }
async function pin(path: string): Promise<Pinned> {
  if (!/^[a-z]:\\/i.test(path) || /[:\u0000-\u001f]/.test(path.slice(2)) || /\.(?:lnk|url|scf)$/i.test(path))
    throw Error()
  for (let p = path; dirname(p) !== p; p = dirname(p)) if ((await lstat(p)).isSymbolicLink()) throw Error()
  if ((await realpath(path)).toLowerCase() !== path.toLowerCase()) throw Error()
  const s = await lstat(path, { bigint: true })
  if (!s.isFile() || !s.ino || s.nlink !== 1n) throw Error()
  return {
    path,
    stamp: [s.dev, s.ino, s.birthtimeNs, s.size, s.mtimeNs].join('|'),
    size: String(s.size),
    inode: String(s.ino),
    modified: String(s.mtimeNs / 100n + 116444736000000000n),
  }
}

// Only a native picker or the bound Explorer selection can mint these references.
export class TransferFiles {
  private serial = 0
  private chosen = new Map<string, Pinned>()
  private selection = new Map<string, Pinned>()
  async set(paths: string[], explorer = false) {
    if (explorer) this.selection.clear()
    if (paths.length > 32) throw Error()
    const files = await Promise.all([...new Set(paths)].map(pin))
    const refs = new Map(files.map((file) => ['f' + ++this.serial, file] as const))
    if (explorer) this.selection = refs
    else this.chosen = refs
    return this.list(explorer)
  }
  list(explorer = false) {
    return [...(explorer ? this.selection : this.chosen)].map(([ref, file]) => ({
      ref,
      name: basename(file.path),
      bytes: file.size,
    }))
  }
  has(ids: string[]) {
    return (
      ids.length > 0 &&
      ids.length <= 32 &&
      new Set(ids).size === ids.length &&
      ids.every((id) => this.chosen.has(id) || this.selection.has(id))
    )
  }
  async consume(ids: string[]) {
    if (!this.has(ids)) return
    const files = ids.map((id) => this.chosen.get(id) ?? this.selection.get(id)!)
    for (const id of ids) {
      this.chosen.delete(id)
      this.selection.delete(id)
    }
    if (new Set(files.map((f) => f.stamp)).size !== files.length) return
    try {
      for (const file of files) if ((await pin(file.path)).stamp !== file.stamp) return
      return files
    } catch {
      return
    }
  }
  clear() {
    this.chosen.clear()
    this.selection.clear()
  }
}

export type Transfer = Extract<ComputerAction, { action: 'drag_to' | 'drop_files' }>
type End = { bound: BoundWindow; endpoint: Endpoint }
function point({ bound, endpoint }: End, location: [number, number]) {
  const xy = physicalPoint(endpoint, location)
  if (!xy || bound.target.elevated) return
  return {
    hwnd: bound.target.hwnd,
    pid: bound.target.pid,
    birth: bound.birth,
    layout: endpoint.layout,
    x: xy[0],
    y: xy[1],
  }
}
export async function transfer(
  input: Transfer,
  dest: End,
  source: End | undefined,
  refs: TransferFiles,
  live: () => boolean,
): Promise<Reply> {
  const to = point(dest, input.to)
  const from = source && input.action === 'drag_to' ? point(source, input.from) : undefined
  if (!to || (input.action === 'drag_to' && !from) || !live()) return { status: 'stale' }
  const files = input.action === 'drop_files' ? await refs.consume(input.files) : undefined
  if ((!files && !from) || !live()) return { status: 'stale' }
  const intent = input.action === 'drop_files' ? input.intent : 'drag'
  const status = await runTransfer({ from, to, files, intent }, live)
  return status === 'delivered' ? { status, transfer: intent } : { status }
}
