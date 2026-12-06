import { expect, test } from 'bun:test'
import { transcriptionGap, userSpecifiedWording } from './transcription'

test('literal output wording is distinct from a quoted source or an instruction to calculate', () => {
  expect(userSpecifiedWording('接待那份写“托盘在右侧”。','托盘在右侧')).toBe(true)
  expect(userSpecifiedWording('Copy the following verbatim: Keep cabinet B locked.','Keep cabinet B locked.')).toBe(true)
  expect(userSpecifiedWording('Calculate a half-shift summary.','Calculate a half-shift summary.')).toBe(false)
  expect(userSpecifiedWording('Evaluate the claim “seven hours” against the records.','seven hours')).toBe(false)
  expect(userSpecifiedWording('用 12 天的数据计算均值，说明偏差。','用 12 天的数据计算均值')).toBe(false)
})

test('exact transfer preserves audience-specific source facts and detects a new location, time or missing clause', () => {
  const facts = ['The prism is in box G','Collection on Tuesday']
  const verify = (content:string) => transcriptionGap('Sample card',facts,[{title:'card.md',content}])
  expect(verify('# Sample card\n- Collection on Tuesday.\n- The prism is in box G.')).toBeUndefined()
  expect(verify('The prism is in box G on shelf 9.\nCollection on Tuesday')).toContain('outside')
  expect(verify('Collection on Tuesday')).toContain('missing')
  expect(verify('The prism is in box G.\nCollection on Thursday.')).toContain('outside')
  expect(transcriptionGap('Sample card',facts,[{title:'card',content:facts.join('\n'),truncated:true}])).toContain('complete')
})
