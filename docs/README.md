# Phaneris (RE) documentation

当前本地工作树收尾与验收：[M0 最终记录](process/m0-closeout-implementation-2026-10-28.md)（2026-10-29，本机 Windows 验证快照）。[2026-10-21 main 整合记录](verification/main-consolidation-2026-10-21.md)保留为历史；下文列出各阶段实施与验证。

This index is the only entry point to `docs/`. Everything here is reachable from this page; `bun run check:docs` enforces that, along with link validity and the status rules below.

Documents are filed by **kind and lifecycle**. The [implementation value register](process/implementation-value-register-2026-10-13.md) is the sole current record of implementation decisions and status: R01–R07 and the approved G01–G08 project governance are implemented and locally verified, with explicit verification limits, five evidence-triggered conditions and fifteen public-release gates retained. L01/L02 have local Windows evidence; other release targets remain unverified. `process/` also holds current ownership/implementation references; `archive/` preserves completed, closed, and superseded plans plus dated research. Historical OPEN labels do not create current tasks.

| Directory | Holds |
| --- | --- |
| [`architecture/`](architecture/) | ADRs and current technical baselines |
| [`guides/`](guides/) | Current, stable reference for users and maintainers |
| [`dependencies/`](dependencies/) | Dependency audits, upgrade records, and the dependency graph |
| [`design/`](design/) | Product and feature design records |
| [`verification/`](verification/) | Pre-implementation failure matrices, acceptance procedures, and recorded results |
| [`process/`](process/) | One current implementation queue, current references, and two legacy link redirects |
| [`archive/`](archive/) | Completed/closed plans, dated research and retired material; bulky media was pruned on 2026-10-13 (see the [verification index](verification/README.md#档案裁剪)) |

---

## Start here

[常驻助手跨运行学习实施方案](architecture/resident-assistant-cross-run-learning-plan-2026-11-27.md)（2026-11-27，accepted）。覆盖经验提炼、受管技能发布、Worker 显式选择和可复现的机制验收。

[Assistant 任务摘要、对话计时与历史管理](architecture/assistant-settings-history-and-run-state-2026-11-24.md)（2026-11-24）。

常驻助手工作连续性修复（2026-11-17）：[实施与验证](verification/resident-work-continuity-implementation-2026-11-17.md)、[先行失败矩阵](verification/resident-work-continuity-failure-matrix-2026-11-17.md)。保留前台 HEAD，贯通原话要求、准备视图、实际 producer 与业务准入；部署及生产修复边界见验证记录。

架构重构（2026-11-16）：[实施记录](architecture/refactoring-progress.md)、[提交确认与恢复边界](architecture/mutation-boundaries.md)、[会话与任务 RPC 工作区范围](architecture/rpc-workspace-scope.md)。已批准方案正在独立架构分支实施和全项目复审；本地证据与平台限制见实施记录。

后续版本安排（2026-11-08）：[0.6.3 共用上下文核心与助手分支管理](architecture/resident-assistant-context-0.6.3-plan-2026-11-08.md) — accepted，已实施并通过确定性、UI、检查点与门禁验收：三类 Session 共用原文、读取与请求组装，主助手按工作分支恢复，普通会话保持线性接续，Worker 使用本任务材料；补齐读取顺序、检查点、安全换段与实际请求验收；[0.6.4 助手任务管理](architecture/resident-assistant-tasks-0.6.4-plan-2026-11-08.md) — 已实施并验收，保留 A–F/A2、D/E 的实测调查，完成自主并行、控制、Session 状态与看板可见性；[0.6.5 助手与 Board 并排交互](architecture/resident-assistant-board-0.6.5-plan-2026-11-07.md) — deferred，原核心交互保持，暂不实施。0.6.4 自 2026-11-13 开始实施；0.6.5 继续延期。

0.6.3 实施与验收：[实施记录](process/resident-context-0.6.3-implementation-2026-11-08.md)、[失败矩阵](verification/resident-context-0.6.3-failure-matrix-2026-11-08.md)、[最终验收报告](verification/resident-context-0.6.3-final-report-2026-11-09.md)。

0.6.4 已于 2026-11-13 按用户要求开始实施：[实施记录](process/resident-assistant-tasks-0.6.4-implementation-2026-11-13.md)、[失败矩阵](verification/resident-assistant-tasks-0.6.4-failure-matrix-2026-11-13.md)。源码现已覆盖 P0–P4：有界并行、资源与依赖、任务现场、排队修订、原授权续办及复核收口。本地 170 个场景与 9 项工程门禁通过；官方 DeepSeek HTTP 402 后，按用户选择改用 Command Goat，3 个真实主助手/Worker 样本的 7 项检查通过。证据、实际范围与未覆盖项见实施记录。

0.6.2 版本计划：[助手权限、能力认知与 Worker 管理](architecture/resident-assistant-0.6.2-plan-2026-11-06.md) — implemented / validated，2026-11-07 完成源码与隔离 Windows 候选验收；23 工作流 / 392 场景、实际打包客户端 33 场景及真实主助手 3 个样本通过。读取、L0、执行上限与管理闭环的范围及未覆盖项见[实施与验收记录](process/resident-assistant-0.6.2-implementation-2026-11-06.md)，安装版与真实 Work 数据未替换。

助手使用与维护：[权限、内置记忆、项目事实和个人知识来源](guides/resident-assistant-memory.md)。

记忆现场修复：[2026-11-07 记忆索引、旧工作区身份和大体积会话读取](process/resident-assistant-memory-repair-2026-11-07.md) — 保留原文与记忆权威，先复现旧库和超限失败，再做有界恢复及回归；现场生效状态见记录。

助手完整实施：[2026-11-05 实施与最终验收](process/resident-assistant-native-rollout-2026-11-05.md) — 2026-11-06 完成权限、目录迁移、自动学习、Project 单一权威、L2/L3 与知识引用；21 个工作流、351 组场景通过本机 Windows 隔离验收。真实 Work 数据未迁移、已安装客户端未替换。

助手「更多」侧栏改版：[工作总览与交付物设计](design/resident-assistant-overview-redesign-2026-11-05.md) — 已完成；当前/交付物/历史、独立详情、分页搜索、明确成果、快照版本及移出/恢复通过后端和桌面验收，范围见实施记录。

Assistant 统一委托重构（2026-11-18，设计中）：[最终方案（实施依据）](architecture/assistant-refactor-final-2026-11-18.md)、[先行失败矩阵与分阶段验收清单](verification/assistant-refactor-2026-11-18-failure-matrix.md)、[旧契约退役清单](verification/assistant-refactor-2026-11-18-legacy-retirement.md)、[交接说明](verification/assistant-refactor-2026-11-19-handoff.md)。前序材料：[重构总纲审阅稿](architecture/assistant-redesign-2026-11-18.md)、[统一任务协调设计](architecture/personal-agent-task-coordinator-2026-11-18.md)、[工作区助手设计](architecture/workspace-assistant-redesign-2026-11-18.md)。首期把明确要求可靠地变成可执行的 Task；实际完成度以实施记录和验证产物为准。

侧边栏精修（2026-11-17）：[验收记录](verification/sidebar-refinement-2026-11-17.md)、[实施前失败矩阵](verification/sidebar-refinement-2026-11-17-failure-matrix.md)。

助手权限与记忆最终计划：[2026-11-05 综合实施计划](architecture/resident-assistant-permissions-memory-final-plan-2026-11-05.md) — accepted；用户已批准完整实施，收敛个人内置记忆、主助手基本只读能力、助手专属目录、Project 事实归属与现有知识源接入。新增[委派启动、回执与 Source 现场诊断](verification/resident-assistant-dispatch-receipt-source-investigation-2026-11-05.md)，将调度/恢复/交付和 Source 主动激活提前到目录迁移与记忆改造之前。包含迁移、实施顺序及先行失败矩阵；实际完成情况以实施记录及验证产物为准。

0.6.x 常驻助手：[架构与版本路线](architecture/resident-assistant-0.6-roadmap-2026-11-03.md)、[实施进度与验证边界](process/resident-assistant-implementation-2026-11-03.md)、[先行失败矩阵](verification/resident-assistant-failure-matrix-2026-11-03.md)。2026-11-04 已贯通身份/角色、记忆与有界上下文、普通 Session 委派、事件消费/自动交付及顶部独立品牌入口。2026-11-05 根据 0.6.0 打包客户端实测修订为仅在助手页面打开的非模态悬浮概览，直接呈现任务与交付物；消息连接按需选择平台，已绑定渠道才常驻显示，面板排除记忆与上下文。详见[本轮实施与验证](process/resident-assistant-followup-2026-11-05.md)和[本轮先行失败矩阵](verification/resident-assistant-followup-failure-matrix-2026-11-05.md)。原 Logo 菜单及同一对话页继续保留；长期质量、真实外部消息账号与远端托管的未验证范围以各记录为准。[历史品牌入口与全屏原型](prototypes/resident-assistant-entry-2026-11-03.html)保留为布局沿革。

M0 收尾：[实施与验证](process/m0-closeout-implementation-2026-10-28.md)、[先行失败矩阵](verification/m0-closeout-failure-matrix-2026-10-28.md) — accepted（2026-10-29，本机 Windows 候选）；完整 CI/critical、Harness 与实际打包应用通过；已纳入 [0.5.5 发布准备](../apps/electron/resources/release-notes/0.5.5.md)，本机安装版不自动替换。

阶段评估与开发建议：[2026-10-28 治理方向评估与后续路线](process/governance-review-and-development-direction-2026-10-28.md) — M0 本地收尾完成，M1–M3 仍为 proposed；评估 0.3.0 至 0.5.4 的投入与验证边界，建议有限稳定性收尾后转向成果反馈、实际交付和项目接续。

Session 基础架构收敛：[存储与生命周期契约](architecture/session-storage.md)、[实施与验证记录](process/session-foundation-implementation.md) — 消息身份与恢复、文件分支/传输、产品写入、草稿与成果归属及旧数据兼容。

启动与会话稳定性：[2026-10-28 调查与修复记录](verification/startup-and-session-stability-investigation-2026-10-28.md) — 已完成 UUID 能力兼容、子框架加载隔离和中断工具消息配对的三处最小修复；历史白屏归因与未验证边界见记录。

白色字符启动界面：[2026-10-30 实施与验证](verification/startup-letter-glitch-2026-10-30.md) — 加载仅显示字符，实际就绪后播放 Logo，再交接工作区；Windows 原生启动工作流 13 项通过。

CI 修复：[2026-10-31 失败矩阵与验收](verification/ci-repair-2026-10-31.md) — 主题验收、缓存产物链接、连接探测时限与依赖安全更新。

API 接入与 AI 设置：[2026-10-28 修订与验收](verification/api-connection-setup.md) — 接入动画、模型自动发现、辅助模型、连接图标、百分比压缩阈值、图像兼容端点与输出预算。

Run 上下文与图表：[2026-10-26 失败矩阵](verification/run-context-accounting-failure-matrix-2026-10-26.md)、[配色与少请求图表评审](prototypes/run-colors-2026-10-26/README.md) — 保留已确认方案与回归口径。

助手 Focus 面板优化：[已实施](prototypes/resident-focus-panel-redesign-2026-11-20/README.md) — 档位条改为「一根条一个任务、等高、填充即状态」，去掉并存的标题切换条；记录字号收进 body 档；标题栏 peek 保持两栏，助手侧边栏改为靠右悬浮、自上而下单栏。

Default 主题收敛：[2026-10-23 修复与验证](verification/default-theme-refinement-2026-10-23.md) — 仅保留 Default，统一派生算法、颜色职责与启动/运行时契约；旧配置保留模式和字体，用户主题文件不删除。

Harness 审查与实施：[系统职责及审查结论](architecture/model-facing-harness.md)、[2026-10-22 实施记录](process/model-harness-implementation-2026-10-22.md) — 新分支覆盖调用契约、检索、效果排序、任务连续性和 prompt 组装；保留 skill 显式选用设计，真实模型及原生环境验证限制见记录。

Harness 能力影响复审：[2026-10-23 第二轮审查](architecture/harness-capability-review-2026-10-23.md) — 核对常驻工作流、内部工具暴露、结果加工、辅助决策与串行屏障；保存实施前探针与质量消融设计，后续实施见下方记录，尚未证明质量收益。

六个 Harness 对照：[2026-10-23 源码比较与改进方向](architecture/six-harness-comparison-2026-10-23.md) — 固定 Pi、OMP、DSH、OpenCode、Claude 恢复仓库与 Codex 快照；比较设计取舍，复现 Read 二次处理，保存方案依据与实施前状态。

Harness 目标设计：[2026-10-23 系统设计方案](architecture/harness-design-proposal-2026-10-23.md) — 基于六项目洞察，明确 Pi/宿主职责、能力与指导同源、结果及交付契约、连续性、辅助决策、迁移与验收；已授权分支实施，实际状态见下方记录。

Harness 能力实施：[2026-10-23 实施与验收](process/harness-capability-implementation-2026-10-23.md)、[实施前失败矩阵](verification/harness-capability-failure-matrix-2026-10-23.md) — 独立分支已完成结果与交付契约、能力家族和条件指导、输入投递、非阻塞建议与交接连续性；2026-10-24 本地通过 84 个 harness 场景，真实模型质量与发布尚未验证。

Harness 系统演进：[2026-10-25 系统方案](architecture/harness-system-evolution-2026-10-25.md)、[实施记录](process/harness-system-evolution-implementation-2026-10-26.md)、[实施前失败矩阵](verification/harness-system-evolution-failure-matrix-2026-10-26.md) — 已随 0.5.0 合入 main；2026-10-26 的分支验收为本机 132 个 harness 场景，覆盖任务准备、能力暴露、材料操作、原生压缩所有权及长期任务连续性；质量对照与发行边界见实施记录。

Durable Runtime 连续性：[2026-10-26 修复与验证](process/durable-runtime-continuity-implementation-2026-10-26.md) — 历史未知调用、后台记录失败与人工核对退出会话主路径；覆盖输入、实际结果、停止/退出、存储故障和任务节点恢复，真实工作区保留。

会话迟迟不开始：[2026-10-23 六例现场与分析复核](verification/session-start-latency-review-2026-10-23.md) / [修复与 thinking 活动验证](verification/conversation-start-fix-2026-10-23.md) — 修复活动传输、中文缓冲、截图等待及停止后错误结算；API 对超长思考的归因仍待控制实验。

本次专项：[防御逻辑与测试精简治理](process/defensive-code-test-cleanup-2026-10-17.md)。

历史复杂度审计：[2026-10-28 过度工程化与复杂度债务审计](process/overengineering-complexity-debt-audit-2026-10-28.md) — 723 条提交、259 条高风险路径、18 条重点提交的只读审计；确认 8 项、待确认 4 项，按收益/风险排序，未修改代码。

审计复核与规划：[2026-10-28 复杂度债务复核与全面实施方案](process/complexity-debt-review-and-implementation-plan-2026-10-28.md) — 基于 v0.5.2 逐项修正 S1–S8/P1–P4，明确顺序实施、失败场景、证据保全与回滚边界；当前进度见实施记录。

复杂度治理实施：[2026-10-28 实施与验证记录](process/complexity-debt-implementation-2026-10-28.md) — 派生写入、死路径、恢复流程、单后端分发与重复门禁已收敛，历史证据保留；组合验收限制与未闭环项独立记录。

本轮维护：[2026-11-07 全量依赖评估](dependencies/dependency-audit-2026-11-07.md)、[实施记录](dependencies/dependency-upgrade-2026-11-07.md)与[实施前失败矩阵](verification/dependency-upgrade-2026-11-07-failure-matrix.md)。状态以实施记录的最终验收为准。

上游修复评估：[2026-11-17 v0.15.4–v0.15.10 修复吸收清单](dependencies/upstream-bugfix-assessment-2026-11-17.md) — 原始评估及取舍；用户已批准实施，当前结果以实施记录为准。

上游修复实施：[实施前失败矩阵](verification/upstream-bugfix-2026-11-17-failure-matrix.md)与[2026-11-17 实施记录](verification/upstream-bugfix-2026-11-17-implementation.md) — F01–F08已实施，新增21项流程覆盖；最终门禁及范围见实施记录。

历史维护：[2026-10-16 全量依赖升级评估](dependencies/dependency-audit-2026-10-16.md)；[CI 修复失败矩阵](verification/ci-repair-failure-matrix-2026-10-16.md)；[CI 修复验证记录](verification/ci-repair-2026-10-16.md)。

升级规划：[2026-10-18 上游 0.15.3 与依赖升级执行规划](dependencies/upgrade-plan-2026-10-18.md) — Codex 已完成评估与目标冻结，交 DSH 执行；实施状态以独立验收记录为准。

升级执行：[失败矩阵](verification/upgrade-2026-10-18-failure-matrix.md)与[实施记录](verification/upgrade-2026-10-18-implementation.md)（DSH，2026-10-18；机器结果 [upgrade-2026-10-18.json](verification/results/upgrade-2026-10-18.json)）— 明确列出已完成、技术阻断与未验证项，diff 保留待复核。

升级复核：[2026-10-19 首轮复核](verification/upgrade-2026-10-19-review.md) — 尚未验收通过；已确认 HEIC 与自定义模型兼容问题，记录四项偏离裁定和 DSH 续做要求。

升级续审：[2026-10-19 第二轮复核](verification/upgrade-2026-10-19-review-2.md) — 尚未验收通过；复现 HEIC 打包解析与 Chat Starters 失败路径，要求修正模型保存、验收计数并定位 critical 挂起。

升级收口：[2026-10-20 实施清单](dependencies/upgrade-closeout-2026-10-20.md) — Codex 直接实施剩余产品修复和验收；按用户要求在独立工作树验收，不包含并行的前端设计与字体迁移。

| Document | Status | Purpose |
| --- | --- | --- |
| [Project README](../README.md) / [中文](../README.zh-CN.md) | Current | Product introduction, capabilities, screenshots, setup, and positioning. |
| [Architecture overview](architecture/overview.md) | Current baseline | Repository topology, ownership, process/protocol boundaries, request path and persistence. Current follow-ups are selected in the [value register](process/implementation-value-register-2026-10-13.md); historical governance plans are archived. |
| [Electron app](../apps/electron/README.md) | Current | Desktop runtime, build, event contract, and diagnostics. |
| [Contributing](../CONTRIBUTING.md) | Current | Local setup, validation, and contribution workflow. |
| [Security](../SECURITY.md) | Current | Supported versions and private vulnerability reporting. |
| [Implementation value register](process/implementation-value-register-2026-10-13.md) | Accepted — current implementation register | R01–R07 implemented and locally verified; explicit closures, five reopening conditions and fifteen release gates, with L01/L02 verified locally on Windows. |
| [CLI reference](guides/cli.md) | Current | Headless server client, commands, TLS, and scripting. |
| [Pi kernel baseline](guides/pi-kernel.md) | Current | Single-backend runtime contract, lifecycle, tool synchronization, and upgrade checks. |

## Architecture

Current upstream work: [0.15.0 / 0.15.1 non-UI implementation](verification/upstream-0.15-non-ui-implementation-2026-10-15.md), with the [pre-implementation failure matrix](verification/upstream-0.15-non-ui-failure-matrix-2026-10-15.md). Authorized on 2026-10-15; the existing Pi 1.2.0 upgrade and visual design remain the baseline.

| Document | Status | Scope |
| --- | --- | --- |
| [Chat popout card failure matrix](verification/markdown-popout-card-failure-matrix-2026-10-12.md) | Written before implementation; browser verified | Restore centered cards and Markdown source mode; 18 browser scenes and archived before/after evidence. [Results](verification/results/markdown-popout-card-2026-10-12/README.md). |
| [Governance domain ownership](architecture/governance-domain-ownership.md) | Accepted | Configuration, protocol, Pi and product assembly ownership. |
| [Model-facing harness](architecture/model-facing-harness.md) | Implemented on branch; local verification | Prompt compilation, tool contracts/discovery/effects, task continuity, explicit skills and source/plugin boundaries; evidence limits are explicit. |
| [Architecture overview](architecture/overview.md) | Current baseline | Structural map; §10 lists the known drift and tech debt without owners. |
| [Durable Agent Runtime ADR](architecture/durable-agent-runtime.md) | Accepted, implemented baseline | Runtime Host authority, T1/T2 effects, recovery and projections. Compatibility storage remains; target expansions and read-model retirement are governed by the value register. |
| [Authentication and process lifecycle](architecture/authentication-process-lifecycle.md) | Accepted, implemented | Persistent cookie revocation scope, exact Origin/proxy trust, fail-closed storage and bounded global-failure shutdown. Native-platform limits are explicit. |
| [Durable Runtime boundary redesign](architecture/durable-runtime-boundary.md) | Implemented — B0–B5 | Runtime Kernel/Host ownership, restricted APIs, external adapters, resolved dependency gate and independent Pi/crash verification. Replaces the earlier nine-service split; evidence and coverage limits are linked from the document. |
| [Session snapshot storage and bounded reads](architecture/session-snapshot-reads.md) | Accepted | Immutable snapshots, 512 KiB chunked reads, lease limits, and the compact snapshot-reference format. |
| [Capability adoption and operating conventions](architecture/capability-adoption-2026-10.md) | Accepted | What was adopted from upstream 0.14.0 and Pi 1.0.2, plus four deliberate deferrals with the evidence each needs before re-evaluation. |
| [Phase A identity freeze](architecture/phaneris-phase-a-identity-freeze.md) | Completed stage record | Frozen identity list and drift-check machinery. Namespace availability was only partly verified — unverified items are listed in-file. |
| [Phase B brand identity](architecture/phaneris-phase-b-brand-identity.md) | Completed stage record | Independent package/application/data identity. Optional services are null with no upstream fallback; external ownership, signing and release acceptance remain conditional release work. |
| [OpenUI intelligent UI target architecture](architecture/openui-intelligent-ui.md) | Proposed — documentation only; not approved for implementation | Target architecture, fence contract, security invariants, phased exit criteria and the rejected-design list for optional generated reply blocks. Expands the [design record](design/openui-reply-presentation-plan-2026-10-13.md); measurements live in the [evidence record](verification/openui-adoption-evidence-2026-10-14.md). |

## Guides

| Document | Status | Purpose |
| --- | --- | --- |
| [CLI reference](guides/cli.md) | Current | Commands, remote connections, TLS, scripting, and validation. |
| [Pi kernel baseline](guides/pi-kernel.md) | Current | Kernel version, run chain, lifecycle constraints, tools and sources, model discovery, prompt cache. |
| [Theme authoring prompt](guides/theme-authoring-prompt.md) | Current | Copy-paste prompt encoding the 39-token field set, schema limits, and the Shiki theme whitelist. |
| [Graphite theme](guides/graphite-theme.md) | Implemented | A deliberately colourless theme: token choices, the density decision, and its verification measurements. |

## Dependencies

| Document | Status | Scope |
| --- | --- | --- |
| [Dependency relationship analysis](dependencies/dependency-graph-2026-10-06.md) | Historical measurements; cleanup continued through governance | Workspace/subpath declarations, borrowed dependencies and lock ownership have been adjudicated. Current results are in the [governance ledger](process/governance-completion-2026-10-11.md). |
| [Full dependency audit](dependencies/dependency-audit-2026-10-03.md) | Dated audit (2026-10-03) | Per-item version and security assessment across 186 direct controls, with evidence CSVs. |
| [September 2026 dependency upgrade](dependencies/dependency-upgrade-2026-09.md) | Point-in-time record | Direct-package versions, Python pins, and the exceptions kept. |
| [October 2026 dependency upgrade](dependencies/dependency-upgrade-2026-10-03.md) | Implemented (batches A–F), point-in-time record | Upgrade execution and artifact limits. Historical pending dependency/renderer suggestions do not override current source, budgets or ownership decisions. |

## Design records

| Document | Status | Scope |
| --- | --- | --- |
| [OpenUI reply presentation assessment and plan](design/openui-reply-presentation-plan-2026-10-13.md) | Proposed — documentation only; not approved for implementation | Optional generated reply blocks, custom Phaneris components, text fallback, compatibility and evidence gates. Proposal status is recorded in the [value register](process/implementation-value-register-2026-10-13.md); no prototype or dependency installation is authorized. |
| [AI settings replan](design/ai-settings-replan.md) | Implemented | Connections → Conversation → Advanced structure, verified by 20 acceptance scenarios. |
| [Decision assistance and Run](design/decision-assistance-run-plan.md) | Implemented | Configuration responsibilities, session decisions, application evidence and accounting; current results in verification. |
| [Default redesign](design/default-redesign/README.md) | Implemented | The built-in Default theme (light/dark palettes, canonical JSON, static styles) with preview assets. |
| [Plugin bundles design](design/plugin-bundles-design.md) | Implemented | Aggregating skills, sources, and a prompt fragment into an Agent Plugins 1.0.0 package. |
| [Plugin bundles decision register](design/plugin-bundles-decisions.md) | 0 open / 0 REC | The decisions the plugin-bundle implementation rests on, with the alternative each rejected. |
| [Theme engine design](design/theme-engine-design.md) | Implemented | Semantic theme engine decisions and implementation history. Current fields live in [`theme.ts`](../packages/shared/src/config/theme.ts). |
| [Generated theme contract](design/theme-contract.generated.md) | Accepted / generated | Current fields, four built-ins, runtime validation and motion parity. |
| [Theme hosts and rollout](design/theme-hosts-and-rollout.md) | Accepted | Host/content ownership, visual debt and rollback boundaries. |
| [New-session hero design](design/new-session-hero-design.md) | Implemented | Design record for the empty-session landing. |

## Verification

Reproducible browser and packaged-client checks live in [`scripts/verification/`](../scripts/verification/); recorded JSON results live in [`verification/results/`](verification/results/). See the [verification index](verification/README.md) for commands and platform notes.

| Document | Status | Scope |
| --- | --- | --- |
| [Pi SDK 1.5.0 upgrade](verification/pi-sdk-1.5.0-upgrade.md) | Implemented; Windows kernel verification | Exact SDK graph, JSON Schema coercion, large streamed tool calls, real 1.3.0 history recovery, codemode and validation evidence. |
| [Pi SDK 1.2.0 upgrade](verification/pi-sdk-1.2.0-upgrade.md) | Implemented; Windows kernel verification passed; full-suite baseline exceptions recorded | Exact SDK graph, codemode result compatibility, real 1.1.0 history recovery, bundled runtime hashes and verification limits. |
| [Session title and image sharing](verification/session-image-sharing.md) | Implemented; Windows client and browser verified | Inline rename, shared header controls, per-message image export, memory-only preview/copy and explicit session-local save. |
| [Theme and frontend visual audit failure matrix](verification/frontend-theme-visual-audit-failure-matrix-2026-10-12.md) | Written before audit probes; audit evidence recorded | Independent theme/CSS/interaction checks and remaining real-host E2E. [Reproduction evidence](verification/results/frontend-theme-visual-audit-2026-10-12/README.md). |
| [Scale & theme consistency failure matrix](verification/scale-theme-consistency-failure-matrix.md) | Written before implementation; evidence status per row | 20 failure modes for scale tiers, theme radius/density, hairlines, masks, motion collapse, IME and sash guards. |
| [State matrix](verification/state-matrix.md) | Maintained | Five states × ten surfaces; recovery path required for every cell. |
| [Scale & theme system implementation](verification/frontend-scale-contract-implementation-2026-10-17.md) | Implemented; contract and real-app evidence recorded | Four-wave delivery: baseline, DESIGN.md/PRODUCT.md constitution, ESLint scale gate, primitive convergence, optical and motion upgrades. [Screenshots](verification/results/scale-contract-2026-10-17/). |
| [Frontend P2 fixes](verification/frontend-p2-fixes-2026-10-17.md) | Implementation and browser verification | Copy feedback with reduced motion, scroll viewport masks, and runtime high-DPI hairlines. |
| [Frontend design wave 1 (focus, contrast, drift gates)](verification/frontend-design-w1-failure-matrix-2026-10-20.md) | Implemented; rendered-browser evidence recorded | Focus visibility for composite fields and separators, 391 sub-AA text sites migrated to `--text-secondary`, the Ink dark palette corrected, two new gates (`check:design-drift`, `check:contrast-floor`) plus a cleaned motion vocabulary. [Recorded results](verification/results/frontend-design-w1-2026-10-20/README.md). |
| [Frontend design wave 2 (metrics, status colour, icons)](verification/frontend-design-w2-failure-matrix-2026-10-20.md) | Implemented; rendered-browser evidence recorded | One type scale (832 sites renamed, Tailwind's rem scale aliased onto the tiers), one control-geometry model with a user-facing interface scale, 172 raw palette classes replaced by the four status roles, and one icon-stroke source plus a shared mono file glyph. [Recorded results](verification/results/frontend-design-w2-2026-10-20/README.md). |
| [Frontend design wave 3–4 (accessibility policy, author tooling, draw budget)](verification/frontend-design-w34-failure-matrix-2026-10-20.md) | Implemented; rendered-browser evidence recorded | Dialog focus policy replaces every `autoFocus` with a declared `useInitialFocus()` ref (22 occurrences, ledger −18), label/media/separator semantics, an axe-core audit over a real surface with a 44px touch-target sweep, theme-compiler contrast warnings for authored tokens, and a frozen 200-turn draw-cost budget that found a 100 ms append stall. [Recorded budget](verification/results/long-session-budget-2026-10-20/README.md) · [axe run](verification/results/a11y-audit-2026-10-20/README.md) · [visual baselines](verification/visual-baselines/README.md). |
| [Frontend system audit and optimization plan](verification/results/ui-system-audit-2026-10-21/FRONTEND-SYSTEM-AUDIT.md) | Audit complete; W0–W5 implementation in progress | Design-system audit (merge layer, control heights, chrome stack, board palette, workbench width) and the merged optimization plan it produced: [plan](verification/results/ui-system-audit-2026-10-21/FRONTEND-OPTIMIZATION-PLAN-2026-10-21.md). Gates added along the way: `audit:ui-merge`, `test:ui:primitives`, `test:ui:chrome`. Evidence: [primitives](verification/results/ui-primitives-w0/ui-primitives.json) · [chrome](verification/results/panel-chrome/panel-chrome.json) · [draw budget](verification/results/long-session-budget-w1/long-session-budget.json) · [shell](verification/results/shell-visual-w2-surface/shell-visual.json). |
| [Theme contract failure matrix](verification/theme-contract-failure-matrix-2026-10-12.md) | Written before W2–W5 implementation | Validation, roles, domains, adapters and governance mutation gates. |
| [Governance completion failure matrix](verification/governance-completion-failure-matrix.md) | Written before implementation | G3–G8 failure cases and actual workflow acceptance. |
| [Verification index](verification/README.md) | Maintained | Commands, platform notes, and result locations. |
| [Governance first wave failure matrix](verification/governance-first-wave-failure-matrix.md) | Written before implementation; locally verified | G1 evidence isolation, CI/coverage/warning canaries, Babel type-import detection, plugin transactions and Runtime branch lifecycle. [Evidence](verification/results/governance-first-wave-2026-10-11/README.md). |
| [Governance authentication/lifecycle failure matrix](verification/governance-auth-lifecycle-failure-matrix.md) | Written before corresponding fixes; locally verified | Real process restart/logout, canonical JWT replay, Origin/proxy/body limits, fatal exits, Runtime quiesce and cleanup ownership. [Evidence](verification/results/governance-second-wave-2026-10-11/README.md). |
| [Durable Runtime boundary failure matrix](verification/durable-runtime-boundary-failure-matrix.md) | Written before implementation; coverage recorded | Independent Host/Pi execution, real T1/T2 process crashes, delivery, settlement, adapters and lifecycle. Links repeatable evidence and explicitly untested combinations. |
| [Theme and architecture gate failure matrix](verification/theme-and-architecture-gate-failure-matrix.md) | Written before implementation; coverage recorded (19 mutations) | Failure modes for the theme-declaration invariant (FA01–FA12) and the architecture gate (FB01–FB11). §1 records the pre-implementation facts, including that CI was red on `main`; §4 records what was and was not verified, and the sandbox limit on `test:doc-tools`. |
| [Dependency and declaration cleanup failure matrix](verification/dependency-declaration-cleanup-failure-matrix.md) | Written before implementation; coverage recorded | Failure modes for batch C (FC01–FC15): the local replacement for `incr-regex-package`, which declarations are genuinely dead versus peer providers, lockfile consistency, and the 26 undeclared cross-package subpaths. §4 records what was and was not verified, including that the lock's orphaned entries were **not** pruned. |
| [Bundle hygiene and event surface failure matrix](verification/bundle-hygiene-and-event-surface-failure-matrix.md) | Written before implementation; coverage recorded | Batch D (FD01–FD05): removing the playground packaging input, the `main.cjs` ratchet, and the katex evaluation. Batch E (FE01–FE04): the automation-event emitter gate. §4 records that the initial graph also shrank 89 → 71 chunks, and that the eight unemitted events stay in the vocabulary on purpose. |
| [Server security hardening failure matrix](verification/server-security-hardening-failure-matrix.md) | Written before implementation; coverage recorded | Batch F (FF01–FF13): the failure-only rate limiter, opt-in token printing, request-body ceiling, cookie rename with legacy read, and trusted-proxy peer check. §4 lists what remains open — JWT revocation persistence, Origin validation, secret rotation. |
| [Motion audit](verification/motion-audit.md) | Implemented | Coverage map, confirmed issues (M01–M16), design differences, and deferred risks (V01–V08). |
| [Motion specification](verification/motion-specification.md) | Landed as the implementation baseline | Shared motion semantics, parameters, states, and lifecycle contract. |
| [Motion validation matrix](verification/motion-validation.md) | Historical per-path coverage; selected gaps retained | Its P markers record unexecuted checks at that wave. Current key-path verification is R03; supported-platform and physical-device scope is conditional C01 in the value register. |
| [Motion implementation status](verification/motion-implementation-status.md) | Implemented; coverage limits retained | M01–M16/V01–V08 history and known untested paths. Remaining entries are not an independent promise to exhaust the full matrix. |
| [AI settings structure](verification/ai-settings-structure.md) | Implemented | Acceptance for the Connections → Conversation → Advanced structure. |
| [Session decisions](verification/session-decisions.md) | Implemented | Session, browser and isolated Electron acceptance, scope and accounting evidence. |
| [Decision Run failure matrix](verification/decision-run-failure-matrix.md) | Written before implementation | Failure cases for session ownership, real application, costs, persistence and UI. |
| [AI settings structure failure matrix](verification/ai-settings-structure-failure-matrix.md) | Written before implementation | Failure scenarios recorded before product code changed. |
| [AI settings runtime refinement](verification/ai-settings-runtime-refinement.md) | Implemented | Default theme and script-runtime verification. |
| [AI settings runtime failure matrix](verification/ai-settings-runtime-failure-matrix.md) | Written before implementation | Acceptance conditions recorded before product code changed. |
| [Default theme application](verification/default-theme-application.md) | Implemented | Built-in Default replacement, local packaged client, macOS x64. |
| [Default theme application failure matrix](verification/default-theme-application-failure-matrix.md) | Written before implementation | Failure conditions for the built-in Default swap. |
| [Default purple sidebar](verification/default-purple-sidebar.md) | Implemented | Exact Default purple restoration and New Session surface. |
| [Default purple sidebar failure matrix](verification/default-purple-sidebar-failure-matrix.md) | Written before implementation | Acceptance conditions for the Default purple restoration. |
| [Installer skin refinement](verification/installer-skin-refinement.md) | Procedure; **no recorded result in `results/`** | Acceptance checks and native capture commands for the branded NSIS skin. |
| [UI refinement failure matrix](verification/ui-refinement-failure-matrix.md) | Written before implementation | Scope and failure conditions for the Twilight/Gantt/installer work. |
| [OpenUI adoption evidence](verification/openui-adoption-evidence-2026-10-14.md) | Recorded measurements — documentation only; not an implementation authorization | Resolves the unknowns the OpenUI proposal left open: real dependency install and peer compatibility, the `openui-lang` fence contract, measured prompt cost (built-in vs curated library), package/build footprint, telemetry source behaviour, and the tool-execution constraint points. Adds suggested scenes OU19–OU24. Discloses a scratch-directory install outside the authorized scope. |

## Current implementation queue

| Document | Status | Scope |
| --- | --- | --- |
| [Implementation value register](process/implementation-value-register-2026-10-13.md) | Accepted, updated 2026-10-14 | Sole current record of R01–R07 completion, C01–C05, L01–L15, closed proposals, source evidence and exit criteria. |

Twenty-three former plans, placeholders and dated research documents were moved to `archive/`. Their full source list and adjudications are in the [register](process/implementation-value-register-2026-10-13.md). The archive preserves original proposals and historical facts; a historical “next step” does not reopen work.

## Process — current references and evidence

| Document | Status | Scope |
| --- | --- | --- |
| [Second project governance audit and plan](process/project-governance-round2-plan-2026-10-16.md) / [implementation results](verification/project-governance-round2-implementation-2026-10-16.md) | Implemented — local verification, 2026-10-16 | Four bounded fixes; 24 new and 52 existing scenes, full workspace tests, typecheck, lint and current performance budgets pass. Startup/compiler intermittency and the Windows server distribution limit remain explicitly recorded. |
| [Project governance audit and plan](process/project-governance-audit-plan-2026-10-16.md) / [implementation results](verification/project-governance-implementation-2026-10-16.md) | Implemented — local verification, 2026-10-16 | Eight bounded fixes, 19 targeted scenes, 33 existing scenes and full workspace tests passing; cold navigation and Windows server distribution limits remain. Obsolete icon design notes were removed at the user's request; documentation checks now pass. |
| [Governance ownership inventory](process/governance-ownership-inventory-2026-10-11.md) | Accepted reference | Configuration ports, SessionManager ownership, dependencies, cycles and presentation-storage decisions. |
| [Governance completion ledger](process/governance-completion-2026-10-11.md) | Implemented; maintained reference | G0–G8 source adjudication, local acceptance and external verification limits; no separate open implementation queue. |
| [Governance G3–G8 evidence](verification/results/governance-completion-2026-10-11/README.md) | Pre-audit snapshot | Frozen manifests, archive selection and independent SHA verification. |
| [Governance closeout evidence](verification/results/governance-closeout-2026-10-11/README.md) | Locally verified | Audit fixes and original acceptance artifacts; current unfinished work is selected in the register. |
| [Historical governance-plan redirect](process/architecture-code-governance-implementation-plan-2026-10-11.md) | Link compatibility only | Keeps frozen evidence links valid; the full plan is archived. |
| [Historical theme-plan redirect](process/theme-engine-frontend-governance-plan-2026-10-12.md) | Link compatibility only | Keeps frozen evidence links valid; W1–W5 implementation is complete within recorded scope. |

## Archive — superseded or retired

These preserve decisions and evidence. Their paths, line numbers, versions, and gap lists may describe the repository at the date recorded rather than today.

| Document | Why archived |
| --- | --- |
| [Original code audit](archive/code-audit-2026-08-01.md) | Historical snapshot; original OPEN findings require source revalidation and are not an owned current backlog. |
| [Right-panel audit](archive/right-panel-audit-report.md) | Superseded by later Workbench and Run redesigns; its P2 list is explicitly not a backlog. |
| [Trajectory vs VanDSH comparison](archive/trajectory-vs-vandsh-comparison.md) | Superseded by Run Overview/Trajectory/Context/Map. TTFT, generation time and throughput now exist in the event adapter and Inspector; old missing-feature claims retain their historical date. |
| [Univer and Workbench integration plan](archive/univer-native-workbench-integration-plan.md) | Univer was retired on 2026-08-30 with no migrator. The Artifact/Workbench foundation it describes is still valid; only the Univer chapters are dead. |
| [Native Design Layer](archive/native-design-layer-architecture-plan.md) | Closed current proposal; historical target design only. Artifact/image-generation capabilities remain implemented. |
| [Pi SDK 1.1.0 and upstream 0.14.1 plan](archive/pi-sdk-1.1.0-upstream-0.14.1-plan.md) | 已归档（2026-10-13）：**Implemented and verified on Windows** — Approved scope, frozen baselines, adoption decisions and deliberate deferrals. |
| [Pi 1.1.0 / Craft 0.14.1 implementation](archive/pi-sdk-1.1.0-upstream-0.14.1-implementation.md) | 已归档（2026-10-13）：Complete; performance scope is limited — B0–B5 results, 6,289 passing tests, final package evidence, same-drive smoke, earlier failures and reproduction commands. |
| [Pi 1.1.0 implementation failure matrix](archive/pi-110-implementation-failure-matrix.md) | 已归档（2026-10-13）：Written before implementation — Failure conditions and acceptance boundaries for B0–B5. |
| [Pi 1.1.0 / Craft 0.14.1 handoff](archive/pi-sdk-1.1.0-upstream-0.14.1-handoff.md) | 已归档（2026-10-13）：Historical checkpoint — B0–B3 completed; B4/B5 continuation details recorded before work resumed. |
| [Governance first wave ledger](archive/governance-first-wave-2026-10-11.md) | 已归档（2026-10-13）：Historical G0/G1/G2a acceptance snapshot — Original source adjudication and evidence; current execution results are in the completion ledger. |
| [Governance second wave ledger](archive/governance-second-wave-2026-10-11.md) | 已归档（2026-10-13）：Historical G2b/G2c acceptance snapshot — Cookie/Origin/cleanup evidence at that wave; later native acceptance is in the completion ledger. |
| [System cleanup and optimization plan](archive/system-cleanup-optimization-plan-2026-10-10.md) | 已归档（2026-10-13）：Batches **A–H implemented**; G continued through governance G3/G5 — The landed cleanup and its corrected findings are recorded in §7–8. Batch G's config/storage and Pi entry boundaries were implemented through G3/G5 in the governance completion; the existing automation vocabulary and deliberately deferred security/rendering work remain explicitly limited. |
| [Workstream sequencing](archive/workstream-sequencing-2026-10-06.md) | 已归档（2026-10-13）：Dated sequencing record; step 5 superseded by implemented boundary; step 1 since landed — Original six-step plan and decisions. The Runtime boundary implementation replaces its nine-service / pure-move approach; its step 1 race is fixed (see the system cleanup plan §2.6), its remaining ownership cuts were continued in governance G3–G7, with deliberate deferrals recorded in the completion ledger. |
| [Project assessment and roadmap](archive/project-assessment-and-roadmap-2026-08-31.md) | 已归档（2026-10-13）：Historical roadmap; governance continued through G0–G8 — Feature ideas retain their original deferrals; current architecture and code ownership adjudication is in the completion ledger. |
| [Upstream 0.13.4 absorption](archive/upstream-0.13.4-absorption.md) | 已归档（2026-10-13）：Implemented; item 6 deliberately not adopted |
| [Upstream 0.13.5–0.13.6 absorption](archive/upstream-0.13.5-0.13.6-absorption.md) | 已归档（2026-10-13）：Implemented (batches B0–B5) |
| [Upstream 0.14.0 absorption](archive/upstream-0.14.0-absorption.md) | 已归档（2026-10-13）：Implemented; delivery is now in `main` (verified 2026-10-06) |
| [Upstream 0.14.0 B4–B5](archive/upstream-0.14.0-b4-b5.md) | 已归档（2026-10-13）：Implemented; delivery is now in `main` (verified 2026-10-06) |
| [Upstream 0.14.0 bridge cleanup](archive/upstream-0.14.0-bridge-cleanup.md) | 已归档（2026-10-13）：Applied |
| [Capability integration](archive/capability-integration-2026-10-03.md) | 已归档（2026-10-13）：First mechanism batch; superseded by the completion record |
| [Capability completion](archive/capability-completion-2026-10-04.md) | 已归档（2026-10-13）：Seven work packages closed; full migration deliberately deferred |
| [Calendar and Gantt implementation status](archive/calendar-gantt-implementation-status.md) | Historical multi-wave implementation, including calendar migration, state persistence, task editor and gates. Remaining scope is narrowed to R06/C02 in the value register. |
| [Performance optimization plan](archive/performance-optimization-plan-2026-09-01.md) | 已归档（2026-10-13）：Implemented (first round) |
| [Performance implementation](archive/performance-implementation-2026-09-10.md) | First optimization round implemented. The historical 15 MB main target is closed; current measured build/performance ratchets remain enforced. |
| [Repository cleanup](archive/repository-cleanup-2026-09-27.md) | 已归档（2026-10-13）：Executed |
| [Durable runtime implementation handoff](archive/craftagent-durable-runtime-handoff.md) | 已归档（2026-10-13）：Historical handoff; superseded operationally by the accepted ADR |
| [Native file preview implementation](archive/native-file-preview-implementation.md) | 已归档（2026-10-13）：Implemented on `codex/native-file-preview` |
| [Project deep analysis](archive/Phaneris_Project_Deep_Analysis.md) | 已归档（2026-10-13）：2026-10-04 — Whole-project assessment and roadmap (§21). Not an owned plan; some findings have since been fixed. |
| [Upstream 0.14.0 assessment](archive/upstream-0.14.0-assessment.md) | 已归档（2026-10-13）：2026-10-03 — Pre-approval snapshot; batches B1–B5 have since landed. |
| [Calendar/Gantt library replacement](archive/calendar-gantt-library-replacement-assessment.md) | 已归档（2026-10-13）：2026-09 — Calendar replaced (FullCalendar); Gantt deferred with stated triggers. |
| [Pi SDK 1.0.0 upgrade assessment](archive/pi-sdk-1.0.0-upgrade-assessment.md) | Historical upgrade snapshot; subsequent capability adoption is recorded separately. Old P1/P2/P3 labels are not a current rollout plan. |

## Release history

- Versioned user-visible history lives in [`apps/electron/resources/release-notes/`](../apps/electron/resources/release-notes/).
- The unreleased changelog is [`next.md`](../apps/electron/resources/release-notes/next.md).
- Release notes are immutable history after release; do not rewrite older entries to match current architecture.

## Documentation maintenance rules

1. Current guides describe observable behavior, not the development story that produced it.
2. Architecture documents must declare one of: `proposed`, `accepted`, `deferred`, `superseded`, or `historical` — on an explicit `Status:` line. `bun run check:docs` enforces this.
3. Completed, closed and superseded plans move to `archive/` with an archival note. Unfinished work is maintained only in the [implementation value register](process/implementation-value-register-2026-10-13.md), with evidence, benefit, scope and exit criteria; reopening a closed proposal requires a concrete trigger. Current architecture/guides/ownership references stay in their own categories. Frozen evidence and released notes retain their original bytes; only necessary legacy link redirects remain. Media policy is in the [verification index](verification/README.md#档案裁剪).
4. User-visible changes update `release-notes/next.md` in the same change.
5. README screenshots live in `docs/assets/readme/`; use descriptive filenames and remove superseded assets rather than accumulating galleries.

### The gate

`bun run check:docs` (wired into `validate:ci`) fails on:

- a relative link that does not resolve, or a machine-specific absolute path (`E:/…`, `/Users/…`);
- an architecture document without a rule-2 `Status:` line;
- a document not reachable from this index (directly, or through a subdirectory README).

Fix current documents. A missing frozen artifact may only use an [exact source/target SHA exception](../scripts/doc-artifact-exceptions.json) with owner and recovery condition; the warning remains visible and does not certify the missing evidence. Newly broken links still fail.
