# Phaneris 现有设计评估：与 Codex、Claude Code Best、oh-my-pi 的源码对照

2026 年 11 月 26 日 · 本地 main，Phaneris 0.6.10 · 供产品与工程决策使用

## 结论

**优先修复自动化重复投递和命令行过早报完成。优先保留未知副作用恢复、按修订验收交付物，以及常驻助手的直接操作与委派分工。** 前两项会使外部世界实际发生的事与用户看到的结果不一致。后三项分别回答了长时间工作的三个实际问题：重启后能否继续、交付的究竟是哪一版、简单操作是否也得等一个 Worker。

三个参考项目给出的答案并不相同。**Codex** 最值得借鉴的是请求身份、工具编排和记录与展示的分工。**Claude Code Best** 对已知工具名的精确选择、文件编辑前校验和分日统计缓存给出了直接可用的设计对照。**oh-my-pi** 的无头协议最清楚地表达了“一次输入何时结束”，它还展示了如何让同名技能来源可辨，以及如何保留被截断的工具原文。Phaneris 在文件审阅、跨会话验收及不确定写入的恢复上承担了更多责任，这些地方应按自己的产品承诺验收。[Codex 回合协议][cturn] · [Claude Code Best 工具发现][bsearch] · [oh-my-pi RPC][orpc] · [Phaneris 任务验收][ptask]

| 顺序 | 决策 | 依据 |
|---|---|---|
| 先修正确性 | Webhook 对结果不明的写入采用明确的投递策略。CLI 等到本次输入有终态才退出 | 同一事件的相同 POST 在回环服务上收到两次；CLI 的结束条件只检查会话 ID |
| 随后修共有能力 | 精确工具名只加载该工具；让 Worker 的就绪说明区分配置可用与材料可读 | 前者已有可重复的小样本，后者可定位到就绪判定与执行配置两处不同的检查 |
| 保留产品主线 | 未知副作用恢复、固定版本的交付物、可引用原文的工作区记忆、直接设置与 Worker 分工 | 这些能力在跨重启、跨任务、交付后再查看时能观察到差别 |
| 有条件地减重 | 简化任务状态、诊断图和日程视图的常驻展示；退役没有现行调用方的专用编辑组件 | 隐藏视图与删除数据的后果不同。项目已有旧面板退役的回归证据 |

## 评估边界

起点是本地工作树的正常入口，包括 Electron、WebUI、CLI、消息网关、工具执行、常驻助手与交付工作台。Phaneris 以本地 HEAD 为准，开始时比本机记录的 origin/main 领先 16 个提交。三个参考均固定到读取时的提交。Claude Code Best 指用户指定的社区项目，其中观察到的行为只归于该仓库。Codex 指所给公开仓库，商用桌面端未公开的实现不在取证范围。[Phaneris 产品对象][pproduct] · [Codex 快照][croot] · [Claude Code Best 快照][broot] · [oh-my-pi 快照][oroot]

| 项目 | 提交 | 在本次比较中的用途 |
|---|---|---|
| Phaneris | e3828dd8305e368b57aa2183ad70f88dfff10366 | 已含会话连续性修复、交付物修订固定、助手原生设置及旧面板清理 |
| openai/codex | 61369c4e95c37ebd3a8cbe8437e3c060d132bc5d | App Server、回合控制、工具审批与发现、运行记录 |
| claude-code-best/claude-code | 963e0013184ecc1521289a0fc7d5da4bb6e45356 | 工具执行、工作流恢复、定时与 HTTP 动作、记忆与统计 |
| can1357/oh-my-pi | eb7e44566f4279bb8cc12e6b008a36db48c5ebbf | 会话、RPC、审批范围、扩展、子任务与文件产物 |

下文的“未见等价实现”指在这三个快照的相关协议、工具、存储及用户入口中未找到**承担同一组责任**的公开实现。同名功能分别拆开比较。例如三方都有产物或文件变更的概念，只有看完它们各自保证什么，才有依据判断 Phaneris 哪一层是特有价值。对界面使用频率、真实模型表现及性能收益，本次没有用户样本或横向基准。

## 一、会直接改变结果的实现差距

### 1. 一次自动化可以成功两次

**现状。** 普通工具经过持久执行协调器。宿主能区分准备调用、已派发、结果已确认，对无法证明结果的写入保留未知状态。事件自动化的 HTTP 动作走另一条链。WebhookHandler 遇到适用事件，按默认配置传入两次额外重试；请求层把 5xx 和连接类错误列为可重试。立即重试耗尽后还可进入持久延迟队列。队列会合并执行期间新加入的条目，但这解决的是本地队列完整性，远端是否已经执行仍然未知。[工具恢复判定][precovery] · [Webhook 入口][pwebhook] · [请求重试][pretry] · [延迟队列][pqueue]

**实测。** 在临时工作区调用真实事件总线，发出一次 LabelAdd。回环接收端每次先登记正文，第一次返回 503，第二次返回 200。它收到了两份相同的 POST，两次均未携带自动生成的幂等键；本地历史为 ok=true、attempts=2。重试次数如实记录了，接收端也确实处理了两次。若接收端按请求建工单或发通知，这个差别会直接落到用户身上。也存在天然幂等或使用自定义去重键的接收端，不能把此结果推广成所有 Webhook 都会生成重复业务对象。[默认请求方式][pwebconstants] · [历史写入][pwebhook]

**参考差异。** Claude Code Best 的 HTTP hook 在所查执行函数中执行一次 POST，并把 HTTP 状态归还调用者。它的 Cron 工具又明确区分会话内和持久定时。Phaneris 的工作区规则和跨重启投递有独立价值；这里真正需要补上的是每次触发的身份和重复投递的约定。普通工具的恢复逻辑已经提供了项目自己的设计范例。[Claude Code Best HTTP hook][bhook] · [Cron 的持久性选项][bcron] · [Phaneris 协调器][pcoord]

**建议与验收。** 由事件触发端为一次规则动作生成稳定的投递 ID，第一次发送前保存；同一动作的所有尝试和历史沿用它。对于接收端明确支持去重的写入，传递对方接受的幂等键后允许自动重试。对于已经发出、业务结果未能核实且没有去重约定的写入，显示“结果待核实”；对于用户有意选择允许重复的通知，保留现有重试能力并明确投递语义。旧规则迁移须让原有通知行为可识别。验收用“已登记后返回 503”和“已登记后连接中断”，同时核对两端，再重启恢复队列。仅增加请求头无法使第三方自动去重。

### 2. 宿主已能保存“哪条输入”，CLI 仍在等“这个会话是否完成”

**现状。** 桌面发送稳定的 clientInputId；消息网关的输入身份包含平台、绑定、线程、发送者和消息 ID。宿主对同一身份核对内容指纹，并能返回已接收的消息 ID。CLI 的 sendAndStream 先订阅，调用发送接口时只传会话 ID 和正文，随后按会话 ID 处理 complete、interrupted 或错误。共享 complete 事件自身没有输入 ID。于是“服务器收到 B”“A 已结束”“B 已结束”在 CLI 处少了一段关联。实时把会话输出流到终端很有用，供脚本使用的退出码需要更严格的条件。[桌面发送][pdesktop] · [网关发送][pgateway] · [宿主收件][padmission] · [CLI 等待][pcli] · [事件类型][pevents]

**参考差异。** oh-my-pi 的 RPC 明确给已接收的 prompt 返回按命令 ID 关联的 prompt_result，消息流仍可独立显示。Codex 的 turn/steer 带 expected_turn_id，允许调用方把“对刚才那一轮追加指令”绑定到预期目标。前者适合修 CLI 退出行为；后者适合用户显式纠正正在进行的工作。普通排队消息仍应能自然地进入下一轮。[oh-my-pi RPC][orpc] · [Codex TurnSteerParams][cturn]

**已证实的边界。** 先用客户端事件夹具验证判定条件，再用真实宿主、WebSocket、Pi 子进程和回环模型复现。让 CLI 订阅后，故意延迟 B 的发送，使 A 的真实 complete 先到达；宿主随后接收 B，模型挂起 B 的回复。此时 CLI 已打印 A 的 FIRST_FINISHED 并返回 0，B 有接收回执，历史中还没有 B 的回复。解除挂起后 B 才完成。这是可复现的时序窗口；没有测量它在自然网络中的出现频率。

**建议与验收。** 让 CLI 发出稳定输入 ID，保留服务器的接收回执；复用宿主已有的输入消费与运行结果，发布能关联输入的终态。同一轮消费多个追加输入时，记录这一轮实际消费了哪些 ID。优先改有退出码语义的调用方，保留旧客户端可消费的会话事件。验收时两个客户端操作同一会话：A 完成、B 排队，B 的 CLI 必须继续等待；若 B 被明确并入 A，则按真实消费关系结算。断线重发 B 不应新建第二条输入。[输入消费记录][pconsumption] · [重连回放][ptransport]

### 3. 按精确名称找工具，会顺带激活同名空间中的其他工具

Phaneris 已支持中文分词、命名空间、目录分页及按需加载。空查询只列目录，这是值得保留的行为。具体问题在排序之后：完整名称得到高分，同命名空间或说明文本的部分匹配也可能得分，返回页里的待加载项会一起加入 SDK 活跃集合。每次搜索还会重新拼接候选描述、序列化参数并分词。[Phaneris 工具发现][psearch]

**实测。** 构造四个未激活工具 docs__read、docs__list、docs__edit、calendar__list。先列目录，活跃集合为空；再查完整名称 docs__read，实际加载 read、list、edit 三个。重复相同查询没有再次加载。这里增加的是模型可见的工具及参数，宿主授权仍然独立生效。没有测量线上 Token 成本。[发现实现][psearch] · [SDK 工具集合][pcatalog]

Claude Code Best 对完整名字直接返回唯一命中，并随目录变化失效描述缓存；Codex 为工具来源集合复用搜索索引，在返回嵌套工具时先应用当前步骤策略。Phaneris 首先只需增加唯一规范名的短路径。自然语言搜索保留中文分词，明确展示“候选”和“已加载”的区别；只有目录规模或反复查询的耗时值得时再维护索引。验收同时检查精确名唯一激活、中文任务召回、同名短名称消歧，以及切换 Source 后旧工具不会由缓存复活。[Claude Code Best 精确查找][bsearch] · [Codex 索引及筛选][csearch]

### 4. 长期记忆有原文证据，较老而高度相关的偏好仍可能进不了候选

Phaneris 的工作区记忆可以分别控制学习和使用。引用工具观察时，宿主核对操作 ID、会话、工具、参数摘要与返回结果。协作画像还会排除争议、撤回等记录。这些约束对长期服务同一人的助手有价值。一个具体的召回边界藏在 profile()：先按更新时间取最近 128 条符合范围的活跃协作记忆，再在这批里计算词法相关性，最后最多选择 8 条、总计 6,000 字符。较老的第 129 条即使是唯一精确匹配，也无法经**这条画像路径**入选。其他显式记忆搜索有各自的路径。[策略][pmempolicy] · [观察核实][pobserve] · [画像筛选][pprofile]

Codex 的本地记忆搜索允许指定范围、匹配方式和返回上限；Claude Code Best 的 Session Memory 维护当前对话的 Markdown 笔记。这些解决的是查找与连续性，不能替代 Phaneris 对撤销、来源、工作区范围的约束。建议保留全部证据条件，在大工作区从匹配项和近期项两处选候选，去重后再走既有核验，可以先使用现有词法能力。验收在同项目依次写入 129 条有来源的偏好，查询最旧的唯一关键词，然后分别撤回它、切换项目和关闭使用记忆，逐一检查是否应出现。这是可由代码推导的边界，尚无真实用户召回率。[Codex 本地记忆搜索][cmemory] · [Claude Code Best 会话笔记][bmemory]


### 5. Changed 能解释每次编辑，最终交付差异还需要另一种证据

本地文件面板从会话活动提取 Edit 和 Write，兼容多种历史输入格式。Edit 保存替换前后的片段；普通 Write 生成展示记录时，original 固定为空，modified 来自工具输入。这样的记录适合回答“助手当时尝试改哪一段”。若文件原先已有三页，Write 覆盖了其中内容，仅从这条记录无法算出实际删除了几行。同一段先从 A 改成 B，随后又改回 A，也应允许用户同时看见两次活动和最终零净变更。通过终端或外部工具写入的文件，单靠这两个工具名也无法保证列全。报告所指的是本地 Changed 的数据来源，Artifact 的修订及内容校验另有实现。[Changed 提取逻辑][pchanged] · [文件面板装配][pfilespanel] · [Artifact 修订][partifact]

Codex 的 TurnDiffTracker 为已提交补丁按执行环境和路径记基线，用版本计算本轮净差异，范围同样有限。建议 Phaneris 根据自己已经持有的证据显示结果：有前后修订的文件给净变更；只有工具输入时明确为“编辑记录”；执行失败则沿用失败标识。先用“覆盖已有文件、改回原文、编辑失败、终端生成一份新文件”四个场景验收。无需给整个工作区补拍磁盘快照，也不应把别的进程在同一时段的写入自动算到助手名下。[Codex 差异跟踪][cdiff] · [本地变更视图][pchangedview]

### 6. 长对话的显示分页与历史加载可以分别优化

Phaneris 已按回合组织对话，能把当前提问留在阅读位置，长提问可以折叠。ChatDisplay 先形成 allTurns，再从中切出可见范围；恢复会话的 Changed 面板也会要求加载消息，随后才从活动构建变更列表。可见行数少可以改善渲染，无法单独保证读取旧大结果的成本低。Codex 的 thread/items/list 协议同时支持游标和按条目延后获取部分成功工具输出，这给出了可对照的数据边界。[聊天回合与可见范围][pchat] · [恢复会话的文件面板][pfilespanel] · [Codex 条目分页][citems]

保留本地最新的滚动与折叠行为。先拿一份长文字会话、一份同等回合数但有大工具结果的会话，分别测打开到首个可读回合的时间、读取字节、搜索定位旧消息所需时间。如果瓶颈在历史载入，就复用现有消息身份和宿主读接口按需取正文，优先保护跨页搜索、分支跳转及固定修订打开。仅凭渲染端的 slice 无法推算用户实际等待了多久。[本地历史查询][phistory]

## 二、其他共有设计如何取舍

### 会话、内核与执行

| 现有功能 | 对照后的判断 | 适合 Phaneris 的改进与验收 |
|---|---|---|
| 分支、压缩与交接 | 本地 compact、handoff、manual 互斥；交接保存摘要截止消息以及后续待转发输入。Codex 的投机压缩候选按历史版本决定是否还能采用；CCB 连续压缩失败后会熔断；oh-my-pi 按模型和路由提供有序策略。三者处理的都包含“生成摘要期间原历史可能继续变化”。 | 保留 Pi 负责压缩、宿主负责接续的分工。把已有截止点、分支身份、追加输入一起用于验收：摘要期间追加纠正、重启、继任会话不可用，纠正应恰好出现一次。只有能证明摘要等待构成瓶颈时才考虑后台生成。[本地交接][phandoff] · [本地压缩等待][pcompact] · [Codex 版本校验][ccompact] · [CCB 压缩熔断][bcompact] · [oh-my-pi 策略][ocompact] |
| 工具并发、停止与文件编辑 | Codex 按工具是否支持并发取得共享或独占锁，CCB 还可按输入判定并发安全。Phaneris 对本地文件按真实路径及祖先关系判断读写冲突，未知效果设全局写屏障；这个粒度对写不同文档有收益。调度器为进程内对象，两个独立 Worker 不共享这把锁。CCB 的编辑工具会校验读后修改和替换文本唯一性。 | 保留文件级并发。对同一会话测同文件、父子目录及相异文件；对两个 Worker 写同一个目标另测实际冲突结果。优先复用现有文件作用域和 Artifact 基线校验。只有普通编辑路径的复现实验显示会覆盖时，再增加跨会话协调。取消排队操作与取消已派发写入分开验收。[本地调度][pschedule] · [Worker 文件范围][pfilescope] · [Codex 并发][cparallel] · [CCB 并发][bparallel] · [CCB 编辑校验][bedit] |
| 权限模式、记住授权与无人值守 | 本地 Ask 已区分命令、域名、文件夹等授权范围，Worker 权限受父级上限约束。Guarded 有功能开关和无人值守处理。Codex 将审批、沙箱选择、扩大权限后的再审批串在执行层；oh-my-pi 的授权键同时记录能力级别和目标。这里要比较的是一次批准究竟覆盖什么。 | 值得先改的一处是文档：中文 README 列为 Explore、Ask to Edit、Auto、Admin，当前模式注册实际是 Explore、Ask to Edit、Guarded、Execute，且 Guarded 有可用条件。随包配置的默认循环为 Explore 与 Execute，程序回退列表还含 Ask，两者有不同触发条件。应明确各自来源，并在审批卡上显示记住的范围。验收含同目录另一文件、另一域名、无人值守和提升权限后重新判定，不承诺修改了模式就具有 OS 级隔离。[README][preadme] · [模式定义][pmodes] · [随包默认配置][pseed] · [授权键][premember] · [Guarded][pguarded] · [Codex 工具编排][corch] · [oh-my-pi 授权缓存][oapproval] |
| 多模型、接入与实际可运行性 | Phaneris 所有提供方共用 Pi 子进程。Worker 启动前核对模型目录、协议与思考能力；图片输入在请求副本上缩放并保留原始附件。CCB 把供应商模型能力写入可刷新缓存，Codex 也有独立的模型目录。一个端点能保存、模型能列出、指定组合能完成请求是不同结果。 | 保留统一内核和手输模型 ID 的入口。把当前请求使用的连接、模型、能力来源及降级原因带回现有连接页和失败回执；只有用户要求实际验证时才发测试请求。验收使用一个没有完整模型目录的兼容端点，分别观察配置保存、普通会话和 Worker 的结果。[模型配置][pworker] · [图片请求副本][pimageinput] · [CCB 能力缓存][bmodels] · [Codex 模型目录][cmodels] |
| 工具输出、成本与运行轨迹 | oh-my-pi 把过大的工具输出写到会话可回读的位置，写入时核实完整性；Codex 的 rollout-trace 把记录、归约后的状态和视图消费分开。Phaneris 已有大结果过滤与超时回退，Run 可同时看执行轨迹、请求上下文、关系以及决策；其中部分上下文分量是估算值。 | 保留原始结果、展示节选、模型实际收到的输入三者的区别。用同一次大工具结果对照这三个位置，能回答“这句话模型当时看到了吗”。概览优先显示需要采取行动的失败或未知操作；细查时保留原文定位、估算标识和用量缺失标识。[本地输出过滤][plarge] · [Run 视图][ptrace] · [上下文估算][paccount] · [oh-my-pi 输出存储][oartifact] · [Codex trace][ctrace] |

### 工具连接、委派与用户组织工作

| 现有功能 | 对照后的判断 | 适合 Phaneris 的改进与验收 |
|---|---|---|
| Source、Skills、Plugins | Phaneris 将连接、可复用指令、可安装资源包分开。安装前已有覆盖项及启动命令分析，失败时有回滚。全局、工作区、项目技能按 slug 逐层覆盖，生效项容易取到，被遮蔽的来源在合并返回值里消失。Codex 单独计算技能同名情况；oh-my-pi 为发生冲突的技能构造有来源的名称。 | 保留本地的优先级，在技能详情和运行记录显示实际来源与路径，发生同名时再提供其他候选；Worker 和前台选择结果应能对上。Source 分别报告工作区有配置、已启用、凭据状态、当前会话能访问。避免再让用户安装一个“连接”来修复同一 Source 的认证。[技能合并][pskills] · [插件安装][pplugins] · [原生能力目录][pcaps] · [Codex 同名统计][cskills] · [oh-my-pi 技能冲突][oskills] |
| 目标、Worker 与停止条件 | Codex 有线程级目标及持续执行；CCB 把暂停、预算、连续阻塞等写入目标状态；oh-my-pi 让 task/eval 子任务共用执行策略。本地另有可核验的需求版本、分派、验收条件及结果清单。checkReady 检查需求、工作目录、已知权限与依赖；worker-config 也确实检查所选技能、模型及 Source 配置。两处都不能据此证明 CRM 的这批订单此刻能读。 | 只在任务明确依赖某份材料时，由实际 Worker 做最低成本的读取或复用仍有效的同范围回执。把“可以派发”“取得材料”“候选结果”“验收通过”分别用在对应入口。对“改定时规则并给我首份预览”分别关联规则回执和交付物，复用原始输入、Task 和文件修订，先不要增设全面驱动对话的新流程引擎。[就绪条件][pready] · [实际执行配置][pworker] · [验收][ptask] · [Codex Goal][cgoal] · [CCB Goal][bgoal] · [oh-my-pi 子任务策略][otask] |
| 自动化、渠道消息和审批 | CCB 的 Cron 工具显式选择持久性；渠道协议只有具备所需能力且允许的连接才能转交审批。Phaneris 有工作区规则、调度历史和自己的渠道绑定；入站消息身份稳定，问答按请求 ID 对应，和桌面共同服务同一工作区。 | 保留持久定时和消息渠道。区分“规则已保存、任务已触发、本次执行完成、消息已送达”；用户只要求改时间时以规则回读结案。若要求补发今天一份，要能从同一条指令定位那次结果。验收在两端先后回答同一提问、渠道重投同一消息以及撤销配对后查看旧请求。[助手自动化操作][pauto] · [消息路由][pgateway] · [CCB Cron][bcron] · [CCB 渠道审批][bchannel] |
| 文件变更、交付物与文档审阅 | Codex 按回合已提交的补丁计算净差异；CCB 的 ReviewArtifact 接受内容及批注，其公开 Artifact 工具上传 HTML 或将 Markdown 转为 HTML；oh-my-pi 的会话 artifact 主要保存截断输出和原文。Phaneris 的 Changed、Artifact 和公开 Page 各自承诺不同。Artifact 接受动作会核对用户看到的 revision、目标基线及文件内容。 | 日常代码改动沿用 Changed；需要终审的合同、报告、图片才突出“接受此版本”。预览、任务卡和接受动作复用同一 revision。真实的缺口在编辑端：工作台把未点保存的正文放在渲染进程内存 Map；同窗口重开能取回，进程退出后这个缓冲失效。对写作用户，优先提供可恢复的本地未提交草稿；恢复时仍核对原始基线，绝不自动接受。[本地修订][partifact] · [工作台编辑缓冲][pworkbench] · [Codex 净差异][cdiff] · [CCB 批注][breview] · [CCB 发布][bartifact] · [oh-my-pi 存储][oartifact] |
| Pages、图片和交付后的分享 | CCB 和 Phaneris 都能把成果变成公开可访问的副本。Phaneris 的 Page 能有本地数据、刷新及授予的操作；分享包只按字段组装，数据快照要显式选择，含脚本动作授权的页面禁止发布。Codex 生图按会话与调用建立文件身份；本地生图沿用 Artifact，校验失败时也考虑已发生的计费。 | 保留发布副本和本地原件的区分。公开链接提示实际包含的 HTML 与可选数据；静态报告无需先配置刷新或授权。生图继续共用文件审阅、来源与计费机制，验收覆盖生成成功但本地校验失败，以及重新打开历史图片仍能定位原版。[Page 分享包][ppage] · [发布与撤销][ppublish] · [本地生图][pimage] · [CCB 上传][bartifact] · [Codex 图片文件身份][cimage] |
| 无头运行、远端桌面与浏览器 | Codex 提供 App Server；oh-my-pi 提供可嵌入的 JSON RPC。Phaneris 除了服务端执行，还要区别远端宿主和用户眼前的本地浏览器；客户端声明浏览器能力，WebSocket 已按客户端序号补放，有缓冲过期后的重新同步。这个边界值得保留。 | 在浏览器工具的现有状态中标明实际执行端和断开影响。远端作业可继续时，只把需要本地窗口的操作标为待连接。验收断开桌面、从 Web 重连、再接入有浏览器能力的客户端，检查服务端工作和本地动作是否各自只执行一次。[能力握手][pcaptransport] · [重连序号][ptransport] · [浏览器动作分类][pbrowser] · [Codex App Server][capp] · [oh-my-pi RPC][orpc] |
| 个人用量、成本与使用趋势 | CCB 持久缓存已完成日期的统计，oh-my-pi 也有用量面板。Phaneris 合并运行账本与会话消息，处理分支继承、缺少计量或价格等情况。当前并发请求复用同一个进行中的 Promise，结束后清空；下一次独立查询会再枚举本地会话并读取 JSONL。 | 保留请求数、已计量数和有价格数等口径。先在大历史工作区测冷读及重复打开，再决定是否按会话修订缓存汇总；缓存失效要覆盖补记用量、分支、删除和导入。避免缓存后“变快”却让历史账单算重。没有据此估计耗时或收益。[本地统计][pusage] · [并发读取合并][pusagecache] · [CCB 分日缓存][bstats] · [oh-my-pi 用量视图][ousage] |


## 三、未见完整等价实现的设计，哪些值得承担维护成本

下表只把附加责任算作 Phaneris 的特殊设计。工具权限、任务列表、记忆、运行追踪、用量图、主题和文件预览在参考项目中均有相近职责。仅靠项目使用不同名词，不能替一项设计证明价值。

| 需要单独作决定的设计 | 用户会失去什么，维护成本在哪里 | 建议 |
|---|---|---|
| **工作区常驻助手：身份延续、原生操作、普通会话代办** | 返回同一工作区可以接着工作；改默认设置可以由宿主回读，复杂文件任务有独立 Worker。代价是跨“直接修改＋派工”时容易漏掉一项承诺。三个参考都有会话与委派，未见同样的桌面设置、常驻身份与交付验收组合。 | **保留。** 以用户原话中可独立验证的结果为单位关联现有回执。用户只说“默认思考调高”就直接回读；“调高并用新设置写一份报告”才需要后续执行与交付。评价标准是复合请求的遗漏、重复和错误作用域。[原生操作][pcaps] · [验收服务][ptask] · [本仓已有产品场景][passistantreview] |
| **工作区记忆以原文和操作回执为依据** | 同样是“以后这么做”，用户明确交代、助手推断、工具曾读到，具有不同的证据强度。项目长期积累后，还需防止已撤回或属于别的项目的结论影响当前工作。维护成本是来源核实、迁移和检索。 | **保留权属、原文引用、撤回和学习开关。** 收窄默认注入，优先修前述候选遗漏；低风险偏好只在用户需要追溯时展开证据。不要为了让普通对话显得聪明而增加自动记忆写入。[记忆存储][pmemstore] · [回执核实][pobserve] · [画像][pprofile] |
| **需求版本、Worker 分派版本与固定修订交付** | 用户中途改“周报”为“只列本周异常”时，旧 Worker 可能仍按上一版完成。系统能分别保留当前要求、实际执行版本和送审文件。代价是多组状态看上去都像“完成”。 | **保留数据，简化呈现。** 卡片平时只给当前要求、进展和值得打开的交付件；需求领先于执行版本、要返工或需要终审时再展开差异。结果表只持有文件引用与验收事实，让 Artifact 独占版本内容。已退役的两套旧面板无需恢复。[阶段推导][pstage] · [结果所有权][presult] · [现行工作板][pboard] · [退役记录][ptrim] |
| **执行事实、会话历史与交付物分开持久化** | 模型账单、外部写入、用户看到的消息、交付的 PDF 是不同事实。强行用最后一条消息恢复外部操作会丢失“对方可能已经收到”的状态。成本是兼容旧会话、多个视图在重启后需要对齐。 | **保留不可逆操作的派发与结果边界。** 对普通文本展示从现有事实派生。只读检查可以重做，不确定写入按回执处理。本次强杀宿主后，恢复的原分派与未确认写入仍在，界面和自然语言重新派发均被阻止；这是保留复杂度的直接证据。CCB 的工作流日志可按参数摘要和序号恢复已完成调用，oh-my-pi 的检查点记录会话位置并能配合 Git 回退；两者说明恢复会话、恢复本地文件、确认远端副作用是不同承诺。本次日志同时出现旧缓存与运行事实差异警告，仍值得按身份查清投影覆盖范围。[CCB 工作流日志][bjournal] · [oh-my-pi 检查点][ocheckpoint] · [恢复协调器][pcoord] · [恢复工作流][precoverytest] |
| **同一桌面内并排放对话、文件、终端和 Run，另有项目看板、日历、时间线** | 写作时对照资料、审阅时核对修订、排期时找时间冲突，都需要不同视角。项目计划的日期与依赖、助手 Worker 是否执行及其结果，有不同事实来源；合成一个可自由拖动的“任务状态”反而可能把“已排期”误写成“已执行”。成本是视图过多和多个入口重复解释状态。 | **保留工作台和项目对象。** 工作板强调待处理工作；日历突出有日期的条目、时间线突出依赖与跨度。缺少实际使用数据，暂不足以删除任一在用视图。Map 适合找子会话与工具分支，单会话无分叉时可弱化入口。量度从“我交付的是哪份文件”和“哪项依赖卡住”到定位证据所需的操作。[计划发布][pplan] · [工作项查询][pworkitems] · [工作板][pboard] · [轨迹展示][ptrace] |
| **本地可刷新、有授权的 Page 与可公开的只读副本** | 交付一个静态报告只用到发布；反复查看同一数据面板才需要本地刷新与数据源授权。复用一套页面系统有价值，但若一开始就暴露权限和刷新设置，会让静态交付承担多余配置。 | **保留，按用途出现。** 静态页面直接预览及分享；接入数据源时出现刷新和数据快照选择；申请本地动作时再解释权限。用一份静态周报和一份动态面板分别验证两条最短路径。公开副本继续明确可见内容及撤销入口。[分享边界][ppage] · [发布生命周期][ppublish] · [CCB 公开产物的对照][bartifact] |
| **桌面主题、密度、工作区外观覆盖** | 长时间阅读的人能因行距、密度、主题对比度获益，也能通过背景辨认工作区。代价在为多种表面与背景保持可读性。主题选择本身在 Codex 等项目中也有，桌面多面板的一致覆盖才是此处的额外责任。 | **保留基础主题与密度；高级覆盖维持按需。** 本次没有视觉回归或偏好样本，不能据参考项目界面更轻就删除 Scenic 或工作区覆盖。只有出现多重配置控制同一视觉结果时，再以设置迁移和旧主题回放为前提合并。[主题运行时][ptheme] · [产品外观约定][pproduct] · [Codex 主题选择][ctheme] |

### 可以删除什么

**我建议列入下一次清理的是两个私有组件，而不是上述产品能力。** 以下为决策建议，本轮只产出分析。两项均有上轮生产模块清单和本次源码引用复核，最终删除前仍应按当前版本重建 Electron 和 WebUI。

| 候选 | 当前依据 | 建议处理和停止条件 |
|---|---|---|
| 独立 ShikiCodeEditor 及其专属 react-simple-code-editor 依赖 | 本次仓内引用只找到组件、自身聚合导出和依赖声明。当前 Markdown Artifact 的源码编辑实际使用 textarea，并在可视化编辑不能保真时切回源码；Shiki 代码查看和差异查看仍有实际用途。 | **建议退役独立编辑器。** 清理范围只到无消费者的导出和依赖。用复杂 Markdown 切到源码、修改后保存，并对照代码预览与 diff。若当前生产构建或受支持的扩展暴露了该编辑接口，则先处理兼容期。[旧编辑器][pshiki] · [当前编辑入口][pmdeditor] · [前次模块复审][ptrimc] |
| 独立 TableOfContents 光标跟随组件 | 该文件自己计算 Markdown 标题和光标行。当前仓内未见生产调用，前次构建清单也未加载它。它代表的特定承诺是“按标题跳源码行、跟随光标”，与普通文档标题阅读有区别。 | **建议退役这份闲置实现。** 若长文写作明确要求标题和源码联动，则先把它写入活跃编辑器的用户流程，再根据当前编辑器选型决定实现。删除旧文件不应顺带移除现行 Markdown 标题、锚点或导航。[候选实现][ptoc] · [生产模块复审][ptrimc] |
| 未挂载的 SearchableModelInput | 旧组合控件无现行调用；但 Worker 现在会验证模型是否在连接目录中，接入自定义端点又允许先不填模型。发现正确模型 ID 依然能解决真实问题。 | **保留模型目录能力，暂缓处置旧控件。** 先从当前连接页走一遍“先保存端点，再选兼容模型，最后启动 Worker”；若目录服务已在活跃入口可达，旧适配器可退役。判断依据是入口覆盖和用户是否能完成选型。[旧控件][pmodelinput] · [模型目录接口][pmodelcatalog] · [Worker 检查][pworker] |

上轮已经删除的 ResidentTasksPanel、ResidentWorkPanel，以及本次只在原型或旧审计中出现的界面，都没有再计作当前待删功能。频率低但一旦发生就保护用户数据的功能，例如冲突另存、未知结果暂停、按旧修订预览，应以故障场景的价值作判断。[清理完成记录][ptrim] · [Artifact 接受与另存][partifact]

## 四、实施顺序与放行条件

| 次序 | 改动边界 | 可以据此放行 |
|---|---|---|
| 1. 自动化投递 | 事件、动作及投递身份，立即与延迟重试共用同一约定 | 接收端已登记后返回 503、失去应答、宿主重启三种情况：支持幂等的端点恰好一个业务结果；未知且不支持去重的写入等待核实；选择允许重复的旧通知仍有明确路径 |
| 2. CLI 结果归属 | 宿主回执、消费关系、终态、CLI 退出码 | 同会话交叠输入、排队、并入当前回合、断线重连；脚本只能用自己的输入得出完成、失败或中断 |
| 3. 工具发现及能力说明 | 精确工具名短路径、Source 实际连接状态、Worker 就绪说明 | 精确名只加载一个；中文语义查询仍可找到目标；工作区已配置但目标 Worker 无法读取时，清楚指出缺哪项，其他可行工作继续 |
| 4. 文档交付与常驻记忆 | 编辑中草稿、原修订、证据引用和画像候选 | 未提交编辑在重启后可找回，基线冲突须重审；长期精确偏好可命中，撤回和跨项目边界仍有效 |
| 5. 视图和成本整理 | 私有死组件、重复入口、统计冷读；不改会话或产物格式 | 现有生产入口和旧文件回放通过。对统计和视图先记录冷暖耗时、数据量或用户任务完成情况，再决定缓存或默认展示 |

不建议为这份清单重写 SessionManager。它当前横跨输入、运行、恢复、自动化和 UI 通知，但从源码能具体证明的缺口各有所有者。先补输入到终态、事件到投递的关联；若后续需要拆文件，再沿这两个已验证的边界迁移。重写一个大类本身不能修复任一用户场景。[输入处理][padmission] · [自动化执行][pwebhook] · [传输回放][ptransport]

## 五、本轮验证与复核

| 验证 | 实际环境与结果 | 能说明什么 |
|---|---|---|
| 自动化 POST | 真实 WorkspaceEventBus、WebhookHandler、回环 HTTP 接收端；一个 LabelAdd，两次相同请求，最终历史成功且 attempts 为 2 | 接收端登记后报错时，当前重试确能产生两次处理。没有访问第三方平台 |
| CLI 完成归属 | CLI 的 sendAndStream、真实 WebSocket 和宿主、Pi 子进程、受控回环模型。订阅后延迟发送 B，令 A 先完成；B 已被接收、B 的模型回复仍被挂起，CLI 返回 0 | 确认存在的时序窗口。退出时会话仅收到一次 complete，来自 A |
| 工具发现 | 真实 createPhanerisToolSearch、四个合成目录项；空目录查询激活 0 项，精确名字激活 3 项，重复查询新增 0 项 | 确认工具集合变化。模型没有执行其中的编辑工具；没有测量 Token 节省 |
| Worker 中断恢复 | 运行现有 verify:assistant-delegation-recovery，2 个场景通过；真实独立宿主进程、回环模型和模拟接收方。重启后再次派发被拒，Worker 请求与写操作各 1 次 | 支撑保留需求版本、分派身份和未知副作用处理；测试期间有旧缓存与规范记录差异警告，未断言所有展示投影完全一致。[工作流][precoverytest] |
| 文件跨会话生命周期 | 运行现有 session-artifacts-workflow，9 个场景通过，包含私有草稿、跨工作区复制、老格式迁移及删除会话后保留用户外部文件 | 支撑保留 Session 所有权和版本存储；该工作流没有验证窗口崩溃时未点保存的编辑缓冲。[工作流][parttest] |

[本轮复现脚本与结果摘要](phaneris-agent-design-comparison-2026-11-26-evidence.zip)。压缩包中有前三项的可重跑脚本及后两项的场景摘要。参考项目用于固定版本的源码比较；没有启动三个产品做同模型、同任务、同硬件性能竞赛。界面删留以入口及行为为依据，涉及使用习惯的判断保留为建议。

[pproduct]: ../PRODUCT.md
[ptask]: ../packages/server-core/src/assistant-tasks/service.ts#L105
[precovery]: ../packages/shared/src/durable-runtime/recovery.ts#L28
[pcoord]: ../packages/server-core/src/durable-runtime/coordinator.ts#L508
[pwebhook]: ../packages/shared/src/automations/handlers/webhook-handler.ts#L186
[pretry]: ../packages/shared/src/automations/webhook-utils.ts#L305
[pqueue]: ../packages/shared/src/automations/retry-scheduler.ts#L141
[pwebconstants]: ../packages/shared/src/automations/constants.ts#L10
[pdesktop]: ../apps/electron/src/renderer/App.tsx#L1651
[pgateway]: ../packages/messaging-gateway/src/router.ts#L85
[padmission]: ../packages/server-core/src/sessions/SessionManager.ts#L8538
[pcli]: ../apps/cli/src/index.ts#L407
[pevents]: ../packages/shared/src/protocol/dto.ts#L457
[pconsumption]: ../packages/pi-agent-server/src/input-consumption.ts
[ptransport]: ../packages/server-core/src/transport/server.ts#L512
[psearch]: ../packages/pi-agent-server/src/tool-discovery.ts#L24
[pcatalog]: ../packages/pi-agent-server/src/tool-composition.ts#L9
[pmempolicy]: ../packages/shared/src/workspaces/assistant-memory-policy.ts
[pobserve]: ../packages/server-core/src/resident-assistant/source-observation.ts#L8
[pprofile]: ../packages/server-core/src/resident-assistant/memory-derived.ts#L35
[phandoff]: ../packages/shared/src/agent/context-policy.ts#L27
[pcompact]: ../packages/pi-agent-server/src/compaction-wait.ts
[pschedule]: ../packages/pi-agent-server/src/tool-execution-scheduler.ts#L35
[pfilescope]: ../packages/server-core/src/tasks/file-scopes.ts
[preadme]: ../README.zh-CN.md
[pmodes]: ../packages/shared/src/agent/mode-types.ts#L39
[premember]: ../packages/shared/src/agent/core/permission-remember.ts
[pguarded]: ../packages/shared/src/agent/core/guarded-mode.ts#L210
[pworker]: ../packages/server-core/src/resident-assistant/worker-config.ts#L27
[pimageinput]: ../packages/server-core/src/sessions/model-image-input.ts#L9
[plarge]: ../packages/pi-agent-server/src/large-result-filter.ts
[ptrace]: ../packages/ui/src/components/trajectory/TrajectoryView.tsx#L529
[paccount]: ../packages/ui/src/components/trajectory/trajectory-context-accounting.ts#L41
[pskills]: ../packages/shared/src/skills/storage.ts#L217
[pplugins]: ../packages/shared/src/plugins/install.ts#L281
[pcaps]: ../packages/server-core/src/resident-assistant/product-capabilities.ts
[pready]: ../packages/server-core/src/assistant-tasks/ready.ts#L23
[pauto]: ../packages/server-core/src/resident-assistant/product-automations.ts
[partifact]: ../packages/shared/src/artifacts/storage.ts#L960
[pworkbench]: ../apps/electron/src/renderer/components/content-panels/ArtifactWorkbench.tsx#L21
[ppage]: ../packages/shared/src/pages/share-bundle.ts
[ppublish]: ../packages/shared/src/pages/publisher.ts
[pimage]: ../packages/server-core/src/services/image-generation.ts
[pcaptransport]: ../packages/server-core/src/transport/capabilities.ts
[pbrowser]: ../packages/shared/src/agent/browser-tool-effects.ts
[pusage]: ../packages/server-core/src/sessions/personal-usage.ts#L244
[pusagecache]: ../packages/server-core/src/sessions/SessionManager.ts#L2754
[passistantreview]: ../analysis/assistant-product-capabilities-and-intent-2026-11-26.md
[pmemstore]: ../packages/server-core/src/resident-assistant/memory-store.ts#L29
[pstage]: ../packages/server-core/src/assistant-tasks/stage.ts
[presult]: ../packages/server-core/src/resident-assistant/task-results.ts#L12
[pboard]: ../apps/electron/src/renderer/components/resident-assistant/FocusBoard.tsx#L78
[ptrim]: ../analysis/project-trim-resident-panels-2026-11-25.md
[precoverytest]: ../scripts/verification/assistant-task-recovery-workflow.ts
[pplan]: ../packages/server-core/src/tasks/publication-journal.ts
[pworkitems]: ../packages/shared/src/work-items/query.ts
[ptheme]: ../packages/shared/src/config/theme-runtime.ts
[pshiki]: ../apps/electron/src/renderer/components/shiki/ShikiCodeEditor.tsx#L66
[pmdeditor]: ../apps/electron/src/renderer/components/content-panels/MarkdownArtifactEditor.tsx#L29
[ptrimc]: ../analysis/project-trim-c-review-2026-11-25.md
[ptoc]: ../apps/electron/src/renderer/components/preview/TableOfContents.tsx#L52
[pmodelinput]: ../apps/electron/src/renderer/components/settings/SearchableModelInput.tsx#L44
[pmodelcatalog]: ../packages/shared/src/config/model-fetcher.ts
[parttest]: ../scripts/verification/session-artifacts-workflow.ts
[croot]: https://github.com/openai/codex/tree/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d
[cturn]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/app-server-protocol/src/protocol/v2/turn.rs#L331
[ccompact]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/core/src/session/async_compaction.rs#L174
[corch]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/core/src/tools/orchestrator.rs
[csearch]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/core/src/tools/handlers/tool_search.rs#L293
[cmemory]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/ext/memories/src/local/search.rs
[cparallel]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/core/src/tools/parallel.rs#L344
[cmodels]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/models-manager/src/catalog.rs
[ctrace]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/rollout-trace/src/lib.rs
[cskills]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/skills/src/name_counts.rs
[cgoal]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/ext/goal/src/runtime.rs
[cdiff]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/core/src/turn_diff_tracker.rs#L45
[cimage]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/ext/image-generation/src/artifact.rs
[capp]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/app-server/README.md
[ctheme]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/tui/src/theme_picker.rs
[broot]: https://github.com/claude-code-best/claude-code/tree/963e0013184ecc1521289a0fc7d5da4bb6e45356
[bsearch]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/packages/builtin-tools/src/tools/SearchExtraToolsTool/SearchExtraToolsTool.ts#L216
[bhook]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/src/utils/hooks/execHttpHook.ts#L202
[bcron]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/packages/builtin-tools/src/tools/ScheduleCronTool/CronCreateTool.ts#L130
[bmemory]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/src/services/SessionMemory/sessionMemory.ts
[bcompact]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/src/services/compact/autoCompact.ts#L286
[bparallel]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/src/services/tools/StreamingToolExecutor.ts#L130
[bedit]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/packages/builtin-tools/src/tools/FileEditTool/FileEditTool.ts#L283
[bmodels]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/src/utils/model/modelCapabilities.ts
[bgoal]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/src/services/goal/goalState.ts#L174
[bchannel]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/src/services/mcp/channelPermissions.ts#L170
[breview]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/packages/builtin-tools/src/tools/ReviewArtifactTool/ReviewArtifactTool.ts
[bartifact]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/packages/builtin-tools/src/tools/ArtifactTool/ArtifactTool.ts#L167
[bstats]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/src/utils/statsCache.ts#L49
[bjournal]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/packages/workflow-engine/src/engine/journal.ts#L17
[oroot]: https://github.com/can1357/oh-my-pi/tree/eb7e44566f4279bb8cc12e6b008a36db48c5ebbf
[orpc]: https://github.com/can1357/oh-my-pi/blob/eb7e44566f4279bb8cc12e6b008a36db48c5ebbf/packages/coding-agent/src/modes/rpc/rpc-mode.ts
[ocompact]: https://github.com/can1357/oh-my-pi/blob/eb7e44566f4279bb8cc12e6b008a36db48c5ebbf/packages/coding-agent/src/session/compaction-methods.ts
[oapproval]: https://github.com/can1357/oh-my-pi/blob/eb7e44566f4279bb8cc12e6b008a36db48c5ebbf/packages/coding-agent/src/tools/approval-cache.ts
[oartifact]: https://github.com/can1357/oh-my-pi/blob/eb7e44566f4279bb8cc12e6b008a36db48c5ebbf/packages/coding-agent/src/session/artifacts.ts
[oskills]: https://github.com/can1357/oh-my-pi/blob/eb7e44566f4279bb8cc12e6b008a36db48c5ebbf/packages/coding-agent/src/extensibility/skills.ts
[otask]: https://github.com/can1357/oh-my-pi/blob/eb7e44566f4279bb8cc12e6b008a36db48c5ebbf/packages/coding-agent/src/task/structured-subagent.ts
[ousage]: https://github.com/can1357/oh-my-pi/blob/eb7e44566f4279bb8cc12e6b008a36db48c5ebbf/packages/coding-agent/src/ui/overlays/panels/usage-dashboard-model.ts
[ocheckpoint]: https://github.com/can1357/oh-my-pi/blob/eb7e44566f4279bb8cc12e6b008a36db48c5ebbf/packages/coding-agent/src/tools/checkpoint.ts
[pchanged]: ../apps/electron/src/renderer/lib/file-changes.ts#L15
[pfilespanel]: ../apps/electron/src/renderer/components/content-panels/FilesPanel.tsx
[pchangedview]: ../apps/electron/src/renderer/components/content-panels/ChangedFilesView.tsx#L68
[pchat]: ../apps/electron/src/renderer/components/app-shell/ChatDisplay.tsx#L1134
[citems]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/app-server-protocol/src/protocol/v2/thread.rs#L2003
[phistory]: ../packages/server-core/src/sessions/session-history.ts
[pseed]: ../apps/electron/resources/config-defaults.json#L19

