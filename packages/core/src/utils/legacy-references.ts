import type { MessageReference, ReferenceFile } from '../types/message-references.ts'

const files = '**File follow-ups**'
const chat = '**Follow-ups**'
const header = /^\[#([1-9]\d*)\] (.+)$/
const pathLine = /^(?:[A-Za-z]:[\\/]|[\\/]|~[\\/]|\{\{SESSION_PATH\}\}[\\/])/
const location = /^(?:p\. \d+|L\d+(?:–L\d+)?|Slide \d+|¶ \d+|(?:.*!)?[A-Z]+\d+(?::[A-Z]+\d+)?|\d+:\d\d:\d\d.*|[\d.% ,]+%)$/

function sourceFromHeading(label: string, path: string): ReferenceFile {
  const parts = label.split(' · ')
  const take = (pattern: RegExp) => parts.length > 1 && pattern.test(parts.at(-1)!) ? parts.pop() : undefined
  const date = take(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
  const revision = take(/^(?:[0-9a-f]{64}|r\d+)$/)
  const crop = take(/^[\d.% ,]+%$/)
  const anchor = take(location)
  const source: ReferenceFile = { title: parts.join(' · '), path, revision,
    location: [anchor, crop].filter(Boolean).join(' · ') || undefined,
    modifiedAt: date ? Date.parse(date) : undefined }
  if (anchor) {
    if (anchor.startsWith('p. ')) source.page = Number(anchor.slice(3))
    else if (/^L\d/.test(anchor)) source.line = parseInt(anchor.slice(1), 10)
    else if (anchor.startsWith('Slide ')) source.slide = Number(anchor.slice(6))
    else if (anchor.startsWith('¶ ')) source.paragraph = Number(anchor.slice(2))
    else if (/^\d+:\d\d:/.test(anchor)) {
      const [h, m, s] = anchor.split(' ')[0]!.split(':').map(Number)
      source.seconds = h! * 3600 + m! * 60 + s!
    } else {
      const cell = /^(?:(.*)!)?([A-Z]+\d+)/.exec(anchor)
      if (cell) { source.sheet = cell[1]; source.cell = cell[2] }
    }
  }
  return source
}

// This is display-only. An old transcript must never mint an edit request or a file capability.
function readFile(lines: string[], i: number, label: string) {
  const path = lines[i++] ?? ''
  const image = /^(image_generate|Image reference) (\{.+\})$/.exec(path)
  if (image) {
    try {
      const data = JSON.parse(image[2]!)
      if (typeof data.referenceArtifactId !== 'string' || !/^[a-f0-9]{64}$/.test(data.referenceRevision)) return
      if (image[1] === 'image_generate' && !data.editRegion) return
      return { i, quote: '', source: { title: label, path: '', artifactId: data.referenceArtifactId, revision: data.referenceRevision } }
    } catch { return }
  }
  if (!pathLine.test(path)) return
  const source = sourceFromHeading(label, path)
  if (/^Artifact \S+$/.test(lines[i] ?? '')) source.artifactId = lines[i++]!.slice(9)
  if (/^Source session \S+$/.test(lines[i] ?? '')) source.sourceSessionId = lines[i++]!.slice(15)
  const fence = lines[i] ?? ''
  let quote = ''
  if (/^~{3,}$/.test(fence)) {
    const end = lines.indexOf(fence, ++i)
    if (end < 0) return
    quote = lines.slice(i, end).join('\n')
    i = end + 1
  } else if (!source.location && !source.artifactId && !source.modifiedAt) return
  return { i, quote, source }
}

function startOfSection(lines: string[]) {
  let fence = ''
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const marker = /^ {0,3}(~{3,}|\x60{3,})/.exec(line)?.[1]
    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) fence = ''
    } else if (marker) fence = marker
    else if ((!i || lines[i - 1] === '') && (line === files || line === chat) && lines[i + 1] === '') return i
  }
  return -1
}

/** Only recognize complete, sequential, terminal sections written by the old composer.
 * A fence can grow to accommodate literal fences, headings and arrows inside a selection. */
export function legacyReferences(text: string): { body: string; items: MessageReference[] } | undefined {
  if (!text.includes(files) && !text.includes(chat)) return
  const lines = text.split(/\r?\n/)
  const start = startOfSection(lines)
  if (start < 0) return
  let inChat = lines[start] === chat
  const before = lines.slice(0, start).join('\n').trimEnd()
  if (inChat && before && !before.endsWith('\n\n---')) return
  const body = inChat ? before.replace(/\n\n---$/, '') : before
  const items: MessageReference[] = []
  let i = start + 2
  while (i < lines.length) {
    const line = lines[i++]!
    const hit = header.exec(inChat && line.startsWith('> ') ? line.slice(2) : line)
    if (!hit || (inChat && !line.startsWith('> ')) || Number(hit[1]) !== items.length + 1) return
    const id = 'legacy-' + hit[1]
    const file = inChat ? undefined : readFile(lines, i, hit[2]!)
    if (!inChat && !file) return
    if (file) i = file.i
    if (!lines[i]?.startsWith('→ ')) return
    const noteStart = i++
    while (i < lines.length) {
      if (lines[i] === '' && (inChat ? (lines[i + 1] === '---' || lines[i + 1] === files)
        : header.test(lines[i + 1] ?? ''))) break
      i++
    }
    const note = lines.slice(noteStart, i).join('\n').slice(2).trimEnd()
    if (!note.trim()) return
    items.push(file ? { kind: 'file', id, quote: file.quote, note, source: file.source }
      : { kind: 'message', id, role: 'assistant', messageId: '', quote: hit[2]!, note })
    if (i === lines.length) return { body, items }
    if (inChat) {
      if (lines[i + 2] !== '') return
      if (lines[i + 1] === files) inChat = false
      i += 3
    } else i++
  }
}
