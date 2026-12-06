# 常驻助手入口切换与旧入口退役

2026 年 12 月 6 日，按用户决定，Phaneris 直接将自有协调运行时切为日常唯一的委托入口。普通桌面启动即可使用。用户同时将后续真实模型调用上限设为零。最终构建的验收依据是本地受控回放与普通桌面构建，真实模型双轮九场的发布门槛由这次产品决定取代。[实施方案](../architecture/resident-assistant-system-implementation-plan-2026-12-05.md) · [逐项证据](evidence/resident-assistant-cutover-2026-12-06/runs.json)

## 日常运行方式

| 场景 | 当前行为 |
| --- | --- |
| 在主对话交代新工作 | 常驻助手经 `assistant_coordinate` 受理，同一次输入中的工作、决定、原生动作和答复各有回执。宿主按已登记的任务和依赖派工。同一输入重放取得原有任务 ID。[角色契约](../../packages/shared/src/agent/resident-role.ts) · [宿主协调服务](../../packages/server-core/src/resident-assistant/service.ts) |
| 从旧版本升级 | 普通构建和 Pi 子进程都使用同一角色。旧环境值 `legacy` 和 `shadow` 已失效，旧角色提示、影子受理分支、候选编译开关和模型工具 `task_create` 已移除。旧环境值下的真实宿主启动、重启和受理都有本地回放。[角色工具目录](../../packages/session-tools-core/src/assistant-capabilities.ts) · [切换回放](../../scripts/verification/assistant-task-switchover-workflow.ts) |
| 接手原有委托 | 宿主按既有 Goal、Task、Assignment 和原始用户消息接续。测试从旧格式恢复包装单，重启后通过新入口修订同一任务，定义由第 1 版升至第 2 版。旧 Worker 的授权、取消、结果签收和未确认写入仍按原记录核对。用户在看板上执行的显式控制继续由宿主处理。[桌面入口与旧任务回放](../../scripts/verification/assistant-task-desktop-entry-workflow.ts) · [进程中断恢复](../../scripts/verification/assistant-task-recovery-workflow.ts) |

旧候选的失败还留下三项可单独重放的机制验证。受理时逐件核对“保留原定义”与“必须修订”的指令，任何冲突都会整笔回滚。成果复核按初次到件时间和重试再次到期时间选取工作，签收使用本次实际认领的事件 ID。查询旧任务状态时，助手可按需读取看板，独立对话保持自己的话题。[文件修订](../../packages/server-core/src/assistant-tasks/commission-revision.ts) · [复核顺序](../../packages/server-core/src/resident-assistant/delivery-order.test.ts) · [逐项回放](evidence/resident-assistant-cutover-2026-12-06/runs.json)

## 最终本地验证

| 核验 | 结果 |
| --- | --- |
| 宿主、桌面入口及历史工作流 | 18 个工作流，最终记录共 222 项通过。覆盖旧配置升级、同输入重放、在办修订、崩溃后未确认写入、任务看板、原生动作、知识方法与上下文恢复。使用本地接收端和受控模型响应。 |
| 相关单元与集成测试 | 308 项通过，0 项失败。Windows 环境按现行条件跳过 1 项符号链接测试。 |
| 编译和桌面产物 | `bun run typecheck:all` 通过。`bun run electron:build` 的 14 项产物检查通过，已核对打包的 Pi 启动文件及执行包。 |
| 普通桌面主进程 SHA-256 | `eb554924266f8239cff7b3ad7df37660f33a04f8a1fd61ee8b53b4871414497d` |
| Pi 执行子进程 SHA-256 | `d23b56ab9f619200ff22efb79cbf62b518cccd94a38d191cb4b49690b2937194` |
| 578 个桌面运行文件的集合 SHA-256 | `c6ba0122e598aba05c14177325a86e41a9b17240d8a430be6fa99efe10ec1b6d` |

## 此前的真实模型验收

切换前八个候选各完成两轮九场，共 144 场。最后一个候选第一轮通过 9/9，第二轮已完成的 1 场通过，随后停止该批。不同构建的成绩分别保存。最终退役旧代码后的普通构建使用真实模型的场次为零。[各次构建和场次明细](evidence/resident-assistant-cutover-2026-12-06/runs.json)

证据索引保留本地工作流的失败尝试和修订后的通过记录。过去一次失败的恢复测试在事后读取 SQLite 时，共享内存索引文件发生变化，已标在该失败记录上。最终通过的各工作流均已逐项复核产物摘要。此次交付覆盖当前工作区源码与普通桌面构建。
