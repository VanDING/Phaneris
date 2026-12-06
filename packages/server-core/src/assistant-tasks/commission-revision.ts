interface ExistingOutput { id: string; title: string }

function sourceClauses(text: string) {
  return [...text.matchAll(/[^。！？!?；;，,\n]+(?:[。！？!?；;，,\n]+|$)/gu)]
    .flatMap(part => [...part[0].matchAll(/.+?(?:\.(?=\s|$)|$)/gu)]
      .filter(sentence => sentence[0].trim()).map(sentence => ({
        start:part.index+sentence.index, end:part.index+sentence.index+sentence[0].length,
        text:sentence[0].trim(),
      })))
}

/** Recover the whole clause, even when the proposed quotation omitted its subject. */
function enclosingClause(text: string, quote: string): string | undefined {
  if (!quote) return undefined
  const spans = sourceClauses(text)
  let cursor = 0, selected: number | undefined
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote,at+quote.length)) {
    while (cursor < spans.length && spans[cursor]!.end <= at) cursor++
    const span = spans[cursor]
    if (!span || at<span.start || at+quote.length>span.end || (selected!==undefined && selected!==cursor)) return undefined
    selected=cursor
  }
  return selected===undefined ? undefined : spans[selected]!.text
}

const normalized = (value:string) => value.normalize('NFKC').toLowerCase().replace(/[\x60*_]/gu,'').trim()

function referenceScope(clause:string, tasks:ExistingOutput[]) {
  const ranges: Array<{at:number; end:number; taskId:string}> = []
  const word = /[\p{Script=Latin}\d]/u
  for (const task of tasks) {
    const title = task.title.normalize('NFKC').trim()
    const heading = title.split(/[:(（【\[]/u,1)[0]!.trim()
    // A label may touch a different script. A combined L2/L3 heading does not own either label.
    const combined = /^[\p{Lu}\d-]+\s*(?:[\/+&、]|和|与|and\b)/u.test(title)
    const label = combined ? undefined : /^([\p{Lu}\d][\p{Lu}\d-]{0,7})(?=\s|[:(（【\[]|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|$)/u.exec(title)?.[1]
    const tag = /(?:\(([\p{Lu}\d][\p{Lu}\d-]{0,7})\)|\[([\p{Lu}\d][\p{Lu}\d-]{0,7})\]|【([\p{Lu}\d][\p{Lu}\d-]{0,7})】)\s*$/u.exec(title)
    const trailingLabel = tag?.slice(1).find(Boolean)
    const aliases = new Set([task.id,title,heading,label,trailingLabel].filter((name): name is string => !!name).map(normalized))
    for (const alias of aliases) {
      if (!alias) continue
      for (let at=clause.indexOf(alias); at>=0; at=clause.indexOf(alias,at+alias.length)) {
        const end=at+alias.length
        if (word.test(alias[0]!) && word.test(clause[at-1] ?? '') || word.test(alias.at(-1)!) && word.test(clause[end] ?? '')) continue
        ranges.push({at,end,taskId:task.id})
      }
    }
  }
  // Match the longest recorded name at each position. Equal names retain every possible owner.
  ranges.sort((a,b) => a.at-b.at || b.end-a.end)
  const ids = new Set<string>()
  const unambiguous = new Set<string>()
  let cursor=0, masked=''
  for (let i=0; i<ranges.length;) {
    const range=ranges[i++]!
    if (range.at<cursor) continue
    const matched = new Set([range.taskId])
    while (i<ranges.length && ranges[i]!.at===range.at && ranges[i]!.end===range.end) matched.add(ranges[i++]!.taskId)
    for (const id of matched) ids.add(id)
    if (matched.size===1) unambiguous.add(range.taskId)
    masked+=clause.slice(cursor,range.at)+'@'
    cursor=range.end
  }
  return { owners:tasks.filter(task => ids.has(task.id)), unambiguous:tasks.filter(task => unambiguous.has(task.id)), masked:masked+clause.slice(cursor) }
}

function referencedOutputs(clause:string, tasks:ExistingOutput[]): ExistingOutput[] {
  return referenceScope(clause,tasks).owners
}

// These markers resolve an otherwise ambiguous edit of an existing file. A
// distinct output requested in another clause or language needs no edit marker.
const separate = /(?:另(?:开|出|做|存|写|建|附|给|列|交|发|一[份张本])|(?:单独|独立|分开|另行)(?:地|的)?\s*(?:制[作成]|成[篇册]|创[建作]|写|交|给|发|存|出|做|一[份张本]|文件|文档|报告|副本|清单)|(?:separate|standalone|stand-alone|another)\s+(?:(?!section\b|paragraph\b|example\b)[\p{L}-]+\s+){0,3}(?:file|copy|document|card|sheet|report|attachment|memo|checklist|deliverable)\b|(?:deliver|save|send|publish|issue|print)\b.{0,42}\bseparately|companion\s+(?:file|document|card|sheet|report)|eigenst[äa]ndig|zus[äa]tzlich|separad[oa]|aparte|oddzieln|osobn|külön|別(?:紙|途|ファイル)|独立した)/giu
const creation = /(?:创建|新建|制作|起草|编写|出具|生成|给出|做一[份张本]|给.{0,8}一[份张本]|再(?:给|做|写|出|来)|另需|还(?:要|需)|还请|再要|(?:create|make|write|draft|prepare|produce|issue|deliver|generate|print|build)\s+(?:(?:a|an|another|the|me)\s+)|(?:erstell|verfass)|(?:prepara|crea|redacta)\s|(?:przygotuj|utwórz|napisz)|(?:készíts|írj)|作成)/giu
const negated = /(?:不得|不可|不能|不必|不用|不要|无需|不需要|不另|别|無須|do\s+not|don['’]t|no(?:t)?|never|nicht|kein\w*|sin|no|nie|nem|ne)\s*(?:(?:再|另|给我|帮我|为我|把它|将其|also|also\s+to|a|an|to|as|create|make|write|need|another)\s*){0,3}$/iu
function affirmative(clause:string, pattern:RegExp): boolean {
  return [...clause.matchAll(pattern)].some(hit => !negated.test(clause.slice(0,hit.index)))
}
function withheldOutput(clause:string): boolean {
  return [...clause.matchAll(separate),...clause.matchAll(creation)]
    .some(hit => negated.test(clause.slice(0,hit.index)))
}
const editing = /(?:补(?:充|上|入|一)|增补|添[加上]|扩充|追加|插入|在.{1,32}(?:中|里)(?:加|补|写)|维持原|照原|写明|注明|(?:\b(?:append|insert|revise|amend|update|expand|extend|supplement|add)\b)|ergänz|añad|uzupełn|egészíts|追記)/iu

export function sourceForNewOutput(text:string, quote:string, tasks:ExistingOutput[]): void {
  const instruction = normalized(text)
  const otherTargets = referencedOutputs(instruction,tasks)
  if (!otherTargets.length && !withheldOutput(instruction)) return
  const original = enclosingClause(text,quote)
  if (!original)
    throw new Error('Quote one identifiable instruction for the distinct output. Include its owner and enough surrounding words to distinguish repeated phrases.')
  const clause = normalized(original)
  const owners = referencedOutputs(clause,tasks)
  const amendment = editing.test(clause)
  if (affirmative(clause,separate) || affirmative(clause,creation) && !amendment) return
  if (!amendment && !owners.length && !withheldOutput(clause)) return
  const identified = owners.length ? owners : otherTargets.length===1 ? otherTargets : []
  const targets = identified.length ? identified.map(t => t.title+' ('+t.id+')').join(', ') : 'the existing deliverables on this Goal'
  const edit = identified.length===1 ? ' For this clause submit '+JSON.stringify({kind:'change',taskId:identified[0]!.id,instructions:original})+'.' : ''
  throw new Error('The complete quoted instruction concerns '+targets+': "'+original+'". Use change on the original taskId for its added content or requirements.'+edit+
    ' Dependents keep the original Task as a source. Discard any new entity or independent deliverable inferred from this edit. No work was created.')
}

/** Only a directive about an entire named deliverable freezes its definition.
 * Keeping a date, layout or other field still permits changes to its other fields. */
function preservesWholeOutput(masked:string): boolean {
  const subject = masked.trim().replace(/[。.!?！？,，;；]+$/gu,'').trim()
    .replace(/^(?:bitte|por favor|proszę|kérlek)[,:]?\s+/iu,'')
    .replace(/\b(?:the|el|la|den|die|das)\s+@/gu,'@').replace(/@(?:\s*(?:和|与|及|、|and|und|y|i|és|と)\s*@)+/gu,'@')
  return /^(?:请|让|把|就让|关于|至于)?\s*@\s*(?:就|仍然|仍|暂时|先|继续|都|全部|整体|请)*\s*(?:(?:按|照|依照|按着)原(?:定)?(?:计划|安排|方案)(?:继续|执行|进行|推进|不变)?|(?:保持|保留|维持|沿用)(?:原样|不变|原(?:有|定)?(?:计划|安排|方案))|不(?:做|作)任何(?:改动|修改|调整)|(?:先|暂)?(?:原样|别动|不动|不改|不变|不用改|不要改动))$/u.test(subject)
    || /^(?:请)?(?:保留|保持|维持|沿用|不要(?:改动|修改)|不用(?:改动|修改)|别动)\s*@\s*(?:的)?(?:原样|不变|原(?:有|定)?(?:计划|安排|方案))?$/u.test(subject)
    || /^(?:please\s+)?(?:(?:leave|keep|retain|preserve)\s+@\s+(?:unchanged|untouched|as[- ]is|as (?:originally )?(?:planned|agreed))|@\s+(?:stays?|remains?|continues?|proceeds?|should remain|should stay)\s+(?:unchanged|untouched|as (?:originally )?(?:planned|agreed))|(?:do not|don't|don’t)\s+(?:change|edit|revise|touch|modify)\s+@)(?:\s+for now)?$/iu.test(subject)
    || /^(?:(?:lass(?:e|en sie)?\s+@\s+unverändert|@\s+bleibt unverändert)|(?:deja|mantén)\s+@\s+sin cambios|(?:pozostaw\s+@\s+bez zmian|@\s+bez zmian)|(?:hagyd\s+@\s+változatlanul|@\s+marad változatlan)|@(?:は|を)そのまま(?:に(?:して)?|で)?(?:ください)?)$/iu.test(subject)
}

const changeDirective = /(?:修订|修改|改为|改成|改一下|更正|更换|替换|增补|补充|补一|增加|加入|删除|撤下|更新|新增|\b(?:change|revise|amend|add|correct|replace|remove|update|insert|rename)\b|änder|corrig|zmień|módosít|変更|追記)/iu
const hypotheticalChange = /(?:不要|别改|不用|无需|不必|禁止|如果|假如|也许|可能|考虑是否|是否要|\b(?:do not|don't|don’t|never|might|maybe|whether|if|hypothetically)\b)/iu
const exceptClause = /^(?:但(?:是)?|不过|除(?:了|外)|唯一例外|except\b|but\b|however\b|aber\b|excepto\b|ale\b|kivéve\b|ただし)/iu

export function checkPreservedOutput(text:string, tasks:ExistingOutput[], target:ExistingOutput, changeQuote?:string): void {
  const clauses=sourceClauses(text)
  const keep=clauses.findLastIndex(clause => {
    const scope=referenceScope(normalized(clause.text),tasks)
    return scope.owners.some(task => task.id===target.id) && preservesWholeOutput(scope.masked)
  })
  if (keep<0) return
  const specific=changeQuote && enclosingClause(text,changeQuote)
  if (specific) {
    const index=clauses.findIndex(clause => clause.text===specific)
    const instruction=normalized(specific)
    const owners=referencedOutputs(instruction,tasks)
    if (index>keep && changeDirective.test(instruction) && !hypotheticalChange.test(instruction) && (owners.some(task=>task.id===target.id)
      || !owners.length && index===keep+1 && exceptClause.test(instruction))) return
  }
  throw new Error('The user kept "'+target.title+'" ('+target.id+') in its original definition: "'+clauses[keep]!.text+
    '". Use '+JSON.stringify({kind:'keep',taskId:target.id})+' or omit it. Apply the other changes to their own Tasks. Only a later explicit exception for this very file in the same input can be supplied as changeQuote. No part of the plan was applied.')
}

/** A definition change to a combined output cannot discharge an edit that the
 * user's clause assigns to a particular source. Match only an affirmative
 * instruction about a named existing output, leaving read-only mentions alone. */
function namesAnEdit(masked:string): boolean {
  const clause=masked.trim().replace(/[。.!！？?，,;；]+$/gu,'').trim()
  return /^(?:请|麻烦|请把|给|在|关于|至于)?\s*@\s*(?:里|中|内|上|里面|里头)?\s*(?:请|再|也|需要|要|都|各|分别|现在|必须|帮我)*\s*(?:补(?:充|一|上|进|入|个|写)|增(?:加|补|添)|加入|添加|追加|插入|添上|更正|改成|改为|修订|修改|换成|删除|删去|更新)/u.test(clause)
    || /^(?:(?:please|now|also|then|actually)\s+)*(?:(?:edit|revise|amend|update|rename|correct|expand|extend)\s+(?:the\s+)?@(?:$|\s)|(?:add|append|insert|include)\s+.+?\s+(?:to|in|into|on)\s+(?:the\s+)?@(?:\s+(?:as well|too))?$)/iu.test(clause)
    || /^@\s*(?:[-:：]\s*)?(?:bitte\s+)?(?:ergänz|aktualisier|añad|corrig|uzupełn|zmień|egészíts|módosít|に.{0,30}(?:追記|追加)|を.{0,24}(?:更新|修正))/iu.test(clause)
}

export function requiredSourceChanges(instruction:string, tasks:ExistingOutput[]): Map<string,string> {
  const changes=new Map<string,string>()
  for (const {text} of sourceClauses(instruction)) {
    const clause=normalized(text), scope=referenceScope(clause,tasks)
    if (!scope.owners.length) continue
    if (preservesWholeOutput(scope.masked)) {
      for (const task of scope.unambiguous) changes.delete(task.id)
      continue
    }
    if (hypotheticalChange.test(clause) || /[?？]\s*$/u.test(clause) || affirmative(clause,separate)) continue
    const grouped=scope.masked.replace(/@(?:\s*(?:和|与|及|、|and|und|y|i|és|と)\s*@)+/gu,'@')
    const together=(grouped.match(/@/gu)?.length===1 && namesAnEdit(grouped))
    for (const task of scope.unambiguous) if (together || namesAnEdit(referenceScope(clause,[task]).masked)) changes.set(task.id,text)
  }
  return changes
}
