import type { Message } from '@phaneris/core/types'
import type { ProjectMemoryRead, ProjectMemoryReadResult } from '@phaneris/session-tools-core/project-memory-contracts'
import type { projectMemoryReader } from '../../packages/server-core/src/sessions/project-memory-reader'
import type { ProjectMemoryContext } from '../../packages/server-core/src/resident-assistant/project-memory'
import { hasDirectUserAuthority } from '../../packages/server-core/src/sessions/input-contracts'

// Frozen read-only reference from ed2a48db3, SessionManager and input-lineage.
// Only the paired performance fixture loads this file. No writes or model calls.
function attributedRuntimeInputIds(messages: readonly Message[], inputIds: readonly string[] = []): string[] {
  const byId = new Map(messages.map(message => [message.id, message]))
  const visited = new Set<string>(), pending = [...inputIds]
  while (pending.length) {
    const id = pending.shift()!
    if (visited.has(id)) continue
    visited.add(id)
    const source = byId.get(id)?.inputSource
    if (source?.kind === 'runtime_continuation') {
      for (const original of source.inputMessageIds) if (byId.has(original) && !visited.has(original)) pending.push(original)
    }
  }
  return [...visited]
}

export function referenceReader(...[managed, memory]: Parameters<typeof projectMemoryReader>) {
  const projectMemoryContext = (): ProjectMemoryContext => {
    const input = managed.messages.find(message => managed.lastSentMessageIds?.includes(message.id))
    const original = managed.messages.find(message => attributedRuntimeInputIds(managed.messages, managed.lastSentMessageIds).includes(message.id) && message.delegationInput)
    const maintenance = input?.inputSource?.kind === 'memory_maintenance' ? memory().maintenance.active(input.id) : undefined
    if (input?.inputSource?.kind === 'memory_maintenance' && !maintenance) throw new Error('Project maintenance requires an active source grant')
    return { role: managed.sessionKind === 'resident_assistant' ? 'resident_assistant' : 'worker', sessionId: managed.id,
      projectId: maintenance ? maintenance.projectId : input?.projectScope ? input.projectScope.projectId ?? undefined : managed.projectId,
      sessionLabel: managed.name || managed.id, delegatedSource: original?.delegationInput?.originGrant,
      currentUserSource: input?.role === 'user' && !input.hidden && hasDirectUserAuthority(input.inputSource) ? { sessionId: managed.id, messageId: input.id } : undefined,
      allowedSources: maintenance?.sources }
  }
  return async (command: ProjectMemoryRead): Promise<ProjectMemoryReadResult> => {
    const context = projectMemoryContext(), result = memory().projects.read(command, context)
    return { ...result, eligibleSourcesTruncated: !!context.allowedSources && context.allowedSources.length > 16,
      eligibleSources: context.allowedSources?.slice(0, 16).map(source => ({ sessionId: source.sessionId, messageId: source.messageId, role: 'source' as const }))
      ?? [...(context.currentUserSource ? [{ ...context.currentUserSource, role: 'user' as const }] : []), ...(context.delegatedSource ? [{ ...context.delegatedSource, role: 'user' as const }] : []),
        ...managed.messages.filter(message => message.role === 'tool' && message.durableOperationId && message.toolStatus === 'completed').slice(-8).map(message => ({ sessionId: managed.id, messageId: message.id, role: 'observation' as const }))] }
  }
}
