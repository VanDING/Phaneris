import { isAbsolute } from 'node:path'
import { fileMutationPath, readFileRevision, type FileMutationEvidence, type FileNetChange } from '@phaneris/shared/durable-runtime/file-change-evidence'

export const FILE_MUTATION_QUERY_LIMIT = 64

export async function projectFileNetChanges(mutations: readonly FileMutationEvidence[], isPublic: (path: string) => boolean) {
  const limited = mutations.length > FILE_MUTATION_QUERY_LIMIT
  const chains = new Map<string, { path: string; before: string | null | undefined; after: string | undefined; complete: boolean }>()
  for (const mutation of mutations) {
    const { path, before, after } = mutation
    if (!isAbsolute(path) || !isPublic(path)) continue
    const key = process.platform === 'win32' ? path.toLowerCase() : path
    const previous = chains.get(key)
    const complete = !limited && before !== undefined && after !== undefined
      && (!previous || previous.complete && previous.after === before)
    chains.set(key, { path, before: previous ? previous.before : before, after, complete })
  }
  const files = await Promise.all([...chains.values()].map(async ({ path, before, after, complete }): Promise<FileNetChange> => {
    if (!complete || before === undefined || after === undefined || await fileMutationPath(path) !== path || await readFileRevision(path) !== after) {
      return { path, status: 'unverified' }
    }
    return before === after ? { path, status: 'unchanged' } : { path, status: 'changed', before, after }
  }))
  return { files, limited }
}
