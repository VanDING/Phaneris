/** Immutable reviews of a specific selection. Pixels live in ordinary attachments. */
export interface ReferenceLocation {
  location?: string
  page?: number
  line?: number
  sheet?: string
  cell?: string
  slide?: number
  paragraph?: number
  seconds?: number
  endSeconds?: number
  occurrence?: number
}

export interface ReferenceFile extends ReferenceLocation {
  title: string
  path: string
  sourceSessionId?: string
  artifactId?: string
  revision?: string
  modifiedAt?: number
}

interface Selection {
  id: string
  quote: string
  note: string
}

export type MessageReference = Selection & (
  | { kind: 'message'; messageId: string; role: 'assistant' | 'plan' }
  | { kind: 'file'; source: ReferenceFile; attachmentIndex?: number
      editRegion?: { x: number; y: number; width: number; height: number } }
)

export interface MessageReferences {
  version: 1
  items: MessageReference[]
}

/** Only authored text can be cited as a requirement. Never include the selected source. */
export function authoredText(content: string, references?: MessageReferences) {
  if (!references?.items.length) return content
  return [content, ...references.items.map(item => item.note)].filter(Boolean).join('\n\n')
}

export function referenceIdentity(item: MessageReference) {
  if (item.kind === 'message') return JSON.stringify([item.role, item.messageId])
  const s = item.source
  return JSON.stringify([s.sourceSessionId, s.artifactId || s.path, s.revision ?? s.modifiedAt])
}
