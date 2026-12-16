import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import type { HandlerDeps } from './handlers/handler-deps'

type Reader = NonNullable<HandlerDeps['workspaceResources']>
type Skills = Awaited<ReturnType<Reader['skills']>>
type Plugins = Awaited<ReturnType<Reader['plugins']>>
export type ResourceRequest = { root: string; project?: string; skills: boolean; plugins: boolean }
export type ResourceReply = { skills: Skills } | { plugins: Plugins } | { failed: 'skills' | 'plugins'; message: string }
interface Batch {
  root: string
  project?: string
  skills?: PromiseWithResolvers<Skills>
  plugins?: PromiseWithResolvers<Plugins>
}

/** The two shell requests normally arrive together. Join only before any files
 * have been read. A later refresh always gets a new snapshot. */
export class WorkspaceResourceReader implements Reader {
  private readonly pending = new Set<Batch>()
  private readonly running = new Map<Worker, (error: Error) => void>()
  private closed = false

  constructor(private readonly entry = join(__dirname, 'workspace-resources-worker.cjs')) {}

  skills(root: string, project?: string) {
    const batch = this.batch(root, 'skills', project)
    batch.project = project
    batch.skills ??= Promise.withResolvers<Skills>()
    this.pump()
    return batch.skills.promise
  }

  plugins(root: string) {
    const batch = this.batch(root, 'plugins')
    batch.plugins ??= Promise.withResolvers<Plugins>()
    this.pump()
    return batch.plugins.promise
  }

  private batch(root: string, kind: 'skills' | 'plugins', project?: string): Batch {
    if (this.closed) throw new Error('Workspace resources have stopped')
    for (const batch of this.pending) {
      if (batch.root === root && (kind === 'plugins' || !batch.skills || batch.project === project)) return batch
    }
    const batch = { root }
    this.pending.add(batch)
    return batch
  }

  private readonly starting = new Set<Batch>()

  private pump() {
    for (const batch of this.pending) {
      if (this.closed || this.running.size >= 2) return
      if (this.starting.has(batch)) continue
      let worker: Worker
      try { worker = new Worker(this.entry) }
      catch (error) {
        this.pending.delete(batch)
        batch.skills?.reject(error)
        batch.plugins?.reject(error)
        continue
      }
      this.starting.add(batch)
      const finish = (error?: Error) => {
        if (!this.running.delete(worker)) return
        clearTimeout(timer)
        this.starting.delete(batch)
        this.pending.delete(batch)
        if (error) {
          batch.skills?.reject(error)
          batch.plugins?.reject(error)
        }
        void worker.terminate()
        this.pump()
      }
      const timer = setTimeout(() => finish(new Error('Workspace resource listing timed out')), 60_000)
      this.running.set(worker, finish)
      worker.once('error', finish)
      worker.once('messageerror', finish)
      worker.once('exit', code => finish(new Error(`Workspace resource worker exited early (${code})`)))
      worker.once('online', () => {
        if (!this.running.has(worker)) return
        this.starting.delete(batch)
        this.pending.delete(batch)
        try {
          worker.postMessage({ root: batch.root, project: batch.project,
            skills: !!batch.skills, plugins: !!batch.plugins } satisfies ResourceRequest)
        } catch (error) { finish(error instanceof Error ? error : new Error(String(error))) }
      })
      worker.on('message', (reply: ResourceReply) => {
        if ('failed' in reply) {
          batch[reply.failed]?.reject(new Error(reply.message))
          delete batch[reply.failed]
        } else if ('skills' in reply) {
          batch.skills?.resolve(reply.skills)
          delete batch.skills
        } else {
          batch.plugins?.resolve(reply.plugins)
          delete batch.plugins
        }
        if (!batch.skills && !batch.plugins) finish()
      })
    }
  }

  close() {
    this.closed = true
    const error = new Error('Workspace resources stopped')
    for (const finish of this.running.values()) finish(error)
    for (const batch of this.pending) {
      batch.skills?.reject(error)
      batch.plugins?.reject(error)
    }
    this.pending.clear()
  }
}
