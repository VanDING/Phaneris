import { expect, test } from 'bun:test'
import { signedFindingGap, substantiveFindings, synthesisGap, synthesisReviewEvidence } from './synthesis'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AssistantTaskStore } from './store'

test('an amended engineering result must be grounded in its own complete revision', () => {
  const source = [{content:'Revision B. A half shift produced 1,560 units with one station idle.'}]
  const quote = '1,560 units with one station idle'
  expect(signedFindingGap(['Include a half shift.'],[],source,[])).toBeDefined()
  expect(signedFindingGap(['Include a half shift.'],['1,600 units'],source,[])).toBeDefined()
  expect(signedFindingGap(['Include a half shift.'],[quote],source,[])).toBeUndefined()
  const instructions = ['Compare 12 shifts. Avoid presenting the annual estimate of 18,720 as a shift figure.']
  const amended = [{content:'12 shifts: 1,560 units per shift. Annual projection: 18,720.'}]
  expect(signedFindingGap(instructions,['12 shifts: 1,560 units per shift.'],amended,['Compare 12 shifts.'])).toBeUndefined()
  expect(signedFindingGap(instructions,['1,560 units per shift.'],amended,['Compare 12 shifts.'])).toContain('12')
})

test('a synthesis preserves signed findings, allows an evidenced paraphrase, and rejects a missing or changed value', () => {
  const signed = ['1,560 units with one station idle']
  const meters = [{content:'The workshop recorded 40 units over 5 days.\nThe number is a provisional estimate.'}]
  const review = synthesisGap(['40 units across 5 days; preliminary estimate'],meters,[{finding:1,quote:'The number is a provisional estimate.'}])
  expect(review?.kind).toBe('review')
  expect(review?.message).toContain('uncited values 40, 5')
  expect(review?.message).toContain('The workshop recorded 40 units over 5 days.')
  expect(synthesisGap(['40 units across 5 days; preliminary estimate'],meters,[
    {finding:1,quote:'The workshop recorded 40 units over 5 days.'},{finding:1,quote:'The number is a provisional estimate.'}])).toBeUndefined()
  const full = [{content:'The half-shift output reached 1560 units while one station was idle.'}]
  expect(synthesisGap(signed,full,[{finding:1,quote:full[0]!.content}])).toBeUndefined()
  expect(synthesisGap(signed,[{content:'1,560 units with one station idle.'}])).toBeUndefined()
  expect(synthesisGap(signed,[{content:'Output reached 1650 units.'}],[{finding:1,quote:'1650 units'}])).toBeDefined()
  expect(synthesisGap(signed,[{content:'A signed report exists.'}],[{finding:1,quote:full[0]!.content}])).toBeDefined()
  expect(synthesisGap(signed,[{content:full[0]!.content,truncated:true}])?.kind).toBe('review')
  expect(synthesisGap(signed,full)?.kind).toBe('review')
  expect(synthesisGap(signed,[{content:'The total was 1650.'}])?.kind).toBe('file')
  const source = ['19. The trial used 6 stations and yielded 1,560 units.']
  const split = [{content:'Stations tested: 6.\nLot A yielded 1560 units.'}]
  expect(synthesisGap(source,split,[{finding:1,quote:'Stations tested: 6.'},{finding:1,quote:'Lot A yielded 1560 units.'}])).toBeUndefined()
})

test('a reviewer selects paraphrased evidence from specific lines in each pinned final file', () => {
  const findings = ['Measured output: 18 units across 4 trays, provisional.']
  const files = [{content:'Background only.\n\nThe trial covered 4 trays.'},{content:'Provisional count: 18 units.'}]
  const evidence = synthesisReviewEvidence(findings,files)[0]!
  expect(evidence.candidates?.map(ref => ref.id)).toContain('F1L3')
  expect(evidence.candidates?.map(ref => ref.id)).toContain('F2L1')
  expect(synthesisGap(findings,files,[{finding:1,passages:['F1L3','F2L1']}])).toBeUndefined()
  expect(synthesisGap(findings,files,[{finding:1,passages:['F1L3']}])?.message).toContain('uncited values 18')
  expect(synthesisGap(findings,files,[{finding:1,passages:['F1L3','F2L1','F3L2']}])?.kind).toBe('review')
  expect(synthesisGap(findings,[files[0]!],[{finding:1,passages:['F1L3','F2L1']}])?.kind).toBe('file')
  expect(synthesisReviewEvidence(['Provisional count: 18 units.'],files)[0]?.verbatim).toBe(true)
})

test('unit-rate evidence preserves its denominator without citing an unrelated count of one', () => {
  const finding=['| 1 hour (60 minutes) | 2 × 60 | 120 pieces / hour |']
  const rate={content:'A 60 minute interval at 2 pieces/minute yields 120 pieces per hour.'}
  expect(synthesisGap(finding,[rate],[{finding:1,quote:rate.content}])).toBeUndefined()
  const wrong={content:'1 sample. A 60 minute interval at 2 pieces/minute yields 120 pieces per day.'}
  expect(synthesisGap(finding,[wrong],[{finding:1,quote:wrong.content}])?.kind).toBe('file')
  expect(synthesisGap(['| 1 千克（1000 克） | 20 元/千克 |'],[{content:'每千克 20 元，即 1000 克。'}],[{finding:1,passages:['F1L1']}])).toBeUndefined()
  expect(synthesisGap(['1 sensor missing. Output: 120 pieces / hour.'],[rate],[{finding:1,quote:rate.content}])?.kind).toBe('file')
})

test('signed table rows carry measurements through a new layout and retain numbered data columns', () => {
  const indexed = '| Checkpoint | Row number | Sample count | Note |\n| --- | --- | --- | --- |\n| Intake | 4 | 9 | Uncalibrated |'
  const quote = indexed.split('\n')[2]!
  const findings = substantiveFindings([quote],[{content:indexed}])
  const summary = [{content:'At intake, 9 samples were received before calibration.'}]
  expect(synthesisGap(findings,summary,[{finding:1,passages:['F1L1']}])).toBeUndefined()
  expect(synthesisGap(findings,[{content:'At intake, 4 samples were received before calibration.'}])?.kind).toBe('file')
  const table = indexed.replace('Row number','Shift')
  const real = substantiveFindings([quote],[{content:table}])
  expect(synthesisGap(real,summary,[{finding:1,passages:['F1L1']}])?.kind).toBe('file')
  const similar = [{content:indexed+'\n\n4 valves require separate inspection.'}]
  expect(synthesisGap(real,similar,[{finding:1,passages:['F1L3']}])?.kind).toBe('review')
  expect(synthesisReviewEvidence(real,similar)[0]?.verbatim).toBeUndefined()
  expect(substantiveFindings([quote],[{content:indexed},{content:table}])).toEqual([quote])
  expect(substantiveFindings([quote],[{content:quote}])).toEqual([quote])
  expect(substantiveFindings(['Results\n'+quote],[{content:indexed.replaceAll('---','-')}])).toEqual(['Results\n'+findings[0]])
})

test('completed citations survive a partial submission and restart only for the same inspected revisions', () => {
  const root=mkdtempSync(join(tmpdir(),'phaneris-proof-'))
  const workspace={id:'sample',rootPath:root}
  const pin={revision:1,source:'a',prerequisites:{batch:'v1'}}
  const findings=['Trial capacity: 8 trays', 'The result is provisional.']
  const files=[{content:'The trial used 8 trays.\nA preliminary estimate only.'}]
  let store=new AssistantTaskStore(workspace)
  try {
    const capacity={finding:1,passages:['F1L1']}
    const qualifier={finding:2,quote:'A preliminary estimate only.'}
    expect(store.checkSynthesis('summary',pin,findings,files,[capacity])?.kind).toBe('review')
    store.close()
    store=new AssistantTaskStore(workspace)
    expect(store.synthesisCoverage('summary',pin)).toEqual([capacity])
    expect(store.checkSynthesis('summary',pin,findings,files,[qualifier])).toBeUndefined()
    expect(store.checkSynthesis('summary',pin,findings,files,[{finding:1,passages:['F1L2']}])?.kind).toBe('review')
    expect(store.synthesisCoverage('summary',pin)).toEqual([qualifier])
    for (const next of [{...pin,revision:2},{...pin,prerequisites:{batch:'v2'}}])
      expect(store.checkSynthesis('summary',next,findings,files,[capacity])?.kind).toBe('review')
    expect(store.synthesisCoverage('other',pin)).toEqual([])
  } finally {store.close(); rmSync(root,{recursive:true,force:true})}
})

test('a newly signed source reopens only the synthesis that was signed against its older revision', () => {
  const root=mkdtempSync(join(tmpdir(),'phaneris-signed-synthesis-'))
  const store=new AssistantTaskStore({id:'isolated',rootPath:root})
  try {
    const rows=store.acceptCommission('direct',undefined,{action:'intake',goal:'Calibration package',items:[
      {kind:'work',title:'Measurement',instructions:'Measure the sample.',acceptance:['Value recorded'],after:[]},
      {kind:'work',title:'Report',instructions:'Combine the data.',acceptance:['Findings included'],after:['Measurement'],synthesis:true},
      {kind:'work',title:'Legend',instructions:'Use the same units.',acceptance:['Units named'],after:['Measurement'],synthesis:false}]})
    const sign=(index:number,revision:number) => {
      const step=rows[index]!, task=step.taskId!, assignment='worker-'+index
      const result={definitionVersion:1,manifestRevision:revision,source:{sessionId:assignment,messageId:'result-'+revision},outputs:[]}
      store.recordAssignment({id:assignment,taskId:task,definitionVersion:1,requirementIds:[],state:'completed',result,createdAt:1,updatedAt:revision})
      store.moveCommissionStep(step,'recorded',assignment)
      return store.recordVerification({requestId:'sign-'+index+'-'+revision,taskId:task,verdict:'accepted',findings:['Value '+revision]},1,assignment,result)
    }
    const original=sign(0,1), report=sign(1,1), legend=sign(2,1)
    expect(report.verification?.prerequisiteReviews?.[original.task.id]).toBe(original.verification!.id)
    expect(legend.verification?.prerequisiteReviews).toBeUndefined()
    sign(0,2)
    const revised=store.projection(report.task.id)!
    expect(revised.verification?.verdict).toBe('rework')
    expect(store.commissionSteps({taskId:report.task.id})[0]?.evidence).toBe(revised.verification!.id)
    expect(store.commissionSteps({taskId:report.task.id})[0]?.state).toBe('pending')
    expect(store.projection(legend.task.id)?.verification?.id).toBe(legend.verification!.id)
  } finally {store.close();rmSync(root,{recursive:true,force:true})}
})
