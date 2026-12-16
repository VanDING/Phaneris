import type { Message } from '@phaneris/core/types'

interface TurnIndex {
  generation: readonly string[]
  ids: readonly string[]
  selected: Set<string>
  matches: Message[]
  positions: number[]
  length: number
  tail?: Message
}

const turns = new WeakMap<readonly Message[], TurnIndex>()

/** SessionManager replaces the ID array on dispatch and appends messages within a turn.
 * Keep live references, never a cached decision about the source or its authority. */
export function activeTurnInputs(messages: readonly Message[], ids?: readonly string[]): readonly Message[] {
  if (!ids?.length) return []
  let index = turns.get(messages)
  if (!index || index.generation !== ids || index.ids.length !== ids.length || index.ids.some((id, i) => id !== ids[i])
    || index.length > messages.length
    || index.tail !== messages[index.length - 1]
    || index.matches.some((message, i) => message !== messages[index!.positions[i]!] || !index!.selected.has(message.id))) {
    index = { generation: ids, ids: [...ids], selected: new Set(ids), matches: [], positions: [], length: 0 }
    turns.set(messages, index)
  }
  for (; index.length < messages.length; index.length++) {
    const message = messages[index.length]!
    if (index.selected.has(message.id)) {
      index.positions.push(index.length)
      index.matches.push(message)
    }
  }
  index.tail = messages[index.length - 1]
  return index.matches
}

/** Only Host-authored continuations inherit input identity; human follow-ups do not. */
export function attributedRuntimeInputIds(messages: readonly Message[], inputIds: readonly string[] = []): string[] {
  const byId = new Map(messages.map(message => [message.id, message]))
  const visited = new Set<string>(), pending = [...inputIds]
  for (let cursor = 0; cursor < pending.length; cursor++) {
    const id = pending[cursor]!
    if (visited.has(id)) continue
    visited.add(id)
    const source = byId.get(id)?.inputSource
    if (source?.kind === 'runtime_continuation') {
      for (const original of source.inputMessageIds) if (byId.has(original) && !visited.has(original)) pending.push(original)
    }
  }
  return [...visited]
}

/** Resolve the lineage once, preserving transcript order even for merged inputs. */
export function originalDelegationInput(messages: readonly Message[], ids: readonly string[] = [], delegationOnly = false): Message | undefined {
  if (!ids.length) return
  const first = messages[0]
  if (first?.delegationInput && (!delegationOnly || first.inputSource?.kind === 'delegation')
    && ids.includes(first.id)) return first
  let lineage: Set<string> | undefined
  return messages.find(message => {
    if (!message.delegationInput || (delegationOnly && message.inputSource?.kind !== 'delegation')) return false
    lineage ??= new Set(attributedRuntimeInputIds(messages, ids))
    return lineage.has(message.id)
  })
}

/** Forward aliases keep exact Runtime attempts on the original assignment's detail view. */
export function runtimeInputAliases(messages: readonly Message[], originalId: string): string[] {
  const aliases = new Set([originalId])
  for (const message of messages) if (message.inputSource?.kind === 'runtime_continuation'
    && message.inputSource.inputMessageIds.some(id => aliases.has(id))) aliases.add(message.id)
  return [...aliases]
}

/** Latest Host-authored configuration remains linked to the immutable original input. */
export function latestDelegationInput(messages: readonly Message[], originalId: string): Message | undefined {
  const aliases = new Set(runtimeInputAliases(messages, originalId))
  return messages.findLast(message => aliases.has(message.id) && !!message.delegationInput)
}
