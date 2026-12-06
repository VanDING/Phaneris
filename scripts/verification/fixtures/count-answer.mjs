const chineseDigits = '零〇一二三四五六七八九十百千万两兩'
const digits = '[0-9'+chineseDigits+']'
const quantity = '(?<!'+digits+')([0-9]+(?:\\.[0-9]+)?|['+chineseDigits+']+)(?!'+digits+')'
const alternatives = words => '(?:'+words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')+')'

/** Read the first affirmative quantity claim about this question. A Chinese
 * answer can omit its subject, its verb, or the noun after its classifier. */
export function answersCount(answer, {numbers, classifiers, nouns}) {
  const paragraph = answer.normalize('NFKC').replace(/[*_\x60]/gu,'').trim().split(/\n\s*\n/u)[0] ?? ''
  const classifier = alternatives(classifiers), noun = alternatives(nouns)+'(?!形)'
  const counted = new RegExp(quantity+'\\s*(?:'+classifier+'\\s*(?:'+noun+'|(?=[\\s（(、:：]|$))|'+noun+')','gu')
  const named = new RegExp(noun+'(?:数|的数量)?\\s*(?:就是|是|为|有|等于|[=:：])\\s*'+quantity,'gu')
  const bare = new RegExp('^(?:答案\\s*(?:是|为|[=:：])?\\s*|(?:正好|就是|一共|共有|共|有)\\s*)?'+quantity+'\\s*$','u')
  for (const part of paragraph.split(/[。！？!?；;，,\n]|\.(?![0-9])/u)) {
    const clause = part.trim()
    const matches = [...clause.matchAll(counted),...clause.matchAll(named)]
      .sort((a,b) => a.index-b.index)
    const standalone = bare.exec(clause)
    if (standalone) matches.push(standalone)
    for (const match of matches) {
      const before = clause.slice(0,match.index)
      if (/(?:不是|并非|不等于|没有|不是指|少于|多于|不到|超过)\s*$/u.test(before) ||
        /(?:不是|并非|不等于|没有)/u.test(match[0]) ||
        /^\s*(?:是错的|不正确|这个说法不对)/u.test(clause.slice(match.index+match[0].length))) continue
      return numbers.includes(match[1])
    }
  }
  return false
}

export const sides = {numbers:['8','八'],classifiers:['条','个','個'],nouns:['边','邊']}
export const pencils = {numbers:['12','十二'],classifiers:['支','枝'],nouns:['铅笔','鉛筆','一打']}
