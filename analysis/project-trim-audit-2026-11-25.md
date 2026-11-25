# Phaneris 功能修剪与代码精简审计

审计日期为 2026-11-25，基线为本地 `main` 的 `7955d32db`。基线比 `origin/main` 领先 8 个提交。4 个原有未跟踪文件属于用户工作，本次统计和补丁均排除它们。

**已落实 3 批可独立回滚的清理。** 10 个源码文件退役，源码净减 1,258 行，根清单移除 1 个直接依赖。快捷键、后台任务、初始化、系统 RPC 和代码高亮的现行入口均有验证；两项独立验收的已知失败及工作区测试波动列于文末。报告附有 [审计证据包](project-trim-evidence-2026-11-25.zip)。

## 产品功能与运行链路

| 功能 | 入口和数据流 | 退出、恢复及保留依据 |
|---|---|---|
| 工作区与会话，核心 | Electron 的 `apps/electron/src/main/index.ts`、Web 的 `apps/webui/src/adapter/web-api.ts` 和 `apps/cli/src/index.ts` → WebSocket RPC → `packages/server-core/src/handlers/rpc/sessions.ts` → `sessions/SessionManager.ts` | Pi 子进程通过 stdio 收发事件，Host 落库、更新会话投影并广播给客户端。停止、断线重连、分支、迁移和冷启动均依赖这条链路。 |
| 模型、工具和权限，核心 | `packages/shared/src/agent/backend/factory.ts` 创建 PiAgent，`packages/pi-agent-server/src/index.ts` 处理子进程协议，工具由 `packages/session-tools-core/src` 提供 | 批准/拒绝、工作区归属和持久化操作收据参与执行。模型出错走 Pi 事件适配器，子进程异常退出单独写诊断。 |
| 常驻助手、记忆与委派，核心 | 渲染器的 `ResidentAssistantControls.tsx` 和 `ResidentAssistantIsland.tsx` 打开 FocusBoard。RPC 接入 `packages/server-core/src/resident-assistant`、`assistant-tasks` | 任务定义、执行版本和结果分别记录，暂停、重试、验收及历史交付物需要旧版本记录。 |
| 文件、产物、Pages 与分享 | 文件面板/工作台 → files、artifacts、pages、transfer 处理器 → 工作区文件、产物版本和快照。Viewer 的 `apps/viewer/src/App.tsx:86` 读取分享 API，也支持导入本地会话 JSON | 预览、撤销展示、只读分享和传输清理有不同生命周期。下载、文件权限校验及分享开关均有独立调用方。 |
| 项目、任务与日历 | 项目面板、看板和日历 → projects、tasks、calendar、workItems RPC → Host 任务执行及 `packages/shared/src/projects`、`tasks` 存储 | 状态、子任务、依赖、视图及排程共用业务记录。相似的页面外观不足以合并这些操作。 |
| 外部来源、Skills、插件 | 来源配置、技能和插件菜单 → sources、skills、plugins RPC → 工作区配置、凭据与插件目录 → 工具和提示词组装 | 安装、启用、加载、热更新及移除由运行时处理。未直接导入的插件内容仍能被发现。 |
| 自动化及消息接入 | 自动化配置、事件和定时器 → `packages/shared/src/automations/automation-system.ts`。消息适配器 → `packages/messaging-gateway` → Host 会话。WhatsApp 另有独立 worker | 时钟、Webhook、重试队列、子进程消息都可以成为入口。前端页面关闭后这些功能仍可工作。 |
| 设置、认证和宿主集成 | 原生菜单、Web 登录页、初始设置及设置路由 → 平台适配器和 RPC。桌面安装窗口、更新、终端、浏览器面板由 GUI 处理器接管 | Web 撤销令牌由 SQLite 存储。桌面权限、路径策略、平台原生依赖、更新和发行脚本属于运行边界。 |
| 开发与交付支持 | Playground、构建脚本、配置生成、i18n/设计治理、测试和发行工作流由 HTML、包脚本、CI 或打包配置进入 | 这些功能服务于维护和交付。历史验证快照记录当时的源码和路径，继续保留原貌。 |

13 个工作区成员由 4 个应用和 9 个包组成。下表列出清单中直接声明的内部依赖。子进程、HTTP 和前端别名还会产生清单以外的运行关系。

| 成员 | 直接内部依赖（省略 `@phaneris/`） |
|---|---|
| apps/cli | shared、server-core |
| apps/electron | core、messaging-gateway、server-core、shared、ui |
| apps/viewer | core、shared、ui |
| apps/webui | server-core、shared、ui |
| packages/core、packages/session-tools-core、packages/messaging-whatsapp-worker | 各自无直接内部清单依赖 |
| packages/shared | core、session-tools-core |
| packages/ui | core、shared |
| packages/pi-agent-server | shared |
| packages/server-core | core、session-tools-core、shared |
| packages/server | core、messaging-gateway、server-core、shared |
| packages/messaging-gateway | core、messaging-whatsapp-worker、server-core、shared |

**状态所有权。** `packages/server-core/src/durable-runtime/store.ts:685` 定义执行事件、操作、工具收据、用量账本及投影。会话文件、草稿、附件和工作区配置各有读写生命周期。助手任务保存在 `packages/server-core/src/assistant-tasks/store.ts:49` 定义的存储，产物历史在 `packages/server-core/src/resident-assistant/task-results.ts:15` 保留版本，Web 登录撤销由 `packages/server-core/src/webui/session-revocations.ts:26` 持久化。本轮数据库迁移数为零。

## 扫描口径

- 文件基线使用 `git ls-files -z`。对工作树中存在的受管文件读取内容，分开统计源文件、配置、锁文件、测试、文档和静态资源。依赖安装目录、缓存、用户数据、未跟踪文件和审计产物排除在源码分母以外。
- 物理代码行覆盖 `apps/`、`packages/`、`scripts/` 下的 TS/JS、CSS、HTML、Shell、Python 及其他源码扩展，计入注释、空行、测试和工具脚本。JSON、锁文件及 Markdown 的变化另由 Git 差异记录。完整扩展名和每个成员的小计在证据目录的 `before-census.json`、`after-census.json`。
- 生产导入图使用仓库的 `scripts/lib/import-graph.ts`，包括字面量动态导入、类型导入与重导出。基线覆盖 1,751 个模块和 7,822 条解析到仓内文件的引用。另查包导出、HTML、Vite、preload、worker、打包脚本、测试及 CLI。97 个没有仓内入边的模块中包括真实应用入口。根候选详表逐项给出证据或待核实原因。
- 在生产图中，3 个非字面量加载点分别是 `apps/electron/src/main/terminal-manager.ts:21` 的随包 node-pty、`packages/messaging-gateway/src/adapters/wechat/ilink/auth/login-qr.ts:198` 的 qrcode-terminal、`packages/messaging-gateway/src/adapters/wechat/ilink/media/silk-transcode.ts:83` 的 silk-wasm。另查 `bunfig.toml` 的 preload 和 `apps/electron/electron-builder.yml` 的资源清单。隐式入口不能用入边数排除。
- RPC 基线为 390 个方法、50 个事件、11 个预留子进程通道和 1 个预留事件。74 个方法有集中输入契约。仓库的注册测试覆盖桌面和无头配置，契约清单另含 handler 位置、参数、返回约定及路由策略。
- 对生产源码按行提取隐式入口线索。证据包的 `surface-inventory.csv` 含 77 处 SQLite 建表声明、31 处 HTTP 路径判断、205 处环境变量读取、258 处计时调用、343 处具名字面量事件监听和 1 处通配导入。这些数值计的是匹配位置，同一表、变量或事件可出现多次。
- 结论基于本地源码、Git 历史、构建与可重复的离线运行。仓库无法给出生产部署访问频率、外部调用方清单或所有用户的历史数据版本，这些因素影响 C/D 类退役决定。

重复片段的基线扫描命中 23 组位置，其中 7 组涉及本次退役的 RPC 或快捷键实现。其余 16 组涉及两个现行入口、不同数据语义或平台验证。两端路径、起始行、影响和 A–D 判断逐组列在证据包的 `duplicate-candidates.csv`。

静态资源按受管路径和 SHA-256 核对。应用与包中共 206 个图像/字体等资源、197 种内容；7 组文件字节相同。例如 Electron 图标和两个 Web 站点的 favicon 各有发行目标，路径由打包配置、HTML 或浏览器约定消费。34 份 CSS 中机器识别出 728 个不同类名；Web 样式、Tailwind 及 React 动态类名使纯文本计数无法决定样式退役。快捷键旧实现使用组件内样式，删除时同步检查主题债务清单和活动设置页。详见证据包内 `assets.csv`。

## 清理批次及影响

下列位置使用基线版本的行号。已删除的文件可在 `git show 7955d32db:<路径>` 中查看。

| 批次 / 风险 | 基线位置 | 判断依据与影响 |
|---|---|---|
| 01 · A | `packages/shared/src/agent/diagnostics.ts:332`（整文件） | `bbd38d4bd^` 的 claude-agent.ts:2281 调用旧诊断，Pi 迁移同批移除了这个调用方。包导出、工厂和动态加载核查均指向当前 Pi 路径。当前错误分类见 `packages/shared/src/agent/backend/pi/event-adapter.ts:321`，退出留痕见 `packages/shared/src/agent/pi-agent.ts:746`，Host 仍显式按会话读取 API 错误。 |
| 01 · A | `packages/shared/src/agent/spawn-helpers.ts:17`（整文件） | 旧 Claude 启动目录探测随其调用方退役。当前 Pi 在 `packages/shared/src/agent/pi-agent.ts:619` 解析目录，随后以该目录启动子进程。 |
| 01 · B | `apps/electron/src/main/onboarding.ts:30`（整文件） | 桌面、本地及独立服务端的注册都进入 server-core。删除 8 个从未由当前宿主注册的副本，保留现行凭据脱敏、OAuth 和延后设置处理器。 |
| 01 · B | `apps/electron/src/main/handlers/system.ts:19`、`:64`、`:69`、`:437` | 移除 14 个已有 server-core 注册者的旧实现、通道数组及聚合包装。GUI 注册函数原在 :267，保留通知、窗口、菜单等实际操作。对应更新 `scripts/rpc-contract-inventory.json`，逐字段比较覆盖全部通道，并逐项确认删除位置有现行所有者。 |
| 02 · A | `apps/electron/src/renderer/components/KeyboardShortcuts.tsx:3`、`components/KeyboardShortcutsDialog.tsx:146`、`pages/ShortcutsPage.tsx:101`（后两项同属 `apps/electron/src/renderer/`，均删整文件） | 两个菜单入口均导航至设置页，实际页面由 `pages/settings/settings-pages.ts:26` 延迟加载。移除三套不可达展示，保留设置路由和动作注册表。 |
| 02 · A | `apps/electron/src/renderer/components/app-shell/input/CompactSourceSelector.tsx`（空文件）、`apps/electron/src/shared/feature-flags.ts:5`（整文件） | 来源选择器由 FreeFormInput 显式导入 `components/ui/CompactSourceSelector`。菜单使用 `@phaneris/shared/feature-flags` 读取真实开关。旧路径分别只有空文件和空对象。 |
| 02 · B | `apps/electron/src/renderer/hooks/useBackgroundTasks.ts:12`、`apps/electron/src/renderer/components/app-shell/ChatDisplay.tsx:447` 和 `:1879` | App.tsx:147 的事件处理器实际维护任务生命周期。移除 Hook 的三个未消费写入回调、冗余类型及调用方重复查找。停止 shell 时仍调用原 RPC，按原逻辑处理已退出任务。 |
| 02 · B | `apps/electron/eslint-rules/no-hardcoded-z-index.cjs:1`、`packages/ui/eslint-rules/no-hardcoded-z-index.cjs:1`（整文件） | 两个文件都只转发同一个 CommonJS 模块。两份 ESLint 配置和现有规则测试改为直接加载 `scripts/eslint-rules/no-hardcoded-z-index.cjs`，规则、级别和断言均保留。 |
| 02 · A | `apps/electron/eslint.config.mjs:188`、`scripts/visual-debt-ledger.json:3087`、`packages/shared/src/i18n/locales/{de,en,es,hu,ja,pl,zh-Hans}.json` 的 6 个 shortcuts 键 | 移除旧对话框的单文件样式例外和 1 条视觉债务记录。根据删除前后死键检查差集，退役 `shortcuts.agentTree`、`collapseFolder`、`deleteSession`、`expandFolder`、`renameSession` 和 `title`（均为 shortcuts 命名空间），共 42 条翻译。 |
| 03 · A | `package.json:312`、`bun.lock:51` 和 `:2870` | 移除唯一的 `prosemirror-highlight@0.16.0` 直接声明与对应锁记录。编辑器通过 `TiptapMarkdownEditor.tsx:12` → `TiptapCodeBlockView.tsx:5` → `tiptap-extension-code-block-shiki` 加载高亮实现。检查该扩展的已发布代码、peer 和锁文件后，在独立安装中确认旧包无法解析，再运行真实编辑器浏览器验收。 |

### 规模与结构

| 同一统计口径 | 修改前 | 修改后 | 净变化 |
|---|---:|---:|---:|
| 实际存在的基线受管文件 | 5,989 | 5,979 | −10 |
| 应用、包和脚本源码文件 | 2,965 | 2,955 | −10 |
| 上述源码物理行 | 558,205 | 556,947 | −1,258 |
| Electron 源码文件 / 行 | 927 / 182,838 | 920 / 181,985 | −7 / −853 |
| shared 源码文件 / 行 | 604 / 138,800 | 602 / 138,397 | −2 / −403 |
| UI 包源码文件 / 行 | 274 / 46,596 | 273 / 46,594 | −1 / −2 |
| 按 test、spec、isolated 文件名或测试目录识别的源码文件 | 552 | 552 | 0 |
| 生产 AST 模块 / 已解析仓内引用 | 1,751 / 7,822 | 1,743 / 7,787 | −8 / −35 |
| 根清单 dependencies 直接声明 | 70 | 69 | −1 |
| 工作区成员 / 内部清单依赖边 | 13 / 29 | 13 / 29 | 0 |
| RPC 协议通道 / 集中输入契约 | 452 / 74 | 452 / 74 | 0 |

其余应用、包及脚本的源码文件数和行数相同。包含 JSON、翻译及锁文件后，Git 记录 27 个受管文件变更，增加 36 行、删除 1,525 行，净减 1,489 行。新增审计报告和证据包单列，两项交付计入后为 5,981 个项目文件。生产图、物理源码和 Git 差异覆盖不同文件类型。

### 待确认和必须保留的功能

| 等级 | 基线位置 | 影响、保留理由及下一步 |
|---|---|---|
| C | `apps/electron/src/renderer/components/resident-assistant/ResidentWorkPanel.tsx:21`、`ResidentTasksPanel.tsx:19` | 当前两个入口分别在 ResidentAssistantControls.tsx:52 和 ResidentAssistantIsland.tsx:179 挂载 FocusBoard。旧面板还包含历史详情、交付物、待决项及版本差异视图。需要产品确认这些独有操作的退役范围，逐项对照现行工作板与旧任务数据。 |
| C | `packages/shared/src/agent/tool-matching.ts:153`、`:247` | 原 Claude 事件适配器使用该映射；SDK fixture 和工具匹配测试仍在运行。确认历史轨迹及维护夹具的支持范围，才能决定是否连同测试一起退役。 |
| C | `apps/electron/src/renderer/components/app-shell/ModelRecoveryReconciliationDialog.tsx`、`RecoveryReconciliationDialog.tsx`（整文件） | 两个恢复对话框没有解析到的生产入边。需用历史模型中断和工具收据核对恢复路径、默认操作和可见性，误判会影响用户处理未完成操作。 |
| C | `packages/ui/src/components/markdown/extensions/TiptapImageBlock.tsx:30` | 常规编辑器使用 Tiptap Image，旧 NodeView 另有图片尺寸交互。退役需确认现有编辑器、可能的嵌入方和历史文档对尺寸属性的需求。 |
| C | `apps/electron/eslint-rules/no-inline-source-auth-check.cjs:55`、`packages/shared/eslint-rules/no-inline-source-auth-check.cjs:55` | 两份规则的文件名提取在 Windows 路径分隔符上有不同结果。合并前需确定两个包的例外匹配行为，覆盖 Windows 和 POSIX 路径。 |
| D | `scripts/rpc-reserved-surfaces.json:4`、`packages/shared/src/protocol/channels.ts` | 11 个 WhatsApp 旧线协议名和 1 个服务状态事件有明确的预留决定。外部消费者无法由仓内调用图排除。 |
| D | `packages/shared/package.json:121` → `packages/shared/src/validation/index.ts` | 文件只有换行，但包导出允许外部工具解析该子路径。删除会改变模块解析契约。 |
| D | `packages/shared/src/config/migrations.ts:38`、`:751`，`packages/server-core/src/durable-runtime/store.ts:685` | 旧模型配置、会话账本、执行收据须支持已有用户数据。旧版本占比、备份恢复窗口和外部版本支持范围需要单独确认。 |
| D | `packages/ui/src/components/markdown/TiptapMarkdownEditor.tsx:9`、`apps/electron/package.json:91` 的 temporal-polyfill、`bun.lock:1260` | FileHandler 的 peer 使用 `@tiptap/extension-text-style`，日历包依赖 `temporal-polyfill`。仅查源码 import 会把两者误判为无用。 |
| D | `packages/shared/src/feature-flags.ts:25`、`:73`、`:91`，`bunfig.toml:1` | 调试、CLI、分享功能受运行环境控制；网络拦截器由 Bun 预加载。静态默认值无法代表每个用户的配置。 |

生产导入图的 97 个初筛根中，7 项归 A、1 项归 B、45 项暂列 C、44 项列 D。此处只统计无入边根，已清理的函数、规则包装和第三方包另见批次表。完整逐文件判断、影响范围和路径线索见证据包内 `root-candidates.csv`；27 个变更文件的基线及新差异块位置见 `changes.csv`。

**若后续退役公开 API 或存储。** 先列出协议/格式的对外版本、调用方及支持窗口，对部署方发出弃用说明。协议侧保留旧名转发并验证旧客户端；数据侧先用旧库副本核对迁移前后的记录数、标识、账本和恢复结果，验证备份回滚。取得单独确认后，再按版本窗口下线。当前修剪未触发此类迁移。

## 验证与复现

在 Windows x64 上使用仓库随附的 Bun 1.4.4。Node 为本机 24.15.0，仓库 `.node-version` 固定 24.22.2，两次主工作树对照使用了相同的 Node。原始日志保留在 `.verify/trim-20261125-b5c4/`。Core 以及浏览器验收使用独立配置目录或合成的本地工作区。

| 检查 | 基线 | 修改后 |
|---|---|---|
| `bun run typecheck:all`、`bun run lint` | 均通过 | 均通过。最终 Workspace Lint 扫描 2,757 个文件，既有登记警告 24 项。RPC、边界、循环依赖和分发输入门禁包含在 Lint 中。 |
| `bun run build:smoke` | Electron main、preload、renderer，WebUI、Viewer 均构建成功。服务端发行步骤退出 1 | 同样 5 个构建目标通过。发行脚本 `scripts/build-server.ts:787` 拒绝本机 win32；Linux/macOS 的服务端发行包、签名安装和发布未验证。 |
| 会话基础验收 | 7 个工作流、53 场景通过 | 同为 53。会话读写与恢复 10，分支 6，传输 5，元数据 6，草稿 6，产物 9，工作区恢复 11。 |
| 注册、连接和鉴权 | RPC 清单及连接探测通过 | Desktop/Core、Core/GUI 注册测试分别 2/2；URL 策略 9/9；Pi 事件及请求诊断 88/88；连接探测 5/5；Web 登录与撤销生命周期 14/14。22 个删除的注册位置均对应仍存在的核心处理器。 |
| 快捷键、后台任务和 i18n | 浏览器记录设置路由整页文案、83 个按键标签和 4 种任务操作 | 完整页面文本、按键顺序、模拟宿主收到的两次 shell 调用和任务移除结果一致，浏览器无脚本异常。中英文等 7 种语言的平齐、排序、覆盖及死键检查通过；19 项相关测试通过。 |
| 编辑器和安装 | 编辑器 4 个浏览器场景通过 | 当前工作树及全新冻结安装均 4/4，覆盖 IME、Markdown 往返、撤销、界面语言、粘贴与图片上传。在新依赖树中验证 `require.resolve('prosemirror-highlight')` 返回 MODULE_NOT_FOUND。 |
| 助手、权限及插件 | 修改前以工作区测试为基线 | 常驻助手记忆 16/16，任务权限 9/9，插件一致性 17/17。 |
| `runtime-startup-workflow.ts` | 从干净原始提交回放，在第 33 行失败 | 同一断言预期 `unconfirmed outcome`，实际为 `run_closed`。执行已被拒绝；需要运行时维护人决定两种拒绝原因的优先级后，同步契约与验收。 |
| `bun run test` 全工作区 | 6,258 通过，2 失败，7 跳过。WhatsApp 收件的两项断言超出夹具等待窗口；原始版本单独重跑该文件为 5/5 | 最终完整重跑为 **6,260 通过，0 失败，7 跳过**。此前一次运行有 3 个隔离文件超时，分别涉及 RPC 注册、提及菜单和 Office 产物。两次均使用原测试命令和默认超时，最终运行时未并行启动其他构建或门禁。 |

本轮在本地夹具中验证宿主、会话、浏览器和编辑器行为。外部模型实际计费调用、第三方生产 OAuth、跨平台原生输入法和签名安装未执行。后台任务菜单仅向 shell 提供停止操作，agent 和 workflow 的钩子检查覆盖了原有回退行为。

### 分批验证记录

| 补丁 | 构建、类型及 Lint | 本批运行验证 |
|---|---|---|
| 01 宿主和旧代理 | Electron 主进程重建成功，全仓类型检查通过。在原始提交的独立检出中只应用 01，使用冻结锁文件安装后，全量 Lint 通过。 | 两套注册配置、URL 策略及 Pi 诊断测试通过。RPC 清单逐字段核对。 |
| 02 渲染器及规则 | Electron 渲染器及 WebUI 生产构建通过，两端类型检查、全量 Lint 和 i18n 门禁通过。 | 四个相关测试文件共 19 项通过。浏览器对照设置路由和任务操作结果。 |
| 03 编辑器依赖 | 全新冻结安装成功；三个 Electron 目标、WebUI、Viewer、全仓类型检查及 Lint 通过。服务端发行步骤受上述宿主限制。 | 全新安装的编辑器通过 4 个场景。最终完整工作区测试通过。 |

### 残留检查与回滚

最终逐字段核对 452 个 RPC 通道，列出的 22 个旧注册点均有 server-core 处理器承接。对活动源码、配置、测试及构建输入复扫，未发现已删文件完整路径、所查退役符号及死翻译键的残留。归档的旧渲染器清单、带日期的依赖快照和规模基线仍记录当时的状态。原有 4 个未跟踪文件逐个通过 SHA-256 比对。变更保留在本地工作树，未提交或推送。

证据包包含 `changes.csv` 的基线差异位置、`root-candidates.csv` 的逐文件风险判断、两次清点与导入图、运行清单、浏览器对照结果、测试运行摘要，以及三个互不重叠的 Git 补丁。解压后在仓库根目录检查需要回退的批次。下例假定解压到 `.verify/trim-20261125-b5c4/`，其余两批分别使用 `02-renderer.patch` 和 `03-editor-dependency.patch`。

```sh
git apply --reverse --check .verify/trim-20261125-b5c4/01-runtime.patch
git apply --reverse .verify/trim-20261125-b5c4/01-runtime.patch
```

三份补丁均已单独通过反向应用检查。后续优先级是确定启动恢复流程的拒绝原因契约，再在 Linux 或 macOS 完成服务端发行构建。对候选面板和兼容通道，须先补齐历史工作区回放或外部调用方证据，才能决定是否退役。

复现产生的完整日志保存在仓库的 `.verify/trim-20261125-b5c4/`，上述 ZIP 是可单独携带的精简证据。两个冻结安装用的临时检出仍在系统临时目录 `%TEMP%/phaneris-trim-b5c4fa3d4e/`。自动审批拒绝了对该目录的递归清除，返回原因为 `blocked by policy`。
