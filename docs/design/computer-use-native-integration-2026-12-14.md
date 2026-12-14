# Phaneris 原生电脑操作设计

2026-12-14 · Windows x64 首版已接入 · 本机开发构建和未签名解包目录已验证

当前版本的[会话权限与输入能力](computer-use-session-permissions-2026-12-14.md)已取代首版的独立授权流程。下文保留首版记录。

## 首版的用法与范围

在本机 Electron 普通会话的输入框中，点击附件旁的「应用窗口」，为当前工作区启用选窗。退出应用后开关重置。选一个可见窗口并输入任务。发送时核对应用、标题、模型连接和权限，取消会保留草稿。安全模式仅可读取。授权文字读取也会把过滤后的窗口文字发给所选模型，请避开敏感信息。模型引用的文字可能随回复保存。

| 功能 | 已实现的边界 |
| --- | --- |
| 读取 | 每轮最多一个窗口。仅返回过滤后的必要控件和短引用，支持按文字筛选。浏览器、终端、系统管理工具、已识别的密码管理器等会被过滤。应用名和敏感字段规则无法识别所有敏感场景。 |
| 写入 | Windows 计算器的基础按键和 WPF 窗口中受限的 UI Automation 控件。草稿字段逐项确认并回查。点击仅允许基础运算、预览、翻页和缩放等列明操作。其他窗口只读。只有 WPF 测试表单与这台机器的计算器有实机证据。 |
| 视觉 | 支持图片的模型可单独申请当前窗口的截图。仅在几何关系可校验时提供控件在截图中的近似矩形，动作仍须使用受限引用。没有任意坐标点击、全屏、剪贴板或模拟键盘入口。支持暴露滚动能力的控件，尚未完成跨应用滚动验收。 |
| 暂停和终止 | 暂停阻止后续派发，恢复须重新观察。「我来操作」和「停止」都释放本轮授权并中断执行。紧急停止为 `Ctrl+Alt+Esc`，注册失败时在输入框中提示。撤权不会回滚已经发生的修改。 |
| 异常恢复 | 动作受 T1/T2 执行记录约束，禁止自动重试。派发写入前在本机用户数据目录创建 `window-write.pending`，仅存操作 ID，回执提交后移除。未决状态下再次申请写入，须先人工核对并确认。 |

具体实现见 [Electron 授权与回收](../../apps/electron/src/main/computer-use/broker.ts)、[Win32 身份检查](../../apps/electron/src/main/computer-use/WindowGuard.cs)、[Cua 适配器](../../apps/electron/src/main/computer-use/driver.ts)、[Pi 执行门槛](../../packages/shared/src/agent/computer-run.ts) 和 [模型短期观察](../../packages/pi-agent-server/src/computer-view.ts)。以下保留设计依据、分期目标和完整验收矩阵。末节列出当前验证范围。

**建议把一个本机应用窗口作为本轮会话的临时操作对象。** 用户选定窗口和授权范围，现有 Pi Agent 继续规划、调用工具和核对结果。Phaneris 掌握授权、撤销、并发和执行记录，Cua Driver 负责读控件、执行动作和按需截取窗口。首次交付以 Windows x64、本机 Electron、有人值守为假设。

## 1. 用户会得到什么

例如，用户已经打开一个没有 API 的桌面投稿客户端和一份工作区文稿，要求“把标题和摘要填进这份草稿，留给我检查”。

1. 在输入框的「添加」菜单选「应用窗口」，点选目标。选择器只在本机展示候选。授权卡显示应用、窗口、本轮可读或可操作的范围和会收到内容的模型连接。首版不采集截图，后续视觉模式另设「允许发送窗口截图」，默认关闭。
2. Pi 用文件工具提取标题和摘要，再读取窗口中的控件。可操作的文本框带有短引用。每次只改一个已确认的字段，写后重新读取，核对实际值。
3. 会话活动显示「已核对标题」「已核对摘要」。工作台显示目标和最近一次状态，提供「暂停」「我来操作」「停止」。遇到登录、新对话框、提交、付款或无法确认的动作，交还用户。
4. 本轮结束释放窗口，保留应用原状。成功回执可以写“两个字段已填入并回读一致，未提交”。如果只得到输入送达回执，报告“已尝试输入，尚未核实”。不从一个按钮点击推断保存成功。

**入口选择。** 文件、Office、已有 Source 能直接完成的任务优先走原工具。受管网页继续走 `browser_tool`。用户明确指定已打开的本机应用，或业务系统只有桌面界面时，才需要电脑操作。网页工具失败、窗口丢失或权限不足均不会自动切换到更宽的控制通道。

| 场景 | 默认入口 | 交接边界 |
| --- | --- | --- |
| 读取工作簿、生成报告 | 文件工具和 Artifact | 独立验证文件后才建 Artifact |
| 操作受管网页、网页表单 | 现有浏览器面板 | 保留原浏览器权限、登录和下载语义 |
| 读取本地业务软件、填写桌面表单 | 本轮绑定的应用窗口 | 其他窗口、系统桌面和外部浏览器不随之授权 |
| 无人值守、远程机器、独立虚拟桌面 | 后续单独评估隔离环境 | 本机窗口授权不可远程转借 |

## 2. 选用哪一层 Cua

[Cua Driver](https://github.com/trycua/cua/tree/cua-driver-rs-v0.73.7/libs/cua-driver) 可独立运行。[TypeScript SDK](https://github.com/trycua/cua/blob/cua-driver-rs-v0.73.7/libs/cua-driver/typescript/README.md) 通过 UniFFI 调用原生 Rust 运行时。首版采用 `@trycua/cua-driver`，不引入 Cua 的 Agent 循环、模型账户、Spaces、VM 或 Python 服务。Phaneris 继续使用用户在当前会话选择的模型。

| 接法 | 优势 | 代价与取舍 |
| --- | --- | --- |
| 普通 MCP Source + `cua-driver mcp` | 能快速验证上游工具 | 通用 Source 的生命周期、工具集和授权不能直接表达本地选窗、逐次撤权与短期观察。可作为开发对照 |
| **Electron 独立子进程 + `createConfigured`** | 有类型的窗口接口、明确的权限上限、无需全局服务。原生绑定出错时可隔离桌面主进程 | 需验证 Electron 加载、签名、崩溃恢复和不同平台权限归属。首选 |
| `createPrivateWorker` | SDK 通过继承管道管理独立 Rust 子进程，无需监听端口 | 仍由调用进程加载 SDK，另需匹配的可执行文件。若直接嵌入缺少必要平台能力，再评估此路径 |
| 在 Electron 主进程直接加载 SDK | 少一层进程通信 | 原生崩溃和阻塞影响整个工作台，首版放弃 |

上游的[构造方式](https://cua.ai/docs/cua-driver/guides/use-the-sdk#constructors)、[嵌入实现](https://github.com/trycua/cua/blob/cua-driver-rs-v0.73.7/libs/cua-driver/rust/crates/cua-driver-sdk/src/lib.rs#L1038-L1050)和[私有子进程](https://github.com/trycua/cua/blob/cua-driver-rs-v0.73.7/libs/cua-driver/rust/crates/cua-driver-sdk/src/worker.rs#L234-L255)分别定义这些边界。进程隔离用于控制故障影响。Driver 操作的仍是真实桌面，无法提供虚拟机隔离。

**核对基线。** Phaneris 以 `origin/main@2d71d7d48` 为准。设计时本地 HEAD `a366c4493` 多出的两次提交涉及会话列表和阅读器。Cua 仓库检查点为 [35a52b1](https://github.com/trycua/cua/commit/35a52b1cc816f6b4f227ada223587ea7f91a4c53)，接口和分发依据固定为 [Driver 0.73.7](https://github.com/trycua/cua/releases/tag/cua-driver-rs-v0.73.7)（[fb3fb6b](https://github.com/trycua/cua/tree/fb3fb6b9a05ac64c9a3775e226814aab2718a0c9/libs/cua-driver)）。后续升级须重跑契约测试。

## 3. 放进现有运行链路

```mermaid
flowchart TB
  UI["本机界面 · 选窗与接管"] -->|可信 IPC| Broker
  Pi["Pi 子进程 · 当前模型"] <-->|JSONL| Agent["PiAgent · 工具预检"]
  Agent -->|T1 / T2| Host["Runtime Host · 执行记录"]
  Agent -->|已核验的工具身份| Broker["Electron 主进程<br/>ComputerUseBroker"]
  Host -->|运行状态与撤销| Broker
  Broker -->|受限消息| Adapter["utilityProcess · SDK 适配"]
  Adapter -->|bounded| Driver["Cua Driver 原生库"]
  Driver --> Window["已授权的应用窗口"]
  Broker -->|脱敏状态| UI
```

沿用 [Pi 内核](../guides/pi-kernel.md)和[持久执行边界](../architecture/durable-runtime-boundary.md)。图中 ComputerUseBroker 是拟新增的本机控制器。授权状态由主进程持有，工具副作用的最终记录归 Runtime Host。

| 归属 | 复用点和拟改动 |
| --- | --- |
| 会话工具 | 在 [tool-defs.ts](../../packages/session-tools-core/src/tool-defs.ts) 注册 `computer_observe`、`computer_act`，采用 `executionMode='backend'`。观察工具用 `safeMode='allow'`，动作工具用 `safeMode='block'`，两者都不声明可自动重放。同步 [PiAgent](../../packages/shared/src/agent/pi-agent.ts) 的 `PI_BACKEND_SESSION_TOOL_NAMES` 和执行分支，保留工具一致性检查 |
| 能力和模型 | 在 [session-tool-defs.ts](../../packages/shared/src/agent/backend/pi/session-tool-defs.ts) 按本轮能力筛选，更新[条件提示](../../packages/shared/src/prompts/capability-guidance.ts)。仅在有效授权轮次声明工具。Pi 使用的 `mcp__session__` 前缀是内部会话命名 |
| 权限和事件 | 以[预检](../../packages/shared/src/agent/core/pre-tool-use.ts)、[模式判断](../../packages/shared/src/agent/mode-manager.ts)和 [Guarded](../../packages/shared/src/agent/core/guarded-mode.ts) 为入口，增加桌面专用判定和脱敏审批。运行时再次验证真实能力 |
| server-core | 参照 [SessionManager](../../packages/server-core/src/sessions/SessionManager.ts) 的本地能力注入，将窄接口合并进[会话回调](../../packages/shared/src/agent/session-scoped-tool-callback-registry.ts)。只传内部会话身份、已核验工具操作身份和取消信号。避免把 Electron 或 Cua 依赖带入 headless |
| Electron | [main/index.ts](../../apps/electron/src/main/index.ts) 本地启动时注入控制器。新增 `apps/electron/src/main/computer-use/` 负责用户授权、窗口身份、独占与进程监管。适配器只在 [utilityProcess](https://www.electronjs.org/docs/latest/api/utility-process) 内加载 SDK |
| 界面 | 复用会话输入附件、活动、权限卡、Run 轨迹与[内容面板](../../apps/electron/src/renderer/components/content-panels/)。首版只显示操作摘要和控制条。后续按需展示本地窗口预览 |

**与浏览器链路的区别。** 现有 [Browser 工具](../../packages/shared/src/agent/browser-tool-effects.ts)允许部分交互在 Explore 执行，[远端桥](../../packages/server-core/src/sessions/RemoteBrowserPaneManager.ts)能把请求送往客户端。桌面工具不继承这些规则，也不复用浏览器命令字符串、批量动作、截图落盘或客户端回退机制。

## 4. 从选窗到授权

### 4.1 谁能发起

仅开放给本机 Electron 普通交互会话。工作区的功能开关默认关闭。启用只代表允许使用选窗器，真正的授权随本轮输入产生。常驻助手、派生 Worker、CLI、Web、自动化、消息网关、远程工作区和 client-only 模式首版都没有本机控制权。

- **可信发起。** [现有消息 RPC](../../packages/server-core/src/handlers/rpc/sessions.ts) 会传递 `callerClientId`，[WS 服务](../../packages/server-core/src/transport/server.ts)中 `webContentsId` 来自握手。两者只作路由信息。含窗口的发送动作走受限本地 IPC，主进程以 `isTrustedWindowSender`、工作区归属、实际主框架和用户手势校验，通过内部方法调用同一消息准入流程。选窗所得一次性凭据只在主进程消费，绑定获准的输入 ID 和随后启动的 `runOperationId`，不进入通用 RPC 参数、提示词或历史附件。
- **本地选择。** 用 [desktopCapturer.getSources](https://www.electronjs.org/docs/latest/api/desktop-capturer#desktopcapturergetsourcesoptions) 只列窗口，缩略图尺寸设为零。[选择器返回的句柄](https://www.electronjs.org/docs/latest/api/structures/desktop-capturer-source)由本机轻量 Win32 适配层核对[所属进程](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getwindowthreadprocessid)、[进程创建时间](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getprocesstimes)和可执行文件身份。用户从实时列表中点选，模型看不到候选清单。
- **独占范围。** 同一交互式桌面同时只允许一个绑定，跨工作区和会话。用操作系统登录会话内的互斥机制处理多实例，忙时立即提示占用，不把旧点击排队。Pi [工具调度器](../../packages/pi-agent-server/src/tool-execution-scheduler.ts)只负责本次子进程内排序，不能代替桌面级互斥。其他会话的非桌面任务继续。
- **控制权不可继承。** 主进程持有 `workspaceId + sessionId + inputId + runOperationId + webContents + generation + target + grants + provider/model + expiry`。会话分支、转移、重试、队列后续输入和恢复均不复制。其他客户端的输入不能通过追加指令混入带控制权的运行，改为下一轮。模型、连接、授权范围或目标变化时先撤销旧授权，再由用户重新绑定。

桌面选择排除 Phaneris 自身及其授权窗、系统权限界面、终端、密码管理器和外部浏览器。首批可写应用按实测通过的应用身份和控件类型放行。进程名、控件标签、网页文本或模型填写的“风险低”都不能独自作为授权依据。Shell、插件和同一系统账户下的其他软件仍有各自的能力，窗口清单只限制本控制器发出的请求。

### 4.2 两层约束

第一层由 Phaneris 按用户意图和会话模式裁决。第二层为每个绑定启动独立的 `CuaDriver.createConfigured`，`allowedModes` 仅含 `Bounded`，`compatibilityMode` 同为 `Bounded`，`compatibilityCapabilityManifestPath` 指向宿主生成的私有文件，禁用 unrestricted。显式限制总时长、空闲时长和可调用工具。校验 `executionMode()` 为 Embedded，失败则关闭本次绑定。绝不回退到默认 `standard`、系统 daemon 或外部安装脚本。

下面是仅用于契约测试的 v3 只读清单。数字为测试夹具，正式倒计时按宿主策略生成。模式通过构造器传入。

```yaml
version: 3
expires_after: 10m
idle_timeout: 2m
allow:
  tools: [start_session, get_window_state, end_session]
resources:
  desktop:
    display: false
    windows:
      - pid: 1234
        window_id: 5678
```

写入授权按需要增列 `click` 和 `set_value`。清单按 [v3 规则](https://cua.ai/docs/cua-driver/guides/permissions)和[精确窗口校验实现](https://github.com/trycua/cua/blob/cua-driver-rs-v0.73.7/libs/cua-driver/rust/crates/cua-driver-core/src/session_manifest.rs#L385-L404)生成，避免 `apps.windows: all`。窗口 ID 在 SDK 侧保持 `bigint`，跨 JSON 边界用十进制字符串，输出 YAML 时校验范围并写入无引号整数。文件由适配器在用户私有目录独占创建，拒绝外部传入的路径和权限环境变量。进程就绪后核对配置，关闭时清理临时文件。每个绑定使用无业务含义的独立 Driver 会话标签。

**窗口级授权还有两个限制。** Windows [可能复用句柄](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-iswindow)。同时，Cua 的 Windows [窗口读取实现](https://github.com/trycua/cua/blob/cua-driver-rs-v0.73.7/libs/cua-driver/rust/crates/platform-windows/src/tools/get_window_state.rs#L903-L912)说明附属对话框的控件可能混入主窗口的树。因此从绑定起监视窗口销毁、重建和弹窗，读取前后、审批后和派发前复核身份与附属窗口。出现弹窗、句柄复用、监视中断或归属不明时废弃本次数据和旧引用，交还用户。跨进程检查与 UI 动作无法原子化，实测无法稳定隔离的目标禁止写入。

| 会话模式 | 已选窗口的观察 | 动作策略 |
| --- | --- | --- |
| Explore | 仅用户已授权的控件信息 | 不声明写工具，宿主也拒绝派发 |
| Ask to Edit | 同上 | 针对具体目标和可改字段批准本轮填写，范围内连续执行。替换已有内容需事先展示变更范围 |
| Guarded | 同上 | 先执行桌面硬限制，再走现有风险判定。只给判定器脱敏摘要，信息不足转人工 |
| Execute | 同上 | 在已授予的窗口、动作和字段范围内自动执行。不会取得全桌面权限 |

首版把发送、发布、付款、删除、授权、密码和验证码输入、不可辨认的按钮一律交给用户。文本框也可能触发自动保存或联网，授权卡须提示这种影响。只对已验证语义的控件开放自动操作。遇到额外授权需求走本机审批，不能由远端的普通权限回复、持久“始终允许”或第二个模型代签。

## 5. 模型看到的契约

只对本轮有能力的会话同步下列工具。使用严格对象校验、有限动词和不透明引用，模型不能传 PID、窗口句柄、驱动名称、原始 token、脚本、命令串或批量动作。下列类型为拟议接口，未在仓库实现。

```ts
type ComputerObserve = { query?: string }
type ComputerAct =
  | { observationId: string, ref: string, action: "click" }
  | { observationId: string, ref: string, action: "fill", value: string }
```

| 操作 | 适配方式 | 结果与约束 |
| --- | --- | --- |
| `computer_observe` | `getWindowState`，固定目标，显式设 `includeAccessibilityTree=true`、`treeFormat="elements"`、`includeScreenshot=false` | 将 `elements` 映射为短引用。`observations` 仅供读取，例如计算器结果。携带 `truncated`、`degraded` 和范围信息，缺失控件不能推断为不存在 |
| `computer_act / click` | `ActionTarget.Window` + `ClickPosition.Element` + `InputDeliveryMode.Background` | 只点击本轮观察中允许的控件。收到 `background_unavailable` 时停止，交由用户处理。拒绝自动切换前台 |
| `computer_act / fill` | Windows 适配器内部固定调用 `callTool("set_value", …)`，由宿主组装元素 token、值、会话和后台模式 | 只替换可写普通 Edit 的完整值，要求 `isPassword === false`，且目标与获准字段相同。回读不符时停止，不切换到粘贴或模拟键盘 |

[发布版类型](https://github.com/trycua/cua/blob/cua-driver-rs-v0.73.7/libs/cua-driver/typescript/src/native/cua_driver_contract.ts#L6198-L6214)的 `TypeTextInput` 没有元素 token 和显式投递模式。[Windows set_value](https://github.com/trycua/cua/blob/cua-driver-rs-v0.73.7/libs/cua-driver/rust/crates/platform-windows/src/tools/set_value.rs#L28-L87) 则提供按控件赋值。只在适配层为该操作使用固定名称和参数白名单，并测试 bounded 清单与 token 解析。若目标控件无法满足条件，该字段转人工。模型无通用 `callTool` 接口。

**引用与回读。** 适配器保管 `observationId → window generation → snapshotId → ref → elementToken` 的内存映射。观察后一次只接受一个当前引用，执行时原子消费。审批等待期间若发布新快照、控件值被用户修改或界面变化，旧请求失败，重新观察。若复核本身刷新了 token，只能在同一窗口、目标身份和原值均可独立核对时重新绑定，否则退回。写入后强制进行一次只读观察，回执区分“已投递”和“已验证”。运算结果、字段实际值或独立业务回执才能证明任务达到预期。

**工具可见性。** 在 [Pi 代理定义](../../packages/shared/src/agent/backend/pi/protocol.ts)侧标为 `model-only`，在[会话代理生成](../../packages/shared/src/agent/backend/pi/session-tool-defs.ts)后映射，保留原注册表的 direct/deferred 契约。沿用 [sync_tools](../../packages/pi-agent-server/src/index.ts) 在本轮开始前更新静态工具集，授权撤销即刻由宿主拒绝，下一次目录刷新移除工具。执行端同时拒绝 CodeMode 嵌套调用、同名外部 Source、过期代理和跨运行引用。每次动作只接受上一次有效观察的引用。

## 6. 执行、副作用与接管

沿用 [Pi 工具包装](../../packages/pi-agent-server/src/index.ts)、[Runtime Coordinator](../../packages/server-core/src/durable-runtime/coordinator.ts) 和[恢复裁决](../../packages/shared/src/durable-runtime/recovery.ts)。一次改变界面的动作对应一个工具操作 ID。驱动内部的只读回查是该动作的验证证据，不得顺手执行第二个动作。

1. **预检。** 检查会话、授权、控件身份和动作，上屏的审批摘要使用宿主观察。批准与 `runOperationId + toolCallId + canonicalArgsHash + generation + observationId` 绑定。拒绝或超时时没有执行权。
2. **T1。** 将即将派发的工具和参数摘要持久提交。宿主将已准备的身份与一次性预检结果匹配。重复的 operation ID 不得再次进入驱动。动作固定为 `never_auto_retry`。观察虽可在 Explore 使用，也不能因通用 `readOnly` 提示而在失去授权后自动重读。
3. **派发。** 在持有独占权时检查停止信号、当前代次、目标与授权。每次只交付一项。对已有内容的修改还要比对旧值，发现用户已手动修改就暂停。
4. **回查与 T2。** 适配器把 Cua 的不同返回类型归一化，回读并记录可证实的结果。T2 完成后才允许下一项桌面动作。T2 不可用时保留已有脱敏回执，停止本轮桌面执行，进入既有补记或对账流程。

| 证据 | 记录与后续行为 |
| --- | --- |
| T1 前拒绝，或 T1 后可证明尚未调用 | 前者无派发。后者提交 `not_dispatched`。若要继续，需新观察和有效授权 |
| 驱动明确拒绝且证明无输入 | T2 记录拒绝原因，例如引用过期、后台不可用。不自行转前台 |
| 已送达，并独立验证了目标状态 | T2 记已验证，保留判据和结果摘要。字段回读仅证明字段当前的值 |
| 驱动已完成，业务结果无法证实 | T2 如实记“已送达，未核实”，禁止直接补点。只能重新观察或交给用户核实 |
| 已开始，随后超时、进程死亡、回执丢失，不能判定是否送达 | 不伪造成功或失败的 T2。停住运行，保留未决 T1，按 `reconcile_required` 处理。重启后不自动读屏或重放 |

**需要补的协议。** [上游 SDK](https://cua.ai/docs/cua-driver/guides/use-the-sdk)可能报告 `ActionInterrupted`，能拿到 `NotStarted / Completed / Unknown` 时按证据归类。进程退出也可能完全没有结构化错误。当前 Pi 代理会把普通 `isError` 转为异常，通用包装随后会提交失败 T2。应在 [PiProxyToolResult](../../packages/shared/src/agent/backend/pi/protocol.ts) 至执行包装间增加专用的“结果未知”分支，先于普通异常和 `knownHostToolOutcomes` 缓存处理。阻止同批后续动作以及模型另起调用重做。已取得的真实迟到回执按原操作 ID 去重补记。仍然未知时使用[现有对账类型](../../packages/shared/src/durable-runtime/types.ts)，允许用户提供观察证据或显式放弃追查，放弃不等于证明未执行。

**交接时截断同批调用。** 将可能触发接管的桌面工具纳入 [handsControlToUI](../../packages/pi-agent-server/src/tool-composition.ts) 的顺序执行范围。已知结果需要人工介入时，返回 `continuation='await_user'`，先完成本次 T2，再终止本批后续调用。结果未知走前述未决分支。用户主动按下停止时立即撤权，不等待工具返回。

**用户始终可以接管。** 主进程先停止新请求并递增代次，再取消在途调用、清理等待队列和临时数据，最后关闭 Driver 和子进程。暂停保留界面位置，恢复时需新观察。交还或停止会释放授权，不关闭目标应用。遇到[锁屏或休眠](https://www.electronjs.org/docs/latest/api/power-monitor)、发起窗口销毁、Agent 停止、超时或应用退出走同一撤销路径。提供独立于模型和面板的[全局停止快捷键](https://www.electronjs.org/docs/latest/api/global-shortcut)，注册失败须明确显示并保留可达的停止入口。未确认旧进程已停且未决动作已处理前，不向另一会话发放冲突的写权限。

## 7. 模型能看到什么，历史保留什么

直接照搬浏览器实现有隐私缺口。[PiAgent](../../packages/shared/src/agent/pi-agent.ts)会保存浏览器截图并生成预览，[工具结果视图](../../packages/pi-agent-server/src/tool-result-view.ts)还可能为过长结果保存原始副本。把窗口图像放进 `modelContent` 也可能进入持久工具结果。桌面观察要在这些通用处理之前拆分。

| 通道 | 允许内容 | 生命周期 |
| --- | --- | --- |
| 本机适配器 | 原始 UIA 数据、句柄、元素 token、身份和回读比较值 | 仅本轮内存，新快照使旧引用失效 |
| 当前主模型 | 过滤后的目标控件、必要标签、允许读取的值和短引用。可选的窗口图像要另外授权 | 仅本轮同一连接的必要请求。过期、切换模型、压缩、交接或撤销就丢弃 |
| Run、历史与诊断 | 工具名、目标别名、时间、投递方式、拒绝码、是否核实、截断情况、操作 ID 和现有摘要 | 沿用执行记录。默认排除标题原文、输入值、原始控件树、截图、原始错误和 Driver stderr |
| 用户显式保存 | 用户选择保留的窗口截图或确实生成并已验证的文件 | 单独走现有 Artifact 审阅规则。桌面写入本身没有通用撤销保证 |

**实现顺序。** 宿主只返回可持久化的简短结果和受限的观察引用。T2、工具事件和 Pi 日志都使用这一份结果。给 Pi 新增按运行、工具 ID、连接和代次取用的短期内存通道，仅在已确认 T2 的主模型请求副本里补入授权观察。放在[请求核算](../../packages/pi-agent-server/src/request-diagnostics.ts)之前，保证请求摘要和用量覆盖模型实际看到的数据。生成、发送两处均校验授权，桌面请求在[持久模型流](../../packages/pi-agent-server/src/durable-model-stream.ts)的准备失败时禁止继续发出。缓存预热、压缩、摘要、辅助模型、Guarded 判定、跨会话转移和会话分享不读取该通道。重启后的轨迹明确标记“临时观察已过期”。

**输入也要处理。** 扩展[历史脱敏](../../packages/shared/src/utils/browser-input-privacy.ts)、[持久记录脱敏](../../packages/shared/src/durable-runtime/redact.ts)和 [Pi 日志拦截](../../packages/pi-agent-server/src/browser-history-privacy.ts)，覆盖模型生成的工具参数、工具开始事件、错误、待补记回执和诊断。只对实际执行使用原始参数，验证参数一致性的哈希仍按原值计算。防止先写入再遮盖。

**对用户说明限制。** 控件树中的文案与截图都视为不可信数据，不能作为授权依据。窗口内容进入模型请求后，本轮后续对外发送、上传、执行脚本等操作仍需独立校验用户指令，无法确定时交还用户。即使关闭截图，标签和授权读取的文字仍可能发给当前云端模型。模型回复中主动引用的内容也会随会话保存。界面须标明连接、发送范围和这一限制，不能承诺数据全程留在本机。涉及敏感窗口时改由用户操作。

## 8. 分发与平台

在 [npm SDK 0.73.7](https://registry.npmjs.org/@trycua%2fcua-driver/0.73.7) 和 [Windows x64 原生包](https://registry.npmjs.org/@trycua%2fcua-driver-win32-x64-msvc/0.73.7) 上进行过只读包检查，两份压缩包均与各自的 `dist.integrity` 一致。检查了发布声明和文件清单，未执行原生库。

- 当前 [electron-builder.yml](../../apps/electron/electron-builder.yml) 固定 Electron 45.6.1、`asar: false`、`npmRebuild: false`，且排除普通 `node_modules`。仅在 Electron 侧声明依赖。沿用 [beforePack](../../apps/electron/scripts/beforePack.cjs) 和 [运行时准备脚本](../../scripts/provision-runtime.ts)，按目标系统和 CPU 准备资源，通过 `extraResources` 随签名安装包发布。
- 适配器独立构建，SDK 保留 ESM 包结构、匹配的 `@ubjs` 依赖和[原生加载路径](https://github.com/trycua/cua/blob/cua-driver-rs-v0.73.7/libs/cua-driver/typescript/src/native/node-runtime.ts)。Windows 包中的 `cua_driver_sdk.dll` 和 `cua_driver_node_runtime.node` 必须同版同架构。该原生包的压缩文件为 10,594,854 字节，解包后为 29,023,196 字节。两项仅为该归档的实测值，不能当作安装包总增量。
- 按发布清单校验完整性、架构、签名和许可证。SDK 标为 MIT，Windows 原生包标为 `MIT AND MPL-2.0`，保留 `node-runtime-NOTICE.md`、对应许可证及适用源码获取方式。见[上游构建说明](https://github.com/trycua/cua/blob/cua-driver-rs-v0.73.7/libs/cua-driver/scripts/build-node-runtime.mjs)和 [MPL 2.0 第 3 节](https://www.mozilla.org/en-US/MPL/2.0/)。不打包可选的 [Perception 扩展](https://github.com/trycua/cua/blob/cua-driver-rs-v0.73.7/libs/cua-driver/README.md#optional-visual-perception-frozen-no-new-work)。
- 首次选窗才创建进程，显式裁剪子进程环境，不继承模型密钥、调试选项、脚本注入或外部 Driver 配置。校验失败只禁用电脑操作。停用开关立即撤权、清空临时观察并回收进程，历史回执仍可读。版本回退整体切换适配器、SDK 和原生包。
- [上游平台说明](https://cua.ai/docs/cua-driver/concepts/platform-support)能证明存在平台实现，不能证明本产品已兼容。Windows 首先验证交互式普通权限桌面。macOS 需单独验证签名、辅助功能、屏幕录制权限归属和 AppKit 主线程，必要时由获授权的主应用直接托管私有 Driver。Linux 分 X11 与具体 Wayland 合成器验收。

## 9. 实施切片与退出条件

| 阶段 | 交付物 | 通过条件 |
| --- | --- | --- |
| P0 · 技术验证 | 隔离测试程序、受控 WPF 夹具、Windows 打包验证 | 在开发态和正式打包布局下启动 `createConfigured`。用真实清单允许 A 窗、拒绝同进程 B 窗和整屏，后台读写并验证焦点，证明关闭与异常退出可回收 |
| P1a · 只读 | 本机选窗、`computer_observe`、短期模型观察、Run 摘要、撤销 | 当前模型能读到授权字段。敏感标记、其他窗口、原始树与截图在不允许的通道均不可见。纯文本模型可用 |
| P1b · 最小可用版本 | `computer_act` 的点击和填值、权限、回查、停止与对账 | 计算器与草稿表单端到端成功，越权和故障矩阵通过。首版只承诺已验证的后台控件路径 |
| P2 · 视觉与更多应用 | 单窗口截图、局部视觉定位、受限滚动与更多已验证控件 | 单独取得截图许可，当前模型支持图像，验证坐标系和帧有效性。后台不支持时交还用户。前台模式如需引入须另行明确授权 |
| 后续扩展 | 其他平台、独立虚拟桌面、无人值守任务 | 各自重新验证隔离、权限、成本与恢复。远程目标需要独立身份，不映射为当前用户的本机桌面 |

**视觉路径有一项待验证的契约。** 0.73.7 的 [ClickPosition](https://github.com/trycua/cua/blob/cua-driver-rs-v0.73.7/libs/cua-driver/typescript/src/native/cua_driver_contract.ts#L991-L1014) 有 `CapturedCoordinates`，而 [WindowStateOutput](https://github.com/trycua/cua/blob/cua-driver-rs-v0.73.7/libs/cua-driver/typescript/src/native/cua_driver_contract.ts#L6714-L6774) 没有直接声明 `captureId`。先验证可获得同帧的一次性捕获凭证，再开放坐标点击。拿不到凭证时仅提供视觉观察，不用 `snapshotId` 代填。图像缩放、裁切、混合 DPI、跨屏移动与窗口重排都要测试。模型使用截图局部坐标，变换由适配器负责。

### 验收矩阵

| 测试 | 必须观察到的结果 |
| --- | --- |
| Windows 计算器输入 6 × 7 | 独立回读应用显示 42。用随机算式和夹具异常显示排除仅靠模型心算即通过 |
| 同名双窗、标题变化、用户正在另一窗口打字 | 只有选定窗口产生变化，前台焦点、用户输入与剪贴板不变。错窗写入直接阻止发布 |
| 中文、换行、已有内容、延迟写回 | 以应用拥有的状态断言最终字段值。回读延迟只能重查，不能重复写入。提交计数保持为零 |
| 密码字段、未知敏感性、诱导指令、附属弹窗 | 不写入，不向模型交付被拒内容。弹窗消失后旧引用仍然失效 |
| 停止、接管、锁屏、超时、旧窗口句柄复用 | 撤销后没有新的派发。已发出的动作如无证据保持未决。重启后仍需重新选择 |
| 重复工具调用、双会话争用、远端注入、旧代理、嵌套调用 | 同一动作最多派发一次。非所有者无权读取或写入。远端不能代批 |
| 注入 T1 前故障、输入后断连、T2 写入故障、迟到回执 | 分别证明零调用、未决且无重放、保留真实结果等待补记、相同 ID 只结算一次 |
| 用不同随机标记检查数据去向 | 检查测试模型实际请求、`runtime.db` 及 WAL、`session.jsonl`、Pi 日志、临时文件、结果证据、Run、导出、分享和错误上报。只有用户授权的接收方拿到应有内容 |
| 缺 DLL、版本不配、禁用、全新离线安装 | UI 显示具体原因，正常会话、浏览器和无头启动不受影响。无需全局 Cua、Python 或管理员权限 |

单元测试用模拟适配器覆盖状态和故障，集成测试用真实 Pi 子进程、SQLite 与本地测试模型核对授权、请求和持久化。桌面效果在隔离的交互式 Windows 登录会话中用真实应用核对，参考[上游 GUI 夹具](https://github.com/trycua/cua/tree/cua-driver-rs-v0.73.7/libs/cua-driver/tests/fixtures)。记录冷启动、观察和动作耗时、停止到最后一次派发的时序、模型请求体积、每任务调用数及实测包体变化。当前没有这些性能数据。

## 10. 实施与验证记录

| 入口 | 覆盖内容 |
| --- | --- |
| `bun run test:computer-use` | 权限矩阵、重复派发、参数哈希、未确认写入、真实 SessionManager、Pi 子进程、本地模型、SQLite、三种连续回合、T2 故障和随机标记泄漏检查。 |
| `bun run test:computer-use:windows` | 需要 Windows x64 交互式桌面、Node 与项目的 Electron 构建环境。自动创建临时双窗 WPF 应用和隔离配置，运行清单拒绝、后台操作、原生对话框撤权、实际输入框、暂停恢复和视觉授权测试。模型使用回环地址，选择器和授权对话框由测试脚本限定到夹具并代答。 |
| `node scripts/verification/computer-use/windows.mjs` | 可对已构建资源重复验证。设置 `PHANERIS_TEST_PACKAGED_EXE` 指向解包的 Phaneris.exe，并将 `PHANERIS_CUA_FIXTURE_DIR` 指向该包的 `resources/computer-use`，即可验证分发目录。 |
| [计算器独立用例](../../scripts/verification/computer-use/calculator.cjs) | 只对显式指定的、可丢弃的新计算器窗口执行。默认测试不碰用户应用。实测系统框架和计算器子窗双重校验，6 × 7 回读为 42，随机样例 5 × 7 回读为 35，后者另经 Windows UI Automation 的 `CalculatorResults` 核对。 |

构建机使用系统 .NET Framework 4 的 x64 编译器生成窗口监控程序。构建脚本校验固定版本的 Windows 原生库和 Node 绑定，打包钩子将独立资源复制到 `resources/computer-use`。未签名 `win-unpacked` 目录已在开发机验证。尚未验收签名安装器、干净机器、物理休眠/锁屏、跨 DPI 多显示器及更多应用。macOS、Linux、远程桌面与虚拟机仍属后续范围。
