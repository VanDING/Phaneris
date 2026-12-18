import type { Message } from '@phaneris/core/types'
import type { ProjectMemoryRead, ProjectMemoryReadResult, ProjectMemorySearch } from '@phaneris/session-tools-core/project-memory-contracts'
import type { AssistantMemoryStore } from '../resident-assistant/memory-store'
import type { ProjectMemoryContext } from '../resident-assistant/project-memory'
import { originalDelegationInput } from '../runtime-adapters/input-lineage'
import { hasDirectUserAuthority } from './input-contracts'

interface ProjectSession {
  id: string
  name?: string
  projectId?: string
  sessionKind?: 'resident_assistant'
  messages: readonly Message[]
  lastSentMessageIds?: readonly string[]
}

/** Bind once per agent. Resolve the current input and any grant again for
 * each tool invocation, including retries after a maintenance job ends. */
export function projectMemoryReader(session: ProjectSession, memory: () => AssistantMemoryStore) {
  const context = (): ProjectMemoryContext => {
    const ids = session.lastSentMessageIds
    const input = ids?.length ? session.messages.find(message => ids.includes(message.id)) : undefined
    const original = originalDelegationInput(session.messages, ids)
    return {
      role: session.sessionKind === 'resident_assistant' ? 'resident_assistant' : 'worker',
      sessionId: session.id,
      projectId: input?.projectScope ? input.projectScope.projectId ?? undefined : session.projectId,
      sessionLabel: session.name || session.id,
      delegatedSource: original?.delegationInput?.originGrant,
      currentUserSource: input?.role === 'user' && !input.hidden && hasDirectUserAuthority(input.inputSource)
        ? { sessionId: session.id, messageId: input.id } : undefined,
    }
  }

  const read = async (command: ProjectMemoryRead): Promise<ProjectMemoryReadResult> => {
    const current = context()
    const result = memory().projects.read(command, current)
    const observations = []
    for (let i = session.messages.length - 1; i >= 0 && observations.length < 8; i--) {
      const message = session.messages[i]!
      if (message.role === 'tool' && message.durableOperationId && message.toolStatus === 'completed') {
        observations.push({ sessionId: session.id, messageId: message.id, role: 'observation' as const })
      }
    }
    return {
      ...result, eligibleSourcesTruncated: false,
      eligibleSources: [
        ...(current.currentUserSource ? [{ ...current.currentUserSource, role: 'user' as const }] : []),
        ...(current.delegatedSource ? [{ ...current.delegatedSource, role: 'user' as const }] : []),
        ...observations.reverse(),
      ],
    }
  }
  const search = async (command: ProjectMemorySearch) => memory().projects.search(command, context())
  return { context, read, search }
}
