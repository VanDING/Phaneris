# Phaneris 对话连续性审查与改造方案

审查日期为 2026-11-24。Phaneris 基线为本地 `main@95ff0eaf0`，审查开始时工作区干净，领先本地 `origin/main` 5 个提交。Codex 对照固定在 OpenAI 公开仓库 `f64f003d9`，取证范围是 Rust core、app-server 和 TUI。桌面客户端的专有实现、真实客户数据和线上发生率均未纳入。本文中的严重性反映触发后的影响及恢复成本。[隔离实验、结果与复跑说明](./conversation-continuity-evidence-2026-11-24.zip)

## 审查结论

**Phaneris 确实存在由内部状态直接造成的断聊。应先缩小普通回答依赖的范围，让 Host 对每条已接收的输入负责，并为交接后的原会话保留可用入口。** 这些问题都发生在模型能够发挥作用之前。调整提示词、增加模型重试次数，很难改变结果。

| 用户所见 | 已观察到的事实 | 应达到的行为 |
|---|---|---|
| 常驻助手一直提示工作区被占用 | 写锁已释放，新的服务实例能打开同一工作区，原 Host 再次读取仍返回旧错误 | 下次访问重新检查所有权，同一 Host 恢复 |
| 当前问题很短，回答仍要求缩小工作集 | 同一会话三次发送短问候。附加视图很大时两次都在本地失败，缩小视图后第三次完成。模型端收到的请求数依次为 **0、0、1** | Host 预算不足时自行裁减可选材料，当前问题可在原会话继续 |
| 父会话还在，但发什么都报找不到会话 | 删除其继任会话后，父会话连续两次拒收不同的新输入 | 原入口仍能保存输入，后继关系可修复 |
| 消息已显示接受，重启后一直无人回答 | 回执已返回，磁盘有原文，恢复时投递证据为假，队列长度为 0，执行状态为空闲 | 所有已接受输入都能查到执行、等待、失败或取消状态 |
| 消息渠道中似乎卡住了 | 三种输出模式均未呈现模型的提问；另一条实验中，会话改名清掉了仍待回答的审批按钮 | 发问、回答、撤销、过期围绕同一请求 ID 运作 |

### 审查范围与判定口径

覆盖桌面输入框、加载占位页、附件、连接目录、RPC 与接收回执、Host 串行接收与排队、运行中追加、停止、交接、重启恢复、Pi 推理、常驻助手记忆与任务上下文、Worker 约束，以及已绑定消息渠道的入站和交互回传。既检查拒绝，也检查“显示成功但无执行”和“操作恢复了文字却改变了原请求”。WebSocket 正常事件重放、断线后需刷新快照、桌面页面重载是不同情形。平台适配器采用本地替身，未逐一实机操作。

以下 12 组问题逐项给出触发条件、恢复性和 Codex 对照。01–09 每组至少一条关键路径有隔离实验，其他分支标明源码证据。10–12 属于源码路径判断。**P1** 表示会话或渠道可能失去继续工作的入口，或已接收输入可能遗失、错投、重复执行。**P2** 表示触发范围受限、存在恢复入口或尚需界面实测。优先级不能替代线上发生率数据。

## 一、会让原会话持续拒绝新输入的判定

### 01 · P1　一次启动写锁冲突被记成进程级故障

启动扫描捕获助手服务异常后，把异常按工作区写入 `residentStorageErrors`。之后每次取得服务先读取缓存并直接抛错，缓存没有按原因失效的路径。实验使用真实排他租约：持锁时启动第二个 Host，再释放第一把锁。第二个 Host 两次报同一错误；第三个服务实例可立即获得同一工作区。前端元数据读取失败后也缺少随连接恢复主动重取的触发条件。这主要影响该工作区常驻助手，普通会话有独立入口。[启动隔离](../packages/server-core/src/sessions/SessionManager.ts#L2254) · [缓存重抛](../packages/server-core/src/sessions/SessionManager.ts#L3386) · [元数据加载](../apps/electron/src/renderer/hooks/useResidentAssistantSession.ts#L9)

**改造。** 复用 `WriterLeaseBusyError` 区分占用、格式版本、所有者冲突与完整性故障。占用时保留原会话入口和草稿，在重连、用户再次发送或退避期满后尝试重新取得租约。完整性和归属冲突继续封存争议数据。Codex 的双进程测试先验证第二个进程被拒，再关闭第一进程，随后同一个第二进程重新恢复线程成功。[Codex 单写者退出后的再次恢复](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/app-server/tests/suite/v2/thread_resume.rs#L455)

### 02 · P1　任务数据库成了常驻助手闲聊的前置条件

普通输入进入 `modelContext.select` 时，核心上下文构建已有诊断回退，随后仍要打开任务库、查询任务、刷新分配并构造能力概览。这段发生在回退保护之外。将独立实验工作区的 `tasks.db` 设为高一版，接连两次为普通问候选择上下文都得到 `schema 4 is newer than supported 3`。Pi 的常驻路径会传播这个错误。此处应保留对新版数据库的保护；问题在于闲聊也依赖打开它。[可选概览进入必经路径](../packages/server-core/src/resident-assistant/service.ts#L239) · [版本检查](../packages/server-core/src/assistant-tasks/store.ts#L37) · [常驻路径传播异常](../packages/shared/src/agent/pi-agent.ts#L2843)

**改造。** 先建立含当前直接输入、会话身份和可验证最小上下文的请求，再可选地附加任务概览、记忆和能力详情。若任务数据不可用，明确告知当前无法核实任务状态，继续独立对话，涉及该数据的查询、派工和写入给出局部失败。Codex 的 rollout 状态库接口同时提供可选初始化和严格初始化，调用方可以根据具体功能选择依赖强度。它是隔离方法的参照，没有与 Phaneris 常驻任务库完全对应的组件。[Codex 可选和严格的状态库初始化](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/rollout/src/state_db.rs#L45)

### 03 · P1　常驻上下文达到固定余量时，系统把恢复工作交给用户

Pi 在模型调用前计算窗口、占用和输出预留，常驻会话剩余输入预算小于 **1,000 tokens** 就抛错。实验在 128k 配置的本地模型前放入过大的可选工作视图，两次短问候均未到达 HTTP 服务；相同 Host、会话和模型，只把视图缩短，第三次即完成。这说明至少存在一种故障，即使眼前的用户输入很小，也会被连续拒绝。实验使用合成视图，不能据此估计真实工作区多久会触发。[容量估算](../packages/pi-agent-server/src/request-capacity.ts#L31) · [常驻硬判定](../packages/pi-agent-server/src/index.ts#L109) · [严格处理](../packages/pi-agent-server/src/index.ts#L127)

**改造。** 在组装阶段给“当前输入、必要指令、可选回忆、任务概览、工具输出”分别记账。超限先收缩概览和历史正文，保留来源引用，再压缩或重建一次限定范围的视图。单条用户输入本身仍超窗时，保留原文并明确可分段处理的范围。授权条件或原始需求不全时允许说明和澄清，暂停依赖它们的执行。Codex 在一种本地压缩路径中遇到窗口超限会移除较早历史项并重试；缩到无法继续时才返回错误。[Codex 压缩时的窗口溢出处理](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/core/src/compact.rs#L359)

### 04 · P1　继任会话消失后，父会话继续向不存在的 ID 转发

父会话只要处于 `complete` 且有 `childSessionId`，直接把输入转往该 ID。删除普通子会话时会移除目标，却没有修复父会话的完成指针。交接重试接受的状态又只有 `failed/cancelled/ready`。隔离实验实际调用删除流程后，两条无关新输入均在接收回执前报同一个子会话不存在。另有一个崩溃窗口：恢复正在启动的子会话时，仅凭子会话中有任意用户消息即可认定交接完成，精确种子是否被消费还需独立验证。[子会话删除](../packages/server-core/src/sessions/SessionManager.ts#L8380) · [直接转发](../packages/server-core/src/sessions/SessionManager.ts#L8531) · [重试条件](../packages/server-core/src/sessions/SessionManager.ts#L5558) · [交接完成判据](../packages/server-core/src/sessions/SessionManager.ts#L5484)

**改造。** 在接收新输入前验证目标存在、归属、继承关系和可达性。失效时持久化可修复状态，原入口立即接收新问题；根据仍存在的父记录创建新的执行上下文，尊重用户对已删除内容的选择。用精确的 `handoff:<id>` 和投递记录判断是否续跑。Codex 的压缩在原线程发起；需要派生历史时通过显式 fork 创建新线程。这两种操作在协议中有不同身份，值得借鉴。[Codex 原线程压缩](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/app-server/tests/suite/v2/compaction.rs#L471) · [Codex 显式派生线程](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/app-server/tests/suite/v2/thread_fork.rs#L150)

## 二、看似已接受，实际没有按原意继续执行的路径

### 05 · P1　已确认保存、尚未开始的输入不进入重启恢复

空闲接收路径写入接收记录和会话文件，刷新成功后发回执，随后才进入 `runSessionTurn`。恢复逻辑只挑选 `isQueued` 或投递状态为 `unknown` 的用户消息。双进程实验在这个间隙退出，第一个进程拿到成功回执；第二个进程重新读盘得到 **1 条原文、状态 saved、尚未投递、0 条队列、空闲**。用户还能再发消息，但这条已接受的请求没有执行者。[先确认保存](../packages/server-core/src/sessions/SessionManager.ts#L8790) · [稍后启动执行](../packages/server-core/src/sessions/SessionManager.ts#L8864) · [恢复候选过滤](../packages/server-core/src/runtime-adapters/session-input-recovery.ts#L15)

**改造。** 使“保存主输入并建立待派发记录”成为一个接收承诺。重启按稳定输入 ID 对账：有接收记录且可证明从未投递的，恢复到队列；确有投递但结果未知的，保留原 ID 并核对模型消费及工具效果；已消费或已撤销的保持终态。Codex TUI 对未确认提交保留关联 ID 和完整消息，等待历史确认。这里可借用其不确定性交互语义，Host 的崩溃恢复仍需 Phaneris 自己实现和验证。[Codex 保留未确认提交](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/tui/src/chatwidget/input_receipts.rs#L103)

### 06 · P1　普通聊天 RPC 缺少可跨断线重试的输入身份

桌面传入 `optimisticMessageId` 对齐本地气泡。RPC 入口只把它放在 options 里，Host 用于幂等查询的 `messageId` 没有赋值，会另生成 ID。用正式入口相同的参数给 Host 连投两次同一客户端标识，得到了两个不同的成功回执，队列长度为 2。实验复现的是重复接收；真实连接断在回执前时，用户重试可能进一步重复推理或操作。消息渠道入站也未把平台消息 ID 传入此入口。[桌面提交](../apps/electron/src/renderer/App.tsx#L1606) · [RPC 到接收入口](../packages/server-core/src/handlers/rpc/sessions.ts#L346) · [现有幂等分支](../packages/server-core/src/sessions/SessionManager.ts#L8608) · [渠道入站](../packages/messaging-gateway/src/router.ts#L91)

**改造。** 创建草稿提交时分配一次 `clientInputId`，重试复用；Host 在已验证的工作区、会话和调用方作用域内做去重，并验证正文、附件、技能等语义载荷一致。渠道采用平台、账号、会话及平台消息 ID 的组合。回执丢失先查接收状态，用户主动发两条相同文字仍是两条。Codex TUI 将明确拒绝、已启动、已引导、待定等回执关联到具体客户端消息，并为未知投递单独保留对象。此对照不能推出网络协议具有端到端“恰好一次”保证。[Codex 客户端回执分类](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/tui/src/chatwidget/input_receipts.rs#L8)

### 07 · P1　停止与错误重试都可能改变原请求

- **停止。** Host 抽取队列的 `message` 字符串，然后清空队列并从产品消息数组移除对应记录。桌面把这些字符串拼回输入框。实验中两条各有附件和技能的纯附件输入，在恢复事件里变成两个空字符串，最终只剩两个换行。已存文件仍可能在磁盘或账本里，用户已经失去原输入框中的附件绑定。[Host 清队列](../packages/server-core/src/sessions/SessionManager.ts#L9317) · [桌面恢复文字](../apps/electron/src/renderer/event-processor/handlers/session.ts#L375)
- **错误重试。** 对带 Retry 的错误卡，UI 在错误位置之前倒找最近一条用户消息，只把 `content` 传回发送入口。发生交错或排队时可能选中另一条指令，附件与技能也未随原消息传回。此分支为源码结论。[错误卡重试](../apps/electron/src/renderer/components/app-shell/ChatDisplay.tsx#L1611) · [队列重放失败会提供 Retry](../packages/server-core/src/sessions/SessionManager.ts#L9767)

**改造。** 停止当前生成与撤销待发消息采用独立状态。需要放回草稿时恢复完整输入对象，已有新草稿时提供单独的待恢复项。错误事件携带失败输入 ID，重试从已保存的原始载荷恢复；附件已失效时明确指出具体文件。Codex 的中断恢复显式合并文本元素、本地图片、远端图片及提及绑定，并处理多条消息合并后的图片编号。[Codex 中断后恢复富输入](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/tui/src/chatwidget/input_restore.rs#L551) · [Codex 按 ID 找回拒绝的输入](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/tui/src/chatwidget/input_receipts.rs#L120)

## 三、等待用户时，交互入口可能消失

### 08 · P1　消息渠道收不到模型正在等待的提问

Pi 发布 `ask_user_request` 并等待该 ID 的答复。网关为权限、凭据、计划和错误分别处理，三种输出模式均没有呈现这个事件。用实际 Renderer 给三种模式分别投递同一问题，模拟适配器收到 **0 次输出**。普通文字走新输入通道，无法结算该请求。工具有 **15 分钟**超时，用户也可从桌面答复或用渠道 `/stop` 中断；在渠道内缺少看见原问题并作答的闭环。[Pi 等待答复](../packages/shared/src/agent/pi-agent.ts#L2976) · [网关分发](../packages/messaging-gateway/src/renderer.ts#L180) · [工具超时](../packages/session-tools-core/src/handlers/ask-user.ts#L31)

**改造。** 请求呈现前检查实际渠道能否原路回答。支持按钮的渠道可展现选项，纯文字渠道提供显式引用答复和跳过；无法承载的渠道应告知可用入口，或让模型用普通消息询问。身份、会话、原请求和答复内容一起校验。Codex app-server 给提问绑定 thread、turn、item、request，并标出是否阻塞；公开测试分别覆盖计划模式和启用相应功能的默认模式。这里比较的是协议能力。[Codex 提问与答复往返](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/app-server/tests/suite/v2/request_user_input.rs#L49) · [请求关联与 resolved 通知](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/app-server/tests/suite/v2/request_user_input.rs#L126)

### 09 · P1　无关事件能撤下活审批，重载后又缺少权威待办快照

网关推断“同一会话来了其他事件，前一个审批就已结束”，随即删除请求映射并清按钮。在独立验证中，仅注入一次会话改名，网关就移除了仍活着的请求，后续点击找不到映射。桌面另有同类生命周期缺口：权限和问题队列驻留 React 内存；事件可重放时能恢复，**全新页面或事件已过期后的重连**则主要刷新会话元数据和消息。审查未找到按会话重新列出活跃问题及审批的读取协议。桌面这个分支尚未做窗口级断线实测。[网关失效判定](../packages/messaging-gateway/src/gateway.ts#L403) · [过期按钮处理](../packages/messaging-gateway/src/gateway.ts#L526) · [桌面待答队列](../apps/electron/src/renderer/App.tsx#L393) · [断线恢复](../apps/electron/src/renderer/App.tsx#L1217)

**改造。** Host 持有待答请求集合；由真实答复、取消、失效或所有者回合结束发布按 ID 的结算事件。客户端重连、切工作区或重新打开时拉取该集合，按 ID 合并，支持同一会话的多个请求和多端竞答。凭据只通过安全输入界面提交。Codex 测试验证 resume 会重放原审批；interrupt 则明确为同一 request ID 发出 resolved。[Codex 恢复仍在等待的审批](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/app-server/tests/suite/v2/thread_resume.rs#L6090) · [Codex 中断时结算原请求](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/app-server/tests/suite/v2/turn_interrupt.rs#L333)

## 四、桌面端把局部失败扩大成会话状态的路径

| 编号 | 源码判断与触发条件 | 改造及 Codex 对照 |
|---|---|---|
| **10 · P1** | A 正在生成，发送 B 时，附件存储或发送 RPC 抛错。共用 catch 将整个会话的 `isProcessing` 设为 false；停止操作又以这个值为前提。若 B 已加乐观气泡，catch 会保留该气泡并追加错误。服务端 A 可能仍在跑，直到后续事件纠正界面。B 在提交前已清空草稿，失败时若已经输入 C 或切换会话，恢复函数也可能跳过 B 的原文。[发送失败处理](../apps/electron/src/renderer/App.tsx#L1612) · [停止入口](../apps/electron/src/renderer/components/app-shell/ChatDisplay.tsx#L1078) · [草稿恢复条件](../apps/electron/src/renderer/components/app-shell/input/submit-draft.ts#L30) | B 的失败只改变 B 的投递状态，运行中 turn 由 Host 事件或快照维护。失败输入留在它原来的会话中，允许与新草稿并存。[Codex 按提交身份恢复草稿](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/tui/src/chatwidget/input_receipts.rs#L120) |
| **11 · P2** | 连接目录初始为空，启动时本地列表与会话并行读取。只要某条已绑定连接在数组里找不到，就标记为“连接已删除”并禁发。首次请求仍在途，或多条刷新路径均失败且尚无成功缓存时，会命中同一判定。刷新成功、配置变更或重连有机会恢复。[连接目录初始值](../apps/electron/src/renderer/App.tsx#L380) · [启动读取](../apps/electron/src/renderer/App.tsx#L854) · [缺失判定](../packages/shared/src/config/llm-connections.ts#L744) · [发送按钮](../apps/electron/src/renderer/components/app-shell/ChatDisplay.tsx#L1944) | 区分加载中、读取失败、确认删除；可保存待发送消息，Host 在真正调用模型时验证指定连接。确认删除时继续提供原会话内换连接。Codex 的 Cloud 分支会核对明确的账户及模型目录状态再做 preflight，可参照其判定范围。[Codex 发送前的账户检查](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/tui/src/app_server_session/user_message_submission.rs#L277) |
| **12 · P2，条件性** | 仅有会话元数据而没有完整会话对象时，ChatPage 渲染可交互的占位聊天页，却给出空的发送回调。下层只识别显式 false 为失败，且先清空草稿。在该分支发送会得到界面上的成功语义，却没有调用 RPC。典型初始化会同时设置会话原子和元数据，因此不能据此推断高频，也未在打包桌面测量该窗口。[占位页空回调](../apps/electron/src/renderer/pages/ChatPage.tsx#L831) · [成功判定](../apps/electron/src/renderer/components/app-shell/ChatDisplay.tsx#L1008) · [草稿清理](../apps/electron/src/renderer/components/app-shell/input/FreeFormInput.tsx#L1248) | 只要知道稳定会话 ID 即可使用真实提交入口；还不能路由时，只允许保留可恢复的待发送项。将返回类型收紧，消费草稿须得到明确接收结果。Codex 的启动输入先保存完整快照，待正式输入框可用后再交接。[Codex 启动草稿移交](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/tui/src/chatwidget/input_restore.rs#L47) |

## 五、应保留的边界和现有恢复能力

| 情形 | 应阻止的动作 | 用户仍可做的事 |
|---|---|---|
| 另一个 Host 确实持有写锁，或工作区归属矛盾 | 对争议存储的并发写入、跨工作区读取 | 保存本地草稿、查看已验证内容、重新尝试接管，使用独立会话 |
| 有副作用的工具可能已经执行，结果未知 | 对相同效果的盲目重放 | 询问状态、检查已有产物、继续无关工作。Phaneris 的 Host 在结算时已释放前台占用。[执行所有权释放](../packages/server-core/src/durable-runtime/execution/host.ts#L298) |
| Worker 材料撤回、任务暂停、权限收紧 | 依赖失效材料或旧授权的派工与工具执行 | 接受新的直接输入、解释、取消、重新准备材料。准备失败后走诊断上下文已有实现。[诊断视图](../packages/server-core/src/resident-assistant/service.ts#L239) · [Worker 约束](../packages/server-core/src/sessions/SessionManager.ts#L4457) |
| 模型未配置、服务端真实拒绝请求或物理存储不可写 | 当前模型调用或宣称“已持久保存” | 尽可能保留草稿，区分本地保存与模型执行，说明恢复方式。Codex 也会拒绝没有活动 turn 的 steer。[Codex 运行中引导的前提](https://github.com/openai/codex/blob/f64f003d985ae59e82b4c63b37fe8c494d203ce9/codex-rs/app-server/tests/suite/v2/turn_steer.rs#L41) |
| 权限、凭据和人工决定确实需要用户 | 对应的具体操作 | 可以跳过问题、拒绝、停止、准备下一条指令。桌面结构化面板目前会替换自由输入框；可保留审批卡，同时允许编辑和排队。排队的文字不能被视作批准。[输入面板互斥](../apps/electron/src/renderer/components/app-shell/input/InputContainer.tsx#L255) |
| 严格上下文正在校验模型输出 | 发布可能含已撤回材料的正文 | 展示“模型正在回答／正在核对材料”的状态和停止入口。严格模式当前会缓冲整次模型调用的流事件，可能看似无响应；这是体验延迟，和已经证实的调用前拒绝有区别。[严格流缓冲](../packages/pi-agent-server/src/durable-model-stream.ts#L69) |

### 常驻助手派工时，哪些判定应由系统自行处理

任务版本、验收条件、依赖任务和用户授权分别影响不同操作。就“为什么不能继续”而言，这里最值得避免的是让用户重复解释系统已经掌握的事实。

| 当前判定 | 建议的处理责任 |
|---|---|
| 任务定义缺少要求、验收项或工作目录，或上游依赖尚未验收 | Host 按当前版本重算就绪状态。助手可从已有原始输入补齐可推导字段并继续准备独立工作；确实需要用户选择验收标准时才询问。工作槽已满交给调度器排队。源码已把容量排除在任务就绪判定之外。[就绪条件](../packages/server-core/src/assistant-tasks/ready.ts#L21) · [按版本刷新](../packages/server-core/src/assistant-tasks/service.ts#L95) |
| 派工或恢复使用了过期的模型请求、材料版本，或者期间来了新的直接输入 | 在该工具边界停止旧派工，用最新的用户输入和有效材料重建请求。现有检查明确限定到派工及几类 Worker 控制，读取、取消和普通对话仍可用。应让用户看到哪一项工作暂停，系统内部的重新准备自行完成。[业务工具的适用范围](../packages/server-core/src/context/session-context.ts#L287) · [新输入优先](../packages/server-core/src/resident-assistant/service.ts#L287) |
| 续办任务要求准确匹配原始目标引文，或多个分支需要定位各自的原文 | 已有输入 ID、原文范围和摘要时，由 Host 提供可引用的证据，减少模型手工复写长引文造成的误拒。只在多个授权范围确实歧义时向用户澄清，任务暂停期间仍允许问进展或改变方向。[续办授权比对](../packages/server-core/src/resident-assistant/service.ts#L124) · [多分支原文归属](../packages/server-core/src/context/work-preparation.ts#L91) |

普通会话已有运行中引导与排队，压缩期间会保留后续输入；建议优先修复接收、恢复和交互协议，保留运行时在这些路径上已有的保障。建议分类器本身已异步运行，本轮未把它认作阻断主回复的判定。[中途输入](../packages/server-core/src/sessions/SessionManager.ts#L8638) · [异步建议](../packages/server-core/src/sessions/SessionManager.ts#L12719)

## 六、实施顺序与发布验收

| 顺序 | 最小可合并范围 | 验收场景 |
|---|---|---|
| **第一批：恢复同一会话开口的能力** | ① 区分启动锁忙和持久隔离，清除过期失败；② 拆出核心对话上下文，任务概览和记忆独立降级；③ 容量不足时重建最小视图；④ 检测并修复交接指针。四项可单独验证和合并。 | 写锁释放后原 Host 可继续；任务库隔离时“你好”能得到模型答复且派工受限；同一份超大概览连发两题都可回答；删除继任会话后，父入口可接受新题，已删除数据保持删除。 |
| **第二批：让每个已接收输入都能对账** | 以现有 `user_input_admitted` 和 `inputAdmission` 为基础，统一桌面、消息渠道、排队与交接的输入身份。先补查询和恢复，再改客户端为按 ID 重试。完整保存正文、附件引用、技能、来源及原会话。 | 分别在保存前、ACK 前后、派发前后注入退出和断线。已知未派发自动恢复；不确定效果转待核实；重复同一 ID 只产生一次接收和一次允许的执行；同文不同 ID 可正常发送两次。停止、重试、切会话均保留完整载荷。 |
| **第三批：修复等待用户的协议** | Host 提供按工作区鉴权的待答查询和结算事件。桌面、消息网关消费同一份请求事实；先支持恢复与显式答复，再开放等待期间的普通输入。 | 在问题与审批悬挂时改名、改标签、重载窗口、断线重连、从第二端回答。原请求在有效期内可达，已结算请求不再显示；纯文字渠道可答或明确跳转。 |
| **第四批：统一桌面状态** | 把提交状态、当前回合和模型连接可用性分开。调整错误卡、占位输入与连接目录，修复旧交接验证脚本。 | A 正在输出、B 附件失败、用户已输入 C，A 可停止，B 原样可恢复，C 保留。连接目录延迟或失败时仍能编辑和保存。快速切换到只有元数据的会话并发送，得到真实回执或明确待发送状态。 |

**迁移与重构边界。** 首先复用现有 Session、Runtime 接收账本和恢复查询。对新版输入记录引入可选的客户端稳定 ID，旧客户端继续走兼容入口。对历史消息只在能证明“已接收且未投递”时自动恢复；投递历史不完整的一律保留原消息供核对，尤其要保留未知外部效果的凭证。各批提交独立验证，避免同时改变存储、模型、客户端和渠道，以致故障无法定位。

**发布证据。** 每个故障用例记录 `sessionId`、输入 ID、turn ID、Host 接收次数、模型端实际请求数、工具效果次数和最终可见状态。一次端到端验收应包括故障发生、处理受影响的工作、**在同一入口发送一个无关的新问题并收到回答**。涉及附件时核对附件标识与内容摘要；涉及不确定效果时验证未重复调用。应让用户能区分“我说的话已保存”“模型正在处理”“有一步需要我决定”。

### 本轮验证记录

| 已执行 | 结果及解释 |
|---|---|
| 写锁、任务库、交接、重复输入、停止与渠道探针 | 使用隔离工作区、真实 SQLite 与项目 Host 函数；渠道验证使用正式 Renderer/网关处理函数与模拟适配器。结果随附。 |
| 崩溃恢复探针 | 人工固定故障窗口，进程退出后用第二进程加载真实落盘记录，复现已接受输入未调度。 |
| Pi 容量探针 | 项目实际 Pi 驱动、子进程和本地 HTTP 响应服务，连续三回合实测请求数 0、0、1。 |
| `durable-continuation`、`permission-boundary`、`resident-work-continuity-loop` | 分别通过 27、20、2 个仓库既有场景。最后一项验证同一工具连续被拒后可完成诊断，下一条输入恢复正常工具可用性。 |
| `harness-input-continuity` | **失败**。脚本在检查继任会话是否收到纠正指令时断言失败。它拦截旧的 `sendMessage`，生产路径已改用 `submitInput`；日志中真实执行还遇到测试未设置 Session 平台。这个红灯说明该脚本当前不能证明纠正指令已到达。建议按接收 ID、真实后继记录和模型实际收到的内容修复验收。[旧测试拦截](../scripts/verification/harness-input-continuity-workflow.ts#L97) · [生产交接入口](../packages/server-core/src/sessions/SessionManager.ts#L5534) |

本轮交付为审查报告与可复跑证据。验证未使用真实模型账号、第三方消息账号或打包版桌面，未运行全仓发布套件。桌面竞态及真实平台交互应按上述场景补做端到端验收。
