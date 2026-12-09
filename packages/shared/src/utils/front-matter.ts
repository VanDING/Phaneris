import { parse } from 'yaml'
import { stripBom } from './json'

/** Read metadata without normalizing the Markdown body or evaluating a language engine. */
export function parseFrontMatter(input: string): { data: Record<string, unknown>; content: string } {
  const content = stripBom(input)
  const opening = /^---([a-z]+)?[ \t]*(?:\r?\n|$)/i.exec(content)
  if (!opening) return { data: {}, content }
  const block = content.slice(opening[0].length)
  const closing = /^---[ \t]*(?:\r?\n|$)/m.exec(block)
  const metadata = block.slice(0, closing?.index)
  const body = closing ? block.slice(closing.index + closing[0].length) : ''
  const language = opening[1]?.toLowerCase()

  let data: unknown
  if (language === 'json') data = metadata.trim() ? JSON.parse(metadata) : {}
  else if (!language || language === 'yaml' || language === 'yml') {
    data = parse(metadata, { merge: true, customTags: ['timestamp', 'binary', 'omap', 'pairs', 'set'] })
  } else {
    throw new Error('Unsupported front matter language: ' + language)
  }

  if (data == null) return { data: {}, content: body }
  if (typeof data !== 'object' || Array.isArray(data) || data instanceof Date) {
    throw new Error('Front matter must be a mapping')
  }
  return { data: data as Record<string, unknown>, content: body }
}
