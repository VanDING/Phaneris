# 研发阶段记录索引

这些条目保留了编写时的实施状态、验收范围和证据。查阅当前架构与开发入口请从[文档首页](../README.md)进入。

## 2026 年 10 月至 11 月

当前本地工作树收尾与验收：[M0 最终记录](../process/m0-closeout-implementation-2026-10-28.md)（2026-10-29，本机 Windows 验证快照）。[2026-10-21 main 整合记录](../verification/main-consolidation-2026-10-21.md)保留为历史；下文列出各阶段实施与验证。

[常驻助手跨运行学习实施方案](../architecture/resident-assistant-cross-run-learning-plan-2026-11-27.md)（2026-11-27，accepted）。覆盖经验提炼、受管技能发布、Worker 显式选择和可复现的机制验收。

[Assistant 任务摘要、对话计时与历史管理](../architecture/assistant-settings-history-and-run-state-2026-11-24.md)（2026-11-24）。

常驻助手工作连续性修复（2026-11-17）：[实施与验证](../verification/resident-work-continuity-implementation-2026-11-17.md)、[先行失败矩阵](../verification/resident-work-continuity-failure-matrix-2026-11-17.md)。保留前台 HEAD，贯通原话要求、准备视图、实际 producer 与业务准入；部署及生产修复边界见验证记录。

架构重构（2026-11-16）：[实施记录](../architecture/refactoring-progress.md)、[提交确认与恢复边界](../architecture/mutation-boundaries.md)、[会话与任务 RPC 工作区范围](../architecture/rpc-workspace-scope.md)。已批准方案正在独立架构分支实施和全项目复审；本地证据与平台限制见实施记录。

后续版本安排（2026-11-08）：[0.6.3 共用上下文核心与助手分支管理](../architecture/resident-assistant-context-0.6.3-plan-2026-11-08.md) — accepted，已实施并通过确定性、UI、检查点与门禁验收：三类 Session 共用原文、读取与请求组装，主助手按工作分支恢复，普通会话保持线性接续，Worker 使用本任务材料；补齐读取顺序、检查点、安全换段与实际请求验收；[0.6.4 助手任务管理](../architecture/resident-assistant-tasks-0.6.4-plan-2026-11-08.md) — 已实施并验收，保留 A–F/A2、D/E 的实测调查，完成自主并行、控制、Session 状态与看板可见性；[0.6.5 助手与 Board 并排交互](../architecture/resident-assistant-board-0.6.5-plan-2026-11-07.md) — deferred，原核心交互保持，暂不实施。0.6.4 自 2026-11-13 开始实施；0.6.5 继续延期。

0.6.3 实施与验收：[实施记录](../process/resident-context-0.6.3-implementation-2026-11-08.md)、[失败矩阵](../verification/resident-context-0.6.3-failure-matrix-2026-11-08.md)、[最终验收报告](../verification/resident-context-0.6.3-final-report-2026-11-09.md)。

0.6.4 已于 2026-11-13 按用户要求开始实施：[实施记录](../process/resident-assistant-tasks-0.6.4-implementation-2026-11-13.md)、[失败矩阵](../verification/resident-assistant-tasks-0.6.4-failure-matrix-2026-11-13.md)。源码现已覆盖 P0–P4：有界并行、资源与依赖、任务现场、排队修订、原授权续办及复核收口。本地 170 个场景与 9 项工程门禁通过；官方 DeepSeek HTTP 402 后，按用户选择改用 Command Goat，3 个真实主助手/Worker 样本的 7 项检查通过。证据、实际范围与未覆盖项见实施记录。

0.6.2 版本计划：[助手权限、能力认知与 Worker 管理](../architecture/resident-assistant-0.6.2-plan-2026-11-06.md) — implemented / validated，2026-11-07 完成源码与隔离 Windows 候选验收；23 工作流 / 392 场景、实际打包客户端 33 场景及真实主助手 3 个样本通过。读取、L0、执行上限与管理闭环的范围及未覆盖项见[实施与验收记录](../process/resident-assistant-0.6.2-implementation-2026-11-06.md)，安装版与真实 Work 数据未替换。

助手使用与维护：[权限、内置记忆、项目事实和个人知识来源](../guides/resident-assistant-memory.md)。

记忆现场修复：[2026-11-07 记忆索引、旧工作区身份和大体积会话读取](../process/resident-assistant-memory-repair-2026-11-07.md) — 保留原文与记忆权威，先复现旧库和超限失败，再做有界恢复及回归；现场生效状态见记录。

助手完整实施：[2026-11-05 实施与最终验收](../process/resident-assistant-native-rollout-2026-11-05.md) — 2026-11-06 完成权限、目录迁移、自动学习、Project 单一权威、L2/L3 与知识引用；21 个工作流、351 组场景通过本机 Windows 隔离验收。真实 Work 数据未迁移、已安装客户端未替换。

助手「更多」侧栏改版：[工作总览与交付物设计](../design/resident-assistant-overview-redesign-2026-11-05.md) — 已完成；当前/交付物/历史、独立详情、分页搜索、明确成果、快照版本及移出/恢复通过后端和桌面验收，范围见实施记录。

Assistant 统一委托重构（2026-11-18，设计中）：[最终方案（实施依据）](../architecture/assistant-refactor-final-2026-11-18.md)、[先行失败矩阵与分阶段验收清单](../verification/assistant-refactor-2026-11-18-failure-matrix.md)、[旧契约退役清单](../verification/assistant-refactor-2026-11-18-legacy-retirement.md)、[交接说明](../verification/assistant-refactor-2026-11-19-handoff.md)。前序材料：[重构总纲审阅稿](../architecture/assistant-redesign-2026-11-18.md)、[统一任务协调设计](../architecture/personal-agent-task-coordinator-2026-11-18.md)、[工作区助手设计](../architecture/workspace-assistant-redesign-2026-11-18.md)。首期把明确要求可靠地变成可执行的 Task；实际完成度以实施记录和验证产物为准。

侧边栏精修（2026-11-17）：[验收记录](../verification/sidebar-refinement-2026-11-17.md)、[实施前失败矩阵](../verification/sidebar-refinement-2026-11-17-failure-matrix.md)。

助手权限与记忆最终计划：[2026-11-05 综合实施计划](../architecture/resident-assistant-permissions-memory-final-plan-2026-11-05.md) — accepted；用户已批准完整实施，收敛个人内置记忆、主助手基本只读能力、助手专属目录、Project 事实归属与现有知识源接入。新增[委派启动、回执与 Source 现场诊断](../verification/resident-assistant-dispatch-receipt-source-investigation-2026-11-05.md)，将调度/恢复/交付和 Source 主动激活提前到目录迁移与记忆改造之前。包含迁移、实施顺序及先行失败矩阵；实际完成情况以实施记录及验证产物为准。

0.6.x 常驻助手：[架构与版本路线](../architecture/resident-assistant-0.6-roadmap-2026-11-03.md)、[实施进度与验证边界](../process/resident-assistant-implementation-2026-11-03.md)、[先行失败矩阵](../verification/resident-assistant-failure-matrix-2026-11-03.md)。2026-11-04 已贯通身份/角色、记忆与有界上下文、普通 Session 委派、事件消费/自动交付及顶部独立品牌入口。2026-11-05 根据 0.6.0 打包客户端实测修订为仅在助手页面打开的非模态悬浮概览，直接呈现任务与交付物；消息连接按需选择平台，已绑定渠道才常驻显示，面板排除记忆与上下文。详见[本轮实施与验证](../process/resident-assistant-followup-2026-11-05.md)和[本轮先行失败矩阵](../verification/resident-assistant-followup-failure-matrix-2026-11-05.md)。原 Logo 菜单及同一对话页继续保留；长期质量、真实外部消息账号与远端托管的未验证范围以各记录为准。[历史品牌入口与全屏原型](../prototypes/resident-assistant-entry-2026-11-03.html)保留为布局沿革。

M0 收尾：[实施与验证](../process/m0-closeout-implementation-2026-10-28.md)、[先行失败矩阵](../verification/m0-closeout-failure-matrix-2026-10-28.md) — accepted（2026-10-29，本机 Windows 候选）；完整 CI/critical、Harness 与实际打包应用通过；已纳入 [0.5.5 发布准备](../../apps/electron/resources/release-notes/0.5.5.md)，本机安装版不自动替换。

阶段评估与开发建议：[2026-10-28 治理方向评估与后续路线](../process/governance-review-and-development-direction-2026-10-28.md) — M0 本地收尾完成，M1–M3 仍为 proposed；评估 0.3.0 至 0.5.4 的投入与验证边界，建议有限稳定性收尾后转向成果反馈、实际交付和项目接续。

Session 基础架构收敛：[存储与生命周期契约](../architecture/session-storage.md)、[实施与验证记录](../process/session-foundation-implementation.md) — 消息身份与恢复、文件分支/传输、产品写入、草稿与成果归属及旧数据兼容。

启动与会话稳定性：[2026-10-28 调查与修复记录](../verification/startup-and-session-stability-investigation-2026-10-28.md) — 已完成 UUID 能力兼容、子框架加载隔离和中断工具消息配对的三处最小修复；历史白屏归因与未验证边界见记录。

白色字符启动界面：[2026-10-30 实施与验证](../verification/startup-letter-glitch-2026-10-30.md) — 加载仅显示字符，实际就绪后播放 Logo，再交接工作区；Windows 原生启动工作流 13 项通过。

CI 修复：[2026-10-31 失败矩阵与验收](../verification/ci-repair-2026-10-31.md) — 主题验收、缓存产物链接、连接探测时限与依赖安全更新。

API 接入与 AI 设置：[2026-10-28 修订与验收](../verification/api-connection-setup.md) — 接入动画、模型自动发现、辅助模型、连接图标、百分比压缩阈值、图像兼容端点与输出预算。

Run 上下文与图表：[2026-10-26 失败矩阵](../verification/run-context-accounting-failure-matrix-2026-10-26.md)、[配色与少请求图表评审](../prototypes/run-colors-2026-10-26/README.md) — 保留已确认方案与回归口径。

助手 Focus 面板优化：[已实施](../prototypes/resident-focus-panel-redesign-2026-11-20/README.md) — 档位条改为「一根条一个任务、等高、填充即状态」，去掉并存的标题切换条；记录字号收进 body 档；标题栏 peek 保持两栏，助手侧边栏改为靠右悬浮、自上而下单栏。

Default 主题收敛：[2026-10-23 修复与验证](../verification/default-theme-refinement-2026-10-23.md) — 仅保留 Default，统一派生算法、颜色职责与启动/运行时契约；旧配置保留模式和字体，用户主题文件不删除。

Harness 审查与实施：[系统职责及审查结论](../architecture/model-facing-harness.md)、[2026-10-22 实施记录](../process/model-harness-implementation-2026-10-22.md) — 新分支覆盖调用契约、检索、效果排序、任务连续性和 prompt 组装；保留 skill 显式选用设计，真实模型及原生环境验证限制见记录。

Harness 能力影响复审：[2026-10-23 第二轮审查](../architecture/harness-capability-review-2026-10-23.md) — 核对常驻工作流、内部工具暴露、结果加工、辅助决策与串行屏障；保存实施前探针与质量消融设计，后续实施见下方记录，尚未证明质量收益。

六个 Harness 对照：[2026-10-23 源码比较与改进方向](../architecture/six-harness-comparison-2026-10-23.md) — 固定 Pi、OMP、DSH、OpenCode、Claude 恢复仓库与 Codex 快照；比较设计取舍，复现 Read 二次处理，保存方案依据与实施前状态。

Harness 目标设计：[2026-10-23 系统设计方案](../architecture/harness-design-proposal-2026-10-23.md) — 基于六项目洞察，明确 Pi/宿主职责、能力与指导同源、结果及交付契约、连续性、辅助决策、迁移与验收；已授权分支实施，实际状态见下方记录。

Harness 能力实施：[2026-10-23 实施与验收](../process/harness-capability-implementation-2026-10-23.md)、[实施前失败矩阵](../verification/harness-capability-failure-matrix-2026-10-23.md) — 独立分支已完成结果与交付契约、能力家族和条件指导、输入投递、非阻塞建议与交接连续性；2026-10-24 本地通过 84 个 harness 场景，真实模型质量与发布尚未验证。

Harness 系统演进：[2026-10-25 系统方案](../architecture/harness-system-evolution-2026-10-25.md)、[实施记录](../process/harness-system-evolution-implementation-2026-10-26.md)、[实施前失败矩阵](../verification/harness-system-evolution-failure-matrix-2026-10-26.md) — 已随 0.5.0 合入 main；2026-10-26 的分支验收为本机 132 个 harness 场景，覆盖任务准备、能力暴露、材料操作、原生压缩所有权及长期任务连续性；质量对照与发行边界见实施记录。

Durable Runtime 连续性：[2026-10-26 修复与验证](../process/durable-runtime-continuity-implementation-2026-10-26.md) — 历史未知调用、后台记录失败与人工核对退出会话主路径；覆盖输入、实际结果、停止/退出、存储故障和任务节点恢复，真实工作区保留。

会话迟迟不开始：[2026-10-23 六例现场与分析复核](../verification/session-start-latency-review-2026-10-23.md) / [修复与 thinking 活动验证](../verification/conversation-start-fix-2026-10-23.md) — 修复活动传输、中文缓冲、截图等待及停止后错误结算；API 对超长思考的归因仍待控制实验。

本次专项：[防御逻辑与测试精简治理](../process/defensive-code-test-cleanup-2026-10-17.md)。

历史复杂度审计：[2026-10-28 过度工程化与复杂度债务审计](../process/overengineering-complexity-debt-audit-2026-10-28.md) — 723 条提交、259 条高风险路径、18 条重点提交的只读审计；确认 8 项、待确认 4 项，按收益/风险排序，未修改代码。

审计复核与规划：[2026-10-28 复杂度债务复核与全面实施方案](../process/complexity-debt-review-and-implementation-plan-2026-10-28.md) — 基于 v0.5.2 逐项修正 S1–S8/P1–P4，明确顺序实施、失败场景、证据保全与回滚边界；当前进度见实施记录。

复杂度治理实施：[2026-10-28 实施与验证记录](../process/complexity-debt-implementation-2026-10-28.md) — 派生写入、死路径、恢复流程、单后端分发与重复门禁已收敛，历史证据保留；组合验收限制与未闭环项独立记录。

本轮维护：[2026-11-07 全量依赖评估](../dependencies/dependency-audit-2026-11-07.md)、[实施记录](../dependencies/dependency-upgrade-2026-11-07.md)与[实施前失败矩阵](../verification/dependency-upgrade-2026-11-07-failure-matrix.md)。状态以实施记录的最终验收为准。

上游修复评估：[2026-11-17 v0.15.4–v0.15.10 修复吸收清单](../dependencies/upstream-bugfix-assessment-2026-11-17.md) — 原始评估及取舍；用户已批准实施，当前结果以实施记录为准。

上游修复实施：[实施前失败矩阵](../verification/upstream-bugfix-2026-11-17-failure-matrix.md)与[2026-11-17 实施记录](../verification/upstream-bugfix-2026-11-17-implementation.md) — F01–F08已实施，新增21项流程覆盖；最终门禁及范围见实施记录。

历史维护：[2026-10-16 全量依赖升级评估](../dependencies/dependency-audit-2026-10-16.md)；[CI 修复失败矩阵](../verification/ci-repair-failure-matrix-2026-10-16.md)；[CI 修复验证记录](../verification/ci-repair-2026-10-16.md)。

升级规划：[2026-10-18 上游 0.15.3 与依赖升级执行规划](../dependencies/upgrade-plan-2026-10-18.md) — Codex 已完成评估与目标冻结，交 DSH 执行；实施状态以独立验收记录为准。

升级执行：[失败矩阵](../verification/upgrade-2026-10-18-failure-matrix.md)与[实施记录](../verification/upgrade-2026-10-18-implementation.md)（DSH，2026-10-18；机器结果 [upgrade-2026-10-18.json](../verification/results/upgrade-2026-10-18.json)）— 明确列出已完成、技术阻断与未验证项，diff 保留待复核。

升级复核：[2026-10-19 首轮复核](../verification/upgrade-2026-10-19-review.md) — 尚未验收通过；已确认 HEIC 与自定义模型兼容问题，记录四项偏离裁定和 DSH 续做要求。

升级续审：[2026-10-19 第二轮复核](../verification/upgrade-2026-10-19-review-2.md) — 尚未验收通过；复现 HEIC 打包解析与 Chat Starters 失败路径，要求修正模型保存、验收计数并定位 critical 挂起。

升级收口：[2026-10-20 实施清单](../dependencies/upgrade-closeout-2026-10-20.md) — Codex 直接实施剩余产品修复和验收；按用户要求在独立工作树验收，不包含并行的前端设计与字体迁移。

## 已归档的方案与评估

These preserve decisions and evidence. Their paths, line numbers, versions, and gap lists may describe the repository at the date recorded rather than today.

| Document | Why archived |
| --- | --- |
| [Original code audit](code-audit-2026-08-01.md) | Historical snapshot; original OPEN findings require source revalidation and are not an owned current backlog. |
| [Right-panel audit](right-panel-audit-report.md) | Superseded by later Workbench and Run redesigns; its P2 list is explicitly not a backlog. |
| [Trajectory vs VanDSH comparison](trajectory-vs-vandsh-comparison.md) | Superseded by Run Overview/Trajectory/Context/Map. TTFT, generation time and throughput now exist in the event adapter and Inspector; old missing-feature claims retain their historical date. |
| [Univer and Workbench integration plan](univer-native-workbench-integration-plan.md) | Univer was retired on 2026-08-30 with no migrator. The Artifact/Workbench foundation it describes is still valid; only the Univer chapters are dead. |
| [Native Design Layer](native-design-layer-architecture-plan.md) | Closed current proposal; historical target design only. Artifact/image-generation capabilities remain implemented. |
| [Pi SDK 1.1.0 and upstream 0.14.1 plan](pi-sdk-1.1.0-upstream-0.14.1-plan.md) | 已归档（2026-10-13）：**Implemented and verified on Windows** — Approved scope, frozen baselines, adoption decisions and deliberate deferrals. |
| [Pi 1.1.0 / Craft 0.14.1 implementation](pi-sdk-1.1.0-upstream-0.14.1-implementation.md) | 已归档（2026-10-13）：Complete; performance scope is limited — B0–B5 results, 6,289 passing tests, final package evidence, same-drive smoke, earlier failures and reproduction commands. |
| [Pi 1.1.0 implementation failure matrix](pi-110-implementation-failure-matrix.md) | 已归档（2026-10-13）：Written before implementation — Failure conditions and acceptance boundaries for B0–B5. |
| [Pi 1.1.0 / Craft 0.14.1 handoff](pi-sdk-1.1.0-upstream-0.14.1-handoff.md) | 已归档（2026-10-13）：Historical checkpoint — B0–B3 completed; B4/B5 continuation details recorded before work resumed. |
| [Governance first wave ledger](governance-first-wave-2026-10-11.md) | 已归档（2026-10-13）：Historical G0/G1/G2a acceptance snapshot — Original source adjudication and evidence; current execution results are in the completion ledger. |
| [Governance second wave ledger](governance-second-wave-2026-10-11.md) | 已归档（2026-10-13）：Historical G2b/G2c acceptance snapshot — Cookie/Origin/cleanup evidence at that wave; later native acceptance is in the completion ledger. |
| [System cleanup and optimization plan](system-cleanup-optimization-plan-2026-10-10.md) | 已归档（2026-10-13）：Batches **A–H implemented**; G continued through governance G3/G5 — The landed cleanup and its corrected findings are recorded in §7–8. Batch G's config/storage and Pi entry boundaries were implemented through G3/G5 in the governance completion; the existing automation vocabulary and deliberately deferred security/rendering work remain explicitly limited. |
| [Workstream sequencing](workstream-sequencing-2026-10-06.md) | 已归档（2026-10-13）：Dated sequencing record; step 5 superseded by implemented boundary; step 1 since landed — Original six-step plan and decisions. The Runtime boundary implementation replaces its nine-service / pure-move approach; its step 1 race is fixed (see the system cleanup plan §2.6), its remaining ownership cuts were continued in governance G3–G7, with deliberate deferrals recorded in the completion ledger. |
| [Project assessment and roadmap](project-assessment-and-roadmap-2026-08-31.md) | 已归档（2026-10-13）：Historical roadmap; governance continued through G0–G8 — Feature ideas retain their original deferrals; current architecture and code ownership adjudication is in the completion ledger. |
| [Upstream 0.13.4 absorption](upstream-0.13.4-absorption.md) | 已归档（2026-10-13）：Implemented; item 6 deliberately not adopted |
| [Upstream 0.13.5–0.13.6 absorption](upstream-0.13.5-0.13.6-absorption.md) | 已归档（2026-10-13）：Implemented (batches B0–B5) |
| [Upstream 0.14.0 absorption](upstream-0.14.0-absorption.md) | 已归档（2026-10-13）：Implemented; delivery is now in `main` (verified 2026-10-06) |
| [Upstream 0.14.0 B4–B5](upstream-0.14.0-b4-b5.md) | 已归档（2026-10-13）：Implemented; delivery is now in `main` (verified 2026-10-06) |
| [Upstream 0.14.0 bridge cleanup](upstream-0.14.0-bridge-cleanup.md) | 已归档（2026-10-13）：Applied |
| [Capability integration](capability-integration-2026-10-03.md) | 已归档（2026-10-13）：First mechanism batch; superseded by the completion record |
| [Capability completion](capability-completion-2026-10-04.md) | 已归档（2026-10-13）：Seven work packages closed; full migration deliberately deferred |
| [Calendar and Gantt implementation status](calendar-gantt-implementation-status.md) | Historical multi-wave implementation, including calendar migration, state persistence, task editor and gates. Remaining scope is narrowed to R06/C02 in the value register. |
| [Performance optimization plan](performance-optimization-plan-2026-09-01.md) | 已归档（2026-10-13）：Implemented (first round) |
| [Performance implementation](performance-implementation-2026-09-10.md) | First optimization round implemented. The historical 15 MB main target is closed; current measured build/performance ratchets remain enforced. |
| [Repository cleanup](repository-cleanup-2026-09-27.md) | 已归档（2026-10-13）：Executed |
| [Durable runtime implementation handoff](craftagent-durable-runtime-handoff.md) | 已归档（2026-10-13）：Historical handoff; superseded operationally by the accepted ADR |
| [Native file preview implementation](native-file-preview-implementation.md) | 已归档（2026-10-13）：Implemented on `codex/native-file-preview` |
| [Project deep analysis](Phaneris_Project_Deep_Analysis.md) | 已归档（2026-10-13）：2026-10-04 — Whole-project assessment and roadmap (§21). Not an owned plan; some findings have since been fixed. |
| [Upstream 0.14.0 assessment](upstream-0.14.0-assessment.md) | 已归档（2026-10-13）：2026-10-03 — Pre-approval snapshot; batches B1–B5 have since landed. |
| [Calendar/Gantt library replacement](calendar-gantt-library-replacement-assessment.md) | 已归档（2026-10-13）：2026-09 — Calendar replaced (FullCalendar); Gantt deferred with stated triggers. |
| [Pi SDK 1.0.0 upgrade assessment](pi-sdk-1.0.0-upgrade-assessment.md) | Historical upgrade snapshot; subsequent capability adoption is recorded separately. Old P1/P2/P3 labels are not a current rollout plan. |
