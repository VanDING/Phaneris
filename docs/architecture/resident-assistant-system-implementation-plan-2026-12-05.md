# Phaneris 常驻助手的产品路线与实施方案

Status: accepted

2026-12-05 · 路线已确认，继续使用 Phaneris 自有运行时。首轮工程落点见[12 月 5 日验收](../verification/resident-assistant-system-2026-12-05.md)。12 月 6 日用户决定直接切换为唯一入口并退役旧代码，执行依据和验证结果见[入口切换记录](../verification/resident-assistant-cutover-2026-12-06.md)。历史以 `origin/main` 的 `4a52ec158` 为准，覆盖 0.6.0–0.6.15，另核对本地 0.6.16 准备提交 `5df48c03f`。对比对象为 Pots 0.9.0 的 `cc2ed455` 和其锁定的 Pi Durable 1.8.0。本方案承接 12 月 3 日已批准的主规划。[主线包版本](https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/package.json#L1-L8) · [前次主规划](resident-assistant-product-plan-2026-12-03.md) · [Pots 依赖清单](https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/package.json#L60-L70)

**已确定沿用 Phaneris 的产品设计和执行内核。Pi Durable 仅作为未来可单独评估的 Worker 驱动。** 下一阶段先让一个工作区的常驻助手稳定接住整项委托，最后能从原对话交回可用成果。沿这条路径引入 Pots 的事件归属、唤醒和投递回执。上游执行适配器的引入时机，由恢复语义和能实际移除的维护工作决定。

## 一、0.6.x 想把哪项工作从用户手里接过来

11 月 3 日，目标是一个工作区有一位可以长期对话、分发工作、接收成果的助手。11 月 18 日，用户把目标收紧为可靠委托，把工作顺序定为理解输入、识别任务、确认范围、记录要求、准备执行、分发、跟踪和验收，并明确**前五步优先**。11 月 27 日补入跨任务学习，11 月 30 日明确用户的注意力无法继续按 Session 分配。把这几条连起来，用户应能说一次、离开、换题、改口，最后回来判断工作成果。什么时候找执行者、等谁、如何追回结果，都应有明确的产品归属。[早期路线](resident-assistant-0.6-roadmap-2026-11-03.md) · [11 月 18 日协调助手方案](personal-agent-task-coordinator-2026-11-18.md) · [跨运行学习](resident-assistant-cross-run-learning-plan-2026-11-27.md) · [原始意图与开发记录索引](resident-assistant-product-plan-2026-12-03.md)

| 版本 | 实际发生的变化 | 对今天的约束 |
| --- | --- | --- |
| 0.6.0–0.6.2 | 建立工作区助手身份、有界主对话、内置记忆、授权原文读取、向普通 Session 委派和接回结果。后来补齐对既有 Worker 的查看、暂停、继续和补充材料。项目事实与知识来源各有归属。 | 简单查询留在前台。用户可以要求查看原件，复杂工作有独立执行现场，记忆按范围使用。[0.6.0](../../apps/electron/resources/release-notes/0.6.0.md) · [0.6.1](../../apps/electron/resources/release-notes/0.6.1.md) · [0.6.2](../../apps/electron/resources/release-notes/0.6.2.md) |
| 0.6.3–0.6.6 | 上下文分支共用原文，各项工作选自己的材料。加入多项委派、在途修订和复核，再加固任务发布、会话持久化及客户端。原定的 0.6.5 并排看板延期。 | 切换话题应当自然发生。分支属于内部材料管理，用户不应负责恢复分支或移动卡片才能接续工作。[上下文定稿与产品修订](resident-assistant-context-0.6.3-plan-2026-11-08.md) · [0.6.4](../../apps/electron/resources/release-notes/0.6.4.md) · [0.6.5](../../apps/electron/resources/release-notes/0.6.5.md) · [延期记录](resident-assistant-board-0.6.5-plan-2026-11-07.md) · [0.6.6](../../apps/electron/resources/release-notes/0.6.6.md) |
| 0.6.7–0.6.8 | 先用准备代次和材料指纹约束一次执行，再把跨执行的 Goal、任务定义版本、Assignment、依赖和验收交给宿主。模型侧准备代次退役，任务板实际交付。 | 用户改变的是业务要求。宿主负责确定受影响的任务版本、执行者和审批。当前 Worker 可以继续或换任，目标身份持续有效。[0.6.7](../../apps/electron/resources/release-notes/0.6.7.md) · [重构定稿](assistant-refactor-final-2026-11-18.md) · [退役范围](../verification/assistant-refactor-2026-11-18-legacy-retirement.md) · [0.6.8](../../apps/electron/resources/release-notes/0.6.8.md) |
| 0.6.9–0.6.12 | 做到任务摘要、成果和阻塞可见，从助手调用产品设置与自动化，改进长会话与文件修订核对。0.6.12 把纠正提炼为可指定版本的方法，送进下一项适用工作的 Worker。 | 同一句话可以既问进度又改设置。经验的使用需要在真实执行请求中看见，并支持停用和遗忘。[0.6.9](../../apps/electron/resources/release-notes/0.6.9.md) · [0.6.10](../../apps/electron/resources/release-notes/0.6.10.md) · [0.6.11](../../apps/electron/resources/release-notes/0.6.11.md) · [0.6.12](../../apps/electron/resources/release-notes/0.6.12.md) |
| 0.6.13–0.6.14 | 先登记 Task 和 Assignment 再派工，按范围取消并保留回执。已有自动化规则可以从前台启动，普通聊天收尾与工作区历史维护解耦。 | 助手必须能解释在办工作的归属和现状。后台履约不能让普通会话随历史增长而变慢。[生命周期与派工](task-lifecycle-and-dispatch-2026-11-29.md) · [0.6.13](../../apps/electron/resources/release-notes/0.6.13.md) · [0.6.14](../../apps/electron/resources/release-notes/0.6.14.md) |
| 0.6.15 与本地 0.6.16 准备态 | 整项受理、在途变更、文件修订验收与原对话交回已接入。新协调入口可显式启用，启动默认值为 `legacy`。Pi SDK 1.8.0 的模型、结构化输出及 Source 能力已在主线，主线包版本仍是 0.6.15。 | 已经有协调实现可以修正与验证。SDK 升级和协调入口默认放量是两个独立决定。[0.6.15](../../apps/electron/resources/release-notes/0.6.15.md) · [模式选择](../../packages/shared/src/agent/resident-role.ts) · [Pi 适配依赖](../../packages/pi-agent-server/package.json) · [本地 0.6.16 发布说明](../../apps/electron/resources/release-notes/0.6.16.md) |

**这段历史形成了三个相互依赖的角色。** 常驻助手对人负责，解释意图、判断材料和质量、交回结果。宿主对已接承诺负责，保存来源、版本、归属、权限和待办。Worker 对自己领取的具体工作负责，交出可核对的成果。普通 Session 仍然可独立使用。看板、通知和聊天只是同一件工作的不同入口。[产品定义](../../PRODUCT.md) · [职责定稿](assistant-refactor-final-2026-11-18.md) · [执行边界](durable-runtime-boundary.md)

## 二、已经有了哪些机制，整项委托还会在哪里断开

12 月 3 日的九场桌面回放最适合确定优先级。显式启用一轮 **9/9**。候选构建以无开关默认入口再跑一轮为 **7/9**，随后恢复兼容默认。针对两个失败场景的末轮显式启用复测通过，受控宿主回放 **32/32**。这些是不同构建或不同试次。默认入口的可靠度仍须重新证明。[桌面验收、逐轮裁定与原件](../verification/assistant-commission-2026-12-03.md)

| 交付断点 | 证据及已有能力 | 最先补的责任 |
| --- | --- | --- |
| 输入理解和材料充分性 | 分众交接场景给出了两个受众和原始事实，助手仍因目录、文件名等可自行决定的细节向用户提问。系统已有逐项受理、原话与版本记录，写入后能审计。 | 在前五步形成完整处置。可逆的格式与命名由执行者选定，关键材料确实缺失时只阻塞受影响项。以独立标注的原始委托检查有没有漏项。[委托验收](../verification/assistant-commission-2026-12-03.md) · [受理记录与步骤](../../packages/server-core/src/assistant-tasks/store.ts) |
| 结果到了，整件事还没人交回 | 一次养老调研回放中，切题和 B 的新版签收成功。重启后 A 留在待审，汇总在 420 秒窗口内没有启动。现有宿主已有持久待复核记录、依赖与工作归属。 | 将待审、已签收、下游就绪和整项交回连起来。重复或迟到通知按原归属消费，用当前版本决定能否推进。后台处理期间前台能继续答题。[逐轮验收](../verification/assistant-commission-2026-12-03.md) · [协调服务](../../packages/server-core/src/resident-assistant/service.ts) |
| 文件签收与内容忠实度有差距 | 一份签收的前台交接单把“访客钥匙在蓝盒”补成在前台抽屉里。文件、修订、受众都能对上，新增位置没有来源。 | 结构核对通过后，按用户用途核对关键事实、缺项和受众。能从原材料推出的结论和作者新增的假设应当可区分。只返工不合格部分。[验收发现](../verification/assistant-commission-2026-12-03.md) · [交接原件](../verification/evidence/assistant-commission-2026-12-03/末轮复测/前台交接单.md) |
| 定时和外部效果缺少同一业务身份 | 当前手动运行按会话、输入和规则去重，时钟按当前分钟匹配。前次隔离计数中重复同一输入只运行一次，换输入会再运行。旧版 08:40 现场错过计划时刻，恢复后出现两次文本发送尝试，群内实际条数未知。 | 独立标识具体一期、该期的每项对外动作与平台回执。分别解释“已启动”“平台已受理”“效果待核对”。在这个基础上才能承诺补办。[手动运行](../../packages/server-core/src/resident-assistant/product-automations.ts) · [调度时钟](../../packages/shared/src/scheduler/scheduler-service.ts) · [现场记录](assistant-execution-continuity-2026-12-03.md) · [隔离计数试验](../../analysis/pi-durable-bot-and-phaneris-2026-12-05.md) |
| 主动跟进和学习已有基础，实际收益仍需证明 | 已有等待的下次检查时间、长期授权、项目方法的来源、版本和实际使用回执。当前证据主要说明机制可运转，未给出真实使用中少打断几次、少返工几次的结论。 | 把主动性绑定到用户已有承诺、明确条件和撤销入口。用后续同类委托验证改过的方法确实改变产物，统计用户节省的管理劳动。[等待处理](../../packages/server-core/src/resident-assistant/delegation.ts) · [授权](../../packages/server-core/src/assistant-tasks/authority.ts) · [学习验收范围](resident-assistant-cross-run-learning-plan-2026-11-27.md) |

## 三、让一项委托从原话走到原件

```mermaid
flowchart TD
    U["原入口的用户输入、补答或改口"] --> A["助手解释目标、要求、受众与范围"]
    A --> Q["直接回答或读取已有状态"]
    A --> C["宿主登记或推进各项承诺，绑定原话、授权和版本"]
    C --> N["产品原生动作与规则运行"]
    C --> W["Task、Assignment 与普通 Worker"]
    E["有出处的后台事件、到期或人工补答"] --> H["定位原委托，核对条件与权限"]
    H -->|已受理的事项就绪| C
    H -->|结果到达| R
    N --> R["按原归属核对效果回执与产物修订"]
    W --> R
    R --> V["按当前要求验收各项，再判断整件事"]
    V -->|局部返工| C
    V --> D["从原入口交回成果或必要决定"]
    D --> L["有适用范围的纠正与方法进入后续工作"]
```

1. **受理。** 现有 `assistant_coordinate` 能表达答复、原生动作、委派、保留、修改和澄清。给模型当前原话、相关工作、已有材料与权限摘要，让它给出逐项处置和必要依据。宿主用可信输入认领，并把每项绑定到原 Goal、Task、规则或答复。日常问答直接结束。混合输入允许先答问题并启动可办部分，当前台答复确实返回后再结算这一项。[模型契约](../../packages/shared/src/agent/resident-role.ts) · [受理与裁定](../../packages/server-core/src/assistant-tasks/store.ts)
2. **执行与修订。** 同一 Task 的业务身份跨版本保留，Assignment 绑定当时的定义与材料。宿主安排已就绪的 Worker 或原生动作，改口只触达相关执行者。旧版成果可供引用，有冲突的旧结论不能签收新要求。取消后仍接住迟到回执，保留已发生效果，并停止后续派工。外部消息能提供材料，授权取自工作区用户或该用户此前明确授予的范围。[任务生命周期](task-lifecycle-and-dispatch-2026-11-29.md) · [派工与权限](../../packages/server-core/src/assistant-tasks/authority.ts)
3. **等待与收尾。** 对每个未结承诺能回答“谁负责、在等什么、哪个事件能继续、要不要找用户”。先复用已有 inbox、`commission_followups` 与审查签名，按原工作唤醒。宿主核版本、依赖、精确修订和效果，助手读原件判质量。所有必要项连同整体目的都满足后，由原委托入口交回可打开的成果。前台换题时，把业务进展归回原委托，保持当前用户输入优先。[复核登记](../../packages/server-core/src/assistant-tasks/store.ts) · [投递、调度与交回](../../packages/server-core/src/resident-assistant/service.ts)
4. **下一次工作。** 对当前任务的指示随该任务走。项目事实归项目，知识材料归 Sources，可复用的方法沿既有修订、选用与撤回机制走。记录这一次改了什么、哪个后续 Worker 使用了哪一版、产物发生了什么变化。下一次的明确要求和现行授权始终参与检查。[记忆边界](../guides/resident-assistant-memory.md) · [方法所有者](../../packages/server-core/src/resident-assistant/learned-methods.ts)

**数据归属。** 沿用已有的受理、逐项处置、答复、整体验收和待跟进记录（`commission_*` 表），以及 Goal、Task 和 Assignment。执行事实与未知效果归 Runtime，文件及不可变修订归 Artifact，规则和计划实例归自动化，平台发送回执归渠道适配器。协调层持有这些对象的引用，聊天与看板据此呈现。新增持久数据集中在现有对象确实缺失的关联，如计划实例和每项外发的业务身份。跨存储边界先登记待办，以稳定标识投递，再凭原执行器回执结算。重启后补读原记录，避免一个动作出现两个执行者。[委托存储](../../packages/server-core/src/assistant-tasks/store.ts) · [执行事实和投影](durable-runtime-boundary.md) · [自动化连续性设计](assistant-execution-continuity-2026-12-03.md)

## 四、从 Pots 借什么，接到哪里

Pots 处理的是分散在聊天渠道里的事件。它把“看到变化、决定唤醒、开始执行、对外发言”做成了可独立恢复的动作。Phaneris 已经有自己的任务、权限、产物与验收，适合引入的是这些交接方式。下表给出进入同一委托的具体位置。[Pots 分层](https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/how-it-works.md) · [完整机制对照及平台差异](../../analysis/pi-durable-bot-and-phaneris-2026-12-05.md)

| Pots 怎样工作 | Phaneris 应怎样使用 |
| --- | --- |
| Gateway 收件去重、保存待投递的 wake，再用同一个 `requestId` 提交给 Harness。规则和可选判断器决定某些群消息是否值得唤醒。 | 在已授权项目的跟进中，把来源、稳定事件 ID、关联委托和处理状态接到现有 inbox。先检查读取范围，再按关联与职责筛选，只在需要判断时唤醒助手。同一消息的重新投递可识别。群内观察本身不授予修改或外发权限。[Pots 唤醒投递](https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/gateway/waker.ts#L115-L232) · [Phaneris 消息入口](../../packages/messaging-gateway/src/router.ts) |
| 子任务可持久等待、检查和返回。成功结束可保持静默，父代理可约定被唤醒。服务暂时不可用时，Pots 另有宿主通知与恢复策略。 | 前台继续接用户的话。正式委托的结果由宿主按既有归属登记待审。已知故障由宿主如实说明状态，随后回到原委托。登录、授权或材料只能由人提供时，保留原等待条件，用户补完即可继续。优先处理有人在等或已有承诺的工作。[子任务约定](https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/helpers.md) · [故障与通知](https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/when-the-model-cannot-answer.md) |
| 应用自己的 Outbox 用工具任务派生的发送 ID 保存目标和正文，可回查时在重试前寻找已发消息。Slack 有查找路径，Discord、飞书的去重窗口有限，Telegram 等渠道缺少等价查找。它的周期规则默认跳过错过的时刻。 | 为“这件事的这一次投递”给业务身份，并与具体工具尝试分开。根据渠道的回执、查回能力和有效期决策。规则可选择跳过、限时补办或交人决定，人工补同一期与定时触发共用同一期认领。保留“另发一份”的合法入口。[Outbox](https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/gateway/outbox.ts#L85-L143) · [渠道实际支持](https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/status.md) · [定时语义](https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/schedule.md) |
| 每个 bot 可以用同一主对话跨渠道工作，把承诺写进 notes，以文件索引维护记忆，同机还可共享用户记忆。 | 学习其低打扰和按需取用上下文。Phaneris 的承诺已有版本化任务所有者，记忆已有工作区、项目、来源和撤回范围。所有入口按原授权取用材料，渠道增加时仍保持这些边界。[Pots 记忆设计](https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/memory.md) · [Phaneris 权限与记忆](resident-assistant-permissions-memory-final-plan-2026-11-05.md) |

## 五、Pi Durable 的技术取舍

**当期继续按需要采用 Pi SDK，生产执行保留 Phaneris Durable Runtime。** Pots 的 `@earendil-works/pi-durable` 是独立包。Phaneris 已采用同版 Pi AI、Agent Core、Coding Agent 等组件，生产 Worker 当前由自己的 Host 和 Kernel 记录执行。上游把 Durable 1.8.0 标作实验性，API 可能跨版本变化。Pots 的收件、唤醒、发送核对、渠道规则由 Pots 应用实现，安装 Harness 仍需建设这些业务契约。[Pots 依赖与 Harness 装配](https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/agent/agent.ts#L739-L811) · [Pi Durable 1.8.0](https://github.com/earendil-works/pi/blob/867444aa64f64a5dd69efe74a620530fa5fd37ea/packages/durable/README.md) · [Phaneris 适配器依赖](../../packages/pi-agent-server/package.json) · [本地运行时 ADR](durable-runtime-boundary.md)

| 能力或故障窗口 | Pi Durable 1.8.0 | Phaneris 现有承诺与判断 |
| --- | --- | --- |
| 准入、恢复、子任务与等待 | 相同 `requestId` 可以取回同一 submission。对话条目、文档和任务可在一次提交中更新。子任务有所有者，可暂停等时间或信号，重开后恢复。宿主进程离线时仍需外部宿主负责唤醒。 | 上游对独立、可恢复 Worker 有实际价值。产品上的“同一委托”和“同一期规则”需要跨输入、跨 Worker 的业务判断，继续由 Phaneris 归属。[上游准入和睡眠](https://github.com/earendil-works/pi/blob/867444aa64f64a5dd69efe74a620530fa5fd37ea/packages/durable/README.md#persist-and-resume) |
| 模型已收到请求，最终结果尚未落盘 | generation 可按恢复策略重发，已有部分输出也有专门的重发路径。稳定 submission ID 可以与多次模型调用同时成立。 | 本机内核在动作前登记意图（T1），结果在发布前落盘（T2）。计费请求发出但结果未知时停放，保留未知用量。需要精确证据或单独获准的新尝试才能作相应处置。[上游模型恢复用例](https://github.com/earendil-works/pi/blob/867444aa64f64a5dd69efe74a620530fa5fd37ea/packages/durable/test/harness-generation-recovery.test.ts#L75-L166) · [本地强杀用例](../../packages/server-core/src/durable-runtime/process-crash.test.ts) |
| 工具可能已对外生效 | 工具 intent 先提交。中断前后策略都允许安全重放时可重新执行，否则向模型返回 interrupted 和已持久化的部分输出。可重放工具仍须自行保证外部幂等。 | 未知外部效果须保留“待核对”。只有能证明原效果的精确回执才能结算。已有跨 Session 消息可按原操作 ID 核对，普通 IM 尚缺统一的业务动作 ID 与回查接口。将 interrupted 直接映射为业务失败可能诱导第二次发送。[上游工具恢复用例](https://github.com/earendil-works/pi/blob/867444aa64f64a5dd69efe74a620530fa5fd37ea/packages/durable/test/harness-tools-recovery.test.ts#L108-L228) · [跨会话精确核对](../../packages/server-core/src/runtime-adapters/message-delivery-reconciliation.ts) · [IM 适配接口](../../packages/messaging-gateway/src/types.ts) |

**本次隔离实测。** Windows、Node 24.15.0、正式发布的 Pi Durable 1.8.0、SQLite 和本地 faux provider。每种情形使用全新数据库，在模拟提供方已收到调用、尚未返回任何内容时中断。第二个进程用相同 `requestId` 重投。下表是实际提供方调用计数，三个试次的 submission ID 在各自重启前后都相同。没有连接商业模型，计数不能据以推算实际账单。[上游对崩溃与正常关闭的说明](https://github.com/earendil-works/pi/blob/867444aa64f64a5dd69efe74a620530fa5fd37ea/packages/durable/README.md#L263-L267)

| Pi Durable 场景 | 两个进程合计调用模拟模型 | 原 submission 最终状态 |
| --- | ---: | --- |
| 默认配置，模型回包前强杀进程 | 2 | `done` |
| `retry.maxRetries = 0`，同一位置强杀 | 1 | `unanswered / interrupted` |
| `retry.maxRetries = 0`，请求进行中正常关闭 Harness，再打开 | 2 | `done` |

在当前 Phaneris 工作树用仓库指定的 Bun 1.4.5 复跑强杀及恢复判定，**11/11** 通过。其中“计费请求已发生、T2 前强杀”覆盖停放且不再调用模型，“T2 后、发布前强杀”覆盖从已存结果和用量恢复。这里对照的是同类故障窗口，两边分别使用各自的运行时。上游能抑制强杀后的再次调用，但产品还须处理未知用量、正常退出、如何展示待核对状态，以及谁可以批准下一次尝试。单改重试次数不能覆盖这些责任。[本地强杀测试](../../packages/server-core/src/durable-runtime/process-crash.test.ts) · [本地恢复判定测试](../../packages/shared/src/durable-runtime/recovery.test.ts)

保留自有内核的代价是我们继续维护 Pi 进程边界、恢复和兼容测试。完整迁移则要重新证明旧会话可读、审批绑定、用量、未知效果和原任务交回。眼下已知的漏办、过度追问和错误签收发生在产品协调与质量判断层，两条运行时路线都需要解决。

**怎样才值得重新选型。** 当出现一种需要跨进程长期等待的独立 Worker，或者连续的 Pi 升级反复要求我们维护相同的执行适配逻辑，再针对该类负载立项。用一次性工作区、模拟模型和可计数工具跑两套独立执行器，比较同一输入在 T1 前、T1 后效果未知、T2 后发布前的恢复、计费、取消、审批绑定、迟到结果和归属。每个试次只有一个实际执行者。量出可删除的现有代码及其维护负担，同时记录启动成本和前台延迟。只有受支持的上游接口能保全这些契约、并且确有净收益，才考虑仅让新建的一类 Worker 选择新驱动。旧会话、进行中的操作和待核对结果继续由原驱动结算。若两个引擎都需要决定同一次重放，终止该接入方案。[现行驱动与恢复边界](durable-runtime-boundary.md) · [Pi Durable 任务与会话模型](https://github.com/earendil-works/pi/blob/867444aa64f64a5dd69efe74a620530fa5fd37ea/packages/durable/README.md#concepts)

## 六、实施顺序与放量条件

从现有 12 月 3 日主规划的阶段 5 接续。阶段 2–4 已经接上真实路径，这一轮以完整委托划分工作。先修日常委托的前五步和交回，再把相同的责任关系延伸到原生能力、外部效果和条件跟进。每一项都从用户实际入口开始，以用户看到的结果结束。

| 顺序与依赖 | 工程工作和主要落点 | 从用户入口验收 |
| --- | --- | --- |
| **1．让日常委托能独立交回**。从这里开始。 | 在现有协调契约和受理服务中校正材料充分、可自行决定、确需澄清的分界。沿 `commission_followups` 核对待审到签收、依赖就绪到下游派发、Goal 验收和原对话交回的每一次交接。验收时带上当前要求、用途和固定修订原文。先用现有脚本锁住已知失败，再让真实模型接受相同输入与未见过的等义输入。[角色契约](../../packages/shared/src/agent/resident-role.ts) · [协调服务](../../packages/server-core/src/resident-assistant/service.ts) · [宿主回放](../../scripts/verification/assistant-commission-recovery-workflow.ts) | 养老调研中 A 继续、B 只改相关要求、汇总等到所需修订，用户中途问另一题并重启。原对话最终收到能比较成本的原件，缺失数据按原约定处理。分众交接单分给正确受众，无据的抽屉位置不能获签。两场都无需用户起文件名、打开 Worker 或再喊继续。普通问答直接结束。 |
| **2．用混合委托打通产品原生动作**。依赖第 1 项的受理、逐项证据和整体验收。 | 复用 `assistant_configure`、已有规则 ID 和原生执行器，给规则更新、直接答复、私下预览分别结算。原生动作返回后能触发 Goal 复核。把批准的受众和修订贯穿到动作边界，目标或内容改变时重新判断授权。[产品原生运行](../../packages/server-core/src/resident-assistant/product-automations.ts) · [授权绑定](../../packages/server-core/src/assistant-tasks/authority.ts) · [原桌面剧本](../../scripts/verification/fixtures/assistant-commission-scenes.mjs) | 以原来暂停的晨报规则说“以后调九点，今天只给我预览”。规则原 ID 保存新时间，暂停状态保留，原对话收到预览，群内发送为零。再单独问“今天跑过没有”，任务和发送次数均不增加。中途退出重新进入，仍能查出哪一项办完。 |
| **3．把具体一期连到每项外部回执**。依赖第 2 项对规则、预览、受众的明确区分。 | 自动化所有者以工作区、规则和计划发生时刻唯一认领，冻结认领时的规则版本及其时区。调度 tick、唤醒补办和明确补同一期都走这条认领，“另跑一次”保留独立请求。对同一期的正文、附件等分别固定业务动作、目标和内容修订。复用 Webhook 现有恢复做法，在一个真实使用的渠道契约上实现稳定发送标识或回查，在隔离收件端验证。无法确认的既有发送保留待核对。[时钟](../../packages/shared/src/scheduler/scheduler-service.ts) · [手动认领](../../packages/server-core/src/resident-assistant/product-automations.ts) · [Webhook 恢复](../../packages/shared/src/automations/handlers/webhook-handler.ts) · [IM 接口](../../packages/messaging-gateway/src/types.ts) | 宿主睡过 08:40，唤醒与两条“补今天这期”同时到达，只有一个计划实例。模拟“平台已收到、回执丢失”，可回查目标只收到一份，对不可回查目标保留待核对且不自动重发。未发送附件可独立接续。另发一份需单独的用户意图，复投通知不会增加发送次数。 |
| **4．让授权等待和纠正跨任务生效**。复用前面三项的归属、效果和验收。 | 在已有委托上记录跟进条件、授权对象与期限、触发者、提醒对象和撤销方式。外部事件先过滤权限、按对象合并，定向触发现有工作。缺登录或人工决定时记下可接续点。现有方法发布与选用机制从第 1 项起保留证据，本项专门验证后续受益、停用和隔离。[等待与投递](../../packages/server-core/src/resident-assistant/delegation.ts) · [项目方法](../../packages/server-core/src/resident-assistant/learned-methods.ts) · [跨运行回放](../../scripts/verification/assistant-cross-run-learning-workflow.ts) | “只盯这个项目，两份材料齐了再告诉我。”重启后同一承诺仍在，重复消息只提醒一次，无关群和新话题互不干扰。撤销后再到材料不触发动作。用户纠正成本口径，下一次同类调研实际使用该版方法且交付口径正确，另一项目或停用后的新任务遵守各自约定。 |

有三处实现直接决定上述场景能否通过。

- **待审结果与下游派工。** 沿用纯结果事件已有的 `inspect / review` 工具范围。复核成功时持久推进签收及下游就绪，宿主按现有归属投递。若相同证据上的复核持续没有进展，留下任务、原因与下一次可受理的事件，避免重复唤醒挤占当前用户输入。一个材料确实缺失的分工可以等待，其他具备条件的分工继续。[现有复核收窄与失败记录](../verification/assistant-commission-2026-12-03.md)
- **漏期与外部发送。** 为有补办策略的规则持久保存已核对到的时刻。宿主启动或恢复后，按规则生效时间、时区、暂停区间和补办窗口计算应处理的期次，利用唯一认领抵抗并发。晨报首试需覆盖实际发件账号与目标群。原规则若由 Shell 调用 CLI，应先将这一发送步骤接到唯一的受管发送入口。当前企微网关文本发送返回 ACK 的 `req_id`，需要明确其能证明的层级。任意脚本或未知 ACK 的历史效果保留原证据。[现场执行器边界](assistant-execution-continuity-2026-12-03.md) · [现有企微发送实现](../../packages/messaging-gateway/src/adapters/wecom/index.ts)
- **允许观察与条件满足。** 现有 `mandateInForce` 核动作、目标、撤销和有效期。“在这个项目等两份材料”还需要两个有效材料引用、各自当前修订和触发时的授权检查。把这些证据随触发事件交给原工作，材料撤回、范围改变和授权撤销都有明确去向。来源消息不自行取得执行权。[授权判断](../../packages/server-core/src/assistant-tasks/authority.ts) · [等待的当前实现](../../packages/server-core/src/resident-assistant/delegation.ts)

**第一组可合并改动。** 先扩充既有桌面剧本和判据，保存用户原话、预期处置、关键事实与被禁止的推断，再沿第一项修正受理和复核。各自保留修复前后同口径的回放。第一个可交付结果是养老、交接、普通问答可以共用日常入口，同时得到正确原件及可解释的等待状态。08:40 专项排在规则语义和受众已验证之后。[原始场景及裁定](../verification/assistant-commission-2026-12-03.md) · [场景定义](../../scripts/verification/fixtures/assistant-commission-scenes.mjs)

### 发布与回退

- **基线。** 沿用已定九场的原话、原始判据和完整分母，另外增加关键事实忠实度、受众隔离和同义改写。每次绑定构建、协调模式、模型、输入与 Runtime run。保存工具回执、文件修订和故障注入点，使同一模型的一次偶然成功可与宿主的确定性保证区分。[已有原始索引](../verification/evidence/assistant-commission-2026-12-03/runs.json)
- **12 月 5 日的放量方案。** 保留 `legacy → shadow → 隔离 active → 候选构建无开关默认` 的现有路径。shadow 只比对，新旧入口共存时一个委托只有一个写入者。建议在同一候选构建上，用独立工作区完成两轮完整九场，并通过预先标注的内容和授权检查，再让该入口成为日常默认。两轮是拟议发布门槛，长期稳定性另由真实使用观测。外部渠道按各自的回查能力单独验收。桌面版对停机期间的约定用“宿主恢复时按规则办理”。全天在线需要单独的部署决定。[模式与切换验收](../verification/assistant-commission-2026-12-03.md) · [原始宿主范围](resident-assistant-0.6-roadmap-2026-11-03.md)
- **12 月 5 日的回退方案。** 出现重复效果、权限串用、错误签收或须人救场的既定场景时，暂停相应放量，新输入回兼容入口。在途工作继续由原所有者结算，已发、待核对、旧版成果保留原身份。旧记录只在有精确回执时补关联，缺证据的历史保留可查状态。关闭新功能后，验证仍能查询、取消、收取在途结果，普通 Session 可用。[在途归属与切换](task-lifecycle-and-dispatch-2026-11-29.md) · [恢复不变量](durable-runtime-boundary.md)

### 如何判断这项改进值得发布

| 指标 | 口径和判断 |
| --- | --- |
| 用户是否还要做项目经理 | 以事先定义为“可独立完成”的委托为分母，记录无救场交付占比，以及每项重复交代、无必要澄清、进入 Worker、手工搬运的次数。用户原本要求自己决定的事项单列。预定独立场景以零次救场为通过。 |
| 意图和交付是否完整 | 按原始委托独立标注答复、动作、保持项、受众与验收条件。逐项对照实际处置、原对话收到的准确修订及业务内容。必要项漏办、无据关键事实、错受众或假签收均判该场失败。 |
| 效果与费用是否可解释 | 用接收端独立计数、可验证回执和模拟模型调用数分别核对。重复或未经授权的外发为零。预期未知的窗口应正确停放，单列为待核对，交付成功率只计有证据的成功。 |
| 前台和长期学习是否受益 | 在相同构建、模型和历史规模下对照普通会话与后台复核同时运行的首响应、收尾延迟和调用量。沿用现有性能回归作为下限，再记录真实使用分布。方法是否使用查实际 Worker 请求，方法是否有效查后续同类产物与返工。两项分别计量。[性能回放](../../scripts/verification/assistant-task-performance-workflow.ts) · [学习回放](../../scripts/verification/assistant-cross-run-learning-workflow.ts) |

更广泛的跨渠道主动发现和独立常驻部署，待已授权跟进有稳定收益后再分别评估。当前最值得投入的工程工作，是让前台能判断“这次交代已经足够开始”，让宿主能解释“这项尚未完成的工作接下来归谁”，再让用户拿到“与当前要求一致的那份原件”。这三件事可以在现有产品和执行内核上直接推进，也为将来是否更换某类 Worker 的运行时提供同一把尺。

<details>
<summary>附录　Pi Durable 恢复对照的最小复现</summary>

在空的临时目录安装 `@earendil-works/pi-durable@1.8.0`、`@earendil-works/pi-ai@1.8.0` 和 `@earendil-works/chord@1.8.0`，用 Node 24.15.0 运行。以下脚本只对自身测试进程执行中断。每组使用独立 SQLite，重新测量时采用新目录。

```js
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context'
import { createModels, fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai'
import { createRegistry, Harness } from '@earendil-works/pi-durable'
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node'

const [scenario, stage] = process.argv.slice(2)
const prefix = 'probe-' + scenario
const reached = Promise.withResolvers()
const faux = fauxProvider()
faux.setResponses([(request, options) => {
  appendFileSync(prefix + '.calls', stage + '\n')
  reached.resolve()
  if (stage === 'reopen') return fauxAssistantMessage('ok')
  return new Promise((resolve, reject) =>
    options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }))
}])
const models = createModels()
models.setProvider(faux.provider)
const settings = scenario === 'crash' ? {} : { retry: { maxRetries: 0 } }
const harness = await Harness.open(await openNodeSqliteStorage(prefix + '.sqlite'),
  { models, registry: createRegistry(), settings }, ctx)
const root = await harness.root(ctx, { agent: { model: { provider: 'faux', modelId: 'faux-1' } } })
const input = await root.submit({ type: 'input', content: 'one mock request', requestId: 'same-input' }, ctx)
harness.resume()
if (stage === 'first') {
  writeFileSync(prefix + '.id', String(input.id))
  await reached.promise
  if (scenario === 'close0') await harness.close(ctx)
  else process.kill(process.pid, 'SIGKILL')
} else {
  const result = await input.wait(ctx)
  const original = readFileSync(prefix + '.id', 'utf8')
  const calls = readFileSync(prefix + '.calls', 'utf8').trim().split(/\r?\n/).length
  console.log({ scenario, sameId: original === String(input.id), id: input.id,
    calls, status: result.status, reason: result.reason })
  await harness.close(ctx)
}
```

保存为 `recover.mjs` 后，以下 PowerShell 命令分别启动中断进程与恢复进程。每组读取自己提供方的计数文件，并检查重启前后的 submission ID。

```powershell
foreach ($caseName in 'crash','crash0','close0') {
  node .\recover.mjs $caseName first
  node .\recover.mjs $caseName reopen
}
```

Phaneris 一侧在仓库根目录使用 Bun 1.4.5 运行 `bun test packages/server-core/src/durable-runtime/process-crash.test.ts packages/shared/src/durable-runtime/recovery.test.ts`。

</details>
