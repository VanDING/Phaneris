'use strict';
const samples=[
  ['北岸踏勘笔记','14:32','把今天在北岸的三段记录整理成一份步行索引，保留现场观察。','三个点位已按步行顺序整理。沿北岸向东，依次是旧码头、堤岸台阶和桥下步道。'],
  ['访谈摘录校对','11:08','请把访谈里的直接引语单独列出来。','已标出两处直接引语，并把还需回访的段落留在原稿里。'],
  ['照片与点位对应','09:40','把照片按拍摄点位分组。','已将照片分到旧码头、堤岸台阶和桥下步道三个点位。'],
  ['沿岸材料目录','昨天','整理一下这次踏勘的资料。','目录已按现场笔记、照片和访谈分组。'],
  ['访谈提纲','昨天','下一次访谈可以从哪些问题开始？','可以先问大家在哪里停留，再问他们记得怎样的声音。']
];
const files=[['北岸步行索引.html','HTML','14:32'],['现场观察.md','Markdown','14:21'],['点位清单.csv','CSV','14:16']];
const stops=[['09:10','旧码头','栏杆上留着系缆的磨痕，临水的一侧还能看出旧平台的轮廓。'],['09:35','堤岸台阶','台阶转角有人读报。沿岸行走的人在这里放慢了脚步。'],['10:05','桥下步道','穿过桥洞时，车轮经过桥面的声音比水声更清楚。']];
let sessionId=0, fileId=0, libraryId=0, selectedTask=0;
const drafts=new Map(), messages=new Map();
let assistantDraft='',assistantMessages=[],permissionAnswer='';
let benchOpen=false,benchTab='产物',sessionClosed=false;
const taskList=[['补拍旧码头标牌','储备','尚未安排'],['核对访谈引语','待办','访谈组'],['整理北岸步行索引','进行中','常驻助手'],['归档原始照片','已完成','资料组'],['校对三个点位名称','已完成','编辑组']];
const resources=[
  [['田野资料夹','本地文件夹','已连接'],['访谈索引','REST API','待授权'],['档案检索','MCP','已连接'],['底图索引','REST API','已连接'],['沿岸摄影集','本地文件夹','已连接'],['口述史目录','MCP','待授权'],['旧地图扫描件','本地文件夹','已连接'],['录音转写稿','本地文件夹','已连接']],
  [['田野笔记整理','工作空间','已启用'],['引语校对','项目','已启用']],
  [['每周归档','每周五 18:00','已启用'],['采访整理提醒','每周一 09:00','已暂停']]
];
const groupNames=['数据源','技能','自动化'];
const resourceIcons=['Database','BookOpen','Clock'];
const stages=['储备','待办','进行中','已完成'];
const taskSteps=[['收集现场记录',true],['生成步行索引',true],['核对访谈引语',false]];
function notify(message) {
  $('.toast')?.remove(); const box=document.createElement('div');box.className='toast';box.setAttribute('role','status');box.textContent=message;document.body.append(box);setTimeout(()=>box.remove(),2000);
}
function sessionRows(){
  return samples.map(([name,time],i)=>(i===0||i===3?'<div class="sectionlabel">'+(i?'昨天':'今天')+'</div>':'')+
    '<button class="navrow" data-session="'+i+'" aria-pressed="'+(!sessionClosed&&sessionId===i)+'"><span class="grow">'+safe(name)+'</span>'+(time==='昨天'?'':'<small>'+safe(time)+'</small>')+'</button>').join('');
}
function sessionNav() {
  return '<aside class="navigator"><div class="grouphead"><h2>会话</h2>'+action('Add','新建会话','data-new')+'</div><div id="session-rows">'+sessionRows()+'</div></aside>';
}
const openList=action('List','浏览列表','data-list');
function mobileListButton(){return '<span class="mobile-list">'+openList+'</span>';}
function mapFigure(link=true){
  const img='<img src="assets/route.svg" alt="北岸步行示意图，从旧码头经堤岸台阶到桥下步道">';
  return link?'<a class="route" href="artifact.html" title="打开北岸步行索引">'+img+'</a>':'<figure class="route">'+img+'</figure>';
}
function generatedFile() {
  return mapFigure()+'<div class="fileline intent"><a class="doclink" href="artifact.html">'+icon('DocumentText')+files[0][0]+icon('ArrowUpRight')+'</a><button class="text-link reveal slim" data-bench>就地预览</button><small>3 个观察点</small></div>';
}
function benchBody(){
  return '<div class="tabs">'+['产物','活动'].map(v=>'<button class="tab slim" data-benchtab="'+v+'" aria-pressed="'+(benchTab===v)+'">'+v+'</button>').join('')+'</div>'+
    (sessionId!==0?'<p class="empty">此会话暂无'+benchTab+'</p>':benchTab==='活动'?'<ol class="trace">'+['读取现场观察.md','核对点位清单.csv','生成北岸步行索引.html'].map((n,i)=>'<li><time>14:'+['28','30','32'][i]+'</time><span>'+n+'</span></li>').join('')+'</ol>':
    '<article class="benchdoc"><h3>北岸步行索引</h3>'+mapFigure(false)+'<ol class="trace">'+stops.map(([t,n])=>'<li><time>'+t+'</time><span>'+n+'</span></li>').join('')+'</ol><a class="text-link" href="artifact.html">'+icon('ArrowUpRight')+'打开完整文件</a></article>');
}
function bench(){
  return '<aside class="inspector workbench"><div class="titleline"><h2>工作台</h2>'+action('X','关闭工作台','data-hidebench')+'</div><div data-benchcontent>'+benchBody()+'</div></aside>';
}
function head(time){return '<div class="msghead">'+logo+'Phaneris <time>'+time+'</time></div>';}
function activity(){
  return '<details><summary>已完成 3 项活动</summary><ol><li>读取现场观察.md</li><li>核对点位清单.csv</li><li>生成北岸步行索引.html</li></ol></details>';
}
function assistantPanel() {
  return '<div class="titleline"><h2>任务摘要</h2></div><label class="fieldlabel">当前任务<select class="field" data-assistant-task><option value="0" '+(!selectedTask?'selected':'')+'>整理北岸步行索引</option><option value="1" '+(selectedTask?'selected':'')+'>归档原始照片</option></select></label>'+
    '<div data-task-content>'+taskSummary()+'</div>';
}
function taskSummary() {
  const done=selectedTask?3:2;
  return '<div class="titleline"><span>完成进度</span><strong class="key">'+done+' / 3</strong></div><div class="progress-line"><i style="width:'+done/3*100+'%"></i></div>'+
   '<h3>待办</h3><ul>'+(selectedTask?[['核对照片数量',true],['按点位分组',true],['归档原始照片',true]]:taskSteps).map(([s,done])=>'<li>'+icon(done?'CheckCircle':'Clock')+s+'</li>').join('')+'</ul>'+
   '<h3>任务产物</h3><a class="doclink" href="artifact.html'+(selectedTask?'?file=2':'')+'">'+icon('DocumentText')+(selectedTask?files[2][0]:files[0][0])+'</a><h3>引用</h3><a class="doclink" href="artifact.html?file=1">'+icon('Link')+'现场观察.md</a>';
}
function assistantDialog() {showDialog('当前任务','<div>'+assistantPanel()+'</div>');}
function messagePane(isAssistant) {
  const s=samples[sessionId];
  const title=isAssistant?'常驻助手':s[0];
  const controls=isAssistant?'<button class="text-link mobile-only" data-showtasks>'+icon('SidebarRight')+'任务摘要</button>':
    mobileListButton()+action('SidebarRight','打开工作台','data-bench')+action('MoreH','会话菜单','data-menu aria-haspopup="menu" aria-expanded="false"')+
    action('Send','分享会话','data-share')+action('X','关闭会话视图','data-closeview');
  if(!isAssistant&&sessionClosed)return '<main class="pane"><div class="readcol"><button class="neutral" data-list>'+icon('ChatRoundDots')+'打开会话</button></div></main>';
  let turns='';
  if(isAssistant) {
    turns='<div class="userturn">北岸步行索引整理到哪一步了？</div><div class="answer">'+head('14:35')+
     '<p>三个观察点已排好顺序，步行索引也已生成。还剩两处访谈引语，等你核对原稿。</p><a class="doclink" href="workspace.html">'+icon('ChatRoundDots')+'打开执行会话'+icon('ArrowUpRight')+'</a></div>'+
     '<div class="answer"><h2>读取访谈原稿</h2><p class="muted">本地文件夹 · 田野资料 / 访谈</p><div id="permissions">'+permissionMarkup()+'</div></div>';
  }else if(s[2]) {
    turns='<div class="userturn">'+safe(s[2])+'</div><div class="answer">'+head(s[1])+(sessionId===0?activity():'')+'<p>'+safe(s[3])+'</p>'+(sessionId===0?generatedFile():'')+'</div>';
  }
  const extras=isAssistant?assistantMessages:(messages.get(sessionId)||[]);
  const draft=isAssistant?assistantDraft:(drafts.get(sessionId)||'');
  return '<main class="pane">'+header(isAssistant?'我的工作空间':'河岸手记 / 会话',title,controls)+'<div class="scroller" id="transcript"><div class="readcol chatlog">'+turns+extras.map(m=>'<div class="userturn">'+safe(m)+'</div>').join('')+'</div></div>'+
    '<div class="compose-wrap"><form class="composer"><textarea rows="1" aria-label="消息" placeholder="输入消息…">'+safe(draft)+'</textarea><footer><div class="cluster">'+action('Paperclip','添加本地附件','data-attach')+'<input type="file" hidden data-file><span class="muted" data-attachment>'+safe(attachments.get(isAssistant?'assistant':sessionId)?.name||'')+'</span></div><button class="send" aria-label="发送消息" '+(draft.trim()||attachments.has(isAssistant?'assistant':sessionId)?'':'disabled')+'>'+icon('ArrowUp')+'</button></footer></form></div></main>';
}
const attachments=new Map();
function permissionMarkup(){return permissionAnswer?'<span role="status">'+safe(permissionAnswer)+'</span>':'<div class="cluster"><button class="primary" data-permit="已允许本次读取">允许</button><button class="neutral" data-permit="已拒绝本次读取">拒绝</button><button class="text-link" data-permit="本会话内始终允许读取">始终允许</button></div>';}
function fileRows(){return files.map(([n,t],i)=>'<button class="listpick" aria-pressed="'+(i===fileId)+'" data-doc="'+i+'"><span class="rowtitle">'+icon('DocumentText')+' '+n+'</span><small>'+t+'</small></button>').join('');}
function artifactNav(){return '<aside class="navigator"><h2>会话产物</h2><div class="sectionlabel">北岸踏勘笔记</div><div class="split-list">'+fileRows()+'</div></aside>';}
function artifactPane(){
  const lists='<ol class="stops">'+stops.map(([t,n,p])=>'<li><time>'+t+'</time><div><strong>'+n+'</strong><p>'+p+'</p></div></li>').join('')+'</ol>';
  let content='<h2>北岸步行索引</h2><p>从旧码头出发，沿堤岸向东，走到桥下步道。</p>'+mapFigure(false)+'<div class="caption"><span>北岸踏勘示意图</span><span>3 个观察点</span></div><h2>现场记录</h2>'+lists;
  if(fileId===1)content='<h2>现场观察</h2>'+lists;
  if(fileId===2)content='<h2>点位清单</h2><table class="plain-table"><thead><tr><th>时间</th><th>点位</th><th>记录</th></tr></thead><tbody>'+stops.map(([t,n,p])=>'<tr><td>'+t+'</td><td>'+n+'</td><td>'+p+'</td></tr>').join('')+'</tbody></table>';
  return '<main class="pane">'+header('河岸手记 / 产物',files[fileId][0],mobileListButton()+'<a href="workspace.html" class="text-link">'+icon('ChatRoundDots')+'<span class="btnword">来源会话</span></a>')+'<div class="scroller"><article class="article">'+content+'</article></div></main>';
}
function boardRows(){
  return stages.map(stage=>{const list=taskList.map((v,i)=>({v,i})).filter(({v})=>v[1]===stage);
    return '<section class="stage"><div class="stagehead" '+(stage==='进行中'?'data-current':'')+'><span>'+stage+'</span><span class="muted">'+list.length+'</span></div>'+list.map(({v,i})=>'<button class="board-task" data-task="'+i+'">'+safe(v[0])+'<small>'+safe(v[2])+'</small></button>').join('')+'</section>';}).join('');
}
function boardPane(){return '<main class="pane">'+header('我的工作空间 / 项目','河岸手记','<button class="primary" data-addtask>'+icon('Add')+'新建任务</button>')+'<div class="scroller"><div class="board"><h2>任务看板</h2><div class="board-cols">'+boardRows()+'</div></div></div></main>';}
function taskForm(idx){
  const task=idx===undefined?['','待办','编辑组']:taskList[idx];
  showDialog(idx===undefined?'新建任务':'任务详情','<form><label class="fieldlabel">名称<input class="field" name="title" required value="'+safe(task[0])+'"></label><label class="fieldlabel">所在列<select class="field" name="stage">'+stages.map(s=>'<option '+(s===task[1]?'selected':'')+'>'+s+'</option>').join('')+'</select></label><footer class="actions"><button class="primary">保存</button></footer></form>',d=>{
    $('form',d).onsubmit=e=>{e.preventDefault();const f=e.currentTarget;const title=f.elements.title.value.trim();if(!title){f.elements.title.focus();return;}const val=[title,f.elements.stage.value,task[2]];if(idx===undefined)taskList.push(val);else taskList[idx]=val;d.close();render();notify('任务已保存');};});
}
function resourceRows(){
  return resources[libraryId].map(([n,t,s],i)=>'<div class="res-row intent"><span class="rowtitle">'+icon(resourceIcons[libraryId])+safe(n)+'</span><span class="muted rtype">'+safe(t)+'</span><span>'+safe(s)+'</span>'+action('MoreH','管理'+safe(n),'data-resource="'+i+'"')+'</div>').join('');
}
function libraryPane(){return '<main class="pane">'+header('我的工作空间','资源库','<button class="primary" data-addresource>'+icon('Add')+'添加'+groupNames[libraryId]+'</button>')+'<div class="scroller"><section class="library"><div class="tabs">'+groupNames.map((n,i)=>'<button class="tab" aria-pressed="'+(libraryId===i)+'" data-lib="'+i+'">'+n+'</button>').join('')+'</div><div class="res-list"><div class="res-row res-label"><span>名称</span><span class="rtype">'+(libraryId===2?'触发时间':'类型')+'</span><span>状态</span></div>'+resourceRows()+'</div></section></div></main>';}
function resourceDialog(index){
  const add=index===undefined, values=resources[libraryId], r=add?['','','']:values[index];
  const states=libraryId===0?['已连接','待授权']:['已启用','已暂停'];
  showDialog((add?'添加':'管理')+groupNames[libraryId],'<form><label class="fieldlabel">名称<input class="field" required name="title" value="'+safe(r[0])+'"></label><label class="fieldlabel">'+(libraryId===2?'触发时间':'类型')+'<input class="field" required name="kind" value="'+safe(r[1])+'"></label><label class="fieldlabel">状态<select class="field" name="state">'+states.map(v=>'<option '+(v===r[2]?'selected':'')+'>'+v+'</option>').join('')+'</select></label><footer class="actions"><button class="primary">保存</button></footer></form>',d=>{
    $('form',d).onsubmit=e=>{e.preventDefault();const f=e.currentTarget.elements;const val=[f.title.value.trim(),f.kind.value.trim(),f.state.value];if(!val[0]||!val[1])return;if(add)values.push(val);else values[index]=val;d.close();render();notify('已保存');};});
}
const switches={icons:true,finished:false};
function toggle(name,label){return '<div class="switch-row"><span>'+label+'</span><button class="switch" role="switch" aria-label="'+label+'" aria-checked="'+switches[name]+'" data-switch="'+name+'"></button></div>';}
function settingsPane(){return '<main class="pane">'+header('我的工作空间 / 设置','外观')+'<div class="scroller"><section class="settings"><section class="setting-group"><h2>显示</h2><div class="setting-row"><span>外观模式</span><div class="tabs">'+[['auto','Monitor','跟随系统'],['light','Sun','浅色'],['dark','Moon','深色']].map(([v,ic,s])=>'<button class="tab slim" data-theme="'+v+'" aria-pressed="'+(mode()===v)+'">'+icon(ic)+s+'</button>').join('')+'</div></div><div class="setting-row"><span>界面字体</span><span class="muted">Geist</span></div></section><section class="setting-group"><h2>工作空间</h2>'+toggle('icons','显示连接图标')+toggle('finished','显示后台完成提示')+'</section></section></div></main>';}
function reader(){
  return '<div class="shell"><header class="read-top"><a class="brand" href="index.html">'+logo+'<span>Phaneris</span></a><div class="cluster">'+action('Moon','切换明暗外观','data-readtheme')+'<a class="return" href="index.html">'+icon('Layout')+'方案目录</a></div></header><main class="scroller"><article class="reader-paper"><header><div class="crumb">河岸手记 / 共享会话</div><h1>北岸踏勘笔记</h1></header><section><div class="msghead">提问 <time>14:28</time></div><p>'+samples[0][2]+'</p></section><section>'+head('14:32')+'<div class="answer">'+activity()+'<p>'+samples[0][3]+'</p>'+mapFigure(false)+'<div class="caption"><span>北岸步行索引</span><span>3 个观察点</span></div></div></section></article></main></div>';
}
function render(){
  if(view==='reader'){root.innerHTML=reader();return;}
  let mid='',content='';
  if(view==='workspace'||view==='menus'){mid=sessionNav();content=messagePane(false)+(benchOpen&&!sessionClosed?bench():'');}
  if(view==='assistant'){content=messagePane(true)+'<aside class="inspector">'+assistantPanel()+'</aside>';}
  if(view==='artifact'){mid=artifactNav();content=artifactPane();}
  if(view==='project')content=boardPane();
  if(view==='settings')content=settingsPane();
  if(view==='library')content=libraryPane();
  root.innerHTML='<div class="shell">'+bar()+'<div class="bodygrid">'+(view==='assistant'?'':sidebar())+mid+content+'</div></div>';
  installNav();
  if(view==='library'){
    $$('.res-row.intent .iconbtn').forEach(x=>x.classList.add('reveal'));
    let idle;
    $('.scroller').onscroll=()=>{
      clearTimeout(idle);
      const b=$('.scroller').getBoundingClientRect();
      $$('.res-row.intent').forEach(r=>{const y=r.getBoundingClientRect().bottom;r.classList.toggle('near',y>=b.bottom-96&&y<=b.bottom);});
      idle=setTimeout(()=>$$('.res-row.near').forEach(r=>r.classList.remove('near')),800);
    };
  }
}
fileId=Math.max(0,Math.min(files.length-1,Number(query.get('file'))||0));
if(!Number.isInteger(fileId))fileId=0;
render();
function openListDialog(){
  showDialog(view==='artifact'?'会话产物':'会话',view==='artifact'?fileRows():sessionRows()+'<button class="text-link" data-new>'+icon('Add')+'新建会话</button>');
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('button');if(!btn)return;
  const d=btn.dataset;
  if(d.list!==undefined)openListDialog();
  if(d.new!==undefined){btn.closest('dialog')?.close();samples.push(['新会话','现在','','']);sessionId=samples.length-1;sessionClosed=false;render();$('.composer textarea').focus();}
  if(d.session!==undefined){btn.closest('dialog')?.close();sessionId=Number(d.session);sessionClosed=false;render();}
  if(d.bench!==undefined){
    if(matchMedia('(max-width:1100px)').matches)showDialog('工作台','<div data-benchcontent>'+benchBody()+'</div>');
    else{benchOpen=true;render();$('[data-hidebench]').focus();}
  }
  if(d.hidebench!==undefined){benchOpen=false;render();$('[data-bench]').focus();}
  if(d.benchtab){benchTab=d.benchtab;$$('[data-benchcontent]').forEach(el=>el.innerHTML=benchBody());(btn.isConnected?btn:document.querySelector('dialog [data-benchtab="'+benchTab+'"], .workbench [data-benchtab="'+benchTab+'"]'))?.focus();}
  if(d.closeview!==undefined){sessionClosed=true;benchOpen=false;render();$('[data-list]')?.focus();}
  if(d.share!==undefined){
    const s=samples[sessionId],extras=messages.get(sessionId)||[];
    showDialog('分享会话','<div class="share-preview"><h3>'+safe(s[0])+'</h3>'+(s[2]?'<p>'+safe(s[2])+'</p><p>'+safe(s[3])+'</p>':'')+extras.map(v=>'<p>'+safe(v)+'</p>').join('')+'</div>'+(sessionId===0?'<footer class="actions"><a class="primary" href="reader.html">查看只读样稿</a></footer>':''));
  }
  if(d.doc!==undefined){btn.closest('dialog')?.close();fileId=Number(d.doc);render();}
  if(d.lib!==undefined){libraryId=Number(d.lib);render();$('[data-lib="'+libraryId+'"]').focus();}
  if(d.task!==undefined)taskForm(Number(d.task));
  if(d.addtask!==undefined)taskForm();
  if(d.resource!==undefined)resourceDialog(Number(d.resource));
  if(d.addresource!==undefined)resourceDialog();
  if(d.theme){setMode(d.theme);$$('[data-theme]').forEach(x=>x.setAttribute('aria-pressed',x.dataset.theme===d.theme));}
  if(d.switch){switches[d.switch]=!switches[d.switch];btn.setAttribute('aria-checked',switches[d.switch]);}
  if(d.showtasks!==undefined)assistantDialog();
  if(d.readtheme!==undefined)setMode(document.documentElement.dataset.color==='dark'?'light':'dark');
  if(d.permit){permissionAnswer=d.permit;$('#permissions').innerHTML=permissionMarkup();}
  if(d.attach!==undefined)$('[data-file]').click();
});
document.addEventListener('change',e=>{
  if(e.target.matches('[data-assistant-task]')){selectedTask=Number(e.target.value);$$('[data-assistant-task]').forEach(el=>el.value=String(selectedTask));$$('[data-task-content]').forEach(x=>x.innerHTML=taskSummary());}
  if(e.target.matches('[data-file]')&&e.target.files[0]){const file=e.target.files[0];attachments.set(view==='assistant'?'assistant':sessionId,file);$('[data-attachment]').textContent=file.name;$('.send').disabled=false;}
});
document.addEventListener('input',e=>{
  if(!e.target.matches('.composer textarea'))return;
  if(view==='assistant')assistantDraft=e.target.value;else drafts.set(sessionId,e.target.value);
  $('.send').disabled=!e.target.value.trim()&&!attachments.has(view==='assistant'?'assistant':sessionId);
});
document.addEventListener('keydown',e=>{
  if(e.target.matches('.composer textarea')&&e.key==='Enter'&&!e.isComposing&&!e.shiftKey){e.preventDefault();if(!$('.send').disabled)e.target.form.requestSubmit();}
});
document.addEventListener('submit',e=>{
  if(!e.target.matches('.composer'))return;e.preventDefault();
  const isAssistant=view==='assistant', key=isAssistant?'assistant':sessionId;
  const attachment=attachments.get(key);
  const text=[$('.composer textarea').value.trim(),attachment?.name].filter(Boolean).join(' · ');
  if(!text)return;
  if(isAssistant){assistantMessages.push(text);assistantDraft='';}
  else{messages.set(sessionId,[...(messages.get(sessionId)||[]),text]);drafts.delete(sessionId);if(!samples[sessionId][2]&&samples[sessionId][0]==='新会话')samples[sessionId][0]=text.slice(0,12);}
  attachments.delete(key);render();$('.composer textarea').focus();$('#transcript').scrollTop=$('#transcript').scrollHeight;
});

