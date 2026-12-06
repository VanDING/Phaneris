import { expect, test } from 'bun:test'
import { checkPreservedOutput, requiredSourceChanges, sourceForNewOutput } from './commission-revision'
const existing = [{id:'task-photos',title:'L2 — Fotografías'}, {id:'task-catalog',title:'L3 Catalog'}, {id:'task-guide',title:'L2/L3 guide'}]
test('the source clause retains a recorded owner even when its quote omits the subject', () => {
  for (const [text,quote,id] of [
    ['L3 补一项展柜湿度。','补一项展柜湿度。','catalog'],
    ['L2, append a caption to the photos.','append a caption','task-photos'],
    ['L3 Catalog: add a date to its header.','add a date','catalog'],
    ['L2 の注釈を追記。','注釈を追記','photos'],
    ['L3 um einen Abschnitt ergänzen.','einen Abschnitt ergänzen','catalog'],
    ['L2: añade una leyenda.','añade una leyenda','photos'],
    ['L3: uzupełnij przypis.','uzupełnij przypis','catalog'],
    ['L2: egészítsd ki a jegyzetet.','egészítsd ki','photos'],
  ]) expect(() => sourceForNewOutput(text!,quote!,existing)).toThrow(id!)
  expect(() => sourceForNewOutput('L3 增补一个独立小节。','独立小节',existing)).toThrow('task-catalog')
  expect(() => sourceForNewOutput('Add a separate paragraph to the L3 Catalog.','separate paragraph',existing)).toThrow('task-catalog')
  expect(() => sourceForNewOutput('L3 补一段，还请另外制作手册。','补一段',existing)).toThrow('catalog')
  expect(() => sourceForNewOutput('L3 补一段，还请另外制作手册。','另外制作手册',existing)).not.toThrow()
  expect(() => sourceForNewOutput('L3 补一段，不要另存文件。','不要另存文件',existing)).toThrow()
  expect(() => sourceForNewOutput('别给我另做一份。','另做一份',existing)).toThrow()
  expect(() => sourceForNewOutput('Do not create a separate copy.','a separate copy',existing)).toThrow()
  expect(() => sourceForNewOutput('L3: add a caption, do not create a separate copy.','separate copy',existing)).toThrow()
  expect(() => sourceForNewOutput('L3: add a caption. Now prepare a separate object card.','add a caption. Now prepare a separate object card.',existing)).toThrow()
  expect(() => sourceForNewOutput('L3: add a caption. Now prepare a separate object card.','prepare a separate object card',existing)).not.toThrow()
})
test('localized whole titles and ambiguous short labels do not need a particular domain vocabulary', () => {
  const docs=[{id:'task-humidity',title:'藏品状况记录'},{id:'task-guide',title:'避险手册'}]
  expect(() => sourceForNewOutput('在藏品状况记录里补充湿度读数。','补充湿度读数',docs)).toThrow('task-humidity')
  expect(() => sourceForNewOutput('藏品状况记录另存一份供印刷。','另存一份供印刷',docs)).not.toThrow()
  const dupe=[{id:'task-sheet',title:'R7 Report'},{id:'task-sheet-copy',title:'R7 Reference'}]
  expect(() => sourceForNewOutput('R7: append a footnote.','append a footnote',dupe)).toThrow('task-sheet-copy')
})
test('a distinct delivery, a named source and a language without a recognized edit keep their normal route', () => {
  for (const [text,quote] of [
    ['Prepare a handover copy from the signed L3 Catalog.','handover copy'],
    ['L3 另做一张对外展签。','另做一张对外展签'],
    ['Make a separate print of the L2 photographs.','separate print'],
    ['Gör en ljuskarta.','en ljuskarta'],
    ['L3: ergänze eine Zeile. Gör en ljuskarta.','Gör en ljuskarta'],
    ['Add an outdoor noticeboard.','an outdoor noticeboard'],
    ['Buat peta, label dan daftar.','Buat peta, label dan daftar'],
  ]) expect(() => sourceForNewOutput(text!,quote!,existing)).not.toThrow()
  expect(() => sourceForNewOutput('L23 moves.','L23',existing)).not.toThrow()
})


test('whole-file preservation binds a named version, while field retention and scoped later edits remain possible', () => {
  const inputs=[{id:'task-sensor',title:'D7温度记录'},{id:'task-sample',title:'D8 样品表'},{id:'task-summary',title:'D7/D8 分析'}]
  const [sensor,sample,summary]=inputs
  const text='D7 照原计划。D8 补一个测量值。最后换算。'
  expect(()=>checkPreservedOutput(text,inputs,sensor!)).toThrow('task-sensor')
  expect(()=>checkPreservedOutput(text,inputs,sensor!,'D8 补一个测量值。')).toThrow('task-sensor')
  expect(()=>checkPreservedOutput(text,inputs,sample!)).not.toThrow()
  expect(()=>checkPreservedOutput(text,inputs,summary!)).not.toThrow()
  expect(()=>sourceForNewOutput('D7 补一组读数。','补一组读数',inputs)).toThrow('task-sensor')
  for (const directive of ['D7 和 D8 都保持不变。','Keep D7 and D8 unchanged.','Bitte: D8 bleibt unverändert.','Mantén D8 sin cambios.','Pozostaw D8 bez zmian.','Hagyd D8 változatlanul.','D8はそのままで。']) {
    expect(()=>checkPreservedOutput(directive,inputs,sample!)).toThrow()
  }
  expect(()=>checkPreservedOutput('D7 保持底色，标题改为绿色。',inputs,sensor!)).not.toThrow()
  expect(()=>checkPreservedOutput('Keep the D7 units unchanged. Rename its heading.',inputs,sensor!)).not.toThrow()
  expect(()=>checkPreservedOutput('D7 照原计划。但 D7 的标题改为温度。',inputs,sensor!,'D7 的标题改为温度')).not.toThrow()
  expect(()=>checkPreservedOutput('D7 照原计划，除了更正标题。',inputs,sensor!,'除了更正标题')).not.toThrow()
  expect(()=>checkPreservedOutput('D7 照原计划，除了更正 D8 标题。',inputs,sensor!,'除了更正 D8 标题')).toThrow()
  expect(()=>checkPreservedOutput('D7 原样，更新 D8。',inputs,sample!)).not.toThrow()
  expect(()=>checkPreservedOutput('Keep D7 unchanged. We might change D7 later.',inputs,sensor!,'might change D7 later')).toThrow()
  expect(()=>checkPreservedOutput('照原计划完成已安排的工作。',inputs,sensor!)).not.toThrow()
})

test('the disposition must cover affirmative edits on the named source and never invent one from a reference', () => {
  const tasks=[{id:'left',title:'Q1图册'},{id:'right',title:'Q2样品表'},{id:'final',title:'Q1/Q2 汇总'}]
  const expected=(s:string)=>[...requiredSourceChanges(s,tasks).keys()].sort()
  expect(expected('Q1 照原计划。Q2 补一个样本。最后按箱比较。')).toEqual(['right'])
  expect(expected('Q1 和 Q2 都添加温度。')).toEqual(['left','right'])
  expect(expected('Add one date to Q2. Update Q1.')).toEqual(['left','right'])
  expect(expected('Q2 补一个样本，用 Q1 作参考。')).toEqual(['right'])
  expect(expected('Q2 补一个样本。Q2 照原计划。')).toEqual([])
  expect(expected('根据 Q1 编写独立清单。不要修改 Q2。')).toEqual([])
  expect(expected('Could we update Q2? Prepare a separate card from Q1.')).toEqual([])
  expect(expected('Keep the date in Q2.')).toEqual([])
})

test('a recorded bracketed label resolves in either position, but a shared label cannot mandate edits to two sources', () => {
  const proof = {id:'proof',title:'印前样张（R7）'}, paper = {id:'paper',title:'纸张样本 [K2]'}
  const tasks = [proof,paper,{id:'joint',title:'对照表（R7 / K2）'}]
  expect(() => checkPreservedOutput('R7 照原计划。K2 补一组厚度。',tasks,proof)).toThrow('proof')
  expect([...requiredSourceChanges('R7 照原计划。K2 补一组厚度。',tasks).keys()]).toEqual(['paper'])
  expect(() => sourceForNewOutput('K2 补一组厚度。','补一组厚度。',tasks)).toThrow('paper')

  const alternate = {id:'sample',title:'纸张颜色【K2】'}
  expect([...requiredSourceChanges('K2 补一组厚度。',[...tasks,alternate]).keys()]).toEqual([])
  expect([...requiredSourceChanges('纸张样本 [K2] 补一组厚度。',[...tasks,alternate]).keys()]).toEqual(['paper'])
})
