# Pi 内核架构与维护基线

本文描述当前实现，不记录迁移过程。历史发布行为以 `apps/electron/resources/release-notes/` 为准。

## 当前基线

- Pi 内核的八个包统一锁定为 **1.10.0**，包括 `pi-ai`、`pi-agent-core`、`pi-coding-agent`、`pi-codemode`、`pi-mcp`、`pi-schema`、`pi-telemetry` 和 `pi-tui`。
- 包管理器与打包运行时使用 Bun **1.4.5**，版本由 `package.json`、CI 和打包脚本共同固定。
- 后台：只有 `PiAgent`。仓库不直接依赖 Claude Agent SDK，也不打包 Claude 原生二进制。
- Anthropic/Claude 模型、OAuth 连接名以及 `CLAUDE.md` 项目上下文属于提供商或文件格式兼容，不代表存在第二套 agent 后台。

## 运行链路

```text
Electron / Web UI / CLI
          │ RPC + session events
packages/server-core (SessionManager)
          │ AgentBackend + JSONL
packages/shared (PiAgent + event adapter + permissions)
          │ stdio
packages/pi-agent-server (Pi 1.10.0)
          │ provider API / local tools / proxied session tools
```

Pi SDK 被隔离在子进程中。主进程负责会话持久化、权限、sources、浏览器与 UI 事件；子进程负责 Pi 会话、模型运行时、内置工具和 provider 请求。

资源加载器禁用自动发现扩展，主会话显式注册受管 `tool_search` / `codemode`，辅助查询不注册编排工具。`codemode` 的 `models` 全局关闭。

## Pi 1.10.0 原生能力评估

根据 [Pi 1.10.0 发布说明](https://github.com/earendil-works/pi/releases/tag/v1.10.0)，本版本调整了 CodeMode 的工具发现机制，并更新了模型目录和推理参数。

| 能力 | Phaneris 中的行为 |
| --- | --- |
| GPT-6.3 Astra | OpenAI API 和 ChatGPT 账号均可选择 `gpt-6.3-astra`，默认模型保持不变。两种连接都不提供 `off`。API 的最低档是 `low`，ChatGPT 账号的 `minimal` 由 Pi 映射为 `low`。[模型目录测试](../../packages/shared/tests/models-pi.test.ts) |
| CodeMode 工具发现 | `codemode.reachesTools()` 现在返回空列表。Phaneris 在收到 `sync_tools` 时注册或撤回 Source 工具，`tool_call` 负责权限检查，无需在此阶段补注册工具。只有在工具尚未就绪时就要公开命名空间的扩展，才需要调用 `registerPendingNamespace()`。[工具同步](../../packages/pi-agent-server/src/proxy-tool-sync.ts) · [子进程验证](../../scripts/verification/capability-integration-workflows.ts) |
| 模型切换与思考等级 | 切换模型后，Pi 向 `before_agent_start` 提供当前模型的信息。Qwen Token Plan 下支持关闭思考的模型可保留 `off`。Phaneris 自行发现兼容端点的模型，Pi 内置 llama.cpp 扩展对聊天模板的解析不适用于这条路径。 |

## Pi 1.9.1 原生能力评估

以下覆盖从 1.8.0 升级经过的两个版本。[Pi 1.9.0 发布说明](https://github.com/earendil-works/pi/releases/tag/v1.9.0) · [Pi 1.9.1 发布说明](https://github.com/earendil-works/pi/releases/tag/v1.9.1)

| 能力 | 接入判断 | 对 Phaneris 的影响 |
| --- | --- | --- |
| 当前模型标识 | 主会话已生效 | Pi 在系统提示的 `<model>` 中注明当前模型和提供商。同一会话切换模型后，下一次请求会带新标识。标题、摘要等辅助查询继续使用各自的完整提示。本地回环验证了主会话实际发送的内容。[资源加载器](../../packages/pi-agent-server/src/phaneris-resource-loader.ts) · [子进程验证](../../scripts/verification/capability-integration-workflows.ts) |
| CodeMode 工具查询 | 主会话已生效 | 连接 Source 后，`<codemode>` 列出延迟加载工具所属的命名空间。脚本可用 `await api(...)` 按需查参数和返回类型，包括 MCP 的 `structuredContent`。默认内联声明预算为 0。宿主的 `tool_search` 仍负责中文检索和直接调用工具的激活，嵌套调用仍走宿主授权。[上游 CodeMode 文档](https://github.com/earendil-works/pi/blob/v1.9.1/packages/coding-agent/docs/codemode.md#find-tools) · [宿主检索](../../packages/pi-agent-server/src/tool-discovery.ts) |
| Windows 本地 MCP 关闭 | 现有 Source 直接受益 | 连接测试和运行时共用 Pi 的 stdio 传输。若启动器退出后仍有子进程占用输出管道，默认关闭期限约为 2.5 秒。宿主执行退出钩子时，Pi 还会回收仍在运行的 Windows 启动器进程树。[宿主传输](../../packages/shared/src/mcp/client.ts) · [上游 MCP 变更](https://github.com/earendil-works/pi/blob/v1.9.1/packages/mcp/CHANGELOG.md#191---2026-12-10) |
| MCP 参数兼容性 | 已接入 | 注册代理工具时调用 Pi 的 `isMcpInputSchemaDeclarable()`。含 `$vectorSearch` 等不兼容参数名的工具在搜索结果中标为 `codemode_only`，脚本按原参数调用，沿用宿主权限检查。Source 更新、任务预选和会话恢复都会过滤直接声明。原本只允许模型直接调用的工具遇到不兼容字段时隐藏。[原生判定](https://github.com/earendil-works/pi/blob/v1.9.1/packages/mcp/src/input-schema.ts) · [代理工具注册](../../packages/pi-agent-server/src/proxy-tool-sync.ts) · [子进程验收](../../scripts/verification/capability-integration-workflows.ts) |
| Radius 会员推理 | 已接入 | 在订阅账号中选择 Radius，使用 Pi 的设备码登录。Phaneris 从默认网关获取该账号的对话模型，凭证与目录一起保存。新连接优先选 `deepseek-v4.1-flash`，账号无权使用时选首个获准模型。刷新会保留仍有效的选择。空目录也会保存。Pi 子进程单独加载当前账号的目录和推理地址，辅助查询使用同一机制。[登录与保存](../../packages/server-core/src/handlers/rpc/llm-connections.ts) · [模型刷新](../../packages/shared/src/agent/backend/internal/drivers/pi.ts) · [Radius 提供商](https://github.com/earendil-works/pi/blob/v1.9.1/packages/ai/src/providers/radius.ts) |
| Google AI Ultra 订阅 | 本项目跳过 | Pi 自带客户端支持 Ultra，Google 为每个桌面应用单独批准 OAuth 客户端。Phaneris 当前没有自己的获批配置，订阅页和 API Key 提供商选择器都省略 Ultra。Google AI Studio 仍可使用 API Key。[上游 SDK 变更](https://github.com/earendil-works/pi/blob/v1.9.1/packages/ai/CHANGELOG.md#190---2026-12-09) |
| llama.cpp 模型排序与来源标签 | 本地模型选择器的后续选项 | Pi 的 `rank`、`label` 能区分已加载模型、预设、缓存和草稿模型。Phaneris 的兼容端点自行发现模型，当前模型映射也未传递这两项。若支持 llama.cpp 路由器目录，优先按加载状态和预设排序可减少误选草稿模型。[宿主模型映射](../../packages/shared/src/config/models-pi.ts) · [上游模型发现](https://github.com/earendil-works/pi/blob/v1.9.1/packages/coding-agent/docs/llama-cpp.md) |
| Pi 导出统计、终端重绘和全局更新器 | 本次无需接入 | 用量修复作用于 Pi 的 HTML 导出，长会话重绘修复作用于 Pi TUI。Phaneris 使用自己的会话导出、用量账本和桌面渲染，内核随应用打包更新。[宿主会话导出](../../packages/server-core/src/sessions/SessionManager.ts) · [上游修复](https://github.com/earendil-works/pi/releases/tag/v1.9.1) |

## Pi 1.8.0 能力覆盖

| 能力 | Phaneris 中的状态与接入价值 |
|---|---|
| 会话与提供商修复 | 使用 Pi 会话或对应提供商时，自动获得同一时刻提交提示的排队修复、OpenAI Codex WebSocket 历史复用、OpenRouter 思考签名及 Google 异常停止处理。 |
| Windows 本地 MCP | 宿主和 Pi 的启动依赖统一为 `cross-spawn 7.1.2`。Source 测试连接与运行时共用 Pi 的 stdio 传输，支持本地 `.cmd` 启动器。 |
| MCP Source | Pi 负责 stdio 和 HTTP 协议协商、取消、分页及订阅。工具增删会更新当前会话。Phaneris 负责 Source 配置、凭证、权限以及调用与持久化操作的关联。 |
| MCP 工具结果 | 子进程调用 `createMcpResultSchema()`，根据服务声明生成结果结构，随 SDK 获取协议更新。 |
| OpenCode Go、OpenCode Zen、Baseten 分类器 | 设置直接读取 Pi 的分类模型目录。对象状态下的布尔题和字符串选项题使用原生分类器；评分分布、结构化判据及文本或数组状态使用原有 System One 接口。调用前选择路径，失败不会触发第二次计费请求。Baseten 的目录仅提供浮动别名，需选定一个模型。 |
| OpenRouter 出图 | Pi 按模型选择专用 Images 或聊天接口。`image_generate` 将 `aspectRatio` 和 `size` 传入原生适配器，宿主负责作品审阅和费用记录。可用档位由模型决定。 |

Pi 的 `appendUsage()` 写入其会话统计。Phaneris 已按操作记录子任务和辅助调用的用量，只有需要把这些数据展示在 Pi 自带的统计界面时才值得接入。`mcp.json` 编辑器 schema 与 TUI 的 `/model` 本地模型发现面向 Pi 自己的配置文件和选择器；Phaneris 当前使用 Source 配置与桌面连接设置。

官方依据见 [Pi 1.8.0 变更日志](https://github.com/earendil-works/pi/blob/v1.8.0/packages/coding-agent/CHANGELOG.md#180---2026-12-03) 和 [OpenRouter 出图参数](https://openrouter.ai/docs/guides/overview/multimodal/image-generation#resolution-and-aspect-ratio)。历史接入与验证见 [Pi SDK 1.5.0 升级与验证](../verification/pi-sdk-1.5.0-upgrade.md)及 [Pi 1.1.0 / Craft 0.14.1 实施记录](../archive/pi-sdk-1.1.0-upstream-0.14.1-implementation.md)。

## 跨版本原生能力接入

| 使用场景 | Phaneris 中的行为 |
| --- | --- |
| MCP 工具和资源 | Pi 生成模型使用的工具名、输入 schema 和资源内容。原始操作名用于 Source 调用，已有授权继续使用宿主标识。同一会话保存名称映射，重连和恢复后可以区分清洗后重名的操作。codemode 可读取原始结构化结果。 |
| 远程 MCP OAuth | 每次请求由宿主提供当前令牌。Pi 收到 401 或带 `insufficient_scope` 的 403 后，可用新令牌重试一次。凭证仍在工作区的凭证库中。 |
| 分类服务 | OpenRouter、Vercel、OpenAI Decisions、GitHub Copilot 和 Cloudflare Workers AI 接入 Pi 原生适配器。Copilot 使用已登录账号发现的分类器，Workers AI 需要账号端点或 `CLOUDFLARE_ACCOUNT_ID`。OpenRouter 的 BYOK 费用计入网关和上游两部分。 |
| 图片输入 | `image_generate.referenceArtifactId` 可复用本会话的图片。OpenAI 使用 `/images/edits`，Agnes AI 通过 `/images/generations` 的 `extra_body.image` 传入参考图，OpenRouter 使用支持图片输入的模型。局部修改用 `referenceRevision` 锁定原图版本，按 `editRegion` 在本地合成独立的待审 PNG。`decide.imageArtifactId` 可对指定修订的图片和对象状态共同分类。 |
| WebUI 登录 | ChatGPT 连接显示 Pi 提供的验证网址与设备码，用户可以在另一台设备上完成授权。桌面端继续使用浏览器回调。 |
| 结构化输出 | `call_llm.outputSchema` 通过终止型结果工具请求 JSON。支持约束采样的模型优先在生成时约束参数，宿主使用 Pi 的 schema 验证工具或文本结果。 |
| 手动技能 | 设置 `disable-model-invocation: true` 后，自动推荐、工作代理目录和插件提示会跳过该技能。用户可以通过技能选择器显式调用。 |

本地验收入口为 `bun run scripts/verification/pi-native-adoption-workflow.ts` 和 `bun run scripts/verification/image-capability-workflows.ts`。两者使用本地响应验证协议和费用字段。

## 生命周期约束

`agent_end` 只表示一次 agent loop 结束，之后仍可能发生自动重试、上下文压缩或排队续跑，因此不是 Craft 会话的终点。只有 Pi 的 `agent_settled`（0.85.1 起）会关闭本轮事件队列。

长任务需要向用户报告中间进度时调用本地 `report_progress` 工具。它把进度映射为 `isIntermediate` 文本，同时保持 Pi 原生 agent loop 继续运行。纯文本回复因此保留清晰语义：工作已经完成，或确实需要用户输入/批准。

会话重试策略显式声明 `maxAgentDelayMs`（Pi 0.86.0 引入的 agent 级退避上限），不依赖 SDK 默认值。主会话与 ephemeral 会话仍是各自的 in-memory settings，互不泄漏。

`agent_settled` 携带明确的 `aborted` 状态和 `getContextUsage()` 结果。UI 的上下文占用以该值为准，避免在压缩后用最后一次 provider usage 误估；未取消不等于执行成功。

## 工具与 sources

- 会话工具的 schema 和 handler 单一来源位于 `packages/session-tools-core`。
- `PiAgent` 将会话工具与 source 工具合并为完整集合，通过 `sync_tools` 同步。
- 首轮请求等待同一个完整初始化 promise，完成策略、压缩设置和工具同步后才进入；退出、销毁及超时会结束等待。
- 工具时长优先保留 SDK 的有效 `durationMs`，旧记录兼容墙钟差值；它可能包含审批和宿主往返，不作为纯命令执行耗时。
- 结果区分原始工具返回、源材料范围、模型视图和程序值。未受控长文本使用可恢复的确定性预览；Read 保留精确范围与版本，避免自动语义摘要。非文本块与结构化值保留；T2 提交实际交付视图及来源元数据。
- Source 的工具列表变化直接更新当前 Pi 会话的扩展工具注册表。撤回后，已发现的工具也会从 codemode 可调用列表移除。宿主内置工具集合或浏览器开关变化时，子进程在下一轮重建会话。
- source runtime 在 `SessionManager` 中缓存，并只对同一个 agent 实例应用一次。
- 浏览器工具开关会推送给所有存活的 Pi 子进程；忙碌会话在下一轮安全刷新，不中断当前工作。
- Windows 使用 Pi 0.85.0 的原生 PowerShell 工具，仍经过 Craft 的终端权限与审计管线。

## 模型发现与思考等级

- 连接分类只看协议，不看有没有 URL：`pi_compat` 的判据是 `customEndpoint.api` 存在，即 Pi SDK 会在 `baseUrl` 注册这个协议。原生 provider（DeepSeek、Minimax、Groq 等）自带端点，预设会把它预填进 `baseUrl` —— 这不足以构成自定义端点。把它误判为 `pi_compat` 会让 Pi 既无法按 provider 路由，也无法注册端点，同时 renderer 会按端点规则判定能力（丢弃图像、禁用思考等级），模型刷新也会因缺少协议而失败。启动迁移会把 `customEndpoint` 与 `pi_compat` 的对应关系收敛回一致状态。
- 标准 Pi provider 的模型与能力来自 Pi SDK catalog；`ModelDefinition` 保留 `reasoning`、`thinkingLevelMap`、图像输入和 `getSupportedThinkingLevels()` 的结果。
- Azure 旧 provider `azure-openai-responses` 仅在进入 SDK 时映射为 `azure`，API 类型仍为 `azure-openai-responses`；连接 slug、Vault 归属与用户配置保持可回读，恢复不得静默换账户或模型。
- 自定义 endpoint 保存前会依次尝试标准模型列表地址：`/models`、`/v1/models`，并兼容 Ollama 的 `/api/tags`。发现的 ID 会用 Pi catalog 补全上下文窗口和能力；端点返回的显式元数据优先。
- 模型列表不是所有兼容协议的强制接口。发现失败时 UI 允许用户填写逗号分隔的模型 ID，持久化的手动模型不会因后台刷新失败而丢失。
- 思考等级不是全局固定能力。界面按当前模型展示 Pi 报告的 `off / minimal / low / medium / high / xhigh / max` 子集。
- Pi 在初始化、切换模型和修改等级后会回报实际生效等级。若请求等级不被模型支持，Pi 的 clamp 结果会回写会话和 UI，避免显示值与真实请求参数不一致。

## 原生观测与审计

- 模型流通过 Pi 原生 `onPayload` / `onResponse` 组合回调观测。保留 SDK 原有回调行为，在 payload 回调完成后计算 JSON SHA-256 与字节数；只保存允许的响应头，不保存请求正文、凭证或任意 metadata。
- `canonicalRequestHash` 表示标准化上下文；`requestObservation` 表示 SDK provider 回调证据。两者不是同一种哈希，也不宣称等同最终网络字节。回调次数不是网络尝试次数；未触发回调不表示未发送请求。requestedOptions 仅表示边界处显式选项，不代表 SDK/provider 后续补全的最终配置。
- 请求观测随 `model_outcome_committed` 和 usage 在同一 T2 提交。每次最多保留 32 个 payload、32 个响应观测，并记录截断及观测错误数。流直接抛异常或 T2 失败仍保留既有未决操作，不能伪造零用量完成。
- 内联 extension 只读观察工具提议/结果、压缩前/成功/失败、模型/思考等级切换；session 订阅补充重试和 `agent_settled`。活动执行内的记录经主进程同步写入 `sdk_observation`，关联 run/turn/Pi session；执行外事件不强行归属到上一回合。保存失败会报告审计记录可能不完整。
- 工具提议摘要发生在 Phaneris preflight 前，不是执行参数凭证。权限与参数变换仍在主进程，T1/T2 与 canonical context 仍由 Phaneris 持有。没有启用 `tool_result` / `message_end` 内容改写。
- settled 记录包含 `getSessionStats()` 的全部 SDK entries 快照，可能包含继承历史、压缩及工具 usage；它不新增计费行。另由主进程核对当前 run 的模型结果与 usage ledger，区分遗漏、不一致、重复、孤立行和未决结果；这不是提供商账单对账，也不拿 SDK 全量快照直接比较产品任务总账。SDK cost 标记为估算。

## 请求上下文与系统提示

- [系统提示词与产品文档](../architecture/prompt-and-documentation.md)记录当前各角色、动态说明和验证入口。工具目录可见性、操作说明激活与执行授权分别处理。显式选中的能力、成功搜索并激活的工具或本轮已获准调用的工具，可在后续请求获得对应说明。失效时用 section 增量撤回，保留工具的正常发现流程。
- Run 中的模块来源和长度按实际请求中能匹配的文本记录。没有明细的旧请求仍可查看原有上下文。不要把离线导出的前缀长度作为实际请求用量。

- provider 请求上下文是 Pi 归一化后的 transcript：系统提示与工具声明位于 system 消息内，指令与工具变化以 section 增量补丁下发。loader 的 `systemPromptOverride` 提供 Phaneris 基础 prompt；主会话在公开 `before_agent_start` 的结构化选项中设置 `customPrompt`，并在 `context_with_system` 同步活跃能力指导。这样保留产品身份、SDK 的 cwd 事实与工具声明，不引入默认 coding prompt，也避免 forced prompt 清除动态 sections。独立 utility 请求仍可使用完整 forced prompt。禁止改写 SDK 私有字段。
- 请求诊断从 transcript 回放当前 prompt 与工具声明（`getCurrentSystemPrompt` / `getCurrentTools`），因此 `canonicalRequestHash` 与 manifest 不依赖 SDK 的传输形式；conversation 消息只统计 system 消息之外的条目，避免提示与工具被重复计数。请求期 prompt 快照读取 provider 实际收到的 Phaneris prompt，不读取 SDK 结构化 base prompt 的渲染结果（其中含 SDK 自带的 `<cwd>` section）。
- canonical context 恢复（`canonicalContextToPiMessages`）写回的 transcript 不含 system 消息；公开 prompt/loadout 组装保证恢复后的请求重新携带产品契约与工具指导。工具调用参数按 JSON 值建模（`DurableJsonObject`），与 SDK 的 `ToolCall.arguments` 约束一致。

## 提示缓存与预热

- Pi 0.86.0 默认开启提示缓存预热（`cacheWarming: "streaming"`）：长时间工具执行期间重发上一次请求，输出上限 1 token，按整段上下文的 cache read 计费；需要模型有该保留档位的缓存寿命（内置 catalog 仅直接 Anthropic 提供，并可经 `models.json` 的 `promptCache` 声明）。
- SDK 的预热通过 `ModelRuntime.streamSimple` 发起，绕过 `agent.streamFunction`。Phaneris 在 runtime 边界为这些请求建立独立的 `purpose: 'cache_warm'` T1/T2 记录；普通请求保留原边界，不重复计费。主会话先安装记账再按设置启用，ephemeral 会话始终关闭。
- 全局 `promptCacheWarming` 默认 `false`，在 AI 设置的性能区显示为「长任务缓存保活」。开启仅映射到 `streaming`，从下一次真实模型请求开始；关闭立即取消候选和在途刷新，不提供 `idle`。冷启动、会话重建读取持久设置，热更新推送所有活跃子进程。
- `extendedPromptCache` 独立控制 short/long 保留档位；切换档位会取消旧候选，下一请求按新 TTL 安排预热。缺少对应档位寿命或推理设置不兼容的模型会被 SDK 跳过，设置说明明确展示这些条件。

### 0.86.1 评估与接入（2026-09-21）

2026-09-20 的评估建议先关闭预热，原因是费用未接入账本。现已补齐显式开关与独立记账，因此允许用户选择开启，但保持默认关闭，尚未依据真实负载证明应当默认开启。

- 刷新可与工具及正常模型请求并行，独立 dispatch/outcome 事件不替换主任务的执行检查点。结果与 usage 原子提交、按请求身份去重；刷新响应不进入助手消息或工具批次。
- 预热计入累计 token 和费用，但不替换当前上下文用量。任务结束后晚到的 usage 仍可入账并刷新 UI，不重开任务。T1 等待期间取消且尚未调用 provider，记录确定的零费用取消；请求抛出异常且费用未知时保留 pending 证据，不伪造零费用、不自动重放。
- SDK 的 `cache_warming_decision` 记录预计成本与决策供审计；SDK session 的 `cache_warm` usage 仅作参考，不再次加到费用账本。
- SDK 路由适配依赖 0.86.1 的调用契约：普通 agent stream 同步调用 runtime，而刷新在独立 timer 中以 `maxTokens: 1 / maxRetries: 0` 调用。真实 SDK 测试覆盖普通请求不重复计费、开关与结束停止、无 TTL 跳过；后续升级需继续验证此契约。

预热是在缓存过期前保活，不能让首次请求命中缓存。SDK 根据模型价格与上一请求的实际 prompt token 数计算：`预期净节省 = 续跑概率 × max(冷缓存成本 − 缓存读取成本, 0) − 预热成本`，达到 0.05 美元才刷新；预热成本按整段 prompt 的缓存读取加 1 个输出 token 估算，实际费用仍以 provider usage 为准。

| 场景 | 评估 |
| --- | --- |
| 大上下文、工具执行接近或超过短缓存寿命 | 最有价值的候选；`streaming` 按 100% 续跑概率评估，5 分钟 TTL 约在 4 分 30 秒刷新，agent settled 即停止 |
| 短工具调用、小上下文 | 通常无需预热，正常请求已刷新缓存，或预计节省达不到阈值 |
| 已选用 1 小时缓存保留 | 首次候选约在 54 分钟；普通工具执行收益有限，active 预热最多持续到最后真实请求后 60 分钟 |
| 等待用户续聊 | `idle` 使用上游固定的 15% 续聊概率，非 Phaneris 实测；最多持续 30 分钟，因此 1 小时 TTL 不会触发空闲预热 |
| 没有对应档位 `promptCache` 元数据的模型/代理 | 不会预热；不应为了触发功能而猜测缓存寿命 |
| Anthropic 非 adaptive thinking 模型开启推理 | SDK 跳过，1 token 重放不能保留原 thinking budget 对应的缓存键 |

建议：先按需启用 main 会话的 `streaming`，比较长工具执行后的 cache miss、累计费用和首响应延迟。没有 Phaneris 续聊数据前继续不开放 `idle`。本次使用真实 SDK 与模拟 provider 做本地验证，未发起付费请求，也未声称测得实际节省。

参考：[Pi 0.86.1 发布说明](https://github.com/earendil-works/pi/releases/tag/v0.86.1)、[Cache Warming 设置](https://github.com/earendil-works/pi/blob/v0.86.1/packages/coding-agent/docs/settings.md#cache-warming)、[预热实现](https://github.com/earendil-works/pi/blob/v0.86.1/packages/coding-agent/src/core/cache-warmer.ts)。

## 性能基线

当前可观测指标包括：冷/热 agent 状态、首事件、首响应、首工具、工具往返耗时、主进程事件处理、renderer 事件处理和 stream-to-paint。renderer 保存有界采样并提供 p50/p95。

已明确避免的热路径成本：

- 每轮重复重建相同 source runtime；
- 每轮重复注册相同工具并重建 Pi 会话；
- 有序实时消息每次执行 `O(n log n)` 排序；
- 同一渲染周期多次构建 turn 分组。

## 残留判定规则

下列内容应保留：Anthropic provider 适配、Claude 模型名称、Claude OAuth 产品文案、读取外部项目 `CLAUDE.md` 与 `.claude-plugin/plugin.json` 的兼容逻辑、历史 release notes。

下列内容不应重新引入：Claude Agent SDK 依赖或 hook 形状、第二套 session tool factory、`session-mcp-server` 后台、只服务旧后台的缓存/构建脚本、将 `agent_end` 当作终态的逻辑。

> **注意**：这条禁令针对的是 **Claude 的 hook 形状与依赖**，不是"钩子"本身。基于 **Pi 原生 extension 钩子**（`tool_call` / `session_before_compact` / `input` 等，见 [`agentic-interception-design.md`](../archive/agentic-interception-design.md)）的介入能力是允许方向；判定标准是事件名与类型来自 `@earendil-works/pi-coding-agent` 还是 Claude SDK。同理，`automations` 里那套 `PreToolUse`/`SubagentStop` 词表属于**遗留**，新设计不得复用（见该设计 §3.2 与开放决策 D1）。

## 维护检查

升级 Pi 时至少执行：

```bash
bun install
bun run typecheck:all
bun run test
bun run server:build:subprocess
bun run electron:build
```

同时复核 `AgentSessionEvent`、provider 请求上下文（`TranscriptContext`）、工具工厂、OAuth 注册、context usage、提示缓存预热与计费边界，以及 Windows shell API 的变更，并在 `apps/electron/resources/release-notes/next.md` 记录用户可感知变化。
