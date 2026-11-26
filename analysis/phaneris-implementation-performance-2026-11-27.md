# Phaneris 同功能实现与性能对标

2026 年 11 月 27 日 · Phaneris 0.6.10 · 本地 main `d635a0f8`

**用户最能感知的改进，是搜索长会话里的早期消息。最容易先交付的改进，是把会话快照的逐行写入合并成批。** 两件事发生在不同阶段，前者已有浏览器对照，后者有输出逐字节一致的 A/B 原型。两项可以独立实施、独立验收。

| 优先级 | 已有功能 | 本轮观察 | 建议 |
|---|---|---|---|
| 第一组 | 会话内搜索与跳转 | 搜索近处时挂载 14 个回复正文节点，搜索早期时增至 1,200 个 | 搜索全历史，只挂载当前命中附近的回合 |
| 第一组 | 首次打开会话 | 2,400 条消息的快照准备首块，中位数从 96.35 ms 降至 6.40 ms | 先合并临时文件写入，保留协议与完整快照 |
| 第二组 | 常驻助手引用原消息 | 常规保存后，精确读取一条消息触发整份文件扫描；同版本再读扫描为零 | 为已有索引的活跃会话随写入刷新定位信息 |
| 第二组 | 按用途找工具 | 512 个合成工具上，精确名查询为 0.10 ms，中文用途查询为 16.53 ms | 按目录版本复用描述、参数和分词结果 |
| 按使用频率投入 | 个人用量统计 | 24 会话夹具中，连续重开仍需 230–280 ms | 先复用未变化会话的统计贡献 |
| 顺手简化 | 文件面板 | Browse、Artifacts 也会运行供 Changed 使用的活动推导 | 让消费数据的标签页负责计算 |
| 保留 | 并行工具执行 | 现有调度能区分不相交路径，且维持冲突请求的顺序 | 保留资源冲突语义，等队列实测说明需要再优化内部循环 |

## 版本与取证范围

Phaneris 取本机实际开发版本，领先本机记录的 origin/main 19 个提交。本轮沿用上轮的三个外部固定快照，方便把本地变化与参考实现的差异分开。Claude Code Best 专指用户指定的社区仓库。分析覆盖七条已有路径；其中五条有本轮实验，文件面板和工具执行为源码审查。上轮的精确工具名、输入完成归属和文件变更证据已经有后续提交，本报告以更新后的实现为准。[上轮分析](phaneris-agent-design-comparison-2026-11-26.md) · [Codex 61369c4e](https://github.com/openai/codex/tree/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d) · [Claude Code Best 963e0013](https://github.com/claude-code-best/claude-code/tree/963e0013184ecc1521289a0fc7d5da4bb6e45356) · [oh-my-pi eb7e4456](https://github.com/can1357/oh-my-pi/tree/eb7e44566f4279bb8cc12e6b008a36db48c5ebbf)

### 1. 搜索命中可以很远，挂载范围可以很小

聊天默认从最近 20 个展示回合开始。输入关键词后，ChatDisplay 已经在内存里算出了每个命中的回合、顺序和回合内序号。随后它使用**最早命中**扩大可见数量，再从那个位置一路渲染到会话末尾。即使用户只看一个早期结果，中间数百轮的消息卡、Markdown 正文也会进入渲染流程。现有稳定回合对象和 CSS Highlight 都值得保留，昂贵的是选取渲染区间的方式。[逻辑命中与扩页][p-search] · [渲染区间][p-window] · [回合复用][p-turns]

**实测。** 从本地 HEAD 构建生产 WebUI，使用真实 WebSocket、SessionManager 和浏览器。四个会话各含 2,400 条消息，夹具按 600 个对话轮次组织。原有工作流四次搜索早期的唯一标记，耗时 7.45–9.16 秒，四次均验证了文本高亮且进入视口。另一次对照沿用刚生成的构建，交叉安排短／长工具输出与近／远命中。表中的节点是页面内可用于高亮的回复正文容器，只计这一类 DOM 元素。[工作流][p-e2e] · [夹具][p-fixture] · [原始记录与复现脚本][evidence]

| 会话负载 | 目标 | 搜索前 → 搜索后正文节点 | 输入到高亮并经过两帧 | 搜索窗口收到的 WebSocket 数据 |
|---|---|---:|---:|---:|
| 短工具输出 | 末尾 | 14 → 14 | 105 ms | 591 B |
| 长工具输出 | 开头 | 14 → 1,200 | 8,170 ms | 853 B |
| 长工具输出 | 末尾 | 14 → 14 | 93 ms | 591 B |
| 短工具输出 | 开头 | 14 → 1,200 | 9,490 ms | 975 B |

**更合适的实现。** Claude Code Best 的虚拟消息列表把命中序号映射到消息索引。目标未挂载时先定位并挂载目标行，布局完成后再在行内定位精确位置。Phaneris 已经有第一步需要的逻辑命中信息，可以将渲染窗口从单一的“末尾往前 N 轮”改成“本次目标附近的一段”。保留全历史命中数和导航顺序，前后留出少量上下文；连续滚动、跨窗口选择文本和结束搜索后的阅读位置都需要同一套滚动锚点。只缓存关键词小写文本仍会挂载这 1,200 个正文容器。[Claude Code Best 搜索导航][b-search-ui] · [本地高亮与滚动][p-highlight]

**验收。** 用同一会话命中开头、中间、末尾以及同轮内多个位置，逐个核对总数、上一个／下一个、折叠提示和跨 Markdown 节点高亮。记录目标进入视口的耗时及挂载数量。随着命中离末尾越来越远，挂载数量应维持在窗口预算内。此次对照没有分解 React 提交、布局和 Markdown 各占的毫秒数，也没有测量窗口化方案能达到的最终耗时。

### 2. 打开完整会话，先减少消息之间的 I/O 等待

桌面／Web 共用的 API 在服务端支持时走带租约的分块快照。服务端先同步捕获头和每条消息的编码行，再创建私有临时文件。当前对每一行执行一次带等待的 `writeFile`，完成后才返回首块。客户端按偏移拉取、校验完整性并一次发布完整 Session。这里已经有分块传输、背压和旧端回退；只调大网络块无法消除服务端的逐行等待。[API 接线][p-api] · [快照生产][p-lease] · [客户端组装][p-client]

**局部 A/B。** 在真实 SessionReadStore 的临时副本中只替换写文件循环，在约 256 KiB 处合并已捕获的完整行，超长单行可以单独写出。原实现和候选各预热一次，随后交替先后顺序，各测八次。输入相同，所有结果的 1,472,789 个字节及 SHA-256 均一致。计时从调用 start 到拿到第一块，包含捕获、编码、文件准备以及首块读取。[基准源码与逐次样本][evidence]

| 2,400 条消息 | 原实现 | 合并写原型 |
|---|---:|---:|
| 首块准备中位数 | 96.35 ms | 6.40 ms |
| 八次观测范围 | 84.30–108.85 ms | 5.46–8.90 ms |

本地持久化队列本来就在合并写入，但队列写的是要跨崩溃保存的正式记录。快照传输写的是可丢弃的私有文件。可借用缓冲思路，分别保留各自的提交、取消和关闭约定。Claude Code Best 的按文件批量排空也提供了短实现，其队列超限时会丢弃旧项并兑现对应 Promise，这个策略不适用于 Phaneris 的完整会话传输。[本地持久化批写][p-persist] · [Claude Code Best 批写及队列上限][b-writer]

**投入边界。** 这项改动对当前夹具节省约 90 ms 的服务端准备时间。首次打开的四组端到端结果仍是 463–1,277 ms。短／长工具输出分别收到约 2.24／3.94 MB 的 WebSocket 数据，包含窗口内全部入站帧。若后续要继续降低首开传输量，可借鉴 Codex 的首个 turns 页面及游标。其旧式 rollout 路径即使按页返回，也可能每次重建全部回合；这提醒我们分别记录首屏字节数、服务端读取字节数和 CPU。现阶段先合并写入。放行时补测大于批阈值的单条消息、中途断开、关闭临时文件、含多字节字符与快照引用的完整回读。[Codex 分页协议][c-pages] · [Codex 两种历史路径][c-history] · [本地端到端记录][evidence]

### 3. 保存与引用原文之间，已有的定位信息可以复用

常规保存经 SessionManager、SessionProductRepository 进入延迟写队列。队列会合并密集请求，真正写入时遍历可持久化消息、编码快照、分批写、同步并原子替换。另一条同步写入口 `writeSessionJsonl` 已经用编码行登记消息 ID、UTF-8 字节位置、长度和摘要。常规队列没有做同样的登记。SourceReader 第一次读取新版本时，需要重新建立索引；未被预热时，这条重建路径在调用线程同步扫描。助手也有 worker 预热路径，能移开扫描的执行位置。[保存入口][p-product] · [队列][p-persist] · [同步写入的索引登记][p-jsonl] · [两条建索引路径][p-reader]

**实测。** 在独立工作区用真实队列保存 2,400 条消息，读最后一条。第一次为了建索引扫描 1,473,281 B；再读相同消息，索引扫描为 0 B。追加一条后再次保存，第一次读取重新扫描 1,473,358 B，解码计数增量为 2,403，其中包含文件头、2,401 条记录和一次目标读取。同版本第二次读取再次为零扫描。热读仍会读取并验证目标行。这个实验覆盖未预热的精确读取，不代表每次助手引用都会阻塞主线程。[SourceReader 计数与校验][p-reader] · [原始计数][evidence]

**建议。** 优先覆盖已有引用索引、近期还会读的会话。队列编码每行时保留该行的定位信息，替换成功且确认文件仍属该代后才发布索引。保留进程内 16 MiB 的估算预算、索引缺失时重建、外部修改失效、目标原文摘要复核。行内字符数不能充当 UTF-8 偏移。定位条目还可以保存原有序号，避免 `describe/read` 已按 ID 找到条目后再用 `indexOf` 扫一遍。开启这一优化前，分别测量有引用和无引用工作负载的写入 CPU；所有会话每次保存都新增逐行哈希，会把成本转嫁给纯聊天用户。[缓存预算与签名][p-source-index] · [现行读与游标][p-reader]

**为什么先不换整套存储。** Codex 用写入任务处理 AddItems、Persist 和 Flush。oh-my-pi 在当前文件状态一致时追加，遇到分歧、所有权变化或需重写时退回完整重写，并区分排队与后端确认。Phaneris 的首行还存着消息数、预览及最后消息信息，历史消息有可编辑字段，元数据提交还要保留外部编辑、核对旧文件身份。直接追加一行解决不了这些约定。写时复用定位信息能在现有文件格式内单独验证。[Codex 写入任务][c-writer] · [oh-my-pi 追加与回退][o-write] · [Phaneris 会话头][p-header] · [元数据单独提交][p-patch]

### 4. 工具的描述变化得少，按用途查询时却反复分词

精确名已经有独立分支。按中文或混合用途查询时，每个候选仍会拼接描述、参数 JSON、命名空间与别名，规范化后经 Intl.Segmenter 分词、建 Set，再按得分和目录顺序排序。目录来自 SDK，是否可用及是否激活还会变化。真实接线的 availability 回调在代理定义里按名字查找；基准用的是合成 SDK 目录和默认状态回调，未计真实连接查询与模型延迟。[发现实现][p-tools] · [注册与状态查询][p-tool-loader]

| 合成目录大小 | 完整名字，中位数 | 中文用途，中位数 |
|---:|---:|---:|
| 32 | 0.021 ms | 1.31 ms |
| 128 | 0.039 ms | 3.40 ms |
| 512 | 0.099 ms | 16.53 ms |

每组预热两种查询，随后各重复 12 次。所有用途查询均命中整个合成目录，因此包含排序和分页开销。两列比较的是不同查询路径，不能把差值直接计作缓存收益。[实验脚本与样本][evidence]

**建议。** 把已规范化文本、文档词集合和目录顺序放到工具目录这一层；查询时只分查询词，复用原权重、排序与分页。精确名与空目录继续走短路径。状态和激活集合仍以当次查询为准。Phaneris 已经在代理定义真实变化时才替换集合并安排重建会话，可用作该部分索引的失效位置，同时覆盖 SDK 工具和命名空间的变化。Codex 的 handler 区分可复用与动态来源，按需构建搜索索引；Claude Code Best 的描述缓存按排序后的工具名称集合失效。后者写法短，但同名工具只改描述或参数时，Phaneris 也须重建相应条目。验收逐项比较变更前后的名称、顺序、总数、分页、中文结果和新激活集合。[Phaneris 定义同步][p-sync] · [Codex 来源匹配][c-search-cache] · [Codex 按需建索引][c-index] · [Claude Code Best 描述缓存][b-tool-cache]

### 5. 个人用量统计，复用已核算的会话比扩大并行读取更合适

设置页请求一次汇总。宿主合并同时进行的请求，完成后清除 Promise。下一次打开重新枚举本地会话，读取工作区用量账本，为每个会话读取 JSONL 与决策事件，再计算全期和近 30 天结果。代码还处理分支继承、未派发请求、缺价、缺计量及损坏行。缓存层需要保留这些口径。[设置入口][p-usage-ui] · [请求合并][p-usage-owner] · [读取与合并][p-usage]

真实 SessionManager 上的 24 个会话共有 23,170,630 B，报告识别 14,800 个请求，完整性标记正常。首次读取 339 ms，连续五次读取中位数 248 ms。另一组 6 会话的隔离实验使用空账本和空决策回调，连续五次得到相同报告，每次各调用一次工作区账本回调、六次会话决策回调。这里的首次指应用级首次，操作系统文件缓存未清空。[宿主测量入口][p-usage-bench] · [原始结果][evidence]

Claude Code Best 缓存截至昨天的统计，当天另算。oh-my-pi 对文件身份、大小、修改时间与解析状态做匹配，相符就跳过，必要时从记录偏移继续或重建。其活动视图还有先读缓存、随后同步的实现。**对 Phaneris，最值得借鉴的是按输入修订判断哪些会话需要重新核算。** 旧会话导入、事后补记价格和审批结论可能改变历史日期，只按日期冻结会出错。[Claude Code Best 日期合并][b-usage] · [oh-my-pi 文件增量核算][o-stats] · [oh-my-pi 活动查询][o-activity]

可以先做进程内复用。每个会话按正文代次、账本与决策数据的有效修订、统计口径版本保存可合并的贡献。遇到删除移除贡献，遇到不完整输入允许重试。跨午夜或本地时区变化重新计算日期窗口。用量总数可以累加，整份报告的 P50/P95 却不能用各会话分位数求平均，须保留能重算现有精确结果的数据。若账本暂时没有廉价且可靠的修订信号，优先只缓存正文解析结果，继续读取账本和决策；首次遍历仍保留原路径。验收用完整重算结果逐字段比对旧日期补记、分支、删除、跨日及未计量样本。[本地分位数、缺失值和时间窗][p-aggregate]

### 6. 文件面板的计算所有者可以更清楚

FilesPanel 在选择标签页前就调用 `useSessionActivities` 和 `collectFileChangesFromActivities`，还按会话对象计算附件列表。结果分别只给 Changed 和 Browse 消费。正常 Browse／Artifacts 挂载且已有消息时，仍可能因消息数组变更重新遍历活动；`useMemo` 能跨相同依赖的渲染复用。Changed 的服务端净变更 RPC 已有标签页守卫。这里值得省的是前端派生计算。[面板接线][p-files] · [活动推导][p-activities] · [活动转文件变更][p-changes]

让 Changed 子组件持有活动推导，Browse 子组件持有附件推导，保留延迟加载、标签切换、聚焦请求及选中项。若输入满足不可变数组约定，Changed 还能复用聊天已有的按消息集合缓存的分组函数。Codex 的 TurnDiffTracker 对回合内路径的基线、当前版本和已渲染 diff 分别建表；Phaneris 还需核对**眼下磁盘上的内容**与会话证据是否一致，所以这份 UI 缓存只能复用历史活动，不能让磁盘校验失效。此项尚无独立计时，适合在编辑面板时一并处理。验收一边流式输出、一边停在 Browse，再切 Changed，对比派生调用次数、条目顺序、活动详情与外部改动后的状态。[本地分组缓存][p-turns] · [本地净变更核对][p-net] · [Codex 差异跟踪][c-diff]

### 7. 工具并发，保留 Phaneris 的路径粒度

三个参考有三种写法。Codex 根据工具能否并发取得共享或独占锁；Claude Code Best 根据解析后的参数判断是否可并发，并检查正在执行的工具；oh-my-pi 按准备后的参数解析 shared／exclusive，把任务接在上一个独占操作及有关共享任务之后。它们都让“哪些操作必须等前一个完成”出现在执行入口。[Codex 调度][c-parallel] · [Claude Code Best 调度][b-parallel] · [oh-my-pi 调度][o-parallel]

Phaneris 还区分具体资源。同一路径或父子路径的冲突操作按序，不相干文件可以并进；遇到未知作用域会设置会话屏障。排队时先登记资源，审批后的参数会再计算目标。此前尚未就绪、且与后续请求冲突的任务也能挡住后者。若统一成共享／独占两类，不相关写入也可能排队。现有实现里真正可疑的成本是 `drain` 为等待项反复复制 running 集合和前面的队列再查冲突。本次没有观察到真实队列深度或等待耗时，优先保留现状。如果出现长队列，再用迭代替换临时数组，逐项验证开始顺序、取消和不同路径的重叠执行。[资源判定与队列][p-scheduler] · [审批与执行边界][p-preflight]

## 建议的实施顺序

1. **先交付快照批写。** 边界只在一个私有写入循环，已有可复跑的候选基准。分别记录首块准备与端到端首开，两条指标各自验收。
2. **把搜索窗口作为独立改动。** 这是用户等待最长的一项。先固定导航、可见性与滚动恢复断言，再改挂载策略。它不依赖服务端分页。
3. **把索引放在知道数据何时变化的一层。** 原文定位归会话写入端，工具描述归工具目录。二者需要的版本和生命周期不同，分别实现和核算收益。
4. **统计缓存和面板简化按实际频率安排。** 前者用全量重算逐字段对账，后者用标签页切换和调用次数验收。现有数据不足以支持更换会话格式、重写 SessionManager 或替换并发调度器。

**取证条件。** Windows x64、i5-1340P、Bun 1.4.4、Node 24.15.0。浏览器使用生产 WebUI 与本地服务，数据为可重复生成的离线夹具。两次浏览器工作流均通过。只有快照批写做了候选实现 A/B，三个外部项目只做固定版本源码比较。时间不能外推到其他机器、真实供应商推理或四个产品的整体速度。复现命令、全量原始样本及核对方式见随附证据包。[下载证据][evidence]

[evidence]: phaneris-implementation-performance-2026-11-27-evidence.zip
[p-search]: ../apps/electron/src/renderer/components/app-shell/ChatDisplay.tsx#L545
[p-window]: ../apps/electron/src/renderer/components/app-shell/ChatDisplay.tsx#L1128
[p-highlight]: ../apps/electron/src/renderer/components/app-shell/ChatDisplay.tsx#L638
[p-turns]: ../packages/ui/src/components/chat/turn-utils.ts#L478
[p-e2e]: ../scripts/performance/run.ts#L142
[p-fixture]: ../scripts/performance/fixtures.ts#L47
[p-api]: ../apps/electron/src/transport/build-api.ts#L54
[p-lease]: ../packages/server-core/src/handlers/rpc/session-read-store.ts#L27
[p-client]: ../packages/server-core/src/transport/session-read-client.ts#L12
[p-product]: ../packages/server-core/src/sessions/product-repository.ts#L13
[p-persist]: ../packages/shared/src/sessions/persistence-queue.ts#L276
[p-jsonl]: ../packages/shared/src/sessions/jsonl.ts#L169
[p-reader]: ../packages/server-core/src/context/source-reader.ts#L22
[p-source-index]: ../packages/shared/src/sessions/source-index.ts#L8
[p-header]: ../packages/shared/src/sessions/jsonl.ts#L198
[p-patch]: ../packages/shared/src/sessions/persistence-queue.ts#L152
[p-tools]: ../packages/pi-agent-server/src/tool-discovery.ts#L26
[p-tool-loader]: ../packages/pi-agent-server/src/phaneris-resource-loader.ts#L81
[p-sync]: ../packages/pi-agent-server/src/index.ts#L1958
[p-usage-ui]: ../apps/electron/src/renderer/pages/settings/PersonalUsageSection.tsx#L368
[p-usage-owner]: ../packages/server-core/src/sessions/SessionManager.ts#L2758
[p-usage]: ../packages/server-core/src/sessions/personal-usage.ts#L244
[p-aggregate]: ../packages/server-core/src/sessions/personal-usage.ts#L110
[p-usage-bench]: ../scripts/performance/server.ts#L169
[p-files]: ../apps/electron/src/renderer/components/content-panels/FilesPanel.tsx#L61
[p-activities]: ../apps/electron/src/renderer/lib/use-session-activities.ts#L18
[p-changes]: ../apps/electron/src/renderer/lib/file-changes.ts#L15
[p-net]: ../packages/server-core/src/sessions/file-net-changes.ts#L6
[p-scheduler]: ../packages/pi-agent-server/src/tool-execution-scheduler.ts#L69
[p-preflight]: ../packages/pi-agent-server/src/index.ts#L1240
[c-pages]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/app-server-protocol/src/protocol/v2/thread.rs#L449
[c-history]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/app-server/src/request_processors/thread_processor.rs#L3456
[c-writer]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/rollout/src/recorder.rs#L1073
[c-index]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/core/src/tools/handlers/tool_search.rs#L363
[c-search-cache]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/core/src/tools/handlers/tool_search.rs#L93
[c-diff]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/core/src/turn_diff_tracker.rs#L45
[c-parallel]: https://github.com/openai/codex/blob/61369c4e95c37ebd3a8cbe8437e3c060d132bc5d/codex-rs/core/src/tools/parallel.rs#L344
[b-search-ui]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/src/components/VirtualMessageList.tsx#L489
[b-writer]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/src/utils/sessionStorage.ts#L613
[b-tool-cache]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/packages/builtin-tools/src/tools/SearchExtraToolsTool/SearchExtraToolsTool.ts#L67
[b-usage]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/src/utils/stats.ts#L654
[b-parallel]: https://github.com/claude-code-best/claude-code/blob/963e0013184ecc1521289a0fc7d5da4bb6e45356/src/services/tools/StreamingToolExecutor.ts#L132
[o-write]: https://github.com/can1357/oh-my-pi/blob/eb7e44566f4279bb8cc12e6b008a36db48c5ebbf/packages/coding-agent/src/session/session-manager.ts#L2047
[o-stats]: https://github.com/can1357/oh-my-pi/blob/eb7e44566f4279bb8cc12e6b008a36db48c5ebbf/packages/stats/src/aggregator.ts#L383
[o-activity]: https://github.com/can1357/oh-my-pi/blob/eb7e44566f4279bb8cc12e6b008a36db48c5ebbf/packages/coding-agent/src/stats/activity-worker.ts#L45
[o-parallel]: https://github.com/can1357/oh-my-pi/blob/eb7e44566f4279bb8cc12e6b008a36db48c5ebbf/packages/agent/src/agent-loop.ts#L4040
