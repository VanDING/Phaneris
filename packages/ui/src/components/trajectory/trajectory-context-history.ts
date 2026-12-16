import type { TrajectoryContextCategory, TrajectoryContextItem } from './trajectory-context'
import type { ContextReadItem } from './RunContextChanges'

type Item = TrajectoryContextItem

/** One append-only list per category within a single trajectory snapshot.
 * Requests capture an end offset and just their observed tool overrides. */
export class ContextHistory {
  private readonly items: Item[] = []
  private readonly identities = new Set<string>()
  private duplicate = false
  private tokens = 0
  private chars = 0
  private previousEnd = 0
  private previousOverrides = new Map<number, Item>()

  append(item: Item): number {
    if (this.identities.has(item.id)) this.duplicate = true
    this.identities.add(item.id)
    this.tokens += item.estimatedTokens
    this.chars += item.chars
    return this.items.push(item) - 1
  }

  capture(overrides = new Map<number, Item>()) {
    const items = this.items, end = items.length
    let tokens = this.tokens, images = 0
    const changes: ContextReadItem[] = []
    for (const [index, entry] of overrides) {
      tokens += entry.estimatedTokens - items[index]!.estimatedTokens
      images += entry.imageCount ?? 0
      // As in contextItemChanges, a hash is comparable only when both
      // requests recorded it. Content and chars are immutable for this prefix.
      const old = this.previousOverrides.get(index)
      if (old && old.contentHash !== entry.contentHash) {
        changes.push({ ...entry, change: 'modified', previousItem: old })
      }
    }
    for (let i = this.previousEnd; i < end; i++) changes.push({ ...(overrides.get(i) ?? items[i]!), change: 'added' })
    this.previousEnd = end
    this.previousOverrides = overrides
    let cached: WeakRef<Item[]> | undefined
    function read() {
      const last = cached?.deref()
      if (last) return last
      const result = items.slice(0, end)
      for (const [index, entry] of overrides) result[index] = entry
      cached = new WeakRef(result)
      return result
    }
    // Duplicated legacy IDs need the original identity-based diff.
    return { read, tokens, images, chars: this.chars, changes: this.duplicate ? undefined : changes }
  }
}

export type CategoryChanges = ReadonlyMap<TrajectoryContextCategory, readonly ContextReadItem[]>
