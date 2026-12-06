import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { open, realpath, stat } from 'node:fs/promises'
import { basename, isAbsolute, relative, sep } from 'node:path'
import { getArtifact, listArtifacts } from '@phaneris/shared/artifacts'
import { getSessionAttachmentsPath } from '@phaneris/shared/sessions'
import type { Message } from '@phaneris/core/types'
import type { WatchedMaterial } from '@phaneris/session-tools-core/task-delegation-contracts'
import type { AssistantTaskStore } from '../assistant-tasks/store'
import { hasDirectUserAuthority } from '../sessions/input-contracts'

interface MaterialReference { id: string; revision: string; name: string; sessionId: string; messageId?: string }
interface WatchScope {
  root: string
  projectId: string
  conversationId?: string
  since: number
  sessions: ReadonlySet<string>
  messages(sessionId: string): Promise<readonly Message[]>
  suppressed(sessionId: string, messageId: string): boolean
  store: AssistantTaskStore
}

/** Read only selected project material. Internal and channel messages supply evidence, never new authority. */
export async function currentWatchMaterials(selectors: readonly WatchedMaterial[], scope: WatchScope): Promise<MaterialReference[] | undefined> {
  const found = new Map<string, MaterialReference>()
  const artifacts = new Map<string, (MaterialReference & { since:number })[]>()
  function published(sessionId: string) {
    const existing = artifacts.get(sessionId)
    if (existing) return existing
    const rows = listArtifacts({workspaceRootPath:scope.root},{sessionId,statuses:['current','ready','accepted']})
    const refs = rows.flatMap(({artifact}) => {
      const revision = artifact.status === 'ready' ? artifact.draftRevision ?? artifact.currentRevision : artifact.currentRevision
      if (!revision || artifact.turnId && scope.suppressed(sessionId,artifact.turnId)) return []
      try {
        if (!getArtifact({workspaceRootPath:scope.root},artifact.id,revision,sessionId).activePath) return []
      } catch { return [] }
      const since = artifact.publishedAt ?? artifact.acceptedAt ?? artifact.revisions.find(row => row.id === revision)?.createdAt ?? artifact.createdAt
      return [{id:'artifact:'+artifact.id, revision, name:basename(artifact.sourcePath), sessionId, since}]
    })
    artifacts.set(sessionId, refs)
    return refs
  }
  // Reserve explicitly named material first, then fill each remaining project-wide count.
  const ordered = [...selectors.filter(selector => selector.kind !== 'project_artifacts'), ...selectors.filter(selector => selector.kind === 'project_artifacts')]
  for (const selector of ordered) {
    let matches: MaterialReference[] = []
    if (selector.kind === 'task') {
      const task = scope.store.projection(selector.id)
      const result = task?.stage === 'accepted' ? task.verification?.result : undefined
      if (result && scope.sessions.has(result.source.sessionId) && !scope.suppressed(result.source.sessionId,result.source.messageId)) {
        for (const output of result.outputs.filter(output => !output.hidden && output.role === 'final')) {
          try {
            if (getArtifact({workspaceRootPath:scope.root},output.artifactId,output.revision).activePath) matches.push({
              id:'artifact:'+output.artifactId,revision:output.revision,name:output.title,...result.source})
          } catch { return }
        }
      }
    } else if (selector.kind === 'project_artifacts') {
      const candidates = [...scope.sessions].flatMap(sessionId => published(sessionId)).filter(ref => ref.since>=scope.since && !found.has(ref.id))
      matches = candidates.sort((a,b) => a.id.localeCompare(b.id)).slice(0,selector.count)
      if (matches.length !== selector.count) return
    } else if (scope.sessions.has(selector.sessionId) || selector.kind === 'attachment' && selector.sessionId === scope.conversationId) {
      if (selector.kind === 'artifact') {
        matches = published(selector.sessionId).filter(ref => ref.name === selector.name)
        if (matches.length !== 1) return
      } else {
        const message = (await scope.messages(selector.sessionId)).findLast(m => m.role === 'user' && !m.hidden &&
          hasDirectUserAuthority(m.inputSource) && (m.projectScope ? m.projectScope.projectId === scope.projectId : scope.sessions.has(selector.sessionId) && selector.sessionId !== scope.conversationId) &&
          m.attachments?.some(file => file.name === selector.name))
        const file = message?.attachments?.find(file => file.name === selector.name)
        if (!message || !file || scope.suppressed(selector.sessionId,message.id) || !existsSync(file.storedPath)) return
        const root = await realpath(getSessionAttachmentsPath(scope.root,selector.sessionId))
        const path = await realpath(file.storedPath)
        const rel = relative(root,path)
        if (!rel || rel === '..' || rel.startsWith('..'+sep) || isAbsolute(rel)) return
        const hash = createHash('sha256')
        const handle = await open(path,'r')
        try {
          const before = await handle.stat()
          if (!before.isFile()) return
          const buffer = Buffer.allocUnsafe(64*1024)
          for (let read = await handle.read(buffer); read.bytesRead; read = await handle.read(buffer)) hash.update(buffer.subarray(0,read.bytesRead))
          const after = await stat(path)
          if (before.ino !== after.ino || before.size !== after.size || before.ctimeMs !== after.ctimeMs || path !== await realpath(file.storedPath)) return
        } finally { await handle.close() }
        matches = [{id:'attachment:'+selector.sessionId+':'+file.id,revision:hash.digest('hex'),name:file.name,sessionId:selector.sessionId,messageId:message.id}]
      }
    }
    if (!matches.length || matches.some(ref => found.has(ref.id))) return
    for (const ref of matches) found.set(ref.id,ref)
  }
  return [...found.values()]
}
