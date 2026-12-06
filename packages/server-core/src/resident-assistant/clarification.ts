/** A direct request may open a dialog before a disposition exists. Other
 * phrasings and inferred decisions go through ordinary scoped intake. Check the
 * complete clause so a model cannot turn "do not ask me" into "ask me". */
export function requestedFirstDialog(instruction: string, quote: unknown): boolean {
  // Match the request in its original sentence. Other languages can still
  // register the material decision and its affected work through intake.
  const directives = [
    /(?:^|[，,。.!！?？;；:：\n])\s*(?:(?:请|你|麻烦你|记得|再|先|可以|务必|直接|(?:用|通过)(?:提问框|对话框))\s*)*(问我|向我(?:询问|提问|确认)|跟我确认|让我(?:选择|决定))/gu,
    /(?:^|[,.;!?:\n])\s*(?:please\s+|first\s+|you\s+(?:must|should|can)\s+)*(ask\s+me|(?:check|confirm)\s+with\s+me|let\s+me\s+(?:choose|decide))\b/giu,
    /(?:^|[,.;!?\n])\s*(?:bitte\s+)?(frag(?:e)?\s+mich|fragen\s+Sie\s+mich)\b/giu,
    /(?:^|[,.;!?\n])\s*(?:por\s+favor,?\s*)?(pregúntame|pregúnteme)\b/giu,
    /(?:^|[,.;!?\n])\s*(?:proszę,?\s*)?(zapytaj\s+mnie)\b/giu,
    /(?:^|[,.;!?\n])\s*(?:kérlek,?\s*)?(kérdezz\s+meg(?:\s+engem)?|kérdezd\s+meg\s+tőlem)/giu,
    /(?:^|[、，。！？\n])\s*(?:まず|先に)?(私に(?:質問して|聞いて|確認して))/gu,
  ]
  return containsDirective(instruction,quote,directives)
}

/** Identify the user's own instruction to obtain a decision before starting.
 * Simply mentioning an unknown, or scheduling a later check-in, does not hold work. */
export function decisionBeforeWork(instruction: string): string | undefined {
  const clauses = instruction.match(/[^。.!！？?;；，,\n]+/gu) ?? []
  const before = /先|开始前|进行前|动手前|繼續前|继续前|\b(?:first|before|zuerst|vorher|bevor|primero|antes|najpierw|zanim|először|mielőtt)\b|まず|先に|始める前/iu
  const later = /完成后|结束后|之后再|做完|after (?:you |the |it )?(?:finish|complet)|when (?:you.re |it.s )?(?:done|finished)|at the end/iu
  for (const clause of clauses) {
    if (!before.test(clause) || later.test(clause)) continue
    // In languages with leading temporal adverbs, test the imperative itself.
    const directive = clause.trim().replace(/^(?:(?:zuerst|primero|najpierw|először)\s+)/iu,'')
    if (requestedFirstDialog(directive,directive)) return clause.trim()
  }
  return undefined
}

export function requiresEarlyDecision(instruction: string, quote: unknown): boolean {
  return requestedFirstDialog(instruction,quote) || containsDirective(instruction,quote,[
    /(?:^|[，,。.!！?？;；:：\n])\s*(?:(?:请|你|务必|必须|要|先)\s*)*((?:等|等候|等待)我(?:的)?(?:同意|确认|决定|批准|答复)|(?:须|需|必须)经我(?:同意|批准|确认))/gu,
    /(?:^|[,.;!?:\n])\s*(?:please\s+|first\s+|you\s+(?:must|should)\s+)*(wait\s+for\s+my\s+(?:approval|decision|confirmation|answer)|only\s+after\s+I\s+(?:approve|confirm|decide))/giu,
    /(?:^|[,.;!?\n])\s*(?:bitte\s+)?(warte(?:n\s+Sie)?\s+auf\s+meine\s+(?:Bestätigung|Freigabe|Entscheidung))/giu,
    /(?:^|[,.;!?\n])\s*(?:por\s+favor,?\s*)?(esper[ae]\s+mi\s+(?:confirmación|aprobación|decisión))/giu,
    /(?:^|[,.;!?\n])\s*(?:proszę,?\s*)?(poczekaj\s+na\s+moj[ąe]\s+(?:zgodę|potwierdzenie|decyzję))/giu,
    /(?:^|[,.;!?\n])\s*(?:kérlek,?\s*)?(várd\s+meg\s+a\s+(?:jóváhagyásomat|válaszomat|döntésemet))/giu,
    /(?:^|[、，。！？\n])\s*(?:まず|先に)?(私の(?:確認|承認|返事)を待って)/gu,
  ])
}

/** The audience for a deliverable and the person who signs it off are separate
 * decisions. Keep a user-owned completion gate only with a sourced reservation. */
export function reservesPersonalReview(instruction: string, quote: unknown): boolean {
  return containsDirective(instruction,quote,[
    /(?:^|[，,。.!！?？;；:：\n])\s*(?:(?:请|你|先|最后|最终|必须|要|仍|再)\s*)*((?:(?:等候?|等待|经|交给|留给|给)(?:我|本人)(?:的|亲自|来)?|(?:让我|由我|我来|我自己|我要|我会|由本人)(?:亲自|来|先|做最终)?)(?:验收|审核|审批|签收|签字|拍板|批准|确认|过目)|(?:须|需|必须)经我(?:批准|审核|确认)|我(?:保留|负责)(?:最后|最终)?(?:审批|验收|审核|决定))/gu,
    /(?:^|[,.;!?:\n])\s*(?:please\s+|first\s+|then\s+|you\s+(?:must|should)\s+)*((?:wait\s+for|requires?|obtain|seek)\s+my\s+(?:approval|review|sign[- ]?off|confirmation)|(?:send|submit|leave|bring)\s+(?:it|the\s+\w+|this)\s+(?:to\s+me\s+)?for\s+my\s+(?:approval|review|sign[- ]?off)|(?:let\s+me|I(?:['’]ll|\s+(?:will|must|need\s+to|want\s+to|would\s+like\s+to)))\s+(?:personally\s+)?(?:approve|review|sign\s+off)|only\s+after\s+I\s+(?:approve|review|sign\s+off))\b/giu,
    /(?:^|[,.;!?:\n])\s*(?:bitte\s+)?(warte(?:n\s+Sie)?\s+auf\s+meine\s+(?:Freigabe|Genehmigung|Abnahme))/giu,
    /(?:^|[,.;!?:\n])\s*(?:por\s+favor,?\s*)?(esper[ae]\s+mi\s+(?:aprobación|revisión|visto\s+bueno))/giu,
    /(?:^|[,.;!?:\n])\s*(?:proszę,?\s*)?(poczekaj\s+na\s+moj[ąe]\s+(?:zgodę|zatwierdzenie|akceptację))/giu,
    /(?:^|[,.;!?:\n])\s*(?:kérlek,?\s*)?(várd\s+meg\s+a\s+(?:jóváhagyásomat|ellenőrzésemet))/giu,
    /(?:^|[、，。！？\n])\s*(?:まず|先に)?(私の(?:承認|確認|検収)を待って|私が(?:承認|確認|検収)します)/gu,
  ])
}

function containsDirective(instruction: string, quote: unknown, directives: RegExp[]): boolean {
  if (typeof quote !== 'string' || !quote.trim()) return false
  for (let at = instruction.indexOf(quote); at >= 0; at = instruction.indexOf(quote,at+quote.length)) {
    for (const directive of directives) {
      for (const match of instruction.matchAll(directive)) {
        const end = match.index + match[0].length
        if (end - match[1]!.length >= at && end <= at + quote.length) return true
      }
    }
  }
  return false
}
