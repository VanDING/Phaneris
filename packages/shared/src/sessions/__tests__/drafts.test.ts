import { expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSession } from '../storage'
import { getSessionPath } from '../paths'
import { getAllSessionDrafts, getCatalogDrafts, getSessionDraft, setSessionDraft, deleteSessionDraft } from '../drafts'

test('drafts stay with their session and a malformed sibling cannot hide a valid draft', async () => {
  const root = mkdtempSync(join(tmpdir(), 'drafts-'))
  try {
    const a = await createSession(root, {})
    const b = await createSession(root, {})
    const draft = { text: '本版草稿', attachments: [
      { path: 'C:/Docs/private.md', name: 'private.md' },
      { path: '', name: 'paste.txt', content: { type: 'text' as const, mimeType: 'text/plain', text: 'Hi', size: 2 } },
      { path: '', name: 'paste.png', content: { type: 'image' as const, mimeType: 'image/png', base64: 'YQ==', size: 1 } },
    ] }
    const path = (id: string) => join(getSessionPath(root, id), 'draft.json')
    setSessionDraft(root, a.id, draft)
    writeFileSync(path(b.id), '{')
    expect(getSessionDraft(root, a.id)).toEqual(draft)
    expect(getAllSessionDrafts(root)).toEqual({ [a.id]: draft })
    expect(await getCatalogDrafts(root, [a.id, b.id], () => true)).toEqual({ [a.id]: draft })
    expect(await getCatalogDrafts(root, [a.id], () => false)).toEqual({})
    expect(readFileSync(path(b.id), 'utf8')).toBe('{')
    deleteSessionDraft(root, a.id)
    expect(existsSync(path(a.id))).toBe(false)
    writeFileSync(join(getSessionPath(root, b.id), 'session.jsonl'), JSON.stringify({ id: a.id }))
    expect(() => setSessionDraft(root, b.id, draft)).toThrow()
    expect(readFileSync(path(b.id), 'utf8')).toBe('{')
  } finally { rmSync(root, { recursive: true, force: true }) }
})
