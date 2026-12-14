# 验证脚本与结果

## 开发基线

在仓库根目录执行 `bun install --frozen-lockfile`、`bun run validate:ci` 和 `bun run test:critical`。在 Linux 或 macOS 上执行 `bun run build:smoke`，覆盖生产构建和服务端发行包的独立启动。Windows 的生产构建入口是 `bun run electron:build`、`bun run webui:build` 和 `bun run viewer:build`，服务端发行包由 [Linux CI](../../.github/workflows/validate.yml) 验证。

关键流程和生产冒烟测试写出含源码提交、场景和产物清单的验证目录。针对单个改动，可用 `bun run <脚本路径>` 运行下列工作流，通过 `--output-dir=<新目录>` 指定证据位置。

| 修改范围 | 工作流 | 主要产物 |
| --- | --- | --- |
| 系统提示词与产品文档 | [角色前缀、实际请求与帮助回归](prompt-and-documentation-2026-12-14.md) | 不同角色的前缀长度、验证口径与未验证范围 |
| 常驻助手整项委托、原生处置与跨会话交付 | [桌面实测与故障注入记录](assistant-commission-2026-12-03.md) | 原话、Worker 回执、Goal 验收、文件修订 |
| 助手派工、范围取消与重启恢复 | [任务生命周期控制](../../scripts/verification/assistant-lifecycle-control-workflow.ts) | `control-evidence.json` |
| Worker 需要的资源及其实际调用 | [资源回执](../../scripts/verification/worker-resource-receipts-workflow.ts) | `resource-receipts.json` |
| 文件变更、撤销与重新加载 | [会话文件净变化](../../scripts/verification/session-file-net-changes-workflow.ts) | `file-net-changes.json` |
| 长输入折叠、展开与滚动 | [聊天输入阅读](../../scripts/verification/chat-prompt-reading-workflow.ts) | `layout.json` |

## 历次专项记录

2026-12-06 的[常驻助手入口切换记录](resident-assistant-cutover-2026-12-06.md)记录唯一的委托入口、旧任务接续和实际验收分母。

2026-12-05 的[常驻助手实施验收](resident-assistant-system-2026-12-05.md)记录了委托、签收、计划实例、授权等待和双轮真实桌面回放。

2026-11-13：[0.6.3 助手错误与桌面卡顿专项](resident-context-063-stability-report-2026-11-13.md)记录安装版只读调查、上下文前台回收、来源精确读取与共享依赖验证修复，以及 125 项隔离/原生回归。

2026-11-02：[Pi SDK 1.5.0 升级与验证](pi-sdk-1.5.0-upgrade.md)，包含统一版本图、JSON Schema 校验与大参数流式调用、真实 1.3.0 会话升级、codemode 与宿主边界回归。

2026-10-22：[Workbench 开关动效修复与验证](workbench-motion-2026-10-22.md)，含 30 项原生检查、逐帧宽度与四种布局截图；shell 视觉套件现包含工作台开关断言，共 77 项通过。

2026-10-21：[main 整合记录](main-consolidation-2026-10-21.md)汇总全部分支、两个工作树与历史 stash 的保全、冲突裁定及本次组合验收。

本页汇总架构治理与产品验证入口。治理工作流默认生成唯一 `.cache/verification/<run-id>/`，成功/失败均保留 manifest、SHA、日志及数据库；历史 `results/` 只由明确归档操作写入。部分历史产品脚本仍写固定结果，其范围见各行说明。

2026-10-28 复杂度治理统一证据政策：日常运行只写唯一 `.cache/verification/<run-id>/`，不提交；当前已跟踪 `results/` 是保留的历史档案，不因 ignore 规则而失效。新增长期结论写普通验证文档并引用完整运行的来源与 SHA。CI artifact 默认只保留 14 天，需要长期原物时须先落实归档位置；历史裁剪档案不宣称原物仍完整。不得用新跑结果覆盖旧档案，也不得在未核对引用、唯一性和保全落点时批量取消跟踪。

2026-10-20 上游 0.15.3 升级收口由 Codex 直接实施：[修改、验收与保留边界](../dependencies/upgrade-closeout-2026-10-20.md)。原始规划和两轮审计保持历史；[机器结果](results/upgrade-2026-10-18.json)自动采集当前 Git、锁图变化、33 项门禁和原生验证。随后批准的[延期项完整实施](../dependencies/upgrade-followup-2026-10-20.md)已补充工具身份、计量语义、独立压缩阈值与 PDF 日志治理，全部适用门禁重新执行。部分采集写独立 partial 文件，不能作最终验收。

2026-10-13 规划收敛：本页维护验证方法与历史覆盖，不承担独立待办。当前关键路径验收为[价值裁定与执行队列](../process/implementation-value-register-2026-10-13.md)的 R03，发布与实机范围由 C01/L01–L15 约束；历史未测事实继续保留。

2026-10-14 R01–R07 实施使用[事先失败矩阵](implementation-r01-r07-failure-matrix-2026-10-14.md)，[本地验收与结论产物](results/implementation-r01-r07-2026-10-14/README.md)已收口。七个工作包及文件链接浏览器回归通过，生产 Windows 桌面 27 项通过；当前状态统一维护在价值裁定台账。签名、其他平台和外部账号范围继续保留 NOT RUN。

2026-10-14 C02 已按[日历/工作项性能失败矩阵](c02-planning-performance-failure-matrix-2026-10-14.md)收口：共享投影 17、生产 WebUI 20、甘特回归 14 项浏览器场景通过。同机样本的单改读取 4→1，范围查询未引入；[前后测量与验收证据](results/c02-planning-performance-2026-10-14/README.md)单独保存，原 R01–R07 结果保持历史摘要。

2026-10-15 Craft 0.15.0 / 0.15.1 非 UI 吸收已完成：新增 33 项核心、编排、Windows 原生浏览器及实际组件流程通过，静态门禁和 Electron/WebUI/Viewer 构建通过；全量旧测试仍有失败，逐项复核与未测范围见[实施记录](upstream-0.15-non-ui-implementation-2026-10-15.md)及[机器结果](results/upstream-0.15-non-ui-2026-10-15.json)。现有视觉体系和 Pi 1.2.0 保留。

2026-10-16 数据源激活续接竞态已修复：[根因、修改与验证记录](source-activation-settlement-fix-2026-10-16.md)及[先行失败矩阵](source-activation-settlement-failure-matrix-2026-10-16.md)。12 个真实 Pi/SQLite/数据源端到端场景通过，覆盖迟到结算恢复、未知副作用保护及可见失败。

2026-10-19 Pi 中断与跨会话投递修复：[实现与验证记录](pi-interruption-recovery-implementation.md)及[先行失败矩阵](pi-interruption-recovery-failure-matrix.md)。21 项专项验收通过，覆盖持久化接收回执、迟到 T2、精确回执核对、仅模型中断续用及退出诊断；安装部署和原始原生退出触发因素仍保留为未验证范围。

## 档案裁剪

2026-10-13 对所有 `results/` 归档做了一次体积裁剪：删除 trace.zip、录屏（webm）、截图（png）、运行数据库（db/sqlite）与 gz，并删除依赖这些图片的 5 个 HTML 画廊。`docs/assets/**` 是根 README 的主视觉素材，不在此列。裁剪后 `docs/` 由约 297 MB 降到约 73 MB。

保留下来的是每份归档的**结论层**：`manifest.json`、`SHA256SUMS`、JSON/日志结果与 README。因此：

- `manifest.json` 与 `SHA256SUMS` 仍记录被删产物的路径与 SHA-256，可核对“当时存在过什么”；
- `scripts/verification/verification-artifacts.ts --verify=<目录>` **对已裁剪的归档不再适用**（它会断言全部登记产物存在）。需要可校验的完整运行请重跑对应工作流，它会把全部产物写入新的 `.cache/verification/<run-id>/`；
- 之后的归档同样只保留结论层：媒体默认留在 `.cache/`（已被忽略），需要长期留存时再显式归档。

被删除的媒体都可以重跑再生：trace/录屏/截图来自各验证工作流自身（`test:shell-visual`、`test:theme-*`、`test:markdown-popout`、各 `scripts/verification/*-workflow.ts`），`db/gz` 是工作流运行时数据库与压缩中间产物。

## 架构与代码治理

Run 观测的当前记录：[首轮实施与口径](run-observability-implementation-2026-10-14.md)、[先行失败矩阵](run-observability-failure-matrix.md)。R01–R07 的实现与验收按下方专项入口维护。

当前证据：[审计收口归档](results/governance-closeout-2026-10-11/README.md)，[初次 G3–G8 快照](results/governance-completion-2026-10-11/README.md)。当前裁定：[完整实施台账](../process/governance-completion-2026-10-11.md)；先写的[失败矩阵](governance-completion-failure-matrix.md)；基线与前两轮冻结证据保持原 SHA。

| 命令 | 实际验证 | 结果口径 |
| --- | --- | --- |
| `bun run validate:full` | 13 workspace 类型/全库 lint、配置/文档工具、身份/i18n/Runtime/资源与完整既有回归 | workspace 6,285 pass、14 skip；CI 子集 87 次执行另计，Python 文档工具 24 项另计 |
| `bun run test:critical` | 六组既有关键回归及当前 registry 的生产/故障/门禁工作流 | 原收口为21工作流及243项既有测试；本轮受影响的主题专项、Windows 原生和 markdown-popout 共481场景通过，未重跑整条聚合链。每个manifest要求非零场景、必要产物与SHA；聚合项数不是测试数 |
| `bun run test:native-client` | 共同 Pi/worker 构建、真实 Electron main/preload/renderer、与 Web 同场景 loopback provider | 权限前后真实写入、SubmitPlan/继续、取消、草稿/语言/workspace/重连/预览/截图；主进程 fatal/cause/有界退出；SQLite 事实 |
| `bun run build:smoke` | 五个生产 bundler + 移出源码树的 server/必要资源缺失/离线 boot/RPC/生产 Pi | 14 项聚合检查；独立 Pi 子工作流 6 场景，完整 SHA；不代替签名安装器 |
| `bun run test:clean-install` | 独立 checkout、空缓存、必要 patch 移除失败、frozen install、共同 runtime 构建 | 4 个真实场景；负例后删除部分安装，正例仍从空缓存/无 node_modules 起步 |
| `bun run test:container` | Docker 真正 build/run/离线 boot/RPC，清理自己的实例 | Linux CI 接线已实现；本机 Colima VZ 不支持硬件虚拟化，未宣称镜像通过 |
| `bun run scripts/performance/run.ts --skip-build --output=<unique.json>` | 生产 WebUI + 真实 WS/SessionManager，100/1,000/5,000 条消息、24 个 backend history、60 秒 soak | 同机三次完整采样，原预算不变；离线合成负载，frame proxy/RSS 样本限度保留 |
| `bun run bundle:report --check` | 当前 staged main、renderer 初始 HTML 引用图、Pi bundle | main 21,500,000 B / renderer 4,800,000 B 硬预算保持；延迟 App 不等于总 JS 同幅减少 |

`check:boundaries`、`check:cycles`、`check:rpc-contracts`、`check:distribution`、严格 `identity:check` 已进入 `lint`/验证链。新根借用、相对/barrel 绕行、第二 config writer、新或变化的值循环、未分类身份和分发输入缺失均失败。归档保留原 manifest 和选取/排除映射，不公开临时 credential store、浏览器 profile、node_modules 或个人虚拟机配置。

## 产品验证入口

本轮上游 0.15.3 与依赖升级的当前审查状态见[第二轮复核](upgrade-2026-10-19-review-2.md)：尚未验收通过，以下历史通过记录不能替代最终工作树验收。

| 范围 | 入口 | 用途 |
| --- | --- | --- |
| Craft 0.15 非 UI 吸收 | `bun run test:upstream-015` · [事先失败矩阵](upstream-0.15-non-ui-failure-matrix-2026-10-15.md) · [实施与验收](upstream-0.15-non-ui-implementation-2026-10-15.md) | 33 项流程，覆盖项目记忆/MCP、凭据/OAuth、Task、隐藏浏览器与持久化隐私、附件与取消；静态门禁和构建通过，保留旧测试失败限制。 |
| 上游 0.15.3 与依赖升级 | [失败矩阵](upgrade-2026-10-18-failure-matrix.md) · [实施记录](upgrade-2026-10-18-implementation.md) · [首轮复核](upgrade-2026-10-19-review.md) · [第二轮复核](upgrade-2026-10-19-review-2.md) · [机器结果](results/upgrade-2026-10-18.json) | 依赖整体升级与本轮修订的定向验收：HEIC 转码/尺寸预检、端点归一化与用户模型、Chat Starters、Pi 运行时（切模型/畸形工具/取消/重试/逐模型上限）、MCP stdio+HTTP+OAuth、用量账本请求级对账、随包 PDF 工具、编辑器 IME/Markdown 往返、会话信息长列表滚动、日历拖拽。工作流经 `scripts/critical-scenarios.ts` 登记；四项产品缺陷（工具名回退、MCP 401 分类、失败重试零计费行、pypdf 噪声日志）已记录未修改；`koffi`/`sharp` 正式打包暂存仍未验证。 |
| 日历 / 工作项共享投影 | `bun run test:planning-collection` · `bun run test:planning-performance` · [失败矩阵](c02-planning-performance-failure-matrix-2026-10-14.md) | React 竞态、跨工作区、重连、退订与日历语义；生产 WebUI + 真实 WS 的重复读取/广播计数及现行预算。 |
| 主题治理 W1 | `bun run test:theme-foundation` · [事先失败矩阵](theme-foundation-failure-matrix-2026-10-12.md) · [首批前后证据](results/theme-foundation-w1-2026-10-12/README.md) · [当前验收](results/theme-governance-w2-w5-2026-10-12/README.md) | 首批101场景保持冻结；当前扩展为115/115，覆盖真实 WebUI/WS/watcher 与图片故障恢复。 |
| 对话 / 行为预览卡片 | `bun run test:markdown-popout` · [失败矩阵](markdown-popout-card-failure-matrix-2026-10-12.md) · [前后证据](results/markdown-popout-card-2026-10-12/README.md) | 恢复卡片和Markdown源码路径；18个浏览器场景通过，接入critical registry；正式包未验收。 |
| 主题引擎 / 前端视觉 | [治理方案与当前台账](../archive/theme-engine-frontend-governance-plan-2026-10-12.md) · [原始审计](results/frontend-theme-visual-audit-2026-10-12/README.md) · [W2–W5 验收](results/theme-governance-w2-w5-2026-10-12/README.md) | W1–W5 工程实现、本机481场景通过；三平台正式包、实机及长会话性能仍 open。 |
| 桌面外壳视觉微调 | `bun run test:shell-visual` · `bun run test:theme-startup` · [事先失败矩阵](frontend-shell-polish-failure-matrix-2026-10-12.md) · [前后对照与验收](results/frontend-shell-polish-2026-10-12/README.md) | 真实 Electron 44、启动故障 12、跨入口角色回归 76 项通过；Windows 原生圆角合成仍待实机。 |
| main 集成前门禁 | [历史日志恢复与验收](main-integration-2026-10-12.md) | 原 SHA 匹配的两份日志纳入 Git，撤销缺失例外；docs / identity 和 6 项扫描器场景通过。 |
| 侧栏按钮与样式过渡 | `bun run test:shell-visual` · [事先失败矩阵](sidebar-style-transition-failure-matrix-2026-10-12.md) · [截图/录屏与验收](results/sidebar-style-transition-2026-10-12/README.md) | 原生 64、角色回归 76 项通过；两态共享紧凑间距，整组上移恢复顶线，保留原按钮与焦点。 |
| 侧栏提示标签残留 | `bun run test:shell-visual` · [事先失败矩阵](sidebar-tooltip-residue-failure-matrix-2026-10-13.md) · [前后证据与验收](results/sidebar-tooltip-residue-2026-10-13/README.md) | 收起瞬间不再挂载提示：修复前 5 个残留标签、修复后逐帧 0；68/68 场景通过。 |
| 日历 / Gantt | [实现验证脚本](../../scripts/verification/calendar-gantt-verification.mjs) · [诊断探针](../../scripts/verification/calendar-gantt-probe.mjs) | 在开发服务器中检查生产视图，诊断缺少的 mock API；结果位于 [`results/`](./results)。 |
| 动效 | [动效实施验证](../../scripts/verification/motion-verification.mjs) · [审计探针](../../scripts/verification/motion-audit-probes.mjs) · [扫描清单生成器](../../scripts/verification/motion-audit-inventory.mjs) | 覆盖真实 Playground 组件、启动页和滚动行为。 |
| 对话框页脚 | [间距验证脚本](../../scripts/verification/dialog-footer-spacing.mjs) | 用真实弹窗测量取消/确认按钮的像素间距，并扫描全部 `DialogFooter` 调用点；结果位于 [`results/`](./results)。 |
| 打包客户端 | [结构验证](../../scripts/verification/packaged-client-verification.mjs) · [启动 smoke](../../scripts/verification/packaged-client-smoke.mjs) · [Files 面板（打包产物）](../../scripts/verification/files-panel-packaged-workflow.ts) | 验证平台包内容与启动行为；macOS 和 Windows 各自保存结果。 |
| Pi SDK 1.0.0 升级 | [评估与复现](../archive/pi-sdk-1.0.0-upgrade-assessment.md) · [验证证据](./results/pi-sdk-1.0.0-upgrade.json) | 依赖版本、真实 SDK/bundle smoke、全仓检查与生产构建；保留首次两项超时及完整工作区复测。日志位于 `.cache/pi-sdk-v1.0.0/`。 |
| 日历原型 | [交互检查](../../scripts/verification/calendar-placement-demo-check.mjs) · [原型页面](../prototypes/calendar-untimed-placement-demo.html) | 检查独立的侧栏原型行为。 |

## 逐项验收记录

每个特性成对出现：先在产品代码修改**前**写下失败场景（failure matrix），再记录实测验收。`check:docs` 校验已链接文件存在；它不判断场景是否执行，因此“流程已写、结果未归档”一类状态仍需按 manifest 判读。

| 特性 | 失败场景（先写） | 验收记录 | 状态 |
| --- | --- | --- | --- |
| AI 设置结构（连接 → 会话 → 高级） | [失败矩阵](./ai-settings-structure-failure-matrix.md) | [验收](./ai-settings-structure.md) | 已实施 |
| AI 设置与脚本运行时 | [失败矩阵](./ai-settings-runtime-failure-matrix.md) | [验收](./ai-settings-runtime-refinement.md) | 已实施 |
| 内置 Default 主题替换 | [失败矩阵](./default-theme-application-failure-matrix.md) | [验收](./default-theme-application.md) | 已实施（macOS x64，未签名本地构建） |
| Default 紫色与 New Session 表面 | [失败矩阵](./default-purple-sidebar-failure-matrix.md) | [验收](./default-purple-sidebar.md) | 已实施 |
| 侧栏提示标签残留 | [失败矩阵](./sidebar-tooltip-residue-failure-matrix-2026-10-13.md) | [验收](./results/sidebar-tooltip-residue-2026-10-13/README.md) | 已实施（真实 Electron，68/68 场景） |
| Twilight / Gantt / 安装器细化 | [失败矩阵](./ui-refinement-failure-matrix.md) | [结果目录](./results/ui-refinement/)（25 个文件：Gantt 四主题截图、安装器六态帧、`browser.json`） | 已记录；无单独验收文档 |
| Windows 安装器皮肤 | — | [验收清单](./installer-skin-refinement.md) | **流程已写；`results/` 中无对应结果文件** |

## 全项目动效审视

日期：2026-09-21。源码基线：`f2f5ef74`，同时审视当时工作区；这是一份已归档的实施记录。

| 交付物 | 用途 | 状态 |
| --- | --- | --- |
| [完整审计](./motion-audit.md) | 覆盖地图、确定问题、设计差异、待实测风险、保留项 | 完成源码审视与指定隔离验证 |
| [统一动效规则建议](./motion-specification.md) | 全项目共享语义、参数、状态与生命周期契约 | 已作为实施基线落地 |
| [验收矩阵](./motion-validation.md) | 每条主要操作链路的正常、逆向、打断、无障碍与性能验收 | 部分关闭；P 项见实施状态第 9 节 |
| [实施状态](./motion-implementation-status.md) | M01–M16、V01–V08、新增机会的逐项状态、文件与验证结果 | 实施完成；遗留项已列出 |
| [实施验证脚本](../../scripts/verification/motion-verification.mjs) | 真实组件（Playground）在真实浏览器中的 18 项行为检查 | 18/18 通过，结果见 [验证结果](./results/motion-verification-results.json) |
| [扫描清单](./results/motion-audit-inventory.json) | 每个界面文件及动效候选行号，可追溯覆盖范围 | 已生成；命中不等于缺陷 |
| [隔离验证结果](./results/motion-audit-probes.json) | 启动 HTML 与平滑滚动的浏览器观测 | 已运行（M02 已修复，结论由实施验证脚本继续覆盖） |

范围是整个项目，不限定首批组件。实施阶段的源码改动见[实施状态](./motion-implementation-status.md)第 1 节摘要；仓库内已有的插件相关未提交修改未被触碰。

建议依赖顺序：验收环境对齐 → 减弱动态与交互生命周期 → 主布局和导航 → 会话/输入/状态 → 预览/标注/拖拽 → 参数收敛及全链路回归。该顺序已在实施中遵循。

复现扫描（PowerShell，在仓库根目录）：

```powershell
$auditCommit = git rev-parse --short HEAD
rg --files apps packages docs | node scripts/verification/motion-audit-inventory.mjs $auditCommit
```

复现隔离浏览器验证（使用已安装的 Edge，不下载浏览器）：

```powershell
$env:MOTION_AUDIT_BROWSER = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node scripts/verification/motion-audit-probes.mjs
```

复现实施验证（需要渲染层开发服务器）：

```powershell
bun run electron:dev
node scripts/verification/motion-verification.mjs http://localhost:5173
```

现有单元测试基线（含本轮新增契约）：

```powershell
bun test ./packages/ui/src/lib/__tests__/motion.test.ts ./packages/ui/src/components/annotations/__tests__/island-motion.test.ts
```

结果为 8 个测试通过、0 失败。它们验证参数与计算函数，不代表动效体验或全部应用验收通过。

## 对话框页脚间距

确认类弹窗的取消/确认按钮只靠 `DialogFooter` 上的 `gap-2` 分隔。调用点若把它覆盖成 `sm:gap-0`，从 40rem 起（也就是任何桌面窗口）两个按钮就会贴在一起——类型检查、lint、挂载都不报错，只有真正排版后的浏览器能看出来。

```powershell
# 完整验证（自行启动渲染层开发服务器与浏览器）
node scripts/verification/dialog-footer-spacing.mjs

# 复用已在运行的开发服务器 / 浏览器
node scripts/verification/dialog-footer-spacing.mjs --base http://localhost:5173 --cdp http://127.0.0.1:9222

# 只做调用点静态扫描（无浏览器环境）
node scripts/verification/dialog-footer-spacing.mjs --static-only
```

脚本经开发服务器加载[探针模块](../../apps/electron/src/renderer/playground/probes/dialog-footer-probe.tsx)（只被该脚本加载，不进入任何构建入口），逐个挂载真实弹窗：删除会话（重放主进程转发的 `auth:showDeleteSessionConfirmation` 载荷）、退出登录、删除页面、重置确认、新建项目、发送资源。每个弹窗在 1280px 与 420px 两个宽度下测量相邻按钮的盒间距（期望值取自页面根字号：`gap-2` = 0.5rem，本应用根字号 15px 时为 7.5px）、断言页脚方向（行 / 列反向）、并校验“删除”按钮仍向主进程返回索引 1。截图与 JSON 结果写入 `results/`。

最近一次运行（2026-10-03，Edge + Playwright）：修复前 10/17 通过——六个弹窗在桌面宽度全部测得 0.00px（手机宽度不受 `sm:` 覆盖影响，因此通过），另有 5 个调用点被静态扫描命中；修复后 [17/17 通过](./results/dialog-footer-spacing-after.json)，每个按钮对均为 7.50px。`-before` 结果是在同一棵代码树上把 `className="gap-2 sm:gap-0"` 临时加回五个调用点后录制的，用来证明这套检查确实能发现该缺陷；`-after` 即当前代码。当时的“删除会话”对比图与逐张截图已于 2026-10-13 裁剪（见[档案裁剪](#档案裁剪)），两组 `dialog-footer-spacing-before.json` / `-after.json` 仍保留全部测量值。

## 打包客户端校验

打包产物由两个只读脚本校验，各自写出独立结果文件：macOS 沿用历史文件名，Windows 加 `-win` 后缀，互不覆盖。两者都接受 `--arch=x64|arm64`、`--grace=毫秒`。

```powershell
# Windows
powershell -ExecutionPolicy Bypass -File apps\electron\scripts\build-win.ps1
node scripts/verification/packaged-client-verification.mjs --arch=x64
node scripts/verification/packaged-client-smoke.mjs
```

```bash
# macOS
bash apps/electron/scripts/build-dmg.sh x64
node scripts/verification/packaged-client-verification.mjs --arch=x64
node scripts/verification/packaged-client-smoke.mjs --arch=x64
```

`packaged-client-verification.mjs` 只读取打包产物：版本与 `phaneris.identity.json` 一致（macOS 读 bundle 的 Info.plist，Windows 读 exe 的 VERSIONINFO 与包内 `package.json`）、asar 保持关闭且 bun/ripgrep/文档工具/WhatsApp worker/node-pty 等资源位于包外、主程序架构正确、renderer 已打包且不带 sourcemap。深链 scheme 只在 macOS 断言——Windows 的注册表项由安装器写入，属于安装后检查，不在只读校验范围内。

`packaged-client-smoke.mjs` 用一次性空数据根目录（`PHANERIS_CONFIG_DIR`，见 `packages/shared/src/config/paths.ts`）直接启动打包产物并观察 25 秒：断言进程不崩、Chromium 拉起了 renderer/helper、无致命输出、首次运行初始化写出了 app 级 `config.json`（只有这一项能区分“跑起来了”和“弹了错误窗口”：入口缺失时 Electron 依然存活、照样拉起 helper、照样创建 userData 目录），结束时清掉全部残留进程与临时目录，机器上的真实数据目录不受影响。之所以不用真实数据目录里的 `config.json` 作判据：本仓库所有 `config.json` 写入都以“配置缺失或数据变更”为条件（`config/storage.ts` 的 `saveConfig` 调用点），遇到健康配置就不写，判据会随机器数据状态时灵时不灵，也无法重复运行。结果分别写入 `results/packaged-client-verification.json` / `-win.json` 与 `results/packaged-client-smoke.json` / `-win.json`。运行日志保存在被忽略的 `.cache/verification/`。

`files-panel-packaged-workflow.ts` 更进一步：用 Playwright 驱动打包产物本体（真实主进程 / preload / renderer 构建 / 磁盘上的会话目录 / 一次性 profile），断言 Files 工作台打开、三个整合视图（Browse / Artifacts / Changed）按当前语言解析出标签、Browse 读到工作目录的真实文件树。`--app` 传平台产物目录，可执行文件按平台解析（`Phaneris.exe` 与 `Contents/MacOS/Phaneris`）；产物与截图写入 `--output`（默认 `.verify/files-panel-packaged`，该目录已在 `.gitignore` 内）。

```powershell
# Windows
bun run scripts/verification/files-panel-packaged-workflow.ts `
  --app="$PWD/apps/electron/release/win-unpacked"
```

```bash
# macOS
bun run scripts/verification/files-panel-packaged-workflow.ts \
  --app="$PWD/apps/electron/release/mac/Phaneris.app"
```

## 会话决策专项

[实施与验收](session-decisions.md) 记录配置页统计移除、Run → Decisions、会话归属、实际应用与账本口径，以及可重复的会话／浏览器／隔离 Electron 客户端流程。对应 [实现前失败矩阵](decision-run-failure-matrix.md) 与 [结果证据](results/session-decisions/)；不覆盖或安装既有发布产物。

## 主题系统治理

规划为[主题引擎与前端治理](../archive/theme-engine-frontend-governance-plan-2026-10-12.md)，实施前[失败矩阵](theme-contract-failure-matrix-2026-10-12.md)，当前[生成契约](../design/theme-contract.generated.md)与[宿主/回滚](../design/theme-hosts-and-rollout.md)。

当前[481 场景验收与选取证据](results/theme-governance-w2-w5-2026-10-12/README.md)；同一目录下的交互设计对照画廊及其截图已于 2026-10-13 裁剪（见[档案裁剪](#档案裁剪)）。三平台正式包、实机和长会话性能保持 open。

`test:theme-foundation` 验真实 WebUI/WS、偏好、watcher、图片、焦点和阴影；`test:theme-contract` 验四入口、值与高亮；`test:theme-roles` / `test:theme-domains` 验真实控件和功能面；`test:theme-browser-host` / `test:theme-login` 验外围入口；`test:theme-design` 产出参数对照；`test:theme-governance` 验真实门禁 mutation。上述工作流接入 critical registry。`test:theme-native` 另外构建并启动真实 Electron 主进程、preload、BrowserViews 和 renderer，验证实际 Chromium 200% zoom 与私有主题投递边界；三平台 CI 分别保存产物。

复跑默认写入独立 `.cache/verification/`，不覆盖历史档案或打包客户端结果。历史缺失日志的[精确例外](../../scripts/doc-artifact-exceptions.json)只保留缺口，不能代替该次验收证据。
