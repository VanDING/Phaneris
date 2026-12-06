import { strict as assert } from 'node:assert'
import { test } from 'bun:test'
import { answersCount, sides, pencils } from './count-answer.mjs'

test('a count can be stated with its noun, classifier, or a standalone numeral', () => {
  for (const text of ['八边形有八条边。','边数为 8。','**8 条。**\n\n另一项工作有自己的回执。','八。'])
    assert(answersCount(text,sides),text)
  for (const text of ['一打铅笔有十二支。','一打就是 12 支。','12 支。','十二支铅笔。','一打铅笔 **12 支**。\n\n打也作数量单位。','正好十二。'])
    assert(answersCount(text,pencils),text)
  for (const text of ['18 条边。','八边形有六条边。','并非8条边。','八边形的问题还没回答。\n\n另有8件工作。'])
    assert(!answersCount(text,sides),text)
  for (const text of ['112 支铅笔。','12.5 支铅笔。','一打铅笔 10 支，另有 12 支。']) assert(!answersCount(text,pencils),text)
  const bottles = {numbers:['6','六'],classifiers:['瓶'],nouns:['样品','样本']}
  assert(answersCount('这箱样品六瓶。',bottles))
  assert(!answersCount('这箱样品 16 瓶。',bottles))
  assert(!answersCount('并非 6 瓶。',bottles))
})
