# Phaneris 性能优化实施与验收记录

2026-12-15 · Windows x64 · 本地基准提交 `ed2a48db3b232a17bb6a1811c3d7d894d4cb8b9d` · [设计方案](./phaneris-architecture-performance-plan-2026-12-15.md) · [样本与构建标识](./phaneris-architecture-performance-results-2026-12-15.json)

## 结论

**项目记忆读取回调与密集工具记录折叠在指定数据集上的 P95 已超过百倍。项目整体尚未达到百倍验收条件。** 当前结果限于本地合成负载。没有把相互嵌套的函数和回调收益相加，也没有将外部模型、网络和用户等待时间算进本地倍率。

最直接的变化是减少长对话访问项目记忆时的停顿。2,400 条消息中，读取包含文件与来源校验的真实项目记忆，普通输入的 P95 从约 599 ms 降至 3.92 ms，委派续接从约 627 ms 降至 2.80 ms。Run 的 1,200 次请求摘要中位耗时从 844.15 ms 降到 21.24 ms，达到设计稿的 50 ms 目标。

## 同进程配对对照

下表单位为毫秒。倍率为旧版 P95 除以新版 P95，区间为按整个进程分组重采样的 95% 区间。各行独立计算。前两行包含后面的来源查询，执行引擎也不同。

| 计时边界及规模 | 旧 P95 | 新 P95 | 倍率 | 倍率区间 |
| --- | ---: | ---: | ---: | ---: |
| 项目记忆 read 回调，普通输入，2,400 条 | 599.286 | 3.924 | 152.7× | 135.0–204.9× |
| 同一回调，委派续接，2,400 条 | 627.210 | 2.805 | 223.6× | 165.2–290.5× |
| 仅查原委派，无委派，2,400 条 | 1,006.990 | 0.191 | 5,275× | 3,820–6,501× |
| 仅查原委派，靠近末尾，2,400 条 | 999.161 | 1.567 | 637.5× | 486.3–693.4× |
| 单轮 4,000 条工具记录的折叠计算 | 451.442 | 1.782 | 253.3× | 177.8–310.2× |
| 20,000 条消息中定位 200 次流式事件输入，含首次建表 | 326.716 | 7.416 | 44.1× | 33.0–56.1× |
| Run 生成 1,200 次请求的上下文摘要 | 1,220.573 | 41.927 | 29.1× | 27.9–35.3× |

- 每组比较在同一个进程内交替运行旧版和新版，预热两轮后取 10 对样本，共 10 个独立进程。各列按 100 个样本的最近秩计算。固定种子 1215，重采样 4,000 次。机器是 i5-1340P，16 个逻辑处理器，16,836,726,784 字节物理内存。采样期间也有其他验证进程，区间只体现本次分组波动。
- 回调由 Bun 1.4.5 执行。[旧回调参照](../scripts/performance/project-reader-reference.ts)复现该提交的委派、权限上下文、项目读取及来源组装。[新回调](../packages/server-core/src/sessions/project-memory-reader.ts)直接供 SessionManager 和工作流共用。两边各读同一个临时项目 MEMORY.md，`maxChars=2000`。除独立生成的 `readAt` 外，逐字段比对全部返回值。另测撤销委派、跨项目拒绝、最近 8 条有效工具观察、维护任务有效期与过期拒绝。未包含 Agent 初始化、模型、IPC 或用户点击。
- 纯计算对照通过 `git show` 读取基准实现，运行于 Electron 45.6.1 的 Node 模式。每组都检查完整详情和变体数据，包括重复 ID、图片、工具参数、哈希及缺失计量。首次命中委派的短路径也保留在 JSON 的 `hot.summary.first`，此类微秒级值不用于估算用户等待。新版首次取最后一个请求各分类的详情，P50 / P95 为 0.041 / 0.3235 ms，未计 React 绘制。各组校验同一代码包哈希，恢复采样后重汇总文件逐字节一致。

## 关键架构变更

| 位置 | 已落地的改变 | 功能保护 |
| --- | --- | --- |
| [输入来源](../packages/server-core/src/runtime-adapters/input-lineage.ts)及[宿主](../packages/server-core/src/sessions/SessionManager.ts) | 对一次查找最多建一张来源表。流式事件按当前输入 ID 数组和消息引用定位，追加时只处理新消息 | 按原对话顺序选取。继续检查当前来源和维护任务状态。保留 50 ms 合并、末段刷出、取消、重试和权限路径 |
| [文件与会话 RPC](../packages/server-core/src/handlers/rpc/sessions.ts) | 已知会话 ID 时直接取所属工作区与目录，取消列表构造和排序。文件、Artifact、草稿及消息接入仍分别校验 | 工作区与根目录在使用点判断。无 ID 的全局冲突查找保持原逻辑 |
| [Run 历史](../packages/ui/src/components/trajectory/trajectory-context-history.ts)及[折叠](../packages/ui/src/components/trajectory/trajectory-layout.ts) | 每个类别保存一个追加列表，各请求只保存截止位置与工具覆盖项。总览、详情共享同一不可变快照的摘要，选中后才展开数组。每轮折叠只过滤一次 | 重复 ID 回原差异算法。保留用量归因、未知项、审计详情。聊天只复用输入未变的用户消息组件 |
| [启动与草稿](../apps/electron/src/renderer/App.tsx) | 最多两个工作区并行读头，原序激活。预取已确认工作区的可见深链接。RTK 发现异步合并。旧草稿索引只读一次排除缺项 | 写入租约与恢复按原序处理。迁移前重读及备份，保留本地编辑，忽略过时读取。工具端同步入口保留 |
| [文件树](../packages/server-core/src/handlers/rpc/session-directory.ts)与[界面订阅](../apps/electron/src/renderer/lib/use-session-file-tree.ts) | 文件 I/O 同时最多 8 项，合并同会话、同范围、同根的在途请求。已知内容变化只刷新受影响分支，展开目录不再重复订阅 | 重命名、未知路径、监听失败和普通重新读取走完整扫描。结果按请求次序及根目录校验，保留隐藏规则、排序与空目录语义 |
| [历史窗口](../packages/server-core/src/sessions/session-history-page.ts)及[恢复](../packages/server-core/src/runtime-adapters/session-input-recovery.ts) | 请求更早页才建消息定位表。相同修订下复用一次同步恢复读取。没有候选输入时省去多余扫描 | 校验游标，按连接和 SQLite 本地写入及外部提交使摘要失效。Host 继续决定队列消费和回执。用量副本与私有摘要隔离 |

未改变模型选择、上下文长度、数据库格式、产品文件格式、RPC 载荷或发布配置。同步两条已有 RTK 排除项通道的检查清单，并更新验证夹具与两处等值层级变量。未降低性能预算或放宽视觉规则。

## 端到端与恢复

### Web 与本地渲染

| 运行 | 首次导航 | 最慢首次打开 | 最慢热切换 | 输入到两帧，最慢 | 首段到两帧 | 通过预算 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 初始构建 | 4,098 ms | 603 ms | 649 ms | 71 ms | 343 ms | 6 / 7 |
| 中间构建 | 5,169 ms | 1,034 ms | 742 ms | 105 ms | 653 ms | 6 / 7 |
| 本轮重新构建 | 1,476 ms | 279 ms | 213 ms | 47 ms | 149 ms | 7 / 7 |
| 现有上限 | 3,000 ms | 3,000 ms | 2,000 ms | 250 ms | 1,500 ms | |

- 24 个会话，首次打开 100、1,000、5,000 条消息分别为 164、180、279 ms。最后一轮采样的渲染堆为 66,041,852 B，后端 RSS 为 190,390,272 B。首段可见后仍持续输出，200 个增量的完成帧约为 4,597 ms。复制最终回复与搜索末条消息均成功。
- 历史专项的四个 2,400 条消息样本，从搜索到目标进入视口并绘制两帧分别为 174、239、241、157 ms，均挂载 13 条回复。接收数据仍达约 2.23–3.94 MB。尚无证据支持引入另一套搜索协议与持久化索引。
- 200 轮完整挂载压力测试前一次首次绘制 33,225 ms、滚动和追加帧 P95 为 50.1 和 134.9 ms，三项超限。复测首次绘制 4,353 ms，两类帧 P95 均为 16.7 ms，5 项通过。助手任务热查询与控制各 60 次，P95 为 0.825 和 2.096 ms。规划性能工作流通过 21 项。
- **以上都是独立运行的观测。** 机器负载和进程状态发生过明显变化。仅服务器 bootstrap 就有 2,121、3,364 和 81 ms 的差异。早期两轮只记录入口文件时间和字节，最后一次完整 Web 构建记录 559 个文件哈希。最新宿主改动后另跑一次冒烟测试，7 项通过。样本数量、旧构建身份和环境条件不足以推断 UI 的因果倍率。

### 同一历史的三种存储状态

[会话压力工作流](../scripts/verification/session-performance-workflow.ts)生成 42 轮对话、126 条消息、420 条运行时事件和 42 条用量记录。每次重开 Runtime 和 SessionManager，文件页与已提交页各取 5 次，另测移除最后回复的恢复。操作系统文件缓存未强制清空。

| 情况 | 最后一次套件中的结果 | 处理决定 |
| --- | --- | --- |
| 仅产品文件 | 首页 60 条，宿主不加载完整历史。首读中位数 2.16 ms | 继续用文件倒读，校验签名与窗口游标 |
| 存在已提交的执行记录 | 首页同为 60 条，首读中位数 3.92 ms。适配层完整事件查询 1 次，含存在性探测共 421 行，用量查询 1 次 | 只读对照中消息、未读与边界相同，用量不一致。继续走 Host 恢复 |
| 产品文件缺最后一条回复 | Host 恢复后逐轮检查用户、工具与回复内容，126 条消息唯一且完整 | 文件窗口与恢复窗口不同，保留恢复与重放判断 |

文件页前两轮中位数为 5.95、11.68 ms，已提交页为 20.52、15.69 ms。负载差异使这些数字只适合诊断。最新一轮同修订内连续 100 次读取，用量重算与复用摘要的中位总耗时分别为 5.26、0.835 ms，完整上下文取游标与专用查询分别为 9.57、0.250 ms。该检测不统计所有内部 SQL，也不代表首次恢复提速比例。

### 1,000 会话的扩展验证

另建一个工作区，含 1,000 个会话。目标会话中 800 轮有真实本地提交的用户、工具和模型记录，合计 2,400 条消息、8,000 条执行事件、800 条用量记录。每次重开都检查会话总数、每条内容和顺序、页间去重、过期游标拒绝。最后一次故意保存缺少最后回复的产品文件，恢复后 2,400 条消息全部一致。此处使用离线固定响应。

- 11 次加载元数据的中位数为 113.32 ms。文件窗口路径 5 次首读中位数 19.11 ms，有执行记录的路径 5 次首读中位数 44.10 ms。计时从宿主读取开始，未包含 UI 与网络。
- 每次有执行记录的恢复，适配层解码完整历史 1 次，另读存在性探测 1 行。连续 100 次同版本的用量重算与摘要复用中位总耗时分别为 125.54、1.30 ms，完整上下文取游标与专用游标查询分别为 226.47、0.348 ms。只有 6 组同顺序重复，不能视为正式 P95 对照。
- 文件读结果与恢复读结果的用量仍不同。带执行记录时当前代价仍与历史规模有关。优化后保留这一成本，避免用文件尾页替代账本事实。

<details>
<summary>扩展验证的 11 次独立读数</summary>

“全部页”从请求第一页开始计时，包含第一页。元数据计时单列。事件行数统计适配层调用。

| 状态 | 元数据 ms | 首页 ms | 全部页 ms | 事件行数 |
| --- | ---: | ---: | ---: | ---: |
| 产品文件 | 125.03 | 9.77 | 51.22 | 0 |
| 有执行记录 | 116.08 | 122.94 | 124.58 | 8001 |
| 产品文件 | 89.36 | 5.97 | 30.78 | 0 |
| 有执行记录 | 105.81 | 34.50 | 35.44 | 8001 |
| 产品文件 | 109.97 | 22.63 | 59.35 | 0 |
| 有执行记录 | 118.26 | 44.10 | 45.79 | 8001 |
| 产品文件 | 109.22 | 19.18 | 50.13 | 0 |
| 有执行记录 | 108.30 | 35.99 | 37.02 | 8001 |
| 产品文件 | 113.32 | 19.11 | 50.17 | 0 |
| 有执行记录 | 123.60 | 44.25 | 45.33 | 8001 |
| 缺失末条回复 | 164.85 | 68.34 | 69.36 | 8001 |

</details>

## 验证记录

| 入口 | 状态与证据 |
| --- | --- |
| `bun run test` | 最终全仓 6,421 项通过、7 项跳过、0 项失败。早先消息网关在高负载下有两项超时，隔离、整包及后续全仓复测通过 |
| `typecheck:all`、`lint:workspace` | 通过。最终工具脚本、Web、Viewer、CLI、Electron 和各包均通过类型检查。工作区 lint 扫描 2,933 个文件，保留已登记的 24 条警告 |
| 架构和契约 | 架构、运行时边界、循环、IPC、RPC、文件大小、文档、身份、版本、字体、视觉契约、治理和分发均通过。边界扫描 1,833 个模块、11,211 个引用，配置写入者 1 个。清单核验 459 个通道和 77 个输入契约 |
| `verify:session-foundation` | 8 组 62 个场景通过。另有快照背压 6 项，项目记忆 4 项，运行时可靠性 10 项。续接、Pi、崩溃恢复和跨连接失效测试通过 |
| 本地桌面 | 当前源码构建后执行原生验收，38 项通过。另测启动反馈 15 项和本地原生启动 7 项，含 640 条已完成会话、冷历史分页、工作区隔离、取消、重连及恢复。最后一次 Web 专用字体修改在该桌面构建之后 |
| Web 客户端 | 28 项通过，159 个产物经清单校验。测试模拟断网时曾因重连提示触发额外中文字体请求。Web 端检测到离线时该提示采用本机字体，在线和 Electron 字体规则保持。生产构建复测零页面异常、零失败资源，仍检查所有非预期控制台错误 |
| `test:critical` | 73 个工作流共 1,072 个场景及 6 组包测试分批通过。整套命令在 Web 断网字体请求处中断，前 39 个工作流通过。修正后重新验证第 40 个，继续执行其余 33 个及 6 组包测试。开场白移除测试按现行的两步确认补齐，13 项重测通过。未从头单次跑通整个命令 |
| `validate:full` | **未通过**。完整链路在 `check:scale-contract` 停止。原有设置页 CSS 有 9 类圆角、20 类字号或字号使用次数违反约束。与基准提交核对，字号与圆角声明未修改。后续的共享包、文档工具、表格、国际化、提示词、运行时和版本等检查已分开跑通 |
| 额外 `ui-refinements` | **未通过**。测试夹具已适配当前活动日历和组件导出。在重新构建的桌面 CSS 下，15 个菜单图标中有 14 个描边为 2 px，侧栏为 1.65 px。保留对齐断言与应用原有外观，后续依赖这个断言的检查未执行 |

验证过程中将双端语言切换操作更新到实际的“通用 → 界面语言”，保留语言存储、草稿和工作区断言。原生浏览器的粘贴场景前两次曾失败，独立重测 11 项通过，随后在套件中也通过。没有用跳过断言或改验收阈值消除这些失败。

<details>
<summary>73 个工作流的分批核验清单</summary>

编号按仓库测试清单排序。1–39 的本机目录为 `critical-clean/<工作流>`，40 为 `web-offline`，其余为 `critical-rest/<工作流>`，其中 `upgrade-0153-chat-starters-browser` 使用修复确认步骤后的 `starters-confirm`。以下各项均通过该工作流的最小场景数与必需产物检查。

| 序号 | 工作流 | 通过的场景 | 已登记产物 |
| ---: | --- | ---: | ---: |
| 1 | `connection-probe` | 5 | 4 |
| 2 | `runtime-startup` | 7 | 6 |
| 3 | `runtime-backup-retention` | 7 | 10 |
| 4 | `local-startup` | 11 | 676 |
| 5 | `status-startup` | 10 | 126 |
| 6 | `upstream-015-core` | 11 | 12 |
| 7 | `upstream-bugfix-core` | 14 | 108 |
| 8 | `upstream-bugfix-pi` | 7 | 673 |
| 9 | `upstream-015-orchestration` | 5 | 14 |
| 10 | `upstream-015-browser` | 11 | 84 |
| 11 | `upstream-015-renderer` | 6 | 659 |
| 12 | `task-permission` | 9 | 34 |
| 13 | `plugin-consistency` | 18 | 99 |
| 14 | `workspace-recovery` | 11 | 66 |
| 15 | `runtime-reliability` | 10 | 3 |
| 16 | `task-file-scope` | 11 | 57 |
| 17 | `gantt-reschedule` | 14 | 15 |
| 18 | `planning-collection` | 17 | 5 |
| 19 | `planning-performance` | 21 | 1136 |
| 20 | `docs-locale` | 58 | 1002 |
| 21 | `markdown-file-links` | 18 | 906 |
| 22 | `verification-output` | 7 | 8 |
| 23 | `governance-gates` | 10 | 21 |
| 24 | `governance-closeout` | 28 | 42 |
| 25 | `runtime-boundary-gate` | 10 | 4 |
| 26 | `durable-runtime-boundary` | 15 | 2 |
| 27 | `durable-runtime-crash` | 8 | 9 |
| 28 | `plugin-transaction` | 13 | 14 |
| 29 | `session-branch` | 6 | 1 |
| 30 | `webui-auth-lifecycle` | 14 | 10 |
| 31 | `process-lifecycle` | 12 | 13 |
| 32 | `config-domains` | 22 | 34 |
| 33 | `rpc-contracts` | 7 | 1 |
| 34 | `governance-boundaries` | 17 | 30 |
| 35 | `import-graph` | 7 | 10 |
| 36 | `cycle-gate` | 6 | 6 |
| 37 | `pi-control` | 9 | 8 |
| 38 | `durable-runtime-pi` | 6 | 2 |
| 39 | `session-owners` | 8 | 2 |
| 40 | `client-platform` | 28 | 159 |
| 41 | `markdown-popout` | 20 | 1029 |
| 42 | `theme-foundation` | 103 | 1133 |
| 43 | `theme-contract` | 71 | 1023 |
| 44 | `theme-roles` | 76 | 1024 |
| 45 | `theme-domains` | 20 | 1011 |
| 46 | `theme-browser-host` | 11 | 1007 |
| 47 | `theme-login` | 5 | 19 |
| 48 | `theme-design` | 28 | 1034 |
| 49 | `theme-governance` | 49 | 6 |
| 50 | `distribution-inputs` | 12 | 300 |
| 51 | `identity-gate` | 6 | 17 |
| 52 | `upgrade-0153-fixtures` | 1 | 14 |
| 53 | `upgrade-0153-heic` | 7 | 5 |
| 54 | `upgrade-0153-heic-store` | 6 | 5 |
| 55 | `upgrade-0153-chat-starters` | 4 | 3 |
| 56 | `upgrade-0153-endpoints` | 4 | 3 |
| 57 | `upgrade-0153-b1` | 5 | 5 |
| 58 | `upgrade-0153-pi-runtime` | 13 | 11 |
| 59 | `upgrade-0153-followup-browser` | 12 | 1006 |
| 60 | `upgrade-0153-mcp` | 3 | 10 |
| 61 | `upgrade-0153-usage-ledger` | 16 | 36 |
| 62 | `upgrade-0153-pdf-fixtures` | 1 | 8 |
| 63 | `upgrade-0153-pdf` | 6 | 21 |
| 64 | `upgrade-0153-chat-starters-browser` | 13 | 1005 |
| 65 | `upgrade-0153-chat-starters-landing` | 12 | 1004 |
| 66 | `upgrade-0153-workspace-isolation` | 5 | 123 |
| 67 | `api-connection-setup` | 20 | 1015 |
| 68 | `upgrade-0153-session-info-scroll` | 4 | 130 |
| 69 | `upgrade-0153-calendar-drag` | 5 | 1006 |
| 70 | `upgrade-0153-editor` | 4 | 1010 |
| 71 | `upgrade-0153-undici` | 3 | 2 |
| 72 | `dependency-upgrade-20261107-images` | 5 | 1 |
| 73 | `upgrade-0153-document-tools` | 8 | 17 |

</details>

## 复核与退回

在仓库根目录使用固定版本 Node 24.23.0、Bun 1.4.5 和仓库的 Electron。目录名为示例，每次使用新目录，避免覆盖已有证据。

```powershell
$env:Path = "$(Get-Location)\apps\electron\vendor\bun;$(Get-Location)\.cache\toolchains\node-v24.23.0-win-x64;$env:Path"
node scripts/performance/compare-hot-paths.mjs ed2a48db3b232a17bb6a1811c3d7d894d4cb8b9d .verify/replay-hot
node scripts/performance/compare-project-reader.mjs .verify/replay-reader
bun run verify:session-performance --output-dir=.verify/replay-cold
$env:PHANERIS_PERF_LARGE_HISTORY = '1'
bun run verify:session-performance --output-dir=.verify/replay-1000-sessions
Remove-Item Env:PHANERIS_PERF_LARGE_HISTORY
bun run verify:session-foundation
bun run scripts/performance/run.ts --output=.verify/replay-web.json
bun run scripts/performance/run.ts --history-only --skip-build --output=.verify/replay-history.json
bun run test:long-session-budget
bun run verify:assistant-delegation-performance
bun run test
bun run test:critical --output-dir=.verify/replay-critical
bun run validate:full
```

[完整样本](./phaneris-architecture-performance-results-2026-12-15.json)包含进程组、CPU 与运行时版本、性能上限、空闲资源序列、分页、文件读写和离线 Pi 样本。文件 SHA-256 为 `fda4e1990606e910bc29d0732aa90b0626058d49d42703a48a9ac9cb543e6edb`。原始工作流与日志保存在本机 `.verify/architecture-perf-20261215/`，不把临时工作区、测试凭据或用户目录打入样本。

**回退顺序**按出现差异的子系统选择。数据或权限结果不同立即停止放行，保留原文件、账本和失败证据。各模块可分别恢复该基准提交的对应实现并重新构建，复跑同一数据集。当前没有提交或推送，也未实际执行整树回退。

| 症状 | 可独立撤回的范围 | 必须复测 |
| --- | --- | --- |
| 来源或消息可见性不同 | 记忆回调、输入索引及事件入口一起恢复 | 维护到期、撤销、合并输入、重试和事件序列 |
| 长会话数字或详情不同 | Run 摘要、历史分类、折叠及关联视图恢复旧计算 | 所有详情展开、成本、差异与折叠顺序 |
| 目录或草稿异常 | 恢复逐次扫描、原订阅及原草稿读取 | 跨工作区、重连、重命名、空草稿、写入屏障 |
| 恢复或用量不同 | 恢复原始队列查询、用量全读、模型上下文取游标 | 两个连接、缺失回复、重复送达、崩溃恢复和历史翻页 |

没有新增数据库、持久化预聚合、跨会话模型池或第二条执行路径。没有用已缓存的授权替代实时授权。文件窗口在用量对照不一致时未对有执行记录的会话启用。签名安装包、macOS/Linux、真实供应商与远程多版本客户端缺少本轮完整对照。固定工作流的整段百倍与全功能无回归仍未验收。
