import { readPreferencesDocument } from './personal-profile'

/** Merge against the latest readable document and retry a lost compare-and-write once. */
export async function updatePreferencesDocument(update: (document: Record<string, unknown>) => Record<string, unknown>) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { content } = await window.electronAPI.readPreferences()
    const current = readPreferencesDocument(content)
    if (!current) throw new Error('Invalid preferences document')
    const document = { ...update(current.document), updatedAt: Date.now() }
    const serialized = JSON.stringify(document, null, 2)
    const result = await window.electronAPI.writePreferences(serialized, content)
    if (result.conflict) continue
    if (!result.success) throw new Error(result.error)
    return serialized
  }
  throw new Error('Preferences changed during save')
}
