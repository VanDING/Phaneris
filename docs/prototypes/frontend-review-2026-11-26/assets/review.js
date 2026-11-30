'use strict';
const entries=[
 ['workspace','ChatRoundDots','会话、阅读与输入','会话列表与导航靠底色区分。正文、活动和产物共享一条阅读轴，输入框固定在阅读列底部。','切换会话、展开活动，或点击右上角的工作台图标，在对话旁查看产物与活动记录。'],
 ['assistant','Home','常驻助手与任务摘要','常驻助手保留标题栏独立入口。宽窗并排呈现任务进度、待办和产物，窄窗通过任务摘要按钮查看同一份内容。','切换当前任务，或在会话中处理一次文件读取请求。'],
 ['project','Kanban','项目任务看板','用列标题、任务名称和负责人组织看板。列数和留白随窗口变化，任务详情使用单层弹窗。','打开任务并更改所在列，观察列计数；也可新建示例任务。'],
 ['artifact','Layers','会话产物与预览','文件列表占一列，所选文件直接占据阅读区。示意图、现场记录和表格按各自内容排版。','在 HTML、Markdown 和 CSV 之间切换，再沿来源会话返回。'],
 ['library','Database','数据源、技能与自动化','三个现有资源入口在提案中合并为资源库，名称、类型和状态共用列轴。行尾操作在接近该行时出现。','切换资源类型；悬停或用 Tab 聚焦行尾，编辑一项示例资源。'],
 ['settings','Settings','外观与偏好','移除设置组外框。字段名和控件在同一行，组间用留白区分。字号和层级在深浅两种模式中一致。','切换深浅外观或跟随系统，调整工作空间开关。'],
 ['menus','Menu','桌面多级菜单','会话菜单按 160 ms 开启、280 ms 关闭。指针从当前父项斜穿相邻项移向子菜单时，安全三角区保持当前分支。','移动到另一个父项后停留，再斜向移入其子菜单。右键会话行可测试另一侧展开。'],
 ['reader','BookOpen','只读会话与窄窗','Viewer 使用同一套阅读排版，只呈现对话和活动。WebUI 的窄窗会话、文件目录通过标题栏按钮展开。','展开历史活动，对比深浅外观；缩窄工作台可查看 WebUI 布局。']
];
let selected=0;
function renderReview(){
 const [id,,name,reason,test]=entries[selected];
 root.innerHTML='<div class="review"><header class="reviewbar"><a class="brand" href="index.html">'+logo+'<span>Phaneris</span></a><span class="muted">设计评审 · 2026.11.26</span></header><main class="reviewbody"><div class="reviewtop"><section class="reviewnav"><h1>前端优化方案</h1><nav aria-label="分项方案">'+entries.map(([key,ic],i)=>'<button data-pick="'+i+'" aria-pressed="'+(selected===i)+'">'+icon(ic)+titles[key]+(i===selected?icon('ChevronRight'):'<span class="glyph"></span>')+'</button>').join('')+'</nav></section><figure class="reviewfigure"><a class="shotlink" href="'+id+'.html" aria-label="打开'+name+'互动演示"><img src="views/'+id+'.png" width="1440" height="900" alt="'+name+'浏览器渲染图"></a><figcaption><div class="reviewtitle"><h2>'+name+'</h2><a class="primary" href="'+id+'.html">打开演示 '+icon('ArrowUpRight')+'</a></div><p class="reviewtext">'+reason+'</p><p class="reviewtext">'+test+'</p></figcaption></figure></div>'+
 '<section class="reviewmeta"><h2>视觉规范</h2><dl class="rules"><div><dt>纸面与墨色</dt><dd>浅色主文字 #181818，次文字 #6A6A6A。中性色占至少九成，单一灰紫 #715E84 用于主要操作、进度与焦点。</dd></div><div><dt>字形与字号</dt><dd>Geist 可变字体，中文回退至本机无衬线中文字体。标题 18px / 600，正文 16px / 400，列表和控件 14px / 400–500。</dd></div><div><dt>空间与圆角</dt><dd>以 4px 为单位。原 8、16、32px 间距分别放大至 12、24、48px；小按钮 8px、输入区 20px、对话框 24px 圆角。</dd></div><div><dt>图标与操作</dt><dd>Reicon Outline 图形置于 24px 透明框，图形 18px、目标线重 1.5px。次要操作支持悬停和键盘焦点，触屏保留入口。</dd></div></dl></section>'+
 '<section class="reviewmeta"><h2>实施顺序</h2><dl class="rules"><div><dt>先定基础尺度</dt><dd>确认灰紫、两种模式和字号后，同步 DESIGN.md、主题引擎、共享尺寸契约及字体检查。</dd></div><div><dt>再接主流程</dt><dd>在共享 UI 与 Electron 外壳迁移导航、阅读列、输入框与菜单。WebUI 复用同一渲染层。</dd></div><div><dt>按面板迁移</dt><dd>接入常驻助手、项目、产物、资源库与设置；同步 Viewer 阅读样式，保留现有权限与数据边界。</dd></div><div><dt>逐项验收</dt><dd>宽窗检查列轴与行长，窄窗检查换行和弹层，键盘与鼠标分别验收隐显及子菜单。演示使用虚构资料，操作仅在当前页面生效。</dd></div></dl></section>'+
 '<section class="reviewmeta"><h2>渲染对照</h2><div class="reviewlinks"><a href="../../assets/readme/workspace-overview.png">仓库现有工作台截图</a><a href="views/workspace-workbench.png">并排工作台</a><a href="views/workspace-mobile.png">窄窗会话</a><a href="views/settings-dark.png">深色外观</a><a href="views/project-dialog.png">任务弹窗</a><a href="https://reicon.dev/docs">Reicon 文档</a></div></section></main></div>';
}
root.addEventListener('click',e=>{const btn=e.target.closest('[data-pick]');if(!btn)return;selected=Number(btn.dataset.pick);renderReview();const focus=$('[data-pick="'+selected+'"]');focus.focus({preventScroll:true});focus.scrollIntoView({block:'nearest',inline:'nearest'});});
renderReview();

