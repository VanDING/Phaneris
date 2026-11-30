'use strict';
(() => {
  if(view!=='menus'&&view!=='workspace')return;
  const OPEN_MS=160, CLOSE_MS=280;
  const groups=[
    ['Activity','会话状态',['待办','进行中','待审阅','已完成']],
    ['Tag','标签',['现场记录','访谈','摄影','待校对']],
    ['Folder','所属项目',['河岸手记','城市口述史','独立会话']]
  ];
  const sessionChoices=new Map();
  let parent,child,trigger,active=-1,pending=-1,openTimer,closeTimer,anchor,previous,side,stacked,virtual;
  const choice=()=>sessionChoices.get(sessionId)||['进行中','现场记录','河岸手记'];
  function clearOpen(){clearTimeout(openTimer);pending=-1;}
  function keep(){clearTimeout(closeTimer);closeTimer=undefined;}
  function clearChild(restore=false){
    clearOpen();const row=parent?.querySelector('[data-group="'+active+'"]');row?.setAttribute('aria-expanded','false');
    child?.remove();child=null;active=-1;anchor=null;
    if(parent)parent.hidden=false;
    if(restore)row?.focus();
  }
  function close(restore=false){
    if(!parent)return;
    clearChild();keep();parent.remove();parent=null;trigger?.setAttribute('aria-expanded','false');
    if(restore&&trigger?.isConnected)trigger.focus();
    trigger=null;previous=null;virtual=null;
  }
  function placeParent(){
    const r=virtual||trigger.getBoundingClientRect(), b=parent.getBoundingClientRect();
    const x=virtual?r.left:r.right-b.width;
    const y=r.bottom+4+b.height<=innerHeight-8?r.bottom+4:r.top-b.height-4;
    parent.style.left=Math.max(8,Math.min(innerWidth-b.width-8,x))+'px';
    parent.style.top=Math.max(8,Math.min(innerHeight-b.height-8,y))+'px';
  }
  function openParent(btn,point){
    close();trigger=btn;virtual=point;trigger.setAttribute('aria-expanded','true');
    parent=document.createElement('div');parent.className='pop';parent.setAttribute('role','menu');parent.setAttribute('aria-label','会话菜单');
    parent.innerHTML=groups.map(([i,n],idx)=>'<button role="menuitem" tabindex="-1" aria-haspopup="menu" aria-expanded="false" data-group="'+idx+'">'+icon(i)+n+'<span class="last">'+icon('ChevronRight')+'</span></button>').join('');
    document.body.append(parent);placeParent();parent.firstElementChild.focus({preventScroll:true});
  }
  function openChild(idx,focus=false){
    if(!parent)return;
    if(idx===active&&child){if(focus)child.querySelector('[role=menuitemradio]').focus();return;}
    clearChild();keep();active=idx;
    const row=parent.querySelector('[data-group="'+idx+'"]');row.setAttribute('aria-expanded','true');
    const [,title,items]=groups[idx],p=parent.getBoundingClientRect();
    child=document.createElement('div');child.className='pop sub';child.setAttribute('role','menu');child.setAttribute('aria-label',title);
    document.body.append(child);
    const width=child.getBoundingClientRect().width;
    const rightSpace=innerWidth-8-p.right,leftSpace=p.left-8;
    stacked=Math.max(rightSpace,leftSpace)<width+4;
    side=rightSpace>=leftSpace?'right':'left';
    const back=stacked?'<button role="menuitem" tabindex="-1" data-up>'+icon('ChevronLeft')+'返回</button>':'';
    child.innerHTML=back+items.map((v,i)=>'<button tabindex="-1" role="menuitemradio" data-option="'+i+'" aria-checked="'+(choice()[idx]===v)+'"><span class="grow">'+v+'</span>'+(choice()[idx]===v?icon('Check'):'')+'</button>').join('');
    const b=child.getBoundingClientRect(),rowRect=row.getBoundingClientRect();
    const x=stacked?p.left:(side==='right'?p.right+4:p.left-b.width-4);
    const y=stacked?p.top:rowRect.top-8;
    child.style.left=Math.max(8,x)+'px';child.style.top=Math.max(8,Math.min(innerHeight-b.height-8,y))+'px';
    if(stacked)parent.hidden=true;
    else parent.querySelectorAll('[data-group] .last').forEach(s=>s.innerHTML=icon(side==='right'?'ChevronRight':'ChevronLeft'));
    if(previous&&row.contains(document.elementFromPoint(previous.x,previous.y)))anchor=previous;
    if(focus||stacked)child.querySelector('[role=menuitemradio]').focus({preventScroll:true});
  }
  function queue(idx){
    if(pending===idx)return;clearOpen();pending=idx;
    openTimer=setTimeout(()=>openChild(idx),OPEN_MS);
  }
  function triangle(p,a,b,c){
    const cross=(u,v)=>(p.x-v.x)*(u.y-v.y)-(u.x-v.x)*(p.y-v.y);
    const z=[cross(a,b),cross(b,c),cross(c,a)];
    return !(z.some(n=>n<0)&&z.some(n=>n>0));
  }
  function protectedPoint(p,last){
    if(!child||stacked||!anchor||!last)return false;
    const b=child.getBoundingClientRect(), x=side==='right'?b.left:b.right;
    if((p.x-last.x)*(side==='right'?1:-1)<0)return false;
    if(Math.abs(x-anchor.x)<1)return false;
    return triangle(p,anchor,{x,y:b.top},{x,y:b.bottom});
  }
  document.addEventListener('pointermove',e=>{
    if(!parent||e.pointerType==='touch')return;
    const point={x:e.clientX,y:e.clientY},last=previous;previous=point;
    if(child?.contains(e.target)){keep();clearOpen();return;}
    const row=e.target.closest('[data-group]');
    if(row&&parent.contains(row)&&Number(row.dataset.group)===active){anchor=point;keep();clearOpen();return;}
    if(protectedPoint(point,last)){keep();clearOpen();return;}
    if(row&&parent.contains(row)){keep();queue(Number(row.dataset.group));return;}
    if(parent.contains(e.target)||trigger.contains(e.target)){keep();clearOpen();return;}
    clearOpen();if(!closeTimer)closeTimer=setTimeout(()=>close(),CLOSE_MS);
  });
  document.addEventListener('pointerout',e=>{if(parent&&!e.relatedTarget){clearOpen();keep();closeTimer=setTimeout(()=>close(),CLOSE_MS);}});
  document.addEventListener('pointerdown',e=>{if(parent&&!parent.contains(e.target)&&!child?.contains(e.target)&&!trigger.contains(e.target))close();});
  function choose(idx){
    const v=groups[active][2][idx],s=choice().slice();s[active]=v;sessionChoices.set(sessionId,s);
    close(true);notify('已设置为「'+v+'」');
  }
  document.addEventListener('click',e=>{
    const btn=e.target.closest('button');if(!btn)return;
    if(btn.hasAttribute('data-menu')){if(parent&&trigger===btn)close(true);else openParent(btn);return;}
    if(btn.hasAttribute('data-group'))openChild(Number(btn.dataset.group),true);
    if(btn.hasAttribute('data-option'))choose(Number(btn.dataset.option));
    if(btn.hasAttribute('data-up'))clearChild(true);
  });
  document.addEventListener('contextmenu',e=>{
    const row=e.target.closest('[data-session]');if(!row||!row.closest('.navigator'))return;e.preventDefault();
    sessionId=Number(row.dataset.session);render();
    const button=$('.navigator [data-session="'+sessionId+'"]');
    openParent(button,{left:e.clientX,right:e.clientX,top:e.clientY,bottom:e.clientY});
  });
  document.addEventListener('keydown',e=>{
    if(!parent)return;
    if(e.key==='Escape'){e.preventDefault();if(child)clearChild(true);else close(true);return;}
    if(e.key==='Tab'){close(true);return;}
    const inChild=child?.contains(e.target),menu=inChild?child:parent;
    const rows=$$('button',menu);const i=rows.indexOf(e.target);
    if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
      e.preventDefault();keep();clearOpen();
      if(!inChild&&child)clearChild();
      const next=e.key==='Home'?0:e.key==='End'?rows.length-1:e.key==='ArrowDown'?(i+1)%rows.length:(i+rows.length-1)%rows.length;rows[next].focus();return;
    }
    if(e.key==='ArrowRight'&&!inChild&&i>=0){e.preventDefault();openChild(i,true);}
    if(e.key==='ArrowLeft'&&child){e.preventDefault();clearChild(true);}
  });
  window.addEventListener('resize',()=>close());
  document.addEventListener('scroll',e=>{if(parent&&!parent.contains(e.target)&&!child?.contains(e.target))close();},true);
  if(view==='menus'){openParent($('[data-menu]'));openChild(0);}
})();

