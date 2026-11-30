import { chromium } from 'playwright';
import { access, mkdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const dir=path.dirname(fileURLToPath(import.meta.url));
const captures=path.join(dir,'views');
await mkdir(captures,{recursive:true});
let executablePath=process.env.REVIEW_BROWSER;
if(!executablePath&&process.platform==='win32'){
  const edge=path.join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Microsoft/Edge/Application/msedge.exe');
  if(await access(edge).then(()=>true,()=>false))executablePath=edge;
}
const browser=await chromium.launch({executablePath,headless:true});
const page=await browser.newPage({viewport:{width:1440,height:900},locale:'zh-CN',colorScheme:'light',deviceScaleFactor:1});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('requestfailed',request=>{
  // A navigation or synchronous prototype re-render may cancel an in-flight image.
  // Decode every final image below so cancellations cannot hide a missing asset.
  if(request.failure().errorText!=='net::ERR_ABORTED')errors.push(request.url()+' '+request.failure().errorText);
});
const ids=['workspace','assistant','project','artifact','library','settings','menus','reader'];
async function open(id,query=''){
  await page.goto(pathToFileURL(path.join(dir,id+'.html')).href+query);
  await page.evaluate(()=>document.fonts.ready);
  await page.mouse.move(0,0);
  await page.locator('h1').first().waitFor();
}
async function capture(name){await page.screenshot({path:path.join(captures,name+'.png'),animations:'disabled'});}
async function noOverflow(id){
  await page.locator('img').evaluateAll(images=>Promise.all(images.map(image=>image.decode())));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),id+' document overflow');
  assert(await page.evaluate(()=>Array.from(document.querySelectorAll('.scroller,.inspector,.navigator')).every(el=>!el.clientWidth||el.scrollWidth<=el.clientWidth+1)),id+' panel overflow');
}
async function testTriangle(direction){
  if(direction==='right'){
    await page.locator('[data-session="0"]').click({button:'right',position:{x:28,y:16}});
  }
  const row=page.locator('[data-group="0"]');
  let box=await row.boundingBox();
  const start={x:direction==='left'?box.x+box.width-16:box.x+16,y:box.y+8};
  await page.mouse.move(start.x,start.y);
  await page.waitForTimeout(190);
  const sub=page.locator('.sub');
  const target=await sub.boundingBox();
  assert(target,'hover opens submenu');
  const end={x:direction==='left'?target.x+target.width-8:target.x+8,y:target.y+target.height-16};
  assert.equal(Math.sign(end.x-start.x),direction==='left'?-1:1);
  let crossed=false;
  for(let i=1;i<=14;i++){
    const x=start.x+(end.x-start.x)*i/14,y=start.y+(end.y-start.y)*i/14;
    await page.mouse.move(x,y);
    const branch=await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('[data-group]')?.dataset.group,{x,y});
    if(branch&&branch!=='0')crossed=true;
    await page.waitForTimeout(branch&&branch!=='0'?185:12);
    assert.equal(await sub.getAttribute('aria-label'),'会话状态','diagonal holds the original branch');
  }
  assert(crossed,'path actually crosses another parent row');
  await page.mouse.move(16,864);
  await page.waitForTimeout(100);
  assert(await sub.count(),'close delay');
  await page.waitForTimeout(240);
  assert.equal(await sub.count(),0);
}
try{
  for(const id of ids){
    await open(id);await noOverflow(id);await capture(id);
  }
  await open('workspace');
  await page.getByRole('button',{name:'打开工作台'}).click();
  await capture('workspace-workbench');
  await page.locator('[data-benchtab="活动"]').click();
  assert.match(await page.locator('[data-benchcontent]').innerText(),/14:30/);
  await page.getByRole('button',{name:'关闭工作台'}).click();
  await page.locator('summary').click();
  assert(await page.getByText('核对点位清单.csv',{exact:true}).isVisible());
  await page.locator('.composer textarea').fill('下一轮记录');
  await page.locator('[data-closeview]').click();
  await page.locator('[data-list]').click();await page.getByRole('dialog').locator('[data-session="0"]').click();
  assert.equal(await page.locator('textarea').inputValue(),'下一轮记录');
  await page.locator('[data-session="1"]').click();
  await page.locator('[data-session="0"]').click();
  assert.equal(await page.locator('textarea').inputValue(),'下一轮记录');
  await page.locator('textarea').press('Enter');
  assert(await page.getByText('下一轮记录',{exact:true}).isVisible());
  await open('project');await page.locator('[data-task="2"]').click();await capture('project-dialog');
  await page.locator('select[name=stage]').selectOption('已完成');await page.getByRole('button',{name:'保存'}).click();
  assert.match(await page.locator('.stage').last().innerText(),/整理北岸步行索引/);
  await open('artifact');await page.locator('[data-doc="2"]').click();assert.equal(await page.locator('tbody tr').count(),3);
  await open('assistant');await page.locator('[data-assistant-task]').selectOption('1');assert.match(await page.locator('[data-task-content]').innerText(),/3 \/ 3/);
  await page.getByRole('button',{name:'拒绝',exact:true}).click();assert.match(await page.locator('#permissions').innerText(),/已拒绝/);
  await open('library');const more=page.locator('[data-resource="0"]');assert.equal(await more.evaluate(x=>getComputedStyle(x).opacity),'0');
  await more.focus();assert.equal(await more.evaluate(x=>getComputedStyle(x).opacity),'1');
  await more.press('Enter');assert(await page.getByRole('dialog').isVisible());await page.keyboard.press('Escape');
  await page.setViewportSize({width:1024,height:480});
  await page.locator('.scroller').evaluate(el=>el.scrollTop=100);
  await page.waitForSelector('.res-row.near');
  assert.equal(await page.locator('.res-row.near .reveal').first().evaluate(x=>getComputedStyle(x).opacity),'1');
  await page.waitForSelector('.res-row.near',{state:'detached'});
  await page.setViewportSize({width:1440,height:900});
  await page.locator('[data-lib="2"]').click();assert(await page.getByText('每周归档',{exact:true}).isVisible());
  await open('settings');await page.getByRole('button',{name:'深色',exact:true}).click();await capture('settings-dark');
  await open('menus');await testTriangle('left');
  await testTriangle('right');
  await page.locator('[data-menu]').click();await page.keyboard.press('ArrowDown');await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
  await page.locator('[data-menu]').click();await page.keyboard.press('ArrowDown');await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('[data-option="1"]').getAttribute('aria-checked'),'true');
  await page.keyboard.press('Escape');assert.equal(await page.locator('.sub').count(),0);await page.keyboard.press('Escape');
  assert.equal(await page.locator('.pop').count(),0);assert(await page.locator('[data-menu]').evaluate(x=>x===document.activeElement));
  await page.locator('[data-menu]').click();
  const delayed=page.locator('[data-group="1"]');await delayed.hover();await page.waitForTimeout(64);assert.equal(await page.locator('.sub').count(),0);
  await page.waitForTimeout(160);assert.equal(await page.locator('.sub').getAttribute('aria-label'),'标签');
  await open('reader');await page.locator('summary').click();assert(await page.locator('details[open]').count());assert.equal(await page.locator('textarea').count(),0);
  for(const [width,height] of [[1024,768],[390,844]]){
    await page.setViewportSize({width,height});
    for(const id of ids){await open(id);await noOverflow(id);if(id==='workspace'&&width===390)await capture('workspace-mobile');}
  }
  await open('menus');await page.locator('[data-up]').click();await page.locator('[data-group="2"]').click();await page.locator('[data-option="1"]').click();assert.equal(await page.locator('.pop').count(),0);
  await open('assistant');await page.locator('[data-showtasks]').click();assert(await page.getByRole('dialog').isVisible());await page.keyboard.press('Escape');
  await open('workspace');await page.locator('[data-list]').click();await page.getByRole('dialog').locator('[data-session="1"]').click();assert.equal(await page.locator('h1').innerText(),'访谈摘录校对');
  await open('index');await noOverflow('mobile index');await page.locator('[data-pick="7"]').click();await page.locator('.reviewtitle .primary').click();assert.match(page.url(),/reader\.html/);
  await page.setViewportSize({width:1440,height:900});await open('index');await page.locator('.shotlink img').evaluate(x=>x.decode());await capture('index');
  assert.deepEqual(errors,[]);
  console.log('Verified 8 scenes at 1440×900, 1024×768 and 390×844. Captured review images and checked keyboard, pointer, menu delays, both safe-triangle directions, dialogs and sample state.');
}finally{await browser.close();}

