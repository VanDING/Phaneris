/** Only literal wording designated in the source can constrain the entire body of a file.
 * A quotation used as an analytical input and the user's directions to the author
 * still belong to the task requirements. */
export function userSpecifiedWording(source: string, excerpt: string): boolean {
  if (!excerpt) return false
  const delimiters: Record<string,string> = { '“':'”', '‘':'’', '「':'」', '『':'』', '«':'»', '"':'"', "'":"'", '`':'`' }
  const verb = /(?:照[抄录]|抄录|逐字(?:抄写|复制|写下|引用)?|原[样文](?:写下|照录|复制|引用)|(?:正文|文字|文案)(?:是|为)|(?:写|印|标|填)(?:上|着|入|成|为)?|\b(?:write|say|says|read|reads|quote|transcribe|print|label|copy)(?:\s+(?:exactly|verbatim|the following|this text))*)\s*[:：]?\s*$/iu
  const verbatim = /(?:照[抄录]|抄录|逐字(?:抄写|复制|写下|引用)?|原[样文](?:写下|照录|复制)|\b(?:transcribe|copy|reproduce|quote)(?:\s+(?:exactly|verbatim|the following|this text))*)\s*[:：]\s*$/iu
  for (let at = source.indexOf(excerpt); at >= 0; at = source.indexOf(excerpt,at + excerpt.length)) {
    const before = source.slice(Math.max(0,at-200),at)
    const opening = before.at(-1)
    if (opening && delimiters[opening] && source.startsWith(delimiters[opening],at+excerpt.length) && verb.test(before.slice(0,-1))) return true
    if (verbatim.test(before)) return true
  }
  return false
}

/** A user-supplied transcription may add presentation, but no new factual body. */
export function transcriptionGap(title: string, excerpts: readonly string[], outputs: readonly { title: string; content?: string; truncated?: boolean }[]): string | undefined {
  if (!outputs.length || outputs.some(output => output.content === undefined || output.truncated)) {
    return 'An exact transcription needs the complete pinned text of every final file.'
  }
  const normalize = (value: string) => value.normalize('NFC').trim().replace(/\s+/gu,' ')
    .replace(/\*\*([^*\n]+)\*\*|\x60([^\x60\n]+)\x60/gu, (_all, bold: string, code: string) => bold ?? code)
  const facts = excerpts.flatMap(excerpt => excerpt.split(/\r?\n/u)).map(normalize).filter(Boolean).sort((a, b) => b.length - a.length)
  const seen = new Set<string>()
  for (const output of outputs) {
    for (const raw of output.content!.split(/\r?\n/u)) {
      if (!raw.trim() || /^\s*(?:[-*_]{3,}|\x60{3}(?:markdown|md|text)?|---)\s*$/u.test(raw)) continue
      if (/^\s*#{1,6}\s/u.test(raw) && normalize(raw.replace(/^\s*#{1,6}\s+/u, '')) === normalize(title)) continue
      let line = normalize(raw.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)/u, ''))
      while (line) {
        const fact = facts.find(candidate => line.startsWith(candidate))
        if (fact) { seen.add(fact); line = line.slice(fact.length).trimStart(); continue }
        const separator = line.match(/^[，,。.:：;；、!！?？「」“”"‘’'|]+/u)?.[0]
        if (!separator) return 'The file adds text outside the authorized excerpts: ' + raw.slice(0, 220)
        line = line.slice(separator.length).trimStart()
      }
    }
  }
  const missing = facts.find(fact => !seen.has(fact))
  return missing ? 'A required source excerpt is missing: ' + missing : undefined
}
