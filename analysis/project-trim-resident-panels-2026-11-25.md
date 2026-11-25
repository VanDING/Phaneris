# 旧助手任务历史与工作归档清理报告

2026-11-25。按用户对 P1、P2 的决定，两项从 C 类转为 A 类。基线为提交 `7955d32db` 上已有的未提交工作树，受管文件的树对象与[上一轮复审](project-trim-c-review-2026-11-25.md)结束时一致。以下数字只统计本次增量。

## 两项产品决定

| 能力与原位置 | 入口、数据与影响范围 | 处理 |
|---|---|---|
| P1 助手任务历史 · `apps/electron/src/renderer/components/resident-assistant/ResidentTasksPanel.tsx:19` | 桌面会话按钮和标题栏预览均装配 `FocusBoard`。隔离宿主恢复出的 v2 定义、v1 执行曾在旧组件显示 2 条需求、2 次变更和 1 次分派。该组件还含旧控制按钮，把任务 ID 传入要求工作区 ID 的参数。 | A。删除私有历史列表、事实详情与旧按钮。现行任务卡继续携带工作区 ID 发出控制。 |
| P2 助手工作归档 · `apps/electron/src/renderer/components/resident-assistant/ResidentWorkPanel.tsx:21` | 旧组件按当前工作、任务、交付物、历史切换，历史支持搜索与分页。之前的组件回放观测到历史 RPC 及带修订号的预览调用。宿主查询仍供模型工具、当前工作板和独立客户端使用。 | A。删除旧归档界面、专属订阅与附属展示。历史委派、会话原文、工作区权限和固定修订预览继续由原宿主提供。 |

## 清理前后

| 统计口径 | 清理前 | 清理后 | 净减少 |
|---|---:|---:|---:|
| 全仓 Git 受管文件 | 5,953 | 5,946 | 7 |
| 源码和脚本文件 | 3,021 | 3,014 | 7 |
| 源码和脚本物理行 | 569,092 | 568,182 | 910 |
| 助手组件目录中的文件 | 22 | 15 | 7 |
| 每种语言的翻译键 | 3,107 | 2,985 | 122 |

两个批次涉及 26 个不同受管文件，新增 49 行、删除 1,815 行，合计净减 1,766 行。源码行含空行、注释和测试，按证据包 metrics 文件中的扩展名统计。Git 文件统计不含本报告、证据包和既有未跟踪文件。第三方依赖移除数为 0，数据库、锁文件及公开 RPC 的变更数也为 0。

## 逐文件处理

下表文件均位于 `apps/electron/src/renderer/components/resident-assistant/`，位置取自本次清理前的快照。共删除 7 个私有模块、666 行。

| 批次 | 文件与原行号 | 原职责、调用关系与评级 |
|---|---|---|
| 01 | `ResidentTasksPanel.tsx:19` | A。旧任务列表及同文件的 `ResidentTaskFacts`，由 P1 决定退役。 |
| 02 | `ResidentWorkPanel.tsx:21` | A。旧归档总入口，由 P2 决定退役。 |
| 02 | `useResidentPanel.ts:14` | A。为该归档管理视图查询、历史游标、刷新、渠道轮询及事件订阅。 |
| 02 | `ResidentTaskDetail.tsx:15` | A。旧工作详情、执行活动和结果原文，仅旧归档装配。 |
| 02 | `WorkerManagement.tsx:12` | A。上述详情里的工作执行配置与操作表单。宿主控制服务另有调用方。 |
| 02 | `SessionOriginals.tsx:6` | A。上述详情里的原文分页与订阅。会话原文读取和历史修复接口继续接受原查询。 |
| 02 | `ResidentMessaging.tsx:14` | A。旧归档内的渠道绑定、连接与内嵌对话框，仅旧归档装配。 |

| 关联文件与位置 | 等级及处理 |
|---|---|
| `useAssistantTasks.ts:9`、`FocusBoard.tsx:85` | B。移除旧面板的刷新时间及工作板无人读取的调度投影。任务列表的一次常规刷新从 3 个并行 RPC 减到 2 个，分别读取任务和交付物。保留跨页按任务 ID 补查，后台索引仍在宿主启动和历史查询时更新。 |
| `FocusBoard.tsx:58`、`packages/shared/src/i18n/locales/*.json` | B。将现行卡片的动态阶段键改写为等价的模板字符串，便于现有检测器识别。保留阶段名、排队提示、阻塞理由和预览提示。退役 15 个任务键及 107 个工作归档键，共 7 种语言、854 条。 |
| `resident-assistant.css:1` | A。删除前 59 条旧面板样式规则。交付预览、标题栏、悬浮预览和现行任务侧栏从原第 60 行起保留。当前侧栏仍使用原有 ID 及 ARIA 关系。 |
| `apps/electron/src/renderer/components/messaging/MessagingSessionMenuItem.tsx:43`、同目录的 `TelegramConnectDialog.tsx:34`、`LarkConnectDialog.tsx:31`、`WeComConnectDialog.tsx:15` | B。移除旧归档独占的内嵌设置与保存回调。确认设置页直接装配三个对话框，普通菜单、紧凑会话菜单和 playground 继续使用连接逻辑。 |
| `scripts/verification/fixtures/resident-assistant-ui.cjs:340`、`scripts/verification/resident-assistant-ui-workflow.ts:14` | B。将专测旧归档按钮、搜索和调宽的段落替换为实际工作板入口、编辑器交互及关闭后焦点断言，移除只服务旧归档的本地模型应答。原有标题栏布局断言继续执行。 |
| `scripts/verification/fixtures/assistant-task-panel.cjs` | 增补实际 Electron 场景，验证从标题栏预览选择任务、进入同一任务卡、编辑对话时保留工作板，以及关闭后焦点返回。 |
| `PRODUCT.md:61`、`docs/design/resident-assistant-overview-redesign-2026-11-05.md:5` | 更新当前产品操作说明，历史设计文档标明退役日期并将旧源码链接固定到对应提交。 |

当前数据路径为会话页头或标题栏预览 → `FocusBoard` → `useAssistantTasks` → 工作区任务及交付物 RPC。任务控制由 `TaskCardDetails.tsx:93` 携带工作区和任务身份。文件预览由 `FocusBoard.tsx:139` 或标题栏入口携带 artifact ID 和 revision。宿主的工作查询、筛选及索引位于 `packages/server-core/src/resident-assistant/delegation.ts:295`，权限入口位于 `packages/server-core/src/handlers/rpc/resident-assistant.ts:55`。历史记录随原有任务和会话生命周期保存。

## 验证结果

| 验证 | 结果与边界 |
|---|---|
| 分批门禁 | 两批均通过 Electron、WebUI 生产构建、`typecheck:all`、`lint` 及 i18n 平齐、覆盖、排序、死键四项检查。最终 Electron 另行重建并运行桌面回归。两端实际模块路径分别为 1,094 和 1,099，与初始清单逐项相等。对源码和最终产物复扫，122 个旧翻译键均已清除。 |
| 桌面入口和控制 | 第一批独立重跑 7/7，第二批及最终产物均为 8/8。涵盖侧栏与窄屏、标题栏预览跳到对应任务、版本文件预览、启动、暂停、恢复、终止和关闭后焦点。第一批首次在等待助手收到已暂停状态时超时，页面已显示已暂停，独立重跑沿用原断言和超时。 |
| 重启和历史 | `assistant-task-recovery` 2/2。强制中断后仍读到任务定义 v2、原分派 v1、相同会话与输入 ID，存在未确认写入时拒绝重复派发。工作连续性迁移 2/2，覆盖旧格式及遇到更高版本时拒写。会话历史查询与访问控制 22/22。 |
| 成果与委派 | `resident-assistant-results` 独立重跑 7/7。源文件修改后仍可打开此前固定的 revision，未知版本被拒绝，交付物可移出再恢复。首次在等待脚本交付事件时超时。委派工作流 65/65，覆盖历史搜索、分页、工作区归属和重启；执行控制 23/23，渠道持久化 12/12。 |
| 旧版桌面综合验收 | 清理前和最终版均停在 `scripts/verification/fixtures/resident-assistant-ui.cjs:133`。视口 390px，标题栏助手入口中心均向左偏 18px，断言容差 1px；同次采样的 1280、1024、900 和 780px 居中误差均为 0。该工作流未走到后段，未计作通过。 |
| 全量工作区测试 | 6,260 通过、0 失败、7 跳过。使用仓库原命令 `bun run test`。 |

使用 Windows、Bun 1.4.4、Node 24.15.0。验证使用隔离工作区、合成历史记录、回环服务和本机 Electron。真实用户数据库、第三方账号及签名安装包均未参与本次回放。

## 回滚与后续判断

[证据包](project-trim-resident-panels-evidence-2026-11-25.zip)包含两个批次补丁、逐文件行数、模块清单、门禁退出码、历史回放摘要、截图和复跑命令。在最终工作树上分别反向检查两个补丁均通过；在隔离 Git 索引中逆序回退两批，所得树对象等于开始时的 `c25365d2e729f0aac8ae3d76ae6b238fc99ce175`。开始时的 8 个未跟踪文件按 SHA-256 逐一复核。修改保留在工作区，未提交或推送。

原 45 个候选的累计结论为 A 类 12 项、B 类 13 项、C 类 11 项、D 类 9 项。C 类中的 7 项继续等待技术证据。其余 4 项需要产品决定，可分别判断。

| 待决定 | 具体问题 |
|---|---|
| P3 编辑器图片节点 | 历史文档中显式图片尺寸、加载占位和节点选择，哪些需要保真？ |
| P4 Markdown 目录 | 是否需要目录跟随光标，并能从标题跳到源码行？ |
| P5 模型目录 | 自由填写模型 ID 之外，是否保留现场抓取、搜索和选择供应商模型的入口？ |
| P6 独立源码编辑器 | 是否继续维护独立的 Shiki 轻量编辑控件及其 `react-simple-code-editor` 依赖？ |

另有一项桌面验收维护问题：需对照窄屏实际布局约定，单独处理 390px 标题栏居中断言。完整的旧助手综合验收在该处停止，其后段仍需另行跑通。
