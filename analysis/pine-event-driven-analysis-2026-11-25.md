# pine 事件驱动体系评估与 Phaneris 迁移分析

> 评估日期 2026-11-25。对象：[pmndre/pine](https://github.com/pmndre/pine)（`next` 分支）与本地 Phaneris `main`（0.6.9）。
> 结论先行：**你判断的两点成立，但成立的方式和你可能设想的不同 —— 我们缺的不是"事件驱动的自动化"，缺的是"事件从哪来"。**

## 0. 结论摘要

| 你的判断 | 核实结果 | 真正的缺口 |
|---|---|---|
| ① 事件驱动自动化，我们的"事件触发是空的" | **部分成立，且比预想更严重** | 不是没有事件总线，而是 `AutomationEvent` 里 13 个 agent 事件有 **8 个从未被发出**（仓库自己用门禁 `lint:automation-events` 记录了这个事实）。更关键：**我们没有任何"外部事件"概念** —— 没有 topic、没有 inbound webhook、没有 folder/MQTT/feed 事件源。现有事件全部由应用内部状态变更（打标签、改权限、会话状态）和 `SchedulerTick` 产生。 |
| ② 整个事件驱动的管理逻辑 | **成立，但 pine 的"管理逻辑"价值集中在三处，不在 UI** | pine 真正可迁移的是：(a) topic 总线 + 血缘/hops 的投递模型；(b) source 生命周期（订阅才启动、最后退订停止）；(c) route 的"最便宜的处理器优先 + 统一 guard 过滤"决策层。它的 agent 管理、沙箱、TUI 与我们的产品边界差异过大，不迁移。 |

**建议的迁移结论**：不做"移植 pine"，做**一次架构对齐**，分三期：

- **P1（低风险、高杠杆，≈2 周）**：给自动化事件补上 `sourceId` + `hops` + `cause` 血缘，把 `executeAgentEvent` 从"只匹配、记 unsupported"改成真正派发到动作，补 8 个未发出事件的 hook。
- **P2（中风险、产品级，≈4–6 周）**：新增 **EventSource 抽象 + `sources` 的 `event` 类型**，把 inbound webhook / folder / http 接进来；新增 `routes`（规则层）作为自动化配置的一等公民。
- **P3（战略级，可选）**：订阅作用域（conversation / project / workspace）、fresh session per event、`whenBusy` 语义。

**不迁移**：pine 的 agent 管理（我们已有 SessionManager + assistant-tasks）、它的 sandbox/computer-use/MQTT/摄像头等 source 类型清单、它的 `pine.json` 全局配置模型（与我们 workspace-scoped 配置冲突）。

---

## 1. pine 的事件驱动到底是怎么组织的

pine 的整个运行时围绕**一个 append-only 事件日志**转。四个文件构成了它的全部骨架：

```
src/store.ts   → Bus（发布/订阅 + SQLite 事件日志）+ State（共享状态）+ Kv + TaskStore
src/types.ts   → PineEvent：{ id, ts, topic, source, payload, cause, hops, reply, trust }
src/router.ts  → Router：把事件变成工作（route 层）
src/sources.ts → 事件源生命周期（订阅才启动、最后退订停止）
src/timers.ts  → 调度，产出 timer/<name> 事件（和普通事件同构）
```

### 1.1 核心抽象：`PineEvent`

这是 pine 与 Phaneris 最本质的差异。一个事件不是"回调参数"，而是一条**可持久化、可追溯、带可信度的记录**：

```ts
interface PineEvent {
  id: number;        // 事件日志行号
  ts: number;
  topic: string;     // 层级寻址，cam/+/motion, source/# 
  source: string;    // "source:<name>" | "router" | "timer" | "agent:<id>"
  payload: unknown;
  cause?: number;    // 由哪个事件引发
  hops: number;      // 距外部触发隔了几跳（环路切断依据）
  reply?: ReplyTarget; // 答案回到哪里
  trust: "owner" | "untrusted"; // 内容是谁说的
}
```

四个字段值得逐一对照我们的现状：

| 字段 | pine 的用途 | Phaneris 现状 |
|---|---|---|
| `topic` | 事件寻址；订阅模式 `+`/`#`；`state/<key>`、`timer/<name>`、`source/<name>/<event>`、`out/source/<name>` 全部同构走一条总线 | **没有**。我们有 20 个硬编码事件名（`LabelAdd`/`PreToolUse`/`SchedulerTick`…），新增事件 = 改 union + 改 schema + 改 UI 文案 |
| `cause` + `hops` | 血缘与环路切断：`e.hops > limits.maxEventHops` 就丢弃并记 `pine/route-failed` | **完全没有**。我们用 `WorkspaceEventBus` 里一个**按事件名的 10 次/分钟硬限流**兜底（`event-bus.ts:126`），这会误杀合法的批量事件，也拦不住跨事件名的循环 |
| `reply` | 答案回到哪个 topic / 哪个渠道 | 部分等价物：`PendingPrompt.telegramTopic` 只支持 Telegram 一种出口 |
| `trust` | `owner` / `untrusted`，决定这次运行的**工具集**与**是否需要审批** | **概念不存在**。`grep tainted|externalContent` 在 `packages/shared/src`、`packages/server-core/src` 零命中 |

> **这是本次评估最重要的发现**：pine 的事件驱动不只是一个调度机制，它把"外部内容不可信"做进了事件的类型里，并让路由层在执行前就知道该用降级工具集。我们的权限管线（`pre-tool-use.ts` / `PermissionManager`）是**会话级**判定 —— 一个会话读了外部内容之后，整个会话的后续动作都受影响。要接外部事件源，这个差别会立刻变成安全问题。

### 1.2 投递模型：`Bus.publish`

```ts
publish(topic, payload, { source, cause, reply, trust, hop, persist }): PineEvent
```

要点（`store.ts`）：

1. **同步落库、异步派发**。先 `INSERT` 拿到 `id`，再对每个匹配的订阅者 `Promise.resolve().then(() => handler(event))` —— 派发永不阻塞发布方，发布方拿到的事件已带 `id`。
2. **血缘自然传播**：`hops = (cause?.hops ?? 0) + (opts.hop ? 1 : 0)`。任何"事件引发事件"的链路自动累加，超过上限即断，日志里留一句 `dropped ... after N hops (loop?)`。
3. **订阅模式匹配在 JS 侧做**（先按字面前缀 `LIKE` 缩小扫描再 `topicMatches`）。
4. **`persist: false`** 让遥测/进度类事件不进日志 —— 这点很实用，我们的 `AutomationEventLogger` 目前是全量的。
5. **`redact` 钩子**：任何 payload 落库前先过一遍，配合 `scrub(secret)` 把已经落库的密钥洗掉。

对照我们的 `WorkspaceEventBus`（`event-bus.ts`）：

| | pine `Bus` | Phaneris `WorkspaceEventBus` |
|---|---|---|
| 事件标识 | topic 字符串，层级可寻址 | 20 个 union 成员 |
| 持久化 | 全部落 SQLite（可 `persist:false` 跳过） | 解析后写 JSONL（`event-logger.ts`），但**不参与路由**，只供 UI 时间线 |
| 血缘 | `cause` + `hops` | 无 |
| 环路防护 | 跳数上限 | 按事件名 10 次/分钟（会误杀） |
| 可信度 | `trust` | 无 |
| 派发 | 匹配订阅者，异步、不阻塞 | `onAny` 广播给所有 handler，handler 内部再按事件名过滤（`prompt-handler.ts:48`） |

**评价**：我们的 `WorkspaceEventBus` 结构上是对的（per-workspace、无全局状态、可测试），但它是一个**内部通知总线**，不是**事件路由系统**。这正是"自动化事件触发是空的"的根因。

### 1.3 决策层：`Router` —— 最便宜的处理优先

`router.ts` 是我认为**最值得完整借鉴**的一段代码（约 200 行）。核心思想是：

> 一个事件到达时，先问"最便宜的处理够不够"。绝大多数事件不需要一次 agent 回合。

一个 route 的处理管线是**固定顺序**的：

```
when 过滤 → key/throttle/debounce → set（写共享状态）→ call（一次模型调用）→ publish（转发）→ agent（唤醒回合）
```

其中：

- **`when` 统一过滤器**：路径 → 值（相等）或条件（`gt/gte/lt/lte/in/ne/exists/contains/regex`）。`state.<key>` 也是路径，所以"只有当房子处于离家模式"这种条件无需额外机制。
- **`throttleMs` / `debounceMs` + `key` 模板**：按 key 分别计数。"摄像头连拍 5 张只处理一次"是 `debounceMs`，"门铃重复报警"是 `throttleMs`。
- **`call` 与 `agent` 互斥**：一个 route 要么做一次无工具模型调用，要么唤醒 agent，不能都做 —— 这是刻意的约束，避免"分类 + 唤醒"写在一个 route 里导致语义含混。
- **失败可观测**：任何 route 抛错都发 `pine/route-failed`，携带 route 名、topic、事件 id、错误。

**与我们的对比**：我们的 `AutomationMatcher` 已经有 `conditions`（`and/or/not` + `time` + `state` 条件，`conditions.ts` 204 行）—— 语义上**比 pine 的 `when` 更强**（pine 的 `when` 只是路径谓词，没有布尔组合）。我们缺的是：

1. `conditions` 只能作用在**已知字段**（`permissionMode`/`labels`/`sessionStatus`/`isFlagged`），因为没有外部事件 payload，`payload.foo.bar` 这种路径根本不存在；
2. 没有 `set`（共享状态）和 `publish`（事件转发）—— 所以**做不出"分类 → 转发 → 再判断"的多级管线**；
3. 没有 per-matcher 的 throttle/debounce，只有总线级的粗暴限流。

### 1.4 事件源：订阅才启动，最后退订停止

`sources.ts` 的生命周期设计是我认为 pine 第二值得借鉴的地方：

- **配置不等于运行**："A source that nobody is subscribed to is not even started: no folder is watched, no port is opened, no broker is connected to. The first subscription starts it, the last unsubscription stops it."
- **类型即 schema**：一个 source type 是一个模块，导出 `start` 函数 + `type`（含 `summary`、`options` JSON schema、`plan()`）。**同一份描述**同时驱动：配置文件校验、`add_source` 工具给 agent 的参数说明、审批对话框里"它会做什么"的人话、UI 列表。
- **`plan()` 是人机契约**：`plan(options)` 返回 `{ options, does, opens }` —— `does` 是给人看的"这个 source 将会做什么"，`opens` 表示"它会触碰新的东西"，触发了才需要用户确认。
- **每个 source 的 API 面很克制**：`emit` / `poll` / `changed` / `kv` / `status` / `send` / `read` / `onStop` / `http`。"每隔 N 秒看一次并只在变化时上报"被封装成 `poll` + `changed`，这是 90% 轮询型 source 的全部需求。
- **边界声明而非边界检查**：`source.secret(value)` 把这个值从事件和消息里剔除；`source.http()` 只接 `POST /hook/<name>`；重定向不跟随、token 只发给确认过的 host。

**与我们的对比**：我们的 `sources` 是 `mcp | api | local` 三种**工具提供者**（提供工具给 agent 用），而 pine 的 source 是**事件提供者**（提供事件给 agent 反应）。**两者是完全不同的东西，名字撞了**。这是迁移时必须先解决的命名冲突（详见 §4.2）。

### 1.5 调度：`timers.ts` 产出的是普通事件

pine 的 schedule 不带特殊路径 —— 到点了就 `publish("timer/<name>", {...})`，然后**和任何外部事件走同一条 route 管线**。一个有 `task` 的 schedule 等价于"给自己定一条 `on: timer/x → agent` 的 route"。

**与我们的对比**：我们的 `SchedulerService` 每分钟发一次 `SchedulerTick`，所有 cron matcher 在这一刻被评测。这有一个**结构性限制**：`SchedulerTick` 的限流是 60/分钟，且所有 cron 自动化共享同一个 tick 事件。pine 是"一个 schedule 一个事件"，可单独寻址、单独观测、单独用 route 消费。这个改进**独立于外部事件源**，可以最早做。

---

## 2. Phaneris 现状盘点（用证据说话）

### 2.1 已有的东西比想象的多

先肯定：我们的自动化基础设施**不弱**，甚至在某些维度比 pine 成熟：

| 能力 | 位置 | 评价 |
|---|---|---|
| 事件总线（per-workspace，无全局状态） | `automations/event-bus.ts` (270 行) | 结构正确，可测试 |
| 配置校验（Zod，严格 union） | `automations/schemas.ts` (218 行) | **比 pine 强**：未知 action 类型直接失败而非静默忽略 |
| 条件系统（and/or/not + time + state + from/to 转移） | `automations/conditions.ts` (204 行) | **比 pine 的 `when` 强**：支持布尔组合与状态转移 |
| 三种动作（prompt / webhook / script） | `automations/handlers/` | script 动作的**安全模型极好**：argv spawn 不走 shell、workspace 内路径校验（symlink-aware）、仅 `PHANERIS_*` 子环境、SIGTERM→SIGKILL |
| 重试队列 | `retry-scheduler.ts` (224 行) + `automations-retry-queue.jsonl` | **pine 没有**，这是我们更强的点 |
| 执行历史（per-matcher 保留 N 条 + 全局上限） | `history-store.ts` (173 行) | 成熟 |
| Webhook **出站**（含 auth/重试/响应捕获） | `webhook-utils.ts` (331 行) | 完整 |
| 语义条件（决策模型 yes/no + 阈值） | `types.ts:186` | **pine 没有**，是我们独有的 |
| 调度器（分钟对齐） | `scheduler/scheduler-service.ts` | 工作正常，但见 §2.3 |
| UI 全链路 | `apps/electron/src/renderer/components/automations/`（17 个组件）+ `useAutomations.ts` + 8 个 RPC 通道 | 完整：卡片、时间线、Cron 构建器、测试面板、批量菜单 |
| 事件日志 | `event-logger.ts` + `AutomationEventTimeline.tsx` | 有 UI 时间线 |

### 2.2 缺口（按严重程度排序）

#### 缺口 A：8 / 13 个 agent 事件从未发出 —— "写得出、永远不触发"

这是"事件触发是空的"最直接的证据。仓库自己的门禁脚本 `scripts/check-automation-events.ts` 就是为了这个问题写的，它的注释原文：

> "`AGENT_EVENTS` is the vocabulary the automations UI and schema accept, but a member nobody emits is a configuration surface that can never fire: the user writes an automation, the config validates, and nothing ever happens."

当前基线（`scripts/automation-events-baseline.json`）：

| 已发出（5） | 从未发出（8） |
|---|---|
| `PreToolUse`、`PostToolUse`、`PostToolUseFailure`、`UserPromptSubmit`、`Stop` | `Notification`、`PermissionRequest`、`PreCompact`、`SessionEnd`、`SessionStart`、`Setup`、`SubagentStart`、`SubagentStop` |

**这 8 个之所以没发，是因为它们的事件源在我们的架构里根本不作为"可观测点"存在**：`SessionStart`/`SessionEnd` 在 `SessionManager` 的生命周期里，`SubagentStart`/`SubagentStop` 在 task/delegation 层，`PreCompact` 在 Pi 子进程的压缩路径里，`PermissionRequest` 在 `pre-tool-use.ts` 的审批管线里 —— 而 `emitAutomationEvent` 是 `BaseAgent` 的 protected 方法，只有 `PiAgent` 内部能调用。

#### 缺口 B：`executeAgentEvent` 是空壳

`automation-system.ts:541-567`：

```ts
// Note: Command execution has been removed. Prompt-based execution for
// agent events is not yet implemented. This method currently only
// validates matching (including condition gating) — actual execution is a no-op.
await appendAutomationHistoryEntry(..., {
  status: 'unsupported', ok: false, unsupported: true,
  error: 'Agent-event actions are not supported. Use tool-call-rules.json for deterministic blocking.',
});
```

也就是说：**用户在 UI 里给 `PreToolUse` 配了一个 prompt 动作，配置校验通过、UI 显示正常、事件也真的发出去了，然后什么都不会发生，只在历史里记一条 `unsupported`。** 这是产品层面的静默失败。

相比之下，App 事件（`LabelAdd` 等 7 个）走 `PromptHandler` 是有真实执行的。

#### 缺口 C：没有任何外部事件入口

实测确认（`grep` 全仓，排除 node_modules/dist/release）：

- **无 inbound webhook receiver**：`/hook` 零命中；`Bun.serve` 只出现在 `headless-start.ts:530`（health）和 `webui/http-server.ts`（WebUI）。
- **无 topic / 通配事件寻址**：现有事件是全枚举的 union。
- **无 folder / feed / http-poll / MQTT / mail 等事件源**。
- **有文件监听但只用于配置**：`config/watcher.ts`（44KB）监听 config/workspace/themes 目录，是配置热重载，**不是通用事件源**。

所以现在的自动化只能被三类东西唤醒：**① 会话内状态变更；② 每分钟一次的 tick；③ 用户手动在 UI 点"运行"**。这就是"事件触发是空的"。

#### 缺口 D：总线级限流会误杀

`event-bus.ts:126-132`：默认 10 次/分钟、`SchedulerTick` 60 次/分钟，**按事件名**计数，超出直接丢弃（只打一行 warn）。

问题：`PreToolUse` 在一次多工具回合里很容易超过 10 次 —— 也就是说**一个健康的自动化会因为 agent 干活太快而被丢弃**。而真正的循环（A 事件触发动作，动作又发 A 事件）却不一定是同名事件，限流抓不住。

pine 的解法是**按血缘跳数切断**（`hops > maxEventHops`），而不是按事件名限流。这更精确，也不误杀。

#### 缺口 E：调度是"共享 tick"而非"独立定时器"

见 §1.5。`SchedulerTick` 是单一事件，所有 cron matcher 在这一个事件上被评测，共享 60/分钟的限流；`pages/refresh.ts` 甚至是通过构造**合成 matcher** 注入到 `SchedulerTick` 上的（`automation-system.ts:243-250`）。这已经是一种 workaround 信号。

#### 缺口 F：没有可信度模型

`grep tainted|externalContent|outsideContent|untrustedContent` 在 `packages/shared/src` 与 `packages/server-core/src` **零命中**。

现有安全边界全部是**会话级**（权限模式 safe/ask/guarded/allow-all）、**工具级**（`pre-tool-use.ts`）、**路径级**（`allowedWritePaths`）。一旦接入外部事件（webhook 正文、邮件正文、网页内容），这些边界都不表达"这段内容来自陌生人"。pine 用 `trust` + `preface` guard 把这件事做进了事件类型。

---

## 3. 迁移分析：哪些能搬、哪些不能、为什么

### 3.1 适合迁移（按价值/成本排序）

| # | 能力 | pine 位置 | 我们的落点 | 价值 | 成本 | 前置 |
|---|---|---|---|---|---|---|
| 1 | **血缘 + 环路切断**（`cause`/`hops`） | `store.ts:publish`、`router.ts:onEvent` | `event-bus.ts` 的 payload 基类 + `EventLogHandler` | 高 | **低**（≈150 行） | 无 |
| 2 | **agent 事件真正派发** | `router.ts:fire` 的 `agent` 分支 | `automation-system.ts:executeAgentEvent` | 高 | **低**（≈120 行） | 无 |
| 3 | **补齐 8 个未发出事件** | 概念对应 | `SessionManager` + `task` 层 + `pre-tool-use.ts` | 高 | 中（≈8 个 hook 点） | #2 |
| 4 | **独立定时器（一 schedule 一事件）** | `timers.ts` | `scheduler-service.ts` + `AutomationSystem` | 中高 | 中 | 无 |
| 5 | **EventSource 抽象 + 订阅生命周期** | `sources.ts`、`source-types.ts` | 新包 `packages/shared/src/event-sources/` | **很高** | **高**（≈4–6 周） | #1 #6 |
| 6 | **`routes` 规则层（set/call/publish/agent + when + throttle/debounce）** | `router.ts` 全文 | `automations/` 新模块 | 很高 | 中高 | #1 |
| 7 | **`trust` 可信度 + 降级工具集** | `types.ts`、`router.ts:guard` | 事件 payload + `pre-tool-use.ts` | 高（安全） | 高 | #5 |

### 3.2 不建议迁移

| pine 的能力 | 不迁移的理由 |
|---|---|
| `agents.ts`（306 KB）/ agent 定义与权限模型 | 我们有 `SessionManager` + `assistant-tasks` + 四个固定权限模式，语义更贴合产品。pine 的 agent 是全局命名的，我们是 workspace-scoped 会话。 |
| 全局 `pine.json` 单文件配置 | 我们是 per-workspace `automations.json` + `config/` 目录 + 配置热重载。改成全局单文件会破坏多工作区隔离。 |
| 沙箱（bubblewrap / 系统沙箱）、computer-use、browser 渲染 | 依赖 OS 级沙箱，与我们 Electron + Pi 子进程的边界完全不同。 |
| source 类型清单（telegram/mqtt/ftp/onvif/modbus/serial/slack/matrix/discord…） | 这些是"家庭自动化/物理设备"场景。我们的场景是**工作区内的开发与办公自动化**。只取 `webhook` / `folder` / `http` / `feed` 四类足够，其中 `webhook` 的入站接收是当前最缺的。 |
| TUI、desktop app、SSH/QR 配对 | 产品形态不同，无迁移价值。 |
| 自注册 source type（`add_source_type` + 用户审批） | 这是"让 agent 自己写代码扩展运行时"的能力，风险极高。我们如果要开放，应该走既有的 plugin 机制，而不是第二套。 |

### 3.3 三个必须正视的架构冲突

#### 冲突 1：命名 —— 我们已经有 `sources` 了

`packages/shared/src/sources/` 是我们的 **MCP / API / local 工具提供者**（`SourceType = 'mcp' | 'api' | 'local'`，`sources` RPC、凭据、OAuth、token 刷新、`sourcesList.*` i18n 键，全链路）。

pine 的 `source` 是**事件提供者**。**不能复用这个名字**。建议命名为 `eventSources`（配置键）、`EventSourceType`（类型）、UI 用「事件源」。

> 这个决定必须最先拍板 —— 一旦用了 `sources`，之后所有 UI 文案、i18n 键、RPC 通道、配置迁移都要返工。

#### 冲突 2：配置分层 —— workspace vs global vs project

pine：`pine.json`（全局）+ 每个 agent 的 `agent.json`。
我们：`{workspaceRoot}/automations.json`（workspace-scoped）+ `~/.phaneris/config/`（用户级）+ `projects/{id}/`（项目级）+ `pages/{slug}/page.json`。

**建议**：`eventSources` 定义放 workspace 级（物理连接的归属地），`subscriptions` 放 project 或 session 级（谁关心这些事件）。这与 pine 的 "source in `pine.json`, subscribe in `agent.json`" 是同构的，但用我们已有的分层表达。

#### 冲突 3：安全边界 —— 会话级 vs 事件级

我们所有的权限判定都是**会话级**的：一个会话进入某个权限模式，之后所有工具调用按这个模式判定。pine 的 `trust` 是**事件级**的：同一会话里，一条 `owner` 事件和一条 `untrusted` 事件会拿到不同的工具集。

接入外部事件后，我们会立刻遇到：**一条 webhook 正文控制了整个会话的后续工具权限**。这需要新的机制（事件级 taint → 会话级降级 → 撤销），而它会影响 `pre-tool-use.ts`、`PermissionManager`、`mode-manager.ts` 三个核心文件。

**建议**：P2 阶段对 `untrusted` 事件采用**最保守方案** —— 不注入主会话，而是强制 `fresh session`（一次性会话），事件结束后销毁。这样避开了会话级权限被污染的问题，代价是失去对话连续性。等 P3 再把 taint 做进事件类型。

---

## 4. 建议的实施路线

### P1：补齐事件（≈2 周，风险低，可独立回滚）

**P1-1 事件血缘**（`automations/event-bus.ts`）

```ts
interface BaseEventPayload {
  // ... 现有字段
  cause?: { event: AutomationEvent; id: string };  // 引发本事件的事件
  hops?: number;                                    // 距外部起源的跳数
}
```

- `emit()` 增加 `opts: { cause?, hop? }`；`hops = (cause?.hops ?? 0) + (hop ? 1 : 0)`。
- 把现有的**按事件名 10/分钟限流**替换为 **`hops > MAX_EVENT_HOPS` 切断**（建议 8）；保留一个宽松的兜底限流（比如 200/分钟）防止失控，但不再误杀正常工具事件。
- 用例：一个 prompt 动作启动的会话，其 `PreToolUse` 事件继承 `cause`，环路时自动断在 8 跳。

**P1-2 真正派发 agent 事件**（`automation-system.ts:executeAgentEvent`）

- `PreToolUse` / `PostToolUse` / `PostToolUseFailure`：动作只允许 **`webhook` 和 `script`**（同步、可在工具执行前完成）。**不允许 `prompt`** —— 因为工具钩子里启动会话会死锁。
- `Stop` / `UserPromptSubmit` / `SessionStart` / `SessionEnd` / `SubagentStart` / `SubagentStop` / `PreCompact`：三种动作都允许。
- 复用现有 `WebhookHandler` / `ScriptHandler` 的执行代码，不要再写一套。`PromptHandler` 需要接受 `AgentAutomationInput` 作为 payload（现在只接受 `BaseEventPayload`）。
- 移除 `unsupported` 历史记录；同步删除 UI 中"Agent 事件不支持"的提示。

**P1-3 补齐 8 个未发出事件**

| 事件 | 落点 | 注意 |
|---|---|---|
| `SessionStart` / `SessionEnd` | `SessionManager` 的创建/归档/删除路径 | 已有 `setInitialSessionMetadata` 的位置附近 |
| `SubagentStart` / `SubagentStop` | `assistant-tasks` / task delegation 的子会话创建与结束 | 需要拿到父会话 id |
| `PreCompact` | Pi 子进程压缩前（`event-adapter.ts` 或 `pendingCompactions` 路径） | 跨进程：需经 subprocess 协议传回 host |
| `PermissionRequest` | `core/pre-tool-use.ts` 的审批请求发起处 | 注意：在**用户看到审批之前**发出，还是之后？建议之前，允许自动化先否决 |
| `Notification` | 会话需要用户注意的状态（`statuses/`） | 需要先定义"什么算 notification" |
| `Setup` | 首次工作区初始化完成 | 低优先级，可最后做 |

- 每补一个，跑 `bun run lint:automation-events --update` 让 `UNEMITTED_AGENT_EVENTS` 收缩，基线同步。**门禁会强制这个节奏**，很好。

**P1-4 独立定时器**

- `SchedulerService` 从"每分钟发一个 tick"扩展为"维护一组 cron 表达式，到点各自 `emit('TimerFired', { timerId })`"。
- 保留 `SchedulerTick` 一个版本用于向后兼容（现有 `automations.json` 里有 cron matcher 的用户不受影响），新配置用独立 timer。
- `pages/refresh.ts` 的合成 matcher 同步改成独立 timer，去掉这个 workaround。

### P2：引入事件源与规则层（≈4–6 周，产品级）

**P2-1 `EventSource` 抽象**（新目录 `packages/shared/src/event-sources/`）

```ts
type EventSourceType = 'webhook' | 'folder' | 'http' | 'command';

interface EventSourceDefinition<T> {
  summary: string;                        // 一行说明，UI 与 agent 共用
  options: ZodType<T>;                    // 同一份 schema 驱动校验 + UI 表单 + agent 工具
  plan(opts: T): { does: string; opens: boolean };  // 人话描述，opens=true 才需用户确认
  start(ctx: EventSourceContext, opts: T): () => void | Promise<void>;
}
```

关键要求（直接取自 pine 的经验，且**必须做对**）：

- **订阅才启动，最后退订停止**。没订阅的 source 不占任何资源（不 port、不 watch）。
- **`plan()` 是人机契约**，不是文档。UI 根据 `does` 生成确认文案。
- **启动点是基线**：source 启动时已存在的东西不上报，只报之后的变化。

**P2-2 `sources.event` 路由**（不是新 source 类型）

入站 webhook 的**承载**应该挂在既有 `sources` 上（它已经有凭据、`source_test` RPC、UI 表单），只是新增"这个 source 可以发事件"的能力：

```
POST /hook/<sourceSlug>  →  签名校验（HMAC 或 bearer）  →  emit('WebhookReceived', { sourceId, body })
```

- 复用 `api-auth` 的凭据解析（`parseStoredApiCredential` / `buildApiAuthHeaders` 已有唯一实现，见 CLAUDE.md）。
- 端口：复用 `webui/http-server.ts` 的 `Bun.serve` 实例（Electron 主进程与 headless 都要能接）。**需要在 `headless-start.ts` 与 electron main 两处都挂上** —— 这是 P2 最容易漏的地方。

**P2-3 `routes` 规则层**（`automations/routes.ts`）

在 `automations.json` 里新增顶层 `routes` 数组，与既有 `automations` 并存：

```jsonc
{
  "routes": [
    {
      "name": "issue-classifier",
      "on": ["WebhookReceived", "PageRefreshed"],   // 事件名或 sourceId 过滤
      "when": { "payload.source": "github", "payload.body.action": "opened" },
      "debounceMs": 3000,
      "call": { "prompt": "Classify: {{payload.body.issue.title}}", "model": "..." },
      "publish": { "event": "IssueClassified", "payload": { "verdict": "{{result}}" } }
    },
    {
      "on": "IssueClassified",
      "when": { "payload.verdict": { "regex": "^(bug|security)" } },
      "prompt": "The issue was classified as {{payload.verdict}}. Triage it.",
      "session": "new"
    }
  ]
}
```

要点：

- **执行顺序固定**：`set → call → publish → prompt`，不允许 `call` 和 `prompt` 同时出现。
- **`{{path}}` 模板**：`payload.a.b`、`state.<key>`、`event`、`time`、`result`。
- **`publish` 只能转发到内部事件**（不直接发外部 webhook），外部发送走既有 `webhook` 动作。
- **每次 route 失败写 `/logs/routes.jsonl`**（复用 `event-logger.ts` 的写入路径），并在 UI 时间线可查。

**P2-4 UI**

- 新增「事件源」面板（区别于既有「来源」面板）。
- 自动化编辑器新增「规则」模式（当…则…），与既有「触发器」模式并存。
- i18n：新增 `eventSources.*`、`routes.*` 前缀；**注意长度约束** —— 规则编辑器的按钮文案很容易超标（见 shared/CLAUDE.md 的 i18n 规则）。

### P3：订阅作用域与可信度（可选）

- **订阅作用域**：pine 的三层（local / agent / global）映射到我们：`session` / `project` / `workspace`。
- **`fresh session` per event**：高频事件（每 5 分钟一次的价格检查）不应污染主会话。
- **`trust` + 降级工具集**：见 §3.3 冲突 3。这是最难也最有价值的一块，但它改变的是安全模型，**建议单独立项**，不要混在事件驱动里做。

---

## 5. 工作量与顺序建议

```
P1（2 周）  血缘 + 派发 + 8 个 hook + 独立定时器
            无新增用户可见概念；修复"配了不生效"；门禁 lint:automation-events 会持续反馈
            ↓
P2（4–6 周）EventSource + inbound webhook + routes
            新增用户可见概念（事件源、规则）；需要 UI、i18n、RPC、配置迁移
            ↓
P3（单独立项）trust + 订阅作用域 + fresh session
            安全模型变更，影响 pre-tool-use.ts / mode-manager.ts / PermissionManager
```

**建议从 P1-1 + P1-2 开始**：这两块加起来不到 300 行，不新增任何用户可见概念，直接消灭"配置了但永远不会触发"的静默失败，而且是 P2、P3 的地基（没有血缘，`publish` 转发就无法防环）。

---

## 6. 关键参考（URL）

- 项目主页：https://github.com/pmndre/pine
- 事件/路由/调度文档：https://github.com/pmndre/pine/blob/next/docs/references/events.md
- 事件源与订阅文档：https://github.com/pmndre/pine/blob/next/docs/references/sources.md
- source 类型清单：https://github.com/pmndre/pine/blob/next/docs/references/source-types.md
- 路由实现：https://github.com/pmndre/pine/blob/next/src/router.ts
- 事件总线/日志/状态存储：https://github.com/pmndre/pine/blob/next/src/store.ts
- 事件与任务类型：https://github.com/pmndre/pine/blob/next/src/types.ts
- 源类型 schema 与 API：https://github.com/pmndre/pine/blob/next/src/source-types.ts
- 轮询型源的公共实现（`poll`/`changed`/`pageText`/`ask`）：https://github.com/pmndre/pine/blob/next/src/watching.ts

## 7. 被引用的本仓文件

- `packages/shared/src/automations/automation-system.ts` — 门面；`executeAgentEvent` 空壳在 541–567
- `packages/shared/src/automations/event-bus.ts` — 总线；按事件名限流在 126–132
- `packages/shared/src/automations/types.ts` — `AutomationEvent` 20 个成员
- `packages/shared/src/automations/schemas.ts` — Zod 校验
- `packages/shared/src/automations/conditions.ts` — 条件系统
- `packages/shared/src/automations/handlers/prompt-handler.ts` — prompt 动作
- `packages/shared/src/automations/utils.ts` — matcher 适配器与环境变量
- `packages/shared/src/scheduler/scheduler-service.ts` — 分钟 tick
- `packages/shared/src/pages/refresh.ts` — 合成 cron matcher
- `packages/shared/src/config/watcher.ts` — 配置热重载（非通用事件源）
- `packages/shared/src/agent/base-agent.ts:392` — `emitAutomationEvent`
- `packages/shared/src/agent/pi-agent.ts` — 5 个已发出事件的发射点（1555 / 1640 / 2695 / 3176 / 3235）
- `packages/server-core/src/sessions/SessionManager.ts:1945` — `AutomationSystem` 装配
- `packages/server-core/src/handlers/rpc/automations.ts` — 8 个 RPC 通道
- `scripts/check-automation-events.ts` — 事件发射门禁
- `scripts/automation-events-baseline.json` — 8 个未发出事件的基线
- `packages/shared/src/automations/emitted-events.ts` — 生成的已/未发出清单
