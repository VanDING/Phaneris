'use strict';
const $ = (s, parent = document) => parent.querySelector(s);
const $$ = (s, parent = document) => [...parent.querySelectorAll(s)];
const root = $('#root');
const view = document.body.dataset.view;
const titles = {workspace:'会话工作台',assistant:'常驻助手',project:'项目看板',artifact:'产物与预览',library:'资源管理',settings:'外观设置',menus:'桌面菜单',reader:'只读会话'};
function safe(text) {
  return String(text).replace(/[&<>"']/g, x => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
}
function icon(name) {
  return '<span class="glyph" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none">'+reiconPaths[name]+'</svg></span>';
}
const logo = '<img class="mark" src="assets/phaneris.png" alt="">';
function action(name, label, attrs='') {
  return '<button type="button" class="iconbtn" title="'+label+'" aria-label="'+label+'" '+attrs+'>'+icon(name)+'</button>';
}
function mode() {
  return document.documentElement.dataset.mode || 'light';
}
function setMode(value) {
  document.documentElement.dataset.mode=value;
  const dark=value==='dark'||(value==='auto'&&matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.color=dark?'dark':'light';
}
const query=new URLSearchParams(location.search);
setMode(['light','dark','auto'].includes(query.get('mode'))?query.get('mode'):'light');
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>setMode(mode()));
document.addEventListener('click', ev=>{
  const link=ev.target.closest('a[href]');
  if(!link || link.origin!==location.origin || !link.pathname.endsWith('.html') || link.hash) return;
  const url=new URL(link.href);
  if(mode()!=='light') {url.searchParams.set('mode',mode());link.href=url;}
  else if(url.searchParams.has('mode')) {url.searchParams.delete('mode');link.href=url;}
});
function showDialog(title, content, setup) {
  const dialog=document.createElement('dialog');
  dialog.innerHTML='<header><h2>'+safe(title)+'</h2>'+action('X','关闭','data-close')+'</header>'+content;
  document.body.append(dialog);
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.addEventListener('click',e=>{if(e.target===dialog){const b=dialog.getBoundingClientRect(); if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close();}});
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  if(setup)setup(dialog);
  dialog.showModal();
  return dialog;
}
function navlink(page,name,word,active) {
  return '<a class="navitem'+(active?' active':'')+'" '+(active?'aria-current="page"':'')+' href="'+page+'.html">'+icon(name)+'<span>'+word+'</span></a>';
}
function sidebar() {
  const selected=view==='menus'?'workspace':view;
  return '<nav class="rail" aria-label="工作空间"><div class="rail-head">我的工作空间</div><div class="rail-links">'+
    navlink('workspace','ChatRoundDots','全部会话',selected==='workspace')+
    navlink('project','Kanban','项目',selected==='project')+navlink('artifact','Layers','产物',selected==='artifact')+
    navlink('library','Database','资源库',selected==='library')+
    '</div><div class="rail-end">'+navlink('settings','Settings','设置',selected==='settings')+'</div></nav>';
}
function bar() {
  return '<header class="topbar"><div class="cluster"><button class="brand" data-appmenu title="打开应用菜单" aria-label="打开应用菜单">'+logo+'<span>Phaneris</span></button></div>'+
   '<a class="resident-entry" href="assistant.html" '+(view==='assistant'?'aria-current="page"':'')+'>'+logo+'常驻助手</a>'+
   '<a class="return" href="index.html">'+icon('Layout')+'<span>方案目录</span></a></header>';
}
function header(crumb,title,tools='') {
  return '<header class="panehead"><div class="crumb">'+safe(crumb)+'</div><div class="titleline"><h1>'+safe(title)+'</h1><div class="tools">'+tools+'</div></div></header>';
}
function installNav() {
  $('[data-appmenu]')?.addEventListener('click',()=>showDialog('工作空间','<div class="mobile-links">'+sidebar()+navlink('assistant','Home','常驻助手',view==='assistant')+'</div>'));
}

