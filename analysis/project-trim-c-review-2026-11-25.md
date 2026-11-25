# 45 个 C 类候选复审

基线为上一轮清理结束后的本地工作树，Git 提交为 `7955d32db`，包含此前尚未提交的修改。本报告所有行号使用本轮基线。可结合[上一轮全仓报告](project-trim-audit-2026-11-25.md)和[本轮证据包](project-trim-c-review-evidence-2026-11-25.zip)复核。

**45 项逐一核定，10 项归 A、13 项归 B 并执行，13 项留 C、9 项归 D。** 三个批次合计变动 39 个受管文件，删除 23 个候选模块及其 3 个专属下游文件。源码净减 1,576 行；连同清单、翻译及治理记录，净减 1,923 行。40 个专用翻译键从 7 种语言退役，共 280 条。根清单与 Electron 清单共同移除一个第三方包 `react-resizable-panels`。

## 两个助手面板为何保留

| 入口与数据 | 本轮验证 | 结论 |
|---|---|---|
| 助手会话顶部及标题栏浮层 → `ResidentAssistantControls` / `ResidentAssistantIsland` → `FocusBoard` → `useAssistantTasks` → 宿主任务及交付物 RPC | 真实 Electron 以独立配置启动，切换任务、打开固定版本交付物、启动、暂停、恢复和确认终止，7 个场景通过。提交 `f8605ca30` 和 `b776ff4a2` 明确统一了两处入口。 | 当前产品的工作板有完整执行闭环。它面向活动任务，默认剔除已收敛任务，展开卡片主要查看当前要求和最近分派。 |
| `ResidentTasksPanel` 的事实详情 → 宿主任务投影 | 中断并重启隔离宿主，恢复后的任务定义为 v2，已执行版本为 v1，分派仍是原记录；宿主拒绝再次派发未确认写入。将该宿主真实投影输入旧 React 面板，在 Chromium 实际点击任务，呈现 2 条需求、2 次变更和 1 次分派。 | 用户可能仍需要一次查看完整变更链，现行卡片的摘要无法替代。旧面板继续保留。 |
| `ResidentWorkPanel` → `useResidentPanel` 的历史与交付物查询 → 固定修订预览 | 在旧组件中切换历史、输入检索词，观察到带 `view=history` 和 `search` 的调用。切至交付物并点击，观察到宿主返回的 artifactId 与 revision 原样传给预览。另以真实 RPC 修改源文件，按旧 revision 重开仍得到旧内容，未知 revision 被拒绝。 | 现行工作板也能打开固定修订；旧界面额外提供跨工作分页、搜索及按委派分组的支持材料。跨历史检索和分组的产品价值待决定。 |

**旧任务面板有一处不能直接重新接线的问题。** `ResidentTasksPanel.tsx` 的 `ResidentTaskFacts` 向 `controlAssistantTasks` 第一个参数传入任务 ID；`apps/electron/src/shared/types.ts:352` 和宿主处理器要求工作区 ID。隔离浏览器探针点击“暂停”捕获到该参数，未向真实任务发出控制命令。现行 `TaskCardDetails.tsx:93` 正确传入工作区 ID，真实桌面验收覆盖了暂停与恢复。如果保留历史查看能力，可从只读详情开始；恢复旧控制按钮前要修正这个参数并验证工作区归属。

## 两个恢复对话框为何可以删除

`36aee5585` 和仓库内 `docs/process/durable-runtime-continuity-implementation-2026-10-26.md` 明确约定普通会话退出强制人工核对流程，诊断 RPC 继续兼容。两处 `MemoizedMessageBubble` 的实际调用都未传旧模型核对回调。持久化的是会话、操作 ID、结果收据与执行状态，冷启动按这些事实重建投影；三个生产前端的构建中均没有两个对话框的模块。

重放覆盖 27 个 durable-continuation 场景和 10 个可靠性场景，包括迟到结果、模型记账、重复结果和新进程重建。会话归属与协调器的 24 项测试通过。旧工具、模型对账 RPC 仍分别进入 `packages/server-core/src/handlers/rpc/sessions.ts:282` 和 `:310`；公开组件 `@phaneris/ui/chat/TurnCard` 的可选恢复回调也继续保留。删除范围为两个私有对话框、私有消息行的不可达按钮和对应翻译。

## 需要产品判断的 6 项

| 项 | 需要决定的具体能力 | 建议 |
|---|---|---|
| P1 · 旧任务详情 | 是否需要在工作板内查看已结束任务的历次需求、变更和分派？ | 若需要，在当前工作板提供只读历史详情；保留宿主版本记录。 |
| P2 · 旧工作面板 | 是否需要跨已结束工作搜索、翻页、按委派查看支持材料？ | 若需要，接入现有历史查询和固定版本预览。P1 和 P2 可分别决定。 |
| P3 · 编辑器图片节点 | 是否承诺旧文档中的显式图片尺寸、载入占位与节点选择体验？ | 先用代表性历史 HTML 或 Markdown 确认保真要求，再决定该扩展。 |
| P4 · Markdown 目录 | 是否需要跟随光标、点击标题跳到源码行的目录？ | 确认需要这个编辑操作时再为当前预览或编辑器接入。 |
| P5 · 模型输入 | 在连接设置里，自由填写模型 ID 之外是否还需要现场抓取、搜索并选择目录？ | 以自定义供应商的配置场景决定；继续保留现行 ID 输入。 |
| P6 · 独立源码编辑器 | 是否需要单独的轻量 Shiki 编辑控件，以及随附的 `react-simple-code-editor`？ | 文件和差异预览已走独立导入。若该编辑模式退役，可一次清掉旧聚合入口、编辑器及依赖。 |

另有 7 项继续等待技术证据，分别涉及标签清洗、凭据展示、旧侧栏键、Toast 兼容、Tabs 开发约定、窗口页头别名和旧布局存储。9 项有直接的测试或验收调用，已经归 D。上述两组均不需要用户当下决定。

## 清理批次与回滚

| 批次 | 代码与关联清理 | 验证 |
|---|---|---|
| 01 · 恢复 UI | 两个对话框、模型核对按钮和回调、36 个翻译键。 | Electron 与 WebUI 生产构建、全仓类型及 Lint、历史恢复和归属回归。 |
| 02 · 私有组件与模块入口 | 清理 18 个候选及两个专属下游 `components/ui/label-badge-row.tsx`、`pages/settings/index.ts`。同步清理文件预览的 4 个翻译键、设计漂移和视觉债务记录。 | 三端生产构建、全仓类型及 Lint、i18n 四项门禁、草稿与附件、无头启动、真实桌面助手。 |
| 03 · 分栏 | 旧拖动把手与布局包装、上下一分为二的旧面板专属 `hooks/useHorizontalResizeGradient.ts`、库的两处声明及锁记录。 | 三端生产构建、主进程与 preload、全仓类型及 Lint、浏览器中实际拖动和键盘回放、冻结锁验证。 |

三份补丁为 `01-recovery.patch`、`02-private.patch` 和 `03-resize.patch`。从仓库根目录运行 `git apply --reverse --check <补丁路径>` 可独立检查任意批。补丁从本轮开始时已经存在的工作树生成。三份均已通过；在隔离 Git 索引中从最终状态逆序应用三批，得到与本轮初始快照完全一致的树对象。之前的 6 个未跟踪文件按 SHA-256 复核。未提交或推送。

## 逐项证据与位置

基线源于上一轮记录的 45 个确切路径。核对范围还包括包导出、动态加载、HTML、多端构建、开发 playground 注册表、测试与验收脚本、历史提交、协议和持久化接口。针对没有自身数据的私有展示组件，以实际装配、消费场景和三端打包结果验证。涉及持久化的重点功能用隔离数据进行回放。线上频率、未申明的仓外直接导入和用户私有历史库不在观测范围内。

| 等级 | 本轮基线文件与代码位置 | 证据与处理 |
|---|---|---|
| D | `packages/pi-agent-server/src/large-result-gate.ts:17` | **Pi 大结果协议**。验证脚本 upstream-0140-b4b5-workflows.ts:385 通过真实 gate 发送请求并处理回复。本轮隔离回放得到正常回复、超时和取消三种结果。 保留协议回归入口。 |
| D | `packages/server-core/src/decisions/adaptive-thinking.ts:126` | **旧思考等级策略**。归一化设置明确停用自动降级；decision-feature-workflow.ts 实际调用 pickTurnThinkingLevel 比较上下文策略。 保留离线策略对照。 |
| D | `packages/server-core/src/decisions/large-results.ts:42` | **旧大结果摘要策略**。decision-feature、session-decisions 和 upstream-0140 三条验收引用相同 gate；离线验收运行了摘要选择。 保留证据与旧决策用量回归。 |
| D | `packages/server-core/src/decisions/mid-turn-messages.ts:47` | **消息分流兼容**。历史配置保留在盘，decision-feature 仍分别调用 decideMidTurnDelivery 和 isContinuation 验证结果。 保留边界与验收。 |
| B | `packages/shared/src/agent/backend/pi/index.ts:11` | **Pi 私有导出**。工厂 factory.ts:50 直达 pi-agent；协议、常量与工具在 shared 清单有各自导出，此聚合路径没有包导出、启动入口或验证消费者。 批次 02，保留实际 Pi 实现与公开子路径。 |
| D | `packages/shared/src/agent/tool-matching.ts:35` | **旧 SDK 工具归属**。旧宿主已迁移；tool-matching-sdk-fixtures.test.ts 与 tool-matching.test.ts 仍导入并断言历史工具的归属和结果匹配。两组测试已运行。 保留历史轨迹判读及有效测试。 |
| D | `packages/shared/src/decisions/pi-classifier-comparison.ts:10` | **Pi 分类器比较**。classifier-comparison 与 decision-feature 调用此模块，以响应覆盖范围决定适配器是否能表达原契约。离线比较实际执行。 保留维护与升级验收入口。 |
| C 技术 | `packages/shared/src/labels/validation.ts:22` | **历史会话标签**。旧过滤器能保留 priority::3 并剔除不存在的 ID；现行 setLabels RPC 和 labels/storage 各有独立入口。现有数据中孤立标签的处理不能由导入图推断。 技术待核：用旧版导出会话回放含已删除、重命名及带值标签的场景。 |
| B | `packages/shared/src/scheduler/index.ts:1` | **定时器私有导出**。automation-system.ts:29 直接导入 scheduler-service，并在 :346 实例化它。聚合文件仅重导出同一服务和类型，没有公开子路径。 批次 02，保留调度和定时任务。 |
| C 技术 | `packages/shared/src/utils/mask.ts:29` | **凭据展示**。隔离探针验证短值掩码。当前 onboarding RPC 自行脱敏，遥测另用 redaction；这些路径的掩码粒度不同。 技术待核：列出历史命令行和嵌入工具的显示契约；避免误合并安全策略。 |
| C 产品 | `packages/ui/src/components/markdown/extensions/TiptapImageBlock.tsx:124` | **Markdown 图片显示**。现行 TiptapMarkdownEditor.tsx:252 装入 Image 扩展；旧 NodeView 另有载入失败状态、从已有图片补记固有尺寸和点击选中节点。 产品项 P3，决定是否保留这些旧图片交互。 |
| D | `apps/electron/src/renderer/components/apisetup/tier-models.ts:19` | **模型目录默认值**。ApiKeyInput.test.ts 和 upgrade-0153-endpoints-workflow.ts:91 显式调用或验证目录默认值；端点工作流及测试已执行。 保留维护和兼容契约。 |
| A | `apps/electron/src/renderer/components/app-shell/input/submit-draft.ts:30` | **拒收后的草稿**。76949f9eb 把 FreeFormInput 的“先清空、拒绝后还原”换为以输入 ID 重试，接收后才清除对应文字和附件。恢复函数随该调用点退出。 批次 02，草稿、附件和重试走现行提交路径。 |
| A | `apps/electron/src/renderer/components/app-shell/ModelRecoveryReconciliationDialog.tsx:11` | **模型恢复对话框**。36aee5585 移除 ChatDisplay 的挂载和人工核对回调；历史模型收据可由宿主重建。两处消息渲染入口均未传旧回调。 批次 01，移除组件和私有气泡回调；保留模型对账 RPC。 |
| B | `apps/electron/src/renderer/components/app-shell/NavigatorPanel.tsx:36` | **导航列表外壳**。面板由 AppShell 与 MainContentPanel 组合，后者直接使用 Panel；旧层只拼合 Panel、PanelHeader 和滚动容器。生产构建入口未加载它。 批次 02，保留 Panel、导航状态与页头。 |
| A | `apps/electron/src/renderer/components/app-shell/RecoveryReconciliationDialog.tsx:49` | **工具恢复对话框**。36aee5585 移除挂载；连续性与重启回放覆盖未确认工具结果、迟到结果及重复派发拒绝；宿主工具核对仍有独立 RPC。 批次 01，仅清理退出普通对话的 UI。 |
| C 技术 | `apps/electron/src/renderer/components/app-shell/sidebar-types.ts:62` | **侧栏历史模式键**。旧编解码器可解析 settings:shortcuts 等旧值，只接受部分设置名；现行入口由共享 route-parser 解析，local-storage 仍列出 sidebarMode。 技术待核：旧客户端档案的持久化键与恢复优先级。 |
| B | `apps/electron/src/renderer/components/browser/BrowserToolbar.tsx:21` | **浏览器工具栏**。browser-toolbar.html 的独立渲染入口在 browser-toolbar.tsx:190 直接构造 BrowserControls；旧层仅翻译实例状态和回调。 批次 02，保留工具栏 HTML、preload 和共享控件。 |
| A | `apps/electron/src/renderer/components/files/FileViewer.tsx:11` | **旧文本文件预览**。当前阅读路径进入 FilePreviewContent 及 Office/PDF 专用预览，文件接口继续提供读取；旧 FileViewer 只有通用文字展示，构建和夹具均未选择它。 批次 02，同步删除专用翻译和设计债务。 |
| C 产品 | `apps/electron/src/renderer/components/preview/TableOfContents.tsx:52` | **Markdown 标题导航**。旧 TableOfContents 从 Markdown 行号建立可点击目录，并以光标行标示当前标题。当前预览构建没有加载它。 产品项 P4，决定是否要独立的“按标题跳到源码行”。 |
| C 产品 | `apps/electron/src/renderer/components/resident-assistant/ResidentTasksPanel.tsx:19` | **助手任务的历史事实**。旧版任务详情遍历所有 requirements、changes、assignments。用重启后的实际宿主投影回放，浏览器显示 2 条需求、2 次变更、1 次分派。 产品项 P1，决定完整历史明细的入口；旧控制按钮参数有误。 |
| C 产品 | `apps/electron/src/renderer/components/resident-assistant/ResidentWorkPanel.tsx:21` | **助手历史工作与交付**。b776ff4a2 以 FocusBoard 替换旧容器。旧工作面板仍能发起带搜索条件的历史查询并用指定 artifactId 和 revision 打开交付物。 产品项 P2，决定搜索、翻页及分组交付历史的入口。 |
| C 产品 | `apps/electron/src/renderer/components/settings/SearchableModelInput.tsx:44` | **连接设置中的模型搜索**。旧输入框组合自由输入、按需取目录和搜索；现行 ApiKeyInput 有模型 ID 编辑。现行真实设置路由没有加载这套组合。 产品项 P5，决定连接设置是否仍需可搜索的远端候选列表。 |
| B | `apps/electron/src/renderer/components/settings/SettingsEditRow.tsx:30` | **设置编辑行**。SettingsRow 支持 action；EditPopover 有自己的调用方。旧层只给二者添加固定 Edit 按钮，没有保存或导航职责。 批次 02，保留实际设置行和编辑弹窗。 |
| C 产品 | `apps/electron/src/renderer/components/shiki/index.ts:1` | **Shiki 编辑器聚合**。文件预览和差异工具各直达对应实现。聚合模块还是独立 ShikiCodeEditor 的唯一仓内导入者，后者使用 react-simple-code-editor。 产品项 P6，先确定独立高亮源码编辑器的用途，再决定整条依赖链。 |
| B | `apps/electron/src/renderer/components/ui/action-menu-item.tsx:11` | **操作菜单**。私有适配器只将 useActionLabel 的名称和热键写入 StyledDropdownMenuItem；实际操作注册表及菜单直接使用这些能力。 批次 02，保留动作、快捷键和菜单组件。 |
| B | `apps/electron/src/renderer/components/ui/action-tooltip.tsx:10` | **操作提示**。TopBar.tsx:126 起直接取导航热键并渲染 Tooltip；旧组件仅组合标签和同一套提示控件。 批次 02，保留现行导航提示。 |
| A | `apps/electron/src/renderer/components/ui/avatar-group.tsx:16` | **头像分组装饰**。该私有组件只截取传入子节点并显示溢出个数，不读数据、不订阅事件。应用入口、开发注册表和测试均未构造这一组子节点。 批次 02，头像和来源图标照常由现行组件渲染。 |
| B | `apps/electron/src/renderer/components/ui/gradient-resize-handle.tsx:23` | **工作台拖动把手**。SurfaceContainer.tsx:313 直接使用 WorkbenchResizeSash；新把手继续使用 useResizeGradient。原零件依赖另一套 Group/Separator。 批次 03，现行拖动、键盘边界和双击重置有前后对照。 |
| A | `apps/electron/src/renderer/components/ui/horizontal-resize-handle.tsx:25` | **旧上下分割条**。9e0b8fb9b 删除唯一安装此把手的 SessionMetadataPanel；专属 useHorizontalResizeGradient 也只有该把手调用。 批次 03，连同专属监听钩子退役。 |
| A | `apps/electron/src/renderer/components/ui/mention-badge.tsx:38` | **旧提及徽标行**。旧容器把提及另列一行；rich-text-input 的当前富文本路径直接渲染内联徽标，来源和技能头像各自仍有调用者。 批次 02，仅退役脱离输入器的旧展示。 |
| B | `apps/electron/src/renderer/components/ui/resizable.tsx:6` | **分栏 primitives**。只包装 react-resizable-panels 的 Group、Panel、Separator。生产分栏用 WorkbenchResizeSash；移除旧把手后全仓没有该库的使用位置。 批次 03，清除根和 Electron 两处直接声明及锁记录。 |
| B | `apps/electron/src/renderer/components/ui/service-logo.tsx:18` | **服务图标**。旧组件直接把 logo/name/fallback 转给 CrossfadeAvatar；现行来源图标从 SourceAvatar 与实体图标路径加载。 批次 02，底层头像与加载逻辑保留。 |
| C 技术 | `apps/electron/src/renderer/components/ui/sonner.tsx:2` | **Toast 兼容路径**。现行包导出 @phaneris/ui/ui/toast，私有文件显式约定兼容旧 renderer integrations；仓内构建没有消费该旧路径。 技术待核：确认支持的渲染器扩展、示例及其版本窗口。 |
| C 技术 | `apps/electron/src/renderer/components/ui/tabs.tsx:7` | **Tabs 开发约定**。项目内 coss 参考仍公开示例 @/components/ui/tabs；示例用 TabsTab/TabsPanel，而此文件导出 TabsTrigger/TabsContent。 技术待核：在干净消费端区分生成组件与仓库适配器，修正示例或适配层的所有权。 |
| C 技术 | `apps/electron/src/renderer/components/ui/window-header-badge.tsx:8` | **窗口页头旧别名**。该模块明确提供 WindowHeader、WindowHeaderBadge 等兼容名；新入口是 @phaneris/ui 的 PreviewHeader 系列。构建未走旧路径。 技术待核：确定旧 renderer 嵌入方支持窗口。 |
| C 技术 | `apps/electron/src/renderer/hooks/useResizablePanels.ts:4` | **旧布局存储**。旧钩子用带后缀的 panel-layout 读写数字数组；现行 AppShell 单独读 sidebarWidth 等值，不能仅由数值推定两类布局等价。 技术待核：用旧配置和多窗口尺寸回放，再决定归档键的支持范围。 |
| D | `apps/electron/src/renderer/lib/calendar-date.ts:15` | **日历本地化回归**。侧栏日历已改版；calendar-date.test.ts 仍直接导入并校验日期标题，既有测试在本轮运行。 保留本地化验收。 |
| D | `apps/electron/src/renderer/lib/file-activity.ts:26` | **文件活动回归**。4281be993 将面板合并到 Browse/Artifacts/Changed；file-activity.test.ts 仍验证从会话工具消息抽取读写活动的规则。 保留历史消息解析与有效测试。 |
| A | `apps/electron/src/renderer/lib/merge-refs.ts:10` | **React ref 辅助函数**。纯函数只有调用后才会写入传入的 ref。跨构建、导入、测试和开发注册表检查均没有提供这个回调的位置；没有导出到包。 批次 02。 |
| B | `apps/electron/src/renderer/pages/index.ts:7` | **页面聚合导出**。聊天、来源及设置的现行入口分别直接加载页面和 settings-pages.ts 的延迟注册项；旧 pages/index 及其下游 settings/index 只转发符号。 批次 02，同时清理两个内部聚合文件并构建所有端。 |
| A | `apps/electron/src/renderer/playground/registry/label-badges.tsx:104` | **标签 Playground 样例**。2525f37a4 从实际 registry/index.ts 同时删除导入和注册。样例专属 LabelBadgeRow 随之退役；现行会话徽标和实体列表直接消费 LabelValuePopover。 批次 02，移除样例、专属行组件及样例治理记录。 |
| B | `apps/electron/src/runtime/platform-headless.ts:1` | **无头宿主入口**。服务启动和 conversation-continuity 等验收直接使用 server-core 的 platform-headless；Electron 同名文件仅重导出该函数。 批次 02，独立服务启动及会话恢复回归。 |
| B | `apps/viewer/src/components/index.ts:5` | **Viewer 聚合导出**。私有 Viewer 的 App.tsx:15、:16 直接导入 SessionUpload 与 Header，正常入口仍渲染两者。 批次 02，保留上传和只读查看。 |
| A | `apps/webui/src/responsive.ts:20` | **WebUI 视口钩子**。私有 useIsMobile 仅在挂载时注册 matchMedia 监听。WebUI 的真实入口加载共享 AppShell，以布局宽度决定紧凑模式，未注册这项监听。 批次 02，WebUI 生产模块对照。 |

## 验证结果

最终全量工作区测试采用原命令 `bun run test`，合计 **6,260 通过、0 失败、7 跳过**。此前一次完整运行的计数为 6,258 通过、2 失败、7 跳过；首次运行的两项失败均出现在路径边界测试的 5 秒时限。独立重跑沿用同一命令和默认超时，逐次摘要见证据包。

| 检查 | 结果或环境边界 |
|---|---|
| 三批构建与类型 | 01 重建受影响的 Electron 渲染器与 WebUI，02 和 03 重建 Electron、WebUI 和 Viewer；每批均运行 `typecheck:all` 和完整 Lint。最终 Electron 主进程及 preload 构建通过。 |
| 运行模块 | 按 Vite/Rolldown 实际加载的本仓模块 ID 逐项比较，Electron 1,094 个、WebUI 1,099 个、Viewer 244 个，三套清单与本轮开始时逐项相同。该比较涵盖模块路径；CSS 另由原生桌面验收检查。 |
| 数据与恢复 | 任务中断重启 2/2，v1 工作连续性迁移及更高版本拒绝 2/2，固定交付物与版本 7/7，会话连续性 8/8，草稿 6/6，无头启动 11/11，编辑器 4/4。 |
| 桌面与分栏 | 本轮开始与最终的原生助手工作板均 7/7。真实分栏组件在 Chromium 中前后均从 600 起步，End 980、Home 380、向右 396、向左 380、拖动后 436，双击回到 600。 |
| 维护契约 | 5 个保留测试文件共 92 项通过；Pi 离线分类比较和决策策略验收、端点验收通过。三批 Lint 及最终 RPC 库存检查通过，452 个通道、74 个集中输入契约。国际化平齐、排序、覆盖、死键四项均通过。 |
| 安装与翻译 | 独立复制工作区清单和补丁，Bun 在冻结模式验证锁图；锁和清单中不再含 react-resizable-panels。最终 3,107 个英文翻译键；退役路径和键在活动代码、配置、测试与构建输入复扫中均无残留。 |
| 平台 | Windows、仓库随附 Bun 1.4.4、Node 24.15.0（项目固定 24.22.2）。本次使用隔离历史样本、回环服务与 Electron/Chromium，未使用用户私有历史库或真实供应商账户。未验证其他系统的签名发行包。 |

**桌面总体验收留有一项基线失败。** 原生外观脚本初次在种子会话不可见时超时。随后在隔离目录用本轮初始 Git 树、冻结依赖和原版渲染器源码重建 Electron 渲染端，共用同一宿主二进制及测试夹具。基线与最终版本都通过前三项几何断言，在 `scripts/verification/fixtures/shell-visual.cjs:197` 得到同一结果。新建会话按钮下方间距实测 **4.75 px**，验收要求至少 **7 px**。后续外观断言没有执行。建议单独核对当前侧栏设计规范与该阈值。

两个渲染器的主 CSS 各解析出 2,446 和 2,408 条带上下文的选择器。Tailwind 移除了 38 条选择器；两版共有的选择器中，唯一声明有差异的是浏览器兼容层的全局属性初始化。侧栏间距的结论由实际 Electron 几何测量给出。本轮未复跑上一轮单独记录的启动拒绝原因断言及跨平台服务端发行任务。

本轮没有修改断言、测试超时、权限逻辑、RPC 契约、数据库或用户配置。审计包含一次调用不存在的 `i18n:check`；随后使用仓库定义的四个 `lint:i18n:*` 脚本，结果均已留存。原始日志位于本机 `.verify/trim-c-review-20261125/`。证据包提供逐项 CSV、构建模块清单、运行清单、前后对照、补丁及 SHA-256 索引。

用于重建清理前桌面端的隔离副本位于 `.verify/trim-c-review-20261125/baseline-app/`。自动审批拒绝解除副本内四个目录联接的清理动作，返回 `blocked by policy`。该副本保留在 Git 忽略目录内。
