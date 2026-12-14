# 系统提示词与产品文档

Status: accepted

适用于 Pi 主会话、快速编辑、工作区助手及其审阅轮次。配置、工具声明和执行结果分别回答“当前允许什么”“如何调用”“实际发生了什么”。文案不能授予权限或替代工具回执。

## 从请求到 Run

| 阶段 | 负责的事实 | 实现入口 |
| --- | --- | --- |
| 宿主启动本轮 | 读取当前委托、是否有人值守、用户偏好、会话权限、项目和可用材料 | [SessionManager](../../packages/server-core/src/sessions/SessionManager.ts) · [主会话入口](../../packages/shared/src/agent/pi-agent.ts) |
| 编译系统前缀 | 组合角色、行为规则、纠错与恢复、偏好、项目、运行环境，保留模块标识和来源 | [编译器](../../packages/shared/src/prompts/system.ts) · [核心规则](../../packages/shared/src/prompts/assistant-contract.ts) |
| 准备本轮上下文 | 工作区、工作目录和仓库身份进入稳定部分。时间、权限、连接、选定技能和材料随请求变化。模式切换信号每轮只消费一次 | [上下文构造](../../packages/shared/src/agent/core/prompt-builder.ts) · [材料准备](../../packages/shared/src/agent/core/task-preparation.ts) |
| 声明与激活 | 根据实时权限裁剪电脑工具参数和说明。通过已选能力、工具搜索或本轮已获准调用添加相应工具族的操作说明 | [工具代理](../../packages/shared/src/agent/backend/pi/session-tool-defs.ts) · [Pi 加载器](../../packages/pi-agent-server/src/phaneris-resource-loader.ts) |
| 观察请求 | 从 Pi 实际请求恢复有效系统文本和工具声明。匹配已知模块后记录来源、长度、摘要与变化 | [请求诊断](../../packages/pi-agent-server/src/request-diagnostics.ts) · [Run 展示](../../packages/ui/src/components/trajectory/RunContextEntry.tsx) |

例如，询问 Pages 前，模型可以看到工具发现入口。搜索激活工具后，下一次请求包含页面操作说明。下一轮没有选用该能力时会撤回说明。工具仍可能保留在会话中。外部来源说明、技能和附件以有来源的上下文提供，不能自行升级为系统指令。

## 角色与任务边界

| 角色 | 保留内容 | 关键限制 |
| --- | --- | --- |
| 普通会话 | 目标、范围、授权、纠错、验证、回答与发现入口 | 只要求分析或设计时不改动目标、不派发实施。已明确授权的同一范围不重复索取批准 |
| 快速编辑 | 配置范围、正确验证器和精简的直接工具集 | 其他可发现工具仍受实际权限约束。验证成功仅说明符合对应检查 |
| 委托执行 | 当前分工、固定材料、验收标准和结果回报 | 不代替用户验收，不擅自派生任务 |
| 无人值守 | 触发依据、可执行范围和阻塞回报 | 不等待交互式问答，不把无人回应视为授权 |
| 工作区助手 | 受理、修改、依赖、澄清、原生操作和回执 | 主动区分新需求、进度查询、变更与取消。补跑使用原计划时间，额外运行必须有当前授权 |
| 任务审阅与目标审阅 | 只加载宿主指定的审阅规则 | 前者检查具体修订和标准，后者检查整体义务与答复。文本自称审阅者不会改变角色 |

[助手角色](../../packages/shared/src/agent/resident-role.ts)由宿主选择。上下文缺失时保留不确定性。跨工作区[交接摘要](../../packages/shared/src/agent/conversation-summary.ts)优先保留初始目标和最近更正的片段。摘要缺少最后一条用户原话时提示核对重要范围，不额外附送原始对话。摘要无法证明已执行或已授权。

## 哪里需要同时维护

| 改动 | 对应资料 | 主要校验 |
| --- | --- | --- |
| 版本或工具链 | [项目清单](../../package.json)、[Pi 清单](../../packages/pi-agent-server/package.json)、中英文 README 和安装页 | `bun run check:docs` |
| 工具、平台或权限 | [工具定义](../../packages/session-tools-core/src/tool-defs.ts)、[能力说明](../../packages/shared/src/prompts/capability-guidance.ts)、[Agent 手册](../../apps/electron/resources/docs/) 和 [DOC_REFS](../../packages/shared/src/docs/index.ts) | `bun run test:prompt-contract` |
| 用户能观察到的行为 | [帮助导航](../../apps/electron/src/renderer/docs/manifest.ts)、[双语页面](../../apps/electron/src/renderer/docs/guide/)、界面翻译和 [待发布说明](../../apps/electron/resources/release-notes/next.md) | `bun run test:docs-locale` 与翻译检查 |
| 系统前缀、工具选择、交接或恢复 | 角色、宿主和 Pi 请求层 | `bun run verify:model-harness` 与 `bun run scripts/verification/assistant-commission-recovery-workflow.ts` |

内置手册在启动时从资源同步，直接修改用户目录中的副本不会持久。用户帮助由渲染端打包。历史报告、冻结证据和已发布版本说明保留原始口径。运行 `bun run check:docs --changed` 会基于当前工作树相对 HEAD 的改动和新增文件提示应复核的页面，提示不要求为无关改动重写文档。

## 复核方法与证据边界

[2026-12-14 核对记录](../verification/prompt-and-documentation-2026-12-14.md)列出固定样本的各角色前缀长度与实际回归范围。

- 用 `bun run print:system-prompt --role=default --json` 检查模块字符数、UTF-8 字节数和 SHA-256。还可选 `mini`、`worker`、`unattended`、`resident_assistant`、`task-review`、`goal-review`。只有需要完整示例时才加 `--include-content`。
- [组装测试](../../scripts/verification/harness-prompt-assembly-workflow.ts)通过 48 组平台和功能组合校验完整说明库。检查语义和体积后还会核对整组摘要。改动规则时先审阅生成的模块和差异，再更新摘要。完整说明库仅用于对照。
- [回环测试](../../scripts/verification/model-harness-pi-workflow.ts)启动 Pi 子进程和受控提供方，检查实际请求中说明的进入、撤回和来源。Run 模块清单只记录可匹配的产品模块，SDK 自有文本可能未覆盖。新增明细不重复保存模块原文。旧记录允许缺少明细。
- 字符数、实际令牌、缓存命中、费用和任务质量各自计量。比较模型表现时固定模型、工具和任务，分别检查越权、遗漏、错误重试、证据与交付物。回环脚本能验证传输和恢复行为，无法评估模型回答质量。
