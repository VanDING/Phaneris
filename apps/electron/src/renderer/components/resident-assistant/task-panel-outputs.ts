import type { ResolvedArtifact } from '@phaneris/shared/artifacts'
import type { TaskProjectionView } from '@phaneris/session-tools-core/task-delegation-contracts'
import type { TaskDeliverable, TaskOutputReference } from '@phaneris/session-tools-core/task-result-contracts'

export type OutputSource =
  | { kind: 'task'; taskId: string; title: string }
  | { kind: 'worker'; sessionId: string; messageId: string; title: string }
  | { kind: 'assistant'; sessionId: string; turnId: string }

export interface PanelOutput {
  output: TaskOutputReference
  source: OutputSource
  at: number
  status: 'pending' | 'accepted' | 'delivered'
}
export interface PanelPreview { artifact: ResolvedArtifact; entry: PanelOutput }

export function sourceKey(source: OutputSource): string {
  if (source.kind === 'task') return 'task:' + source.taskId
  if (source.kind === 'worker') return 'worker:' + source.sessionId + '/' + source.messageId
  return 'assistant:' + source.sessionId
}

export const outputKey = (entry: PanelOutput) => JSON.stringify([sourceKey(entry.source), entry.output.artifactId, entry.output.revision])

/** A file may be delivered by multiple tasks or at different pinned revisions. */
export function panelOutputs(tasks: TaskProjectionView[], published: TaskDeliverable[], direct: ResolvedArtifact[]) {
  const entries = new Map<string, PanelOutput>()
  const owners = new Map(tasks.map(task => [task.task.id, task]))
  const delegations = new Map<string, TaskProjectionView>()
  const taskFiles = new Set<string>()
  function add(entry: PanelOutput) {
    const key = outputKey(entry)
    const prior = entries.get(key)
    if (!prior || prior.status !== 'accepted' && (entry.status === 'accepted' || prior.at <= entry.at)) entries.set(key, entry)
    if (entry.source.kind !== 'assistant') taskFiles.add(JSON.stringify([entry.output.artifactId, entry.output.revision]))
  }
  for (const task of tasks) {
    for (const attempt of task.assignments) if (attempt.delegationId) delegations.set(attempt.delegationId, task)
    const last = task.assignments.at(-1)
    const review = task.verification?.verdict === 'accepted' && task.verification.definitionVersion === task.definitionVersion ? task.verification : undefined
    const result = review?.result ?? (last?.result?.definitionVersion === task.definitionVersion ? last.result : undefined)
    for (const output of result?.outputs ?? []) {
      if (output.hidden || output.role !== 'final') continue
      add({ output, source: { kind: 'task', taskId: task.task.id, title: task.task.title },
        at: review?.createdAt ?? last?.updatedAt ?? task.task.updatedAt, status: review ? 'accepted' : 'pending' })
    }
  }
  for (const output of published) {
    if (output.hidden || output.role !== 'final') continue
    const task = output.taskId ? owners.get(output.taskId) : delegations.get(output.delegationId)
    const source: OutputSource = task ? { kind: 'task', taskId: task.task.id, title: task.task.title }
      : { kind: 'worker', title: output.taskTitle, ...output.result }
    // Publication and verification are separate facts. Keep the exact task result's verdict.
    const entry: PanelOutput = { output, source, at: output.createdAt, status: 'delivered' }
    if (!entries.has(outputKey(entry))) add(entry)
  }
  for (const { artifact } of direct) {
    const revision = artifact.currentRevision
    if (!revision || !artifact.turnId || artifact.provenance?.origin === 'imported' ||
        !['current', 'accepted'].includes(artifact.status) || taskFiles.has(JSON.stringify([artifact.id, revision]))) continue
    add({ source: { kind: 'assistant', sessionId: artifact.sessionId, turnId: artifact.turnId }, at: artifact.updatedAt, status: 'delivered',
      output: { id: artifact.id, key: artifact.id, artifactId: artifact.id, revision, title: artifact.title, role: 'final',
        sourcePath: artifact.sourcePath, mimeType: artifact.mimeType, size: artifact.revisions.find(item => item.id === revision)?.size ?? 0 } })
  }
  return [...entries.values()].sort((a, b) => b.at - a.at)
}
