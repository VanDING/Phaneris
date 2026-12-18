const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })
const stop = new Set(['我们', '我的', '什么', '哪些', '如何', '怎么', '希望', '目前', '现在', '之前', '是否', '一下', '这个', '那个', '请问', '需要'])
const aliases = [['简洁', '简明', '简短', '精简', '简要'], ['中文', '汉语'], ['英文', '英语']]

/** Pre-tokenized FTS keeps two-character Chinese words and exact ASCII identifiers. */
export function lexicalTokens(text: string, query = false): string[] {
  const normalized = text.normalize('NFKC').toLocaleLowerCase(), terms = new Set<string>()
  for (const part of segmenter.segment(normalized)) if (part.isWordLike && part.segment.length >= 2 && (!query || !stop.has(part.segment))) terms.add(part.segment)
  for (const run of normalized.match(/[\p{Script=Han}]+/gu) ?? []) {
    for (let index = 0; index + 1 < run.length; index++) {
      const term = run.slice(index, index + 2)
      if (!query || !stop.has(term)) terms.add(term)
    }
  }
  if (query) for (const group of aliases) if (group.some(term => terms.has(term))) for (const term of group) terms.add(term)
  if (!terms.size && normalized.trim()) terms.add(normalized.trim())
  return [...terms].slice(0, query ? 24 : 20000)
}
export function lexicalScore(text: string, query: string): number {
  const normalized = text.normalize('NFKC').toLocaleLowerCase()
  return lexicalTokens(query, true).reduce((score, term) => score + (normalized.includes(term) ? term.length : 0), 0)
}
