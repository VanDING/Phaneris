export type CheckedText = { title?: string; content?: string; truncated?: boolean }
export type SynthesisCoverage = { finding: number; quote: string } | { finding: number; passages: string[] }

function normalize(text: string) {
  return text.normalize('NFC').replaceAll('**','').replace(/\s+/gu,' ').trim()
}

function quantities(text: string): string[] {
  return text.normalize('NFKC').replace(/^\s*\d+[.)、]\s+/gmu,'').replace(/(?<=\d)[,，](?=\d{3}(?:[,，.\s\D]|$))/gu,'').match(/[+-]?\d+(?:\.\d+)?/gu) ?? []
}

/** A unit-rate row can spell its denominator as "1 kg" in the label and
 * "/kg" in the result. Retain that particular unit as evidence; a stray 1
 * elsewhere cannot satisfy it. Other counts keep their literal quantities. */
function rateUnit(text: string, unit: string): boolean {
  const pattern = new RegExp('(?:/\\s*|\\bper\\s+|每\\s*(?:个|個)?)'+unit+'(?![a-z])','iu')
  return pattern.test(text.normalize('NFKC').replaceAll('**',''))
}

function findingMeasures(text: string) {
  const line = text.normalize('NFKC').replaceAll('**','')
  const label = /^\s*(?:\|\s*)?(?:for\s+)?1\s*(?:个|個)?([\p{L}]+)(?=\s*[(|:])/iu.exec(line)
  const basis = label?.[1]
  if (label && basis && rateUnit(line.slice(label[0].length),basis))
    return {values:new Set(quantities(line.slice(label[0].length))),basis}
  return {values:new Set(quantities(text)),basis:undefined}
}

// Interpret a numbered table only through its actual header in the pinned file.
// The signed quotation stays verbatim. A numeric data column, even the first,
// continues to carry a measurement.
function tableCells(line: string): string[] {
  if (!line.includes('|')) return []
  const cells = line.trim().split(/(?<!\\)\|/u)
  if (cells[0] === '') cells.shift()
  if (cells.at(-1) === '') cells.pop()
  return cells.map(cell => cell.trim())
}

function measuredLines(file: CheckedText) {
  const lines = (file.content ?? '').split(/\r?\n/u)
  let columns: boolean[] = []
  return lines.map((raw,index) => {
    const text = raw.trim(), cells = tableCells(text)
    if (cells.length > 1 && cells.every(cell => /^:?-+:?$/u.test(cell))) {
      const header = tableCells(lines[index-1] ?? '')
      columns = header.length === cells.length ? header.map(cell =>
        /^(?:#|no\.?|nr\.?|row\s*(?:no\.?|number)|index|序[号號]|行[号號]|番号|n[º°]|n[uú]m\.?|sorszám|lp\.)$/iu.test(normalize(cell))) : []
    } else if (cells.length !== columns.length) columns = []
    const ordinal = cells.map((cell,i) => columns[i] && /^\d+$/u.test(normalize(cell).normalize('NFKC')))
    const content = ordinal.some(Boolean) ? '| '+cells.filter((_,i) => !ordinal[i]).join(' | ')+' |' : text
    return {text,content,line:index+1}
  })
}

/** Project only exact quotations of indexed rows. When the same text occurs
 * under conflicting headers, retain the literal values. */
function indexedViews(lines: readonly {text:string;content:string}[]) {
  const views = new Map<string,string>()
  for (const {text,content} of lines) {
    if (!text.includes('|')) continue
    const key = normalize(text)
    const prior = views.get(key)
    views.set(key,prior === undefined || normalize(prior) === normalize(content) ? content : key)
  }
  return (text:string) => text.includes('|')
    ? text.split(/\r?\n/u).map(line => views.get(normalize(line)) ?? line).join('\n') : text
}

export function substantiveFindings(findings: readonly string[], files: readonly CheckedText[]): string[] {
  if (!findings.some(text => text.includes('|'))) return [...findings]
  return findings.map(indexedViews(files.flatMap(measuredLines)))
}

function verbatim(finding: string, contents: readonly string[], view: (text:string) => string) {
  if (!contents.some(body => body.includes(normalize(finding)))) return false
  const text = view(finding)
  return text === finding || [...findingMeasures(finding).values].every(value => quantities(text).includes(value))
}

function terms(text: string): Set<string> {
  const tokens = text.toLowerCase().match(/[a-z]{2,}|\p{Script=Han}+/gu) ?? []
  return new Set(tokens.flatMap(token => /^\p{Script=Han}/u.test(token) && token.length > 1
    ? Array.from({length:token.length-1},(_,index) => token.slice(index,index+2)) : [token]))
}

function outputPassages(files: readonly CheckedText[]) {
  return files.flatMap((file,fileIndex) => measuredLines(file).flatMap(({text,content,line}) =>
    text ? [{id:'F'+(fileIndex+1)+'L'+line,text,content,values:new Set(quantities(content)),words:terms(content)}] : []))
}

function candidates(finding: string, passages: ReturnType<typeof outputPassages>) {
  const words = terms(finding)
  const {values,basis} = findingMeasures(finding)
  const weights = [...words].map(word => {
    const frequency = passages.reduce((count,p) => count + Number(p.words.has(word)),0)
    return {word,weight:Math.log(1 + passages.length / (1 + frequency))}
  })
  const totalWeight = weights.reduce((sum,item) => sum+item.weight,0)
  const ranked = passages.map(passage => {
    const topical = weights.reduce((sum,item) => sum + (passage.words.has(item.word) ? item.weight : 0),0)
    const sameValues = [...values].filter(value => passage.values.has(value)).length
    const sameBasis = basis && rateUnit(passage.text,basis) ? 1 : 0
    return {passage,topical,score:(sameValues+sameBasis) * 4 + topical / Math.max(1,totalWeight) * 8}
  }).filter(match => match.score > 0).sort((a,b) => b.score - a.score)
  const selected = ranked.slice(0,2)
  const topical = ranked.reduce<(typeof ranked)[number] | undefined>((best,item) => !best || item.topical>best.topical ? item : best, undefined)
  if (topical?.topical && !selected.includes(topical)) selected.push(topical)
  // Include an alternative for quantities on a separate line of the document.
  const missing = new Set([...values].filter(value => !selected.some(({passage}) => passage.values.has(value))))
  for (const match of ranked.slice(2)) {
    if (!missing.size || selected.length >= 5) break
    if (selected.includes(match)) continue
    if (![...missing].some(value => match.passage.values.has(value))) continue
    selected.push(match)
    for (const value of match.passage.values) missing.delete(value)
  }
  return selected.map(({passage}) => ({id:passage.id,text:passage.text.slice(0,400)}))
}

/** Line IDs belong to the current inspected manifest. A suggestion is never a review. */
export function synthesisReviewEvidence(findings: readonly string[], files: readonly CheckedText[]): Array<{
  finding: number; text: string; verbatim?: boolean; candidates?: {id:string; text:string}[]
}> {
  const contents = files.map(file => normalize(file.content ?? ''))
  const passages = outputPassages(files)
  const view = indexedViews(passages)
  return findings.map((text,index) => ({finding:index+1,text,...(verbatim(text,contents,view)
    ? {verbatim:true} : {candidates:candidates(text,passages)})}))
}

/** Accept an evidenced paraphrase only from the actual destination revision. */
export function reviewSynthesis(findings: readonly string[], files: readonly CheckedText[], submitted: readonly SynthesisCoverage[], saved: readonly SynthesisCoverage[] = []): {
  confirmed: SynthesisCoverage[]; gap?: {kind:'file'|'review'; message:string}
} {
  const confirmed: SynthesisCoverage[] = []
  const problem = (kind:'file'|'review', message:string) => ({confirmed,gap:{kind,message}})
  if (!findings.length) return {confirmed}
  const replaced = new Set(submitted.map(entry => entry.finding))
  const coverage = [...saved.filter(entry => !replaced.has(entry.finding)),...submitted]
  if (!files.length || files.some(file => file.content === undefined || file.truncated))
    return problem('review','The current combined output cannot be fully read for this evidence check.')
  const contents = files.map(file => normalize(file.content!))
  const passages = outputPassages(files)
  const view = indexedViews(passages)
  const present = new Set(passages.flatMap(passage => [...passage.values]))
  const byId = new Map(passages.map(passage => [passage.id,passage]))
  const gaps: string[] = []
  for (const [index,finding] of findings.entries()) {
    const {values:required,basis} = findingMeasures(finding)
    const absent = [...required].find(value => !present.has(value)) ?? (basis && !contents.some(body => rateUnit(body,basis)) ? '1 '+basis : undefined)
    if (absent) return problem('file','The combined output omits value '+absent+' from signed finding '+(index+1)+': '+finding)
    if (verbatim(finding,contents,view)) continue
    const entries = coverage.filter(entry => entry.finding===index+1)
    const refs = entries.flatMap(entry => {
      if ('quote' in entry) {
        const text = entry.quote
        return [{text,values:new Set(quantities(view(text)))}]
      }
      return entry.passages.map(id => byId.get(id) ?? {text:'',values:new Set<string>()})
    })
    const valid = refs.filter(ref => ref.text.trim() && contents.some(body => body.includes(normalize(ref.text))))
    const cited = new Set(valid.flatMap(ref => [...ref.values]))
    const needed = [...required].filter(value => !cited.has(value))
    if (basis && !valid.some(ref => rateUnit(ref.text,basis))) needed.push('1 '+basis)
    if (valid.length && valid.length===refs.length && !needed.length) {
      confirmed.push(...entries)
      continue
    }
    const detail = [!valid.length || valid.length<refs.length ? 'select real destination passages' : '',
      needed.length ? 'uncited values '+needed.join(', ') : ''].filter(Boolean).join(', ')
    gaps.push('#'+(index+1)+' ('+detail+'). Signed finding: '+finding.slice(0,400)+
      '. Candidate destination passages: '+JSON.stringify(candidates(finding,passages)))
  }
  if (gaps.length) return problem('review','Review evidence incomplete: '+gaps.join('\n')+
    '. Previously verified findings are retained. Submit coverage for the listed gaps, preferably {finding,passages:["F1L2",...]} using actual IDs. Select only passages that support the meaning, values and qualifications. If the relevant statement is missing, request worker rework with the exact signed finding.')
  return {confirmed}
}

export function synthesisGap(findings: readonly string[], files: readonly CheckedText[], coverage: readonly SynthesisCoverage[] = []) {
  return reviewSynthesis(findings,files,coverage).gap
}

export function signedFindingGap(changes: readonly string[], findings: readonly string[], files: readonly CheckedText[], userAmendments: readonly string[]): string | undefined {
  if (findings.length < changes.length) return 'Set the review command’s findings array, separately from evidence. Include one short, exact passage from the file for each current amendment, with the resulting value or conclusion and its qualifications.'
  const contents = files.flatMap(file => file.content === undefined || file.truncated ? [] : [normalize(file.content)])
  const missing = findings.find(finding => !contents.some(body => body.includes(normalize(finding))))
  if (missing) return 'The finding must quote the current final file: '+missing
  const cited = new Set(substantiveFindings(findings,files).flatMap(quantities))
  const available = new Set(outputPassages(files.filter(file => !file.truncated)).flatMap(passage => [...passage.values]))
  const requested = new Set(userAmendments.flatMap(quantities))
  for (const change of changes) {
    const numbered = change.replace(/(?:^|\s)\d+[.)、](?=\s)/gu,' ')
    const absent = quantities(numbered).find(value => requested.has(value) && available.has(value) && !cited.has(value))
    if (absent) return 'Include the changed quantity '+absent+' in exact findings from the current final file, with the actual outcome and its qualifications.'
  }
}
