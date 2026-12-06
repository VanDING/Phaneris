# pi-durable-bot 的运行机制与 Phaneris 常驻助手的取舍

2026-12-05。Pots 取 `Crokily/pi-durable-bot` 主分支 `cc2ed4551d`，包版本 0.9.0。Phaneris 按仓库约定取 `origin/main` 的 `4a52ec1588`，包版本 0.6.15。“我们的助手”指工作区常驻 Assistant，连同它所依赖的 Worker、消息网关、自动化和执行宿主。[Pots 源码快照][pots-tree] · [Phaneris 产品定义][ph-product]

**Phaneris 最值得学的是 Pots 怎样处理两次对话之间的工作。** 群里的一条消息可以只留档，只有在需要时才叫醒助手。人补做一步可以让原工作继续。模型暂时无法回答时，宿主仍然能在有人等的地方说明情况。Phaneris 还承担整项交付。用户回来时，要能从原对话拿到符合当前要求的那一版成果。优先把已接委托可靠地交回来，然后再扩大助手主动观察的范围。[Pots 唤醒逻辑][pots-waker] · [Phaneris 产品主规划][ph-plan] · [整项委托桌面验收][ph-acceptance]

## 一、Pots 怎样从看见消息走到采取行动

```mermaid
flowchart LR
    A["渠道消息、编辑、反应"] --> B["Inbox 先落盘"]
    B --> C["归一化日志与当前消息内容"]
    C --> D{"Waker 按地点判断"}
    D -->|无需处理| Q["保留记录"]
    D -->|需要处理| P["Pi 主会话"]
    T["定时唤醒、页面回执"] --> P
    P -->|交办| W["后台子代理"]
    W -->|需要主助手处理时唤醒| P
    P -->|选择向人发言| O["Outbox 记录并投递"]
    O --> R["渠道消息与回执"]
```

**一个后台进程可以服务多个 bot。** 每个 bot 有自己的目录、身份、职责、工作目录和 `bot.sqlite`。渠道适配器负责平台协议、补历史和执行动作。网关负责收件、日志、唤醒、发件和定时。Pi Durable 负责模型、工具、子任务及其执行日志。订阅登录、API 和本地模型通过 Pi 模型层接入，判断群消息和执行工作可以使用不同模型。Slack、Discord、飞书/Lark 能在群中接收其他 bot 的消息。个人微信主要是单人私聊，Telegram 受 Bot API 历史能力限制，Teams 与 WhatsApp 标为预览。应逐平台判断它能看见的事件和可回查的历史。[分层与磁盘结构][pots-how] · [运行时装配][pots-agent] · [渠道差异][pots-channels] · [各平台实测范围][pots-status]

| 环节 | 源码行为 | 带来的结果 |
| --- | --- | --- |
| 接收 | 将原始事件按渠道和事件 ID 写入 Inbox，再向适配器确认。分别保存事件和消息当前内容，顺序处理编辑、删除等变化。启动时重新处理未应用的事件，等尚未连上的渠道就绪 | 网关可以在“收到”和“已应用”之间崩溃。平台重投同一个事件，仍可识别它。[Inbox][pots-inbox] · [日志事务][pots-log] |
| 确定可见范围 | 可为渠道配置 `wakeFrom`，列出人、地点或线程。名单外事件在正常归一化后只留身份、地点、时间、类型等有限信息，清除原始载荷，正文和文件不进可读消息视图 | 陌生人发来的文字不会递给判断模型。原始事件会先落 Inbox，所以这里描述的是处理完成后的可见范围。未配置名单时范围更宽。[日志中的名单处理][pots-unlisted] |
| 决定是否唤醒 | 私聊、点名和需要处理的交互直接办理。同一地点已有工作时，可以在执行过程中递入新消息。其余按地点合并，默认静默 3 秒后判断，最长 20 秒。可选 judge 接收职责、近期对话、线程、回复与反应，分别判断“与职责有关”和“现在该回应”，两项都过线才唤醒。默认阈值均为 0.5 | 换行连发的几句话可以作为一个意思处理。judge 默认关闭，此时合格事件交给主模型。启用后的判断失败也回退给主模型，进入模型的事件仍可保持沉默。[判断与回退][pots-waker] · [默认设置][pots-settings] |
| 交给运行时 | 先保存待投递的 wake 和它覆盖的事件，再用相同 wake ID 交给 Pi 的 `requestId`。提交后、登记送达前崩溃，可以带同一 ID 重投。同地点在做的工作采用 `steer`，其他忙时输入排队 | 用户补来的信息能在工具轮边界改变方向。一条 wake 重投可以认出原提交，正在执行的长命令仍可能要等到边界。[唤醒交接][pots-deliver] · [Pi 提交入口][pots-submit] |
| 对外发言 | 模型的普通回答正文留在运行内。主助手显式调用 `send` 选择收件地点，或用 `react`、`call` 作其他渠道操作。附件可以带本地文件路径，较长内容可以给页面链接 | “助手看见了”“助手处理了”“助手已经告诉某个人”是三个可观察的事件。后台整理资料可以完全不打扰用户。[面向渠道的交互约定][pots-prompt] · [工具实现][pots-tools] |

### 主助手、子代理与模型上下文

主助手面对人，提示要求它先回应，再把耗时工作写成 brief 交给后台。子代理从独立对话起步，取得 brief 和启动时的记忆索引，可选择模型及推理等级，可以读写文件、执行命令、使用屏幕或通过 `codemode` 在 QuickJS 中编排现有工具和 MCP 调用，也可以继续派生子代理。子代理树共用并发限额。子代理的直接工具清单省去了主助手的渠道发送工具，但它仍在同一台机器上工作，工具清单不能充当操作系统隔离。父代理可以看当前工具、已运行时间、最近输出及排队消息，按需要插话、中断当前工具，或停止整棵子树。[子代理运行与控制][pots-children] · [工具与系统边界][pots-computer] · [Code Mode][pots-codemode] · [任务简报约定][pots-child-prompt]

**子代理成功结束时，宿主保存最终回答，默认静默。** 父代理可读取结果，也可登记可恢复的等待。有人等结果时，主助手通过 brief 要求子代理显式唤醒自己，长工作还可定时检查。失败会通知仍活跃的父代理，必要时唤醒主助手，有跨重启的去重。主助手若亲自阻塞等待子任务，期间便不能回复人。对 Phaneris 的正式委托，应让宿主在结果就绪时安排复核。若交付依赖某个子代理记得通知，用户就可能要追问。[子代理结果、失败与等待][pots-helpers] · [结果记录实现][pots-children]

**同一 bot 跨渠道沿用一条主对话。** `AGENTS.md` 负责身份与长期偏好，`responsibilities.md` 给判断器提供职责，`notes.md` 写在办事项和承诺，记忆由 `MEMORY.md` 索引到带来源、可设过期时间的 Markdown 文件。bot 可写交接笔记、主动换上下文页，底层压缩负责兜底。除每个 bot 的记忆之外，同机还有共享的用户记忆。默认开启记忆和整理，逐次工作的后台抽取默认关闭。稳定提示段在一页内复用，时间和本次事件随 wake 传入。主对话和短时后台任务采用不同缓存策略，预热也有单独的成本判断。这里的收益取决于模型与负载，仓库没有给出适用于 Phaneris 的节省比例。[记忆与换页][pots-memory] · [提示与缓存策略][pots-how] · [缓存预热][pots-warming]

### 时间、故障与交给人办理的一步

| 机制 | 实际边界 |
| --- | --- |
| 一次性承诺 | `pots wake` 把时间、说明、来源和可选请求 ID 写入库。到期后提交给主助手，受理才记为已触发。停机时到期的单次唤醒，启动后仍可处理。[单次唤醒][pots-timers-once] |
| 周期工作 | routine 可按固定间隔或 cron 唤醒主助手、先运行命令筛选，或启动子代理。命令没有发现变化时可以完全不调用模型。默认的 `look` 则每天定点启动观察子代理，有值得报告的发现才唤醒主助手。静默结束的子代理仍有模型成本。同一 routine 避免重叠。命令或子代理启动连续失败时，首次通知、成功后复位。**周期任务跳过停机期间错过的时段**，与一次性唤醒的恢复方式不同。[周期与默认巡查][pots-schedule] · [迟到和重启处理][pots-timers-repeat] |
| 模型不可用 | 暂时性错误按退避重试，读取服务端给出的恢复时间，在同一进程内协调受限的模型或提供方。运行失败历史入日志。没有恢复时间时，默认以 24 小时为界。连续 3 次可能已经计费又没有拿到完整结果时，停止自动尝试。对正在等答复的地点，宿主可直接发一次等待说明，恢复后把停顿原因和已通知地点交给模型。认证失败与额度耗尽有各自的恢复条件。[故障状态与用户通知][pots-outage] · [可用性逻辑][pots-availability] |
| 需要人介入 | 普通问题可用按钮或表单。密钥通过一次性页面提交，只把办理结果告知 bot。需要本人操作界面时，可以把屏幕临时交给用户，用户归还后按可识别的 ID 唤醒助手。在桌面页路径上有屏幕占用控制，文档也说明平台层面的强制能力有差异。[页面与人工办理][pots-pages] · [接管结束与唤醒][pots-desktop] · [桌面能力边界][pots-computer] |
| 人看到的反馈 | 手机消息先给结论，需要的细节放到页面或线程。重要唤醒可在相应地点显示正在处理，发送、结束或超时后收起。后台有 `pots status`、`pots trace`，能把一次唤醒、模型请求、工具和发送关联起来，技术诊断与给人的通知各有去处。[交互约定][pots-prompt] · [唤醒与发送的追踪测试][pots-trace-test] |

### “崩溃后继续”具体保证了什么

以发送一条群消息为例。模型调用 `send` 时，Pots 从可重放的工具任务 ID 派生 `sendId`。Outbox 保存第一次的目标与正文，先记为 `sending`，再调用渠道，取得平台消息后记为 `sent`。同一地点的文本发送排队。若重启后记录已经完成，直接返回原消息。若停在发送中，适配器先尝试寻找原消息，找到便补回执。这个标识认的是同一次工具调用。模型另外发起一次 `send` 会产生新 ID，即使发的是同一期内容。原始平台 API、屏幕操作和任意外部脚本也各有自己的恢复方式。[发送工具][pots-tools] · [发件箱与同地点排序][pots-outbox]

| 渠道或条件 | 受理后响应丢失时，Pots 能用什么证据 |
| --- | --- |
| Slack | 发送时附带标识，恢复时可以翻频道或线程历史匹配。准确回查以能读到相应历史为前提。[Slack 适配器][pots-slack] |
| Discord、飞书/Lark | 分别利用平台的 nonce 和 UUID。项目记录的去重窗口分别是数分钟和约一小时，超窗后再发有重复可能。[出站模型及其假设][pots-tla-out] · [渠道状态][pots-status] |
| Telegram、Teams、WhatsApp、个人微信 | 不能用通用的 `findSent` 查明结果。Telegram 等在临界崩溃后可能发两次。个人微信复用客户端 ID，项目只记录了特定客户端的一次观察。接口受理、群内可见和用户已读仍是不同证据。[平台验证范围][pots-status] · [形式模型的明示前提][pots-tla-out] |

仓库提供收件、合并唤醒、发件和模型中断的 TLA+ 规格，以及随机属性测试、带故障注入的测试渠道。Outbox 规格明确假设平台能准确查回已发消息。合入这版源码的 PR 与主分支提交的 Git 树相同，CI 的 Linux、macOS、Windows 测试与安装任务均通过。实际平台送达范围按维护者的分渠道记录引用。[属性测试][pots-properties] · [进程级行为测试][pots-behavior] · [同树 PR 的 CI][pots-ci]

## 二、Phaneris 已经做到哪里，断点在哪里

| 方面 | 主分支已有能力 | 对助手设计的判断 |
| --- | --- | --- |
| 接单与委派 | 一个工作区一个常驻助手，普通问题可直答，正式交付由 Worker 执行。有 Goal、版本化 Task、Assignment、依赖、产物修订和验收。新协调入口可整体受理混合请求，代码默认仍为 `legacy`，可选 `shadow` 或 `active`。[角色与模式][ph-role] · [结果登记][ph-results] | 保留这套分工。Pots 子代理的最终回答能说明“做了什么”。我们的用户还需要签收哪一版、改口影响了哪份，以及所有子项是否合起来满足原委托。 |
| 执行恢复 | 工作区 Runtime 用 SQLite 保存不可变事实。实际执行前提交 T1，取得结果后提交 T2。重启时遇到只有 T1 的外部操作会停放并等待核对。会话间消息已有按目标输入受理记录核对的适配器。[执行边界][ph-runtime] · [恢复实现][ph-coordinator] · [会话间核对][ph-message-reconcile] | 能守住未知效果已经有价值。后续应给高频业务动作增加可核对的外部证据，让宿主能自行处理其中可判定的部分。 |
| IM 与外部操作 | 渠道绑定、线程路由、发送人控制、`clientInputId`、群内问答及部分审批已接通。Webhook 也已有 `deliveryId`、幂等策略与未知结果处理。通用 IM `sendText`/`sendFile` 接口则没有统一的业务动作 ID 或查回执契约，渲染器分片发送长文本时只返回最后一片结果。[消息路由][ph-router] · [出站接口][ph-msg-types] · [分片发送][ph-render-send] · [Webhook 投递][ph-webhook] | 接入更多渠道无法填补这一空档。先任选一种实际办公投递，连接授权、每一项发送、平台回执和原任务。渠道支持程度应对用户可见。 |
| 后台与前台 | 委派收件箱可保存结果、失败和决策请求，有重试预算及给前台输入让位的逻辑。等待中的 Worker 已记录阻塞者与下次检查。自动化有 cron、脚本和语义条件，受管缓存预热也有单独记账。[委派收件箱][ph-inbox] · [等待记录][ph-wait] · [自动化条件][ph-conditions] · [缓存记账][ph-cache] | 可以复用现有收件箱和唤醒入口。需要补的是用户交代“替我盯这件事”之后，谁负责观察哪项变化、何时再查，以及哪种变化值得把人叫回来。 |
| 记忆、范围与授权 | 工作区记忆支持来源、有效期、抑制与遗忘。项目方法有修订、来源证据和传给 Worker 的记录。审批可绑定渠道、收件人与产物修订。常驻助手和 Worker 各有角色与执行权限。[记忆来源与遗忘][ph-memory] · [项目方法][ph-methods] · [授权模型][ph-authority] | 保留工作区、项目和受众边界。Pots 的“同一助手出现在多个渠道”值得借鉴。同机共享记忆、自行改写职责、凭模型提示判断付款，均不宜成为 Phaneris 的默认授权方式。[Pots 主助手行为约定][pots-authority] |
| 人工办理与交付界面 | 桌面有专用凭据输入，IM 可以回答指定待决问题。本地 Page 已有内容摘要约束的动作授权，公开分享会生成裁剪过的副本。[凭据输入][ph-credentials] · [渠道问答][ph-router] · [本地 Page 动作][ph-pages] · [公开分享][ph-share] | 可以把“需要本人登录”“需要选择受众”等待办连回原委托。用户办理后应回到原步骤，最终结果回到原约定地点。公开展示页继续遵循现有分享边界。 |

实现上，建议保留 Phaneris 现有 Runtime 作为执行记录的所有者，让渠道、定时器和人工回执通过它已有的输入与核对接口进入原委托。若把 Pots 的整套执行器也接进来，同一个“继续”就需要在两套运行状态之间确定归属。复用它对唤醒、发送和停顿的处理约定，更符合当前已经落地的 Host 与 Worker 分工。[Runtime 所有权与单一执行入口][ph-runtime] · [常驻助手角色][ph-role]

### 三条直接影响优先级的证据

**1．交付链的故障已经能从原对话复核。** 12 月 3 日报告记录了两组相同场景的真实模型桌面回放。显式启用新协调机制的隔离构建九场全过。尝试无开关默认切换时为七场通过，两场需要人介入，于是回退默认值。一场养老调研重启后两位 Worker 有了结果，A 仍待审、汇总未启动，420 秒内原助手没有交件。另一场里，两份交接单的材料和受众都已给出，助手仍追问文件名和保存目录。后来的两场定点复测均通过，默认切换仍依完整回放裁定。这些数字只描述对应构建和样本。[逐轮验收、复测与裁定][ph-acceptance] · [当前默认值][ph-role]

**2．产物身份正确，内容仍可能失真。** 上述交接单在末轮复测中交给了正确受众，文件也可打开。逐字复核却看到，原话只有“访客钥匙在蓝盒”，签收的前台单写成“前台抽屉内的蓝色收纳盒”。任务 ID、文件哈希和版本校验在这里都可能通过。对写作和知识库助手，验收还应抽取会改变读者行动的事实，例如地点、金额、日期、受众、用户改口，核对原文，并允许明确写“资料未说明”。[末轮人工复核与签收原件][ph-acceptance] · [已有按条件验收的实现][ph-verify]

**3．同一条请求与同一期工作，现有宿主使用的身份不同。** 主分支的手动运行先按 `[sessionId, inputId, automationId]` 认领并保存回执。分钟调度则按当前时刻匹配 cron。固定同一会话和同一条 08:40 规则，在临时工作区真实运行认领逻辑，把最终执行器换成计数器，得到下表。[手动认领与回执][ph-manual] · [调度时钟][ph-scheduler] · [cron 判定][ph-cron]

| 输入 | 回执指向 | 执行器累计调用 |
| --- | --- | ---: |
| 第一次提交 `u1` | `mock-1`，submitted | 1 |
| 重投同一输入 `u1` | `mock-1`，submitted | 1 |
| 新输入 `u2`，同一条规则 | `mock-2`，submitted | 2 |

这个结果符合“再手动运行一次”的接口语义。当用户两次说的都是“把今天漏掉的那一期补上”，两句话还需要指向同一计划时刻。12 月 3 日的旧版现场恰好同时出现两个问题。Windows 待机跨过 08:40，后续文本发送又发生两次尝试。第一次进程返回空输出，第二次有接口成功回执，群内实际条数未知。上面的试验只统计模拟执行器调用，历史现场才涉及外发。[08:40 现场与证据边界][ph-incident] · [当前手动运行语义][ph-manual]

## 三、建议补齐的能力与验收顺序

| 顺序 | 具体改动及可复用的落点 | 从用户角度怎样验收 |
| --- | --- | --- |
| **P0　办完一项已经接下的委托** | 沿现有 Goal、Task、Assignment、收件箱和验收记录办理。前台可以决定文件名等已委托细节，只有会改变结论、授权或受众的问题才回问。下游依赖、结果复核和回传由宿主保存进度。复核事件只看到本批待审结果，产物写入、Worker 报告、验收、回到原对话各自有据可查。[收件与结算][ph-service] · [结果与验收][ph-verify] | 用户交代两份调研，中途仅修改 B，再换题并重启。A 保持原版、B 交新版、汇总能打开两份签收件。用户无需进 Worker 催办。另用交接单验证低风险默认值由助手办理，且最终文件没有凭空增加钥匙位置。 |
| **P0　把补跑和外发落实到同一期、每一个动作** | 在已有规则和手动回执上增加计划实例归属，例如工作区、规则 ID、计划发生时刻，保留规则时区和当时版本。按规则选择跳过、限时补办或等待决定。手动补同一期与定时唤醒共用认领。用户明确要求另发时新建尝试。将文本、图片、归档分别关联业务动作、目标受众、内容修订和适配器回执。可查则核对，不可查且可能已生效则保留“待核对”。已有 Webhook 幂等投递可作起点。[手动回执][ph-manual] · [Webhook 的未知效果与重试][ph-webhook] · [外发事故][ph-incident] | 在隔离收件端模拟主机睡过 08:40、两次补跑同时到达、平台受理后响应丢失。只认领一个计划实例。可回查渠道的收件端只有一份正文，无法回查的渠道保留待核对且不自动重发。图片若尚未授权或依赖未满足则等待，重新投递完成通知也不重发正文。 |
| **P1　让助手记得自己答应何时回来** | 用现有唤醒和授权机制记录一次跟进的对象、条件、截止时间、来源、接收人及撤销方式。私聊指示、明确点名、后台报告、授权群里的普通变化须保留各自来源。先按规则筛选、合并重复变化，有语义歧义再使用判断模型。职责匹配只决定是否查看，写入、发送仍由原有授权约束。[Pots 的职责判断][pots-waker] · [Phaneris 现有事件与等待][ph-inbox] · [授权][ph-authority] | 用户说“只盯这一个项目，两份材料齐了再告诉我”。无关群消息不进入该项目，重复编辑不重复通知。工作区重启后承诺依旧有效，撤销后停止跟进。桌面上临时换话题可直接得到答复。 |
| **P1　让长时间等待有明确的负责人和退出条件** | Phaneris 已有 SDK 短时重试、渠道重试展示和未知计费操作停放。再把可恢复的长期限流、登录失效和必须核对的在途调用映射到原任务，记录原因、下一次检查、谁需行动。按实际连接或账号共享等待窗口，宿主在有人等的入口发一次说明。恢复前重新检查取消、时效、权限与已完成步骤。[Pi 重试配置][ph-retry] · [Phaneris 执行边界][ph-runtime] · [Pots 故障通知][pots-outage] | 同一账号的多个 Worker 遇到已知重置时间，在共享窗口内合并等待。用户收到一次说明，重启后能查到下一次处理时刻。额度恢复后只续办仍有效且可安全继续的步骤，未知外发及可能重复计费的调用都留有核对依据。 |
| **P2　让异地用户只接手必须本人做的一步** | 先复用结构化提问、凭据控件和现有本地浏览器。给需要人工办理的步骤绑定任务、操作者、权限范围、到期时间和一次性回执。用户完成后释放占用，由原 Worker 接回。聊天放结论、阻塞或一个入口，长报告指向指定版本，详细轨迹留在工作台。[Pots 人工交还][pots-desktop] · [Phaneris 凭据入口][ph-credentials] · [Page 授权与租约][ph-pages] | 用户从手机完成一次确认或登录，原任务只继续一次。重复回传、过期链接及取消后的晚到结果均不触发动作。群里只出现授权给群的结果，敏感值不进入模型、聊天或轨迹。 |

**第一条端到端验收可选已有的 08:40 知识推送。** 让用户只在主对话说“补今天那一期，已发的别再发”。从原规则认领到每项发送、归档，再回到原对话，逐一对照计划时刻、外部接收计数、产物修订和需要人做的决定。再用“只查今天跑过没有”“今天只给我预览”和“确认另外再发一次”作对照。同时保留养老汇总与交接单场景，分别检验多 Worker 交回和内容忠实度。以用户为救场而重复交代、进入 Worker、手工搬运结果的次数衡量收益，业务本来就需要的人工判断单独统计。[原有产品判据][ph-plan] · [桌面回放记录][ph-acceptance]

## 验证口径

- **Pots** 阅读固定提交的实现、规格、测试和渠道状态，核实同一源码树对应的三平台 CI。由维护者记录的线上渠道行为均按其披露的范围引用。[固定提交][pots-tree] · [渠道状态][pots-status] · [CI][pots-ci]
- **Phaneris** 在 Windows 上用仓库指定的 Bun 1.4.5，复跑与基线相同的五份测试，共 **39/39**。包括进程强杀 6 项、工具恢复判定 5 项、消息路由 7 项、路由访问控制 6 项和 cron 匹配 15 项。手动认领另做了上述独立计数试验。复跑时可对下列文件分别执行 `bun test <文件路径>`。[进程强杀][test-crash] · [恢复判定][test-recovery] · [消息路由][test-router] · [访问控制][test-access] · [cron 匹配][test-cron]
- **业务结果** 引用仓库已有的安装版现场与真实模型桌面回放。本次独立试验覆盖宿主和模拟执行器，未连接真实收件群或另跑一轮带模型的桌面验收。建议表中的验收条件是今后的通过标准。[安装版现场][ph-incident] · [真实模型回放][ph-acceptance]

[pots-tree]: https://github.com/Crokily/pi-durable-bot/tree/cc2ed4551d48271cdded4b2a410a51a73b036b2a
[ph-product]: ../PRODUCT.md
[pots-waker]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/gateway/waker.ts#L150-L232
[ph-plan]: ../docs/architecture/resident-assistant-product-plan-2026-12-03.md
[ph-acceptance]: ../docs/verification/assistant-commission-2026-12-03.md
[pots-how]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/how-it-works.md
[pots-agent]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/agent/agent.ts#L739-L811
[pots-channels]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/channels.md
[pots-status]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/status.md
[pots-inbox]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/gateway/inbox.ts#L33-L49
[pots-log]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/gateway/log.ts#L302-L370
[pots-unlisted]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/gateway/log.ts#L316-L348
[pots-settings]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/bot/definition.ts#L70-L84
[pots-deliver]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/gateway/waker.ts#L115-L174
[pots-submit]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/agent/agent.ts#L1166-L1195
[pots-prompt]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/bot/prompt.ts#L48-L56
[pots-tools]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/agent/agent.ts#L427-L497
[pots-children]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/agent/children.ts
[pots-computer]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/computer.md
[pots-codemode]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/agent/codemode.ts#L6-L26
[pots-child-prompt]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/bot/prompt.ts#L58-L72
[pots-helpers]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/helpers.md
[pots-memory]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/memory.md
[pots-warming]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/agent/warming.ts#L29-L45
[pots-timers-once]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/gateway/timers.ts#L170-L208
[pots-schedule]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/schedule.md
[pots-timers-repeat]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/gateway/timers.ts#L317-L389
[pots-outage]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/when-the-model-cannot-answer.md
[pots-availability]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/agent/availability.ts
[pots-pages]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/docs/pages.md
[pots-desktop]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/pages/desktop.ts#L487-L522
[pots-trace-test]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/test/gateway.test.ts#L232-L266
[pots-outbox]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/gateway/outbox.ts#L85-L143
[pots-slack]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/channels/slack/index.ts#L918-L945
[pots-tla-out]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/spec/Outbox.tla#L3-L31
[pots-properties]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/test/properties.test.ts
[pots-behavior]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/test/gateway.behavior.test.ts
[pots-ci]: https://github.com/Crokily/pi-durable-bot/actions/runs/47502842631
[ph-role]: ../packages/shared/src/agent/resident-role.ts
[ph-results]: ../packages/server-core/src/resident-assistant/task-results.ts
[ph-runtime]: ../docs/architecture/durable-runtime-boundary.md
[ph-coordinator]: ../packages/server-core/src/durable-runtime/coordinator.ts
[ph-message-reconcile]: ../packages/server-core/src/runtime-adapters/message-delivery-reconciliation.ts
[ph-router]: ../packages/messaging-gateway/src/router.ts
[ph-msg-types]: ../packages/messaging-gateway/src/types.ts
[ph-render-send]: ../packages/messaging-gateway/src/renderer.ts
[ph-webhook]: ../packages/shared/src/automations/handlers/webhook-handler.ts
[ph-inbox]: ../packages/server-core/src/resident-assistant/delegation.ts
[ph-wait]: ../packages/server-core/src/resident-assistant/work-projection.ts
[ph-conditions]: ../packages/shared/src/automations/types.ts
[ph-cache]: ../packages/pi-agent-server/src/cache-warming-accounting.ts
[ph-memory]: ../packages/server-core/src/resident-assistant/memory-store.ts
[ph-methods]: ../packages/server-core/src/resident-assistant/learned-methods.ts
[ph-authority]: ../packages/server-core/src/assistant-tasks/authority.ts
[pots-authority]: https://github.com/Crokily/pi-durable-bot/blob/cc2ed4551d48271cdded4b2a410a51a73b036b2a/src/bot/prompt.ts#L104-L112
[ph-credentials]: ../apps/electron/src/renderer/components/app-shell/input/structured/CredentialRequest.tsx
[ph-pages]: ../packages/shared/src/pages/action-bridge.ts
[ph-share]: ../packages/shared/src/pages/share-bundle.ts
[ph-verify]: ../packages/server-core/src/assistant-tasks/service.ts
[ph-manual]: ../packages/server-core/src/resident-assistant/product-automations.ts
[ph-scheduler]: ../packages/shared/src/scheduler/scheduler-service.ts
[ph-cron]: ../packages/shared/src/automations/cron-matcher.ts
[ph-incident]: ../docs/architecture/assistant-execution-continuity-2026-12-03.md
[ph-service]: ../packages/server-core/src/resident-assistant/service.ts
[ph-retry]: ../packages/pi-agent-server/src/session-settings.ts
[test-crash]: ../packages/server-core/src/durable-runtime/process-crash.test.ts
[test-recovery]: ../packages/shared/src/durable-runtime/recovery.test.ts
[test-router]: ../packages/messaging-gateway/src/__tests__/router.test.ts
[test-access]: ../packages/messaging-gateway/src/__tests__/router-access.test.ts
[test-cron]: ../packages/shared/src/automations/cron-matcher.test.ts
