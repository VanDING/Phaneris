import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SessionHistoryPage } from '@phaneris/shared/protocol'
import { AUTOMATIONS_HISTORY_FILE, HISTORY_FIELD_MAX_LENGTH } from '@phaneris/shared/automations/constants'
import { getWorkspaceByNameOrId } from '@phaneris/shared/config/workspace-selection'

async function findRunRuleId(root: string, sessionId: string, content: string): Promise<string | undefined> {
  // Older test launches kept the rule ID in the receipt only. Its prompt is length-limited.
  const history = await readFile(join(root, AUTOMATIONS_HISTORY_FILE), 'utf8').catch(() => '')
  const recordedPrompt = content.slice(0, HISTORY_FIELD_MAX_LENGTH)
  const ids = new Set<string>()
  for (const line of history.split('\n')) {
    if (!line) continue
    try {
      const row = JSON.parse(line)
      if (row?.ok === true && row.sessionId === sessionId && row.prompt === recordedPrompt && typeof row.id === 'string') {
        ids.add(row.id)
      }
    } catch { /* Ignore malformed history lines. */ }
  }
  return ids.size === 1 ? ids.values().next().value : undefined
}

/** Read-side compatibility only. Never change a stored input or its execution authority. */
export async function projectLegacyAutomationRun(
  session: SessionHistoryPage | null | undefined,
  resolveWorkspace: (id: string) => { rootPath: string } | null = getWorkspaceByNameOrId,
): Promise<SessionHistoryPage | null> {
  const origin = session?.triggeredBy
  if (!session || !origin) return session ?? null
  const input = session.messages.find(message => message.role === 'user' && !message.hidden)
  if (!input) return session
  const actor = input.inputSource
  // Older generic senders could explicitly mark an unclassified input as legacy.
  if (actor && actor.kind !== 'automation' && !(actor.kind === 'direct_user' && actor.channel === 'legacy')) return session
  const source = actor?.kind === 'automation' ? actor : undefined
  if (source?.trigger || source?.triggeredAt !== undefined) return session
  // An unmarked user at the start of a partial page may be a much later follow-up.
  if (!source && session.older) return session

  let ruleId = source?.automationId ?? origin.automationId
  if (!source || !ruleId) {
    const workspace = resolveWorkspace(session.workspaceId)
    const confirmed = workspace && await findRunRuleId(workspace.rootPath, session.id, input.content)
    if (!source && (!confirmed || (ruleId && confirmed !== ruleId))) return session
    ruleId ??= confirmed ?? undefined
  }
  const message = {
    ...input,
    inputSource: {
      kind: 'automation' as const,
      automationId: ruleId,
      automationName: source?.automationName ?? origin.automationName,
      triggeredAt: origin.timestamp,
    },
  }
  return { ...session, messages: session.messages.map(row => row === input ? message : row) }
}
