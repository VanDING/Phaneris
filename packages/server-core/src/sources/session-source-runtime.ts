import type { AgentBackend } from '@phaneris/shared/agent/backend'
import { getSourcesBySlugs, isSourceUsable, loadAllSources, loadSource, type TokenRefreshManager, type LoadedSource } from '@phaneris/shared/sources'
import { canonicalJson } from '@phaneris/shared/durable-runtime/identity'
import type { Logger } from '../runtime'
import { buildServersFromSources } from './build-servers'

type SourceBackend = Pick<AgentBackend, 'setAllSources' | 'setSourceServers' | 'getSummarizeCallback'>
type SourceSnapshot = Pick<Awaited<ReturnType<typeof buildServersFromSources>>, 'mcpServers' | 'apiServers'> & {
  enabledSlugs: string[]
  enabledSources: LoadedSource[]
  intendedSlugs: string[]
}
interface SourceRuntimeOwner {
  workspaceRootPath: string
  sessionPath(): string
  enabled(): string[]
  select(slugs: string[]): void
  backend(): SourceBackend | null
  alive(): boolean
  tokenRefreshManager(): TokenRefreshManager | undefined
  changed(): void
  log: Logger
}

interface ActivationRequest {
  backend: SourceBackend
  valid(): boolean
  isConnected(slug: string): boolean
  prepare?(slug: string): (() => Promise<void>) | undefined
}

function connectionIdentity(source: LoadedSource): string {
  const { id, provider, type, mcp, api, local, pluginRoot } = source.config
  return canonicalJson({ id, provider, type, mcp, api, local, pluginRoot })
}

function sameSelection(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((slug, index) => slug === right[index])
}

export class SessionSourceRuntime {
  private pending = Promise.resolve()
  private revision = 0
  private snapshot?: SourceSnapshot
  private appliedTo?: SourceBackend

  constructor(private readonly owner: SourceRuntimeOwner) {}

  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    const result = this.pending.then(run)
    this.pending = result.then(() => {}, () => {})
    return result
  }

  invalidate(): void {
    this.revision += 1
    this.snapshot = undefined
    this.appliedTo = undefined
  }

  private select(slugs: string[]) {
    this.owner.select(slugs)
    this.invalidate()
  }

  private async build(backend?: SourceBackend): Promise<SourceSnapshot> {
    while (this.owner.alive()) {
      const enabledSlugs = [...this.owner.enabled()]
      if (this.snapshot && sameSelection(this.snapshot.enabledSlugs, enabledSlugs)) return this.snapshot
      const revision = this.revision
      const enabledSources = getSourcesBySlugs(this.owner.workspaceRootPath, enabledSlugs).filter(isSourceUsable)
      const { mcpServers, apiServers, errors } = await buildServersFromSources(
        enabledSources, this.owner.sessionPath(), this.owner.tokenRefreshManager(), backend?.getSummarizeCallback(), this.owner.log,
      )
      if (errors.length) this.owner.log.warn('Source build errors:', errors)
      if (this.owner.alive() && revision === this.revision && sameSelection(enabledSlugs, this.owner.enabled())) {
        this.appliedTo = undefined
        this.snapshot = { mcpServers, apiServers, enabledSlugs, enabledSources, intendedSlugs: enabledSources.map(source => source.config.slug) }
        return this.snapshot
      }
    }
    throw new Error('Session closed during source preparation')
  }

  prepare(): Promise<SourceSnapshot> {
    return this.enqueue(() => this.build())
  }

  private owns(backend: SourceBackend) {
    return this.owner.alive() && this.owner.backend() === backend
  }

  /** Serialize backend applications as well as snapshot writes. A rejected build
   * or obsolete backend never advances the applied state. */
  private async applyCurrent(backend: SourceBackend, guard?: (snapshot: SourceSnapshot) => boolean): Promise<boolean> {
    while (this.owns(backend)) {
      const snapshot = await this.build(backend)
      if (!this.owns(backend) || (guard && !guard(snapshot))) return false
      backend.setAllSources(loadAllSources(this.owner.workspaceRootPath))
      if (this.appliedTo !== backend) {
        await backend.setSourceServers(snapshot.mcpServers, snapshot.apiServers, snapshot.intendedSlugs)
      }
      if (!this.owns(backend) || (guard && !guard(snapshot))) {
        this.appliedTo = undefined
        return false
      }
      if (this.snapshot === snapshot && sameSelection(snapshot.enabledSlugs, this.owner.enabled())) {
        this.appliedTo = backend
        return true
      }
    }
    return false
  }

  apply(backend: SourceBackend): Promise<boolean> {
    return this.enqueue(() => this.applyCurrent(backend))
  }

  reload(): Promise<void> {
    this.invalidate()
    return this.enqueue(async () => {
      const backend = this.owner.backend()
      if (backend) await this.applyCurrent(backend)
    })
  }

  replaceSelection(slugs: string[], onDisable: (slugs: string[]) => Promise<void>): Promise<void> {
    const selected = [...new Set(slugs)]
    return this.enqueue(async () => {
      if (!this.owner.alive()) return
      const disabled = this.owner.enabled().filter(slug => !selected.includes(slug))
      if (disabled.length) await onDisable(disabled)
      if (!this.owner.alive()) return
      this.select(selected)
      this.owner.changed()
      const backend = this.owner.backend()
      if (backend) await this.applyCurrent(backend)
    })
  }

  activate(slug: string, request: ActivationRequest): Promise<boolean> {
    return this.enqueue(async () => {
      const { backend } = request
      const source = loadSource(this.owner.workspaceRootPath, slug)
      if (!request.valid() || !source || !isSourceUsable(source)) return false
      const identity = connectionIdentity(source)
      const commit = request.prepare?.(slug)
      const previous = this.owner.enabled()
      const selected = previous.includes(slug) ? previous : [...previous, slug]
      if (selected !== previous) this.select(selected)
      if (selected === previous && source.config.type !== 'local' && !request.isConnected(slug)) this.invalidate()

      const rollback = async () => {
        if (selected !== previous && this.owner.enabled() === selected) this.select(previous)
        else this.invalidate()
        if (this.owns(backend)) await this.applyCurrent(backend)
        if (this.owner.alive()) this.owner.changed()
        return false
      }

      try {
        const applied = await this.applyCurrent(backend, snapshot => {
          const fresh = loadSource(this.owner.workspaceRootPath, slug)
          return request.valid() && snapshot.intendedSlugs.includes(slug)
            && !!fresh && isSourceUsable(fresh) && connectionIdentity(fresh) === identity
            && (fresh.config.type === 'local' || slug in snapshot.mcpServers || slug in snapshot.apiServers)
        })
        if (applied && (source.config.type === 'local' || request.isConnected(slug))) {
          await commit?.()
          this.owner.changed()
          return true
        }
      } catch (error) {
        this.owner.log.warn('Source activation failed:', slug, error)
      }
      return rollback().catch(error => {
        this.owner.log.warn('Source rollback needs recovery:', error)
        return false
      })
    })
  }
}
