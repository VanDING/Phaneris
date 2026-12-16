import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { SessionFile, SessionFileScope } from '@phaneris/shared/protocol'

const skipped = new Set([
  'node_modules', '.git', '.svn', '.hg', 'dist', 'build', '.next', '.nuxt',
  '.cache', '__pycache__', 'vendor', '.idea', '.vscode', 'coverage',
  '.nyc_output', '.turbo', 'out',
])

export function hiddenFile(name: string, scope: SessionFileScope) {
  return name === 'session.jsonl' || (scope === 'session' && name.startsWith('.'))
    || (scope === 'working' && skipped.has(name))
}

function order(a: SessionFile, b: SessionFile) {
  if (a.type !== b.type) return a.type === 'directory' ? -1 : 1
  return a.name.localeCompare(b.name)
}

/** Scoped to one live watch. Only a debounced, named content change may
 * reuse other branches. Rename can hide the old path, so rescan in full. */
export class DirectoryChanges {
  private tree?: WeakRef<SessionFile[]>
  private changed = new Set<string>()
  private notified = false
  private version = 0

  constructor(readonly root: string) {}

  record(event: string, parts: string[]) {
    this.version++
    if (event !== 'change' || !parts.length || parts.some(part => !part || part === '.' || part === '..')) {
      this.tree = undefined
    } else if (this.tree) this.changed.add(parts[0]!)
  }

  notify() { this.notified = true }

  async read(load: (reuse?: Map<string, SessionFile>) => Promise<SessionFile[]>) {
    const version = ++this.version
    const tree = this.notified && this.changed.size ? this.tree?.deref() : undefined
    const reuse = tree && new Map(tree.filter(file => file.type === 'directory' && !this.changed.has(file.name))
      .map(file => [file.name, file]))
    this.tree = undefined
    this.changed.clear()
    this.notified = false
    const files = await load(reuse)
    if (this.version === version) this.tree = new WeakRef(files)
    return files
  }
}

/** Share the I/O limit across all recursive scans registered on one server.
 * A directory never holds a permit while awaiting its children. */
export class SessionDirectoryReads {
  private readonly pending = new Map<string, Promise<SessionFile[]>>()
  private readonly waiting: Array<() => void> = []
  private permits = 8

  private async read<T>(operation: () => Promise<T>): Promise<T> {
    if (this.permits) this.permits--
    else await new Promise<void>(resume => this.waiting.push(resume))
    try { return await operation() } finally {
      const resume = this.waiting.shift()
      if (resume) resume()
      else this.permits++
    }
  }

  invalidate(sessionId: string, scope: SessionFileScope, root: string) {
    this.pending.delete(JSON.stringify([sessionId, scope, root]))
  }

  /** Only share unfinished scans. Permission checks and root resolution precede every call. */
  list(sessionId: string, scope: SessionFileScope, root: string, watch?: DirectoryChanges): Promise<SessionFile[]> {
    if (watch?.root === root) return watch.read(reuse => reuse?.size
      ? this.scan(root, scope, reuse) : this.list(sessionId, scope, root))
    const key = JSON.stringify([sessionId, scope, root])
    const existing = this.pending.get(key)
    if (existing) return existing
    const task = this.scan(root, scope).finally(() => {
      if (this.pending.get(key) === task) this.pending.delete(key)
    })
    this.pending.set(key, task)
    return task
  }

  private async scan(directory: string, scope: SessionFileScope, reuse?: Map<string, SessionFile>): Promise<SessionFile[]> {
    const entries = await this.read(() => readdir(directory, { withFileTypes: true }))
    const files: SessionFile[] = []
    // Limit outstanding promises as well as open handles for wide directories.
    for (let start = 0; start < entries.length; start += 8) {
      const batch = await Promise.all(entries.slice(start, start + 8).map(async (entry): Promise<SessionFile | undefined> => {
        const name = entry.name
        if (hiddenFile(name, scope)) return
        const path = join(directory, name)
        if (entry.isDirectory()) {
          const clean = reuse?.get(name)
          if (clean?.path === path) return clean
          const children = await this.scan(path, scope)
          if (children.length) return { name, path, type: 'directory', children }
          return
        }
        const { size } = await this.read(() => stat(path))
        return { name, path, type: 'file', size }
      }))
      for (const file of batch) if (file) files.push(file)
    }
    return files.sort(order)
  }
}
