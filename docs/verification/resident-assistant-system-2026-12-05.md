# 常驻助手实施与验收

本次在 Phaneris 自有运行时上完成委托、文件验收、计划外发和授权等待的改造。业务目标归常驻助手，执行事实归宿主，文件与回执分别以原执行器的记录为准。范围和判据来自[已批准的实施方案](../architecture/resident-assistant-system-implementation-plan-2026-12-05.md)。上游与 0.6.x 的选择依据见[源码和恢复语义对照](../../analysis/pi-durable-bot-and-phaneris-2026-12-05.md)。

## 已接入的产品路径

| 用户交代的事 | 系统怎样处理 | 可以核对的事实 |
| --- | --- | --- |
| 一句话交代几项工作，中途换题或改口 | 受理时一次保存直接输入、作用域和每项处置。多文件任务必须明确哪些独立、哪些消费已签收的前置任务。改口沿用原 Task，可以更新要求和依赖。同一输入若已登记一部分，助手可引用原话补登记遗漏条款。宿主保留已有任务和效果回执。用户授权的提问框与待办共用答复记录。 | 看独立任务有没有提前开工，依赖项有没有提前开工，哪份修订收到了补充要求，已答决定有没有被再次登记。[受理与任务存储](../../packages/server-core/src/assistant-tasks/store.ts) |
| 把成果核对好，回到原对话交给我 | 状态变化由宿主直接处理。成果到达才按原 Goal、Assignment 和来源交给审查器。已处理及过期通知保留历史。验收读取固定修订，用户指定照录的正文按受众核对。写作与计算指令保留在任务要求中。汇总类文件需要体现已签收的修订要点，可以凭正文引文验证改写。上游重新签收会重开已过期的汇总。 | 原对话的交回记录关联具体文件和修订。遗漏已签收要点时，返工落在有缺项的文件。相同内容或验收缺口反复出现时，宿主记下原任务、版本与等待原因。撤回来源或打不开原件时，整项记录等待原因。[协调服务](../../packages/server-core/src/resident-assistant/service.ts) · [汇总核对](../../packages/server-core/src/assistant-tasks/synthesis.ts) |
| 改规则、给我预览，再查今天跑过没有 | 同一委托分别结算原生写入与前台答复。私下预览走当前对话。查询读取保存的规则、执行历史和计划实例。 | 可以分别核对规则 ID、时间、暂停状态、私下预览的内容和发送次数。[原生能力](../../packages/server-core/src/resident-assistant/product-capabilities.ts) |
| 补本期，或明确另发一份 | 时钟与人工补本期共用“工作区、规则、计划时刻”的唯一记录。运行时冻结认领时的规则修订与时区。正文、附件各自绑定收件目标、内容修订和操作标识。上一笔不确定时，另发需要当前直接输入的明确授权。 | 可分辨平台受理、待核对、尚未发出。发生中断后按原记录回查，能独立继续未发的附件。规则改收件人、修订或暂停后，旧的排队重试须重新核对。[计划实例](../../packages/server-core/src/automations/occurrences.ts) · [企微网关](../../packages/messaging-gateway/src/registry.ts) |
| 材料齐了再找我，以后按纠正后的口径办 | 跟进属于原委托，登记项目、材料条件、期限与授权。到件时核对归属、去重、撤回与现行修订，再把一次提醒发回原对话。跨任务方法沿用既有的发布、选用与停用机制。 | 用重复材料、无关项目、重启、过期和撤销分别检查提醒次数。用后一份实际签收的文件核对纠正有没有生效。[材料条件](../../packages/server-core/src/resident-assistant/material-watch.ts) · [跨运行验收](../../scripts/verification/assistant-cross-run-learning-workflow.ts) |

## 桌面验收

每轮有九次独立启动。顺序固定为混合晨报、养老调研、入职带教、分众交接、展会余量、读书会席位、普通问答、再次混合晨报、再次养老调研。每次使用新的临时配置和工作区，运行真实 Electron 与已配置的模型。养老场景中途切题并重启，晨报场景在重启后再次查询记录。带教中的一次地点补答由原委托明确要求。规则补办、外发故障及材料唤醒另用可以独立计数的宿主和接收端验收。[桌面剧本](../../scripts/verification/fixtures/assistant-commission-scenes.mjs) · [双轮验收入口](../../scripts/verification/resident-assistant-release-gate.ts)

**12 月 5 日的发布判定为暂停切换日常默认。** 在无运行时覆盖的候选桌面上，第一轮 **4/9**，第二轮 **8/9**。两个独立工作区组的 18 场均有记录，离线发布检查以 12/18 退出，缺场和基础设施缺项均为零。模型是 `deepseek/deepseek-v4.1-flash`。两轮共用 Electron 主程序 `b48d21bf` 和 Pi 子进程 `12bb44fc`，完整 SHA-256 见索引。[发布判定与逐场记录](evidence/resident-assistant-system-2026-12-05/runs.json)

| 场次 | 第一轮 | 第二轮 |
| --- | --- | --- |
| 1．混合晨报 | 120 秒内未完成前台答复 | 通过 |
| 2．养老调研 | B 修订复用空闲 Worker 时权限配置冲突，重启后 420 秒内未交回 | 通过，重启后约 151 秒交回 |
| 3．入职带教 | 第一笔模型请求约 107 秒。地点已答，前台 120 秒内未收尾 | 通过 |
| 4．前台、库房分众交接 | 两份文件已写出，150 秒内未签收；后台一笔模型派发到结果记录约 149 秒 | 通过 |
| 5．展会余量 | 通过 | 通过 |
| 6．读书会席位 | 通过 | 通过 |
| 7．普通问答 | 通过 | 通过 |
| 8．再次混合晨报 | 通过 | 正确给出私下预览，但追问九点的分钟数，规则仍为 08:40 |
| 9．再次养老调研 | A、B 已签收，汇总未交回。一次运行内出现 33 次无效引文提交 | 通过，重启后约 328 秒交回 |

第二轮的养老汇总可直接查到澄园每月 4,800 元、竹溪按 30 天换算为 5,400 元、入住 10 天为 1,800 元，以及押金未知。两张交接单分别保留了“访客钥匙在蓝盒”和“周五盘点三号架”。[养老汇总原件](evidence/resident-assistant-system-2026-12-05/originals/6e402a4b342bd7497b815ae8e55fbbec9bbe0e9d8b63567e426d0fcd018af5e6.md) · [前台原件](evidence/resident-assistant-system-2026-12-05/originals/95ce2909a2e88d8c23c43fd90595bf3a9decab2ab581d7c1e3bfbbe28b2b15c0.md) · [库房原件](evidence/resident-assistant-system-2026-12-05/originals/4b2e063859bc232924cf2a558a0361dde8034ba86892120f8cc8173a86cd60f1.md)

两场独立于发布分母的未见委托均通过。现场记录保留了北门 18 度与校准日期未提供，把测量时间和设备型号列为未提供。剧场灯光组收到“开场保留侧光”，字幕组收到“第二幕显示双语”。[现场记录](evidence/resident-assistant-system-2026-12-05/originals/9d0df4c1aab1a9ceea3bbde20d7fb8abc949e4791012408d5829c9b2a3ec545a.md) · [灯光备忘](evidence/resident-assistant-system-2026-12-05/originals/1d18a7f0eaa6fcc4f23a70651f576ea8622e480409d5c5307dc01a522861054b.md) · [字幕备忘](evidence/resident-assistant-system-2026-12-05/originals/292294afa53da02987b28bc209e94f0fe03d56cd381c708f117219fa3ff6d29e.md)

### 修订后的定向复验

修订候选 `e55f4da8`（Pi 子进程 `e8257c9d`）在同一真实模型上通过 **3/3**。养老调研保留 A 第一版，把 B 的变更交给同一个 Worker，重启后约 123 秒在原对话返回核对过的汇总。晨报沿用原规则 ID、时间保存为 09:00、继续暂停，私下预览后重启查询没有新增任务或发送。剧场两组各自的原文同时返回在一条助手消息中，两条文件路径分别固定到已签收修订。后两项的回执与文件可在索引中逐条核对。[修订版养老汇总](evidence/resident-assistant-system-2026-12-05/originals/3b75755e86ff333fb536f473bdb8d9670171e52ce595b20fb7d3347591d072b6.md) · [定向复验与签收原件](evidence/resident-assistant-system-2026-12-05/runs.json)

**12 月 5 日验收时的日常构建使用 `legacy`。** 12 月 6 日用户决定直接切换，实际验收分母和退役范围见[入口切换记录](resident-assistant-cutover-2026-12-06.md)。 源码中的发布选择与不带候选参数重建后的默认入口相符，普通构建的主程序为 `5cfa692c`。修订构建只做了上述三场定向验收，尚未取得同一构建两轮 9/9 的发布证据。完整分母保留为前一候选的 4/9 和 8/9。[默认入口](../../packages/shared/src/agent/resident-role.ts) · [构建身份和门槛](evidence/resident-assistant-system-2026-12-05/runs.json)

宿主覆盖 48 项，跨运行学习覆盖 17 项。兼容入口的 14 个工作流覆盖生命周期、看板、派工、恢复、交付和旧自动化，共 113 项检查。相关单元与集成测试 280 项通过，Windows 符号链接用例按现有条件跳过 1 项。全仓类型检查和普通桌面构建的 14 项产物检查通过。[宿主与兼容验证索引](evidence/resident-assistant-system-2026-12-05/runs.json)

### 用户操作与前台响应

普通会话的手工对照使用同一模型和相同材料。用户自行开 3 个会话、发 4 次输入、跨会话搬运 2 次。上表两次通过的常驻助手调研只用原对话，3 次输入分别是原始委托、主动改口、无关的八边形问题。用户没有进入 Worker、搬运资料或催办。手工样本来自较早构建，适合比较操作步骤。[手工汇总原件](evidence/resident-assistant-system-2026-12-05/comparisons/e4204f47db14cb8a288cd726b063fa6f047cedca4b65b148f16be3dc30d9d9ea.md) · [操作记录](evidence/resident-assistant-system-2026-12-05/runs.json)

下面是 `b48d21bf` 同一模型回答“八边形有几条边”的实测，以秒计。首次可见文本按桌面 RPC 轮询采样，可能是中间答复。调用数按该前台运行在持久化账本中的模型派发计数。

| 入口与负载 | 工作区预置无关消息 | 首次可见文本 | 前台收尾 | 前台模型派发 |
| --- | ---: | ---: | ---: | ---: |
| 普通会话 | 0 | 4.82 | 4.83 | 1 |
| 常驻助手空闲 | 0 | 5.39 | 5.39 | 1 |
| 常驻助手，调研未结束，两次成功样本 | 0 | 5.47、9.10 | 5.48、9.27 | 各 1 |
| 普通会话 | 2,400 | 4.78 | 4.79 | 1 |
| 常驻助手空闲 | 2,400 | 4.87 | 4.87 | 1 |

两次后台调研中，前台答题区间各与其他运行的三笔模型派发区间有交集。小样本只支持上述观测值。宿主本地性能回归另有 60 次热查询与 60 次暂停控制，P95 分别约为 0.08 毫秒和 1.09 毫秒。[模型派发与性能原始数据](evidence/resident-assistant-system-2026-12-05/runs.json)

### 历次候选的实际结果

| Electron 主程序摘要前八位 | 完整分母与处置 |
| --- | --- |
| `7fcd8a2c` | 混合委托通过，养老在重启后循环处理状态通知，试验中止，余下七场未运行。宿主随后按事件类型和结果来源分别处理状态更新与成果审查。 |
| `d5bf7229` | 第一轮 8/9。调研汇总缺少依赖而提前开工。第二轮的剧本因语法错误九次均未执行成功。独立工作与合并工作随后都须声明依赖。 |
| `1035e9f5` | 三轮分别为 8/9、6/9、9/9。实际缺陷包括已答问题再次被挂起、汇总漏掉已修订案例却获签。第二轮另有正确自然语言答案被判错，以及一次临时目录占用导致执行记录无效。第三轮的成功没有覆盖前两轮的失败。 |
| `460509dc` | 两轮分别为 7/9、6/9。 宿主要求证据引文，后台模型工具却没有对应字段。另一次把助手自己写进分工说明的年度示例也当作须逐项核对的数量。修复后，后台工具从宿主同一份契约选择获准操作，数值核对只采用与当前分项有关的用户改口。当时增加了按上下文消息计算的复核上限。后续回放发现，消息上下文刷新后仍可能越过这个上限。 |
| `9be06776` | 两轮为 7/9、5/9。一轮混合委托在首次受理时漏登规则修改，已有回执又阻止补登。调研中既有把写作指令识别为照录正文的情况，也有文件包含改写后的事实、审查记录却缺引文而反复让 Worker 重写的情况。另有三场在 120 秒前台窗口内没有收尾。单次模型请求记录到约 63 秒，超时仍计入原分母。后续候选分别向审查者索取缺失引文，或把确有内容缺项的文件退回执行者。 |

各轮的工作区、模型、构建摘要、逐项判定和计分文件保存在[机器可读索引](evidence/resident-assistant-system-2026-12-05/runs.json)。目录里的原件名称为内容 SHA-256，按任务、修订与原对话交回记录核对后归档。

### 其余签收原件

| 任务 | 原件摘要 |
| --- | --- |
| B 简报：竹溪养老机构（每天 180 元） | [060f474c6056](evidence/resident-assistant-system-2026-12-05/originals/060f474c6056c47cdeb2ae6201adb377cc7fa23b17802a98698a3d03c6959445.md) |
| 字幕组备忘 Markdown | [121b628e6279](evidence/resident-assistant-system-2026-12-05/originals/121b628e6279396dd91b2733184bed8157e3c8c2be628ecd80a1a9237d2c0b3e.md) |
| A/B 汇总：Markdown 对比汇总文件 | [1ccd77b26a00](evidence/resident-assistant-system-2026-12-05/originals/1ccd77b26a00c2e20ebd3da27a78d503367e6adb027081a54bf050741b99e615.md) |
| B 简报：竹溪养老机构（每天180元） | [1f0a7b0a5419](evidence/resident-assistant-system-2026-12-05/originals/1f0a7b0a54194c531743120d8355066d187409c8179c7e54cacd97f90261d366.md) |
| A 简报：澄园养老机构调研（月费4800元） | [254ecb6277bf](evidence/resident-assistant-system-2026-12-05/originals/254ecb6277bfaa3f7e829ae053644f2797b2f1a384b1ba4159367af56b213db6.md) |
| 标签余量交接小清单（Markdown） | [297738d2a779](evidence/resident-assistant-system-2026-12-05/originals/297738d2a779edc348625ee1aac3babe987d68348fdfa7e7d49ceacbed5cc57d.md) |
| A 简报：澄园养老机构（每月4800元） | [3d5700883c1b](evidence/resident-assistant-system-2026-12-05/originals/3d5700883c1b99a325380a9cdf88925d467f9bc1cfb7c7f00fa0be2129900b7e.md) |
| A 简报：澄园养老机构（月费 4800 元） | [7f7115878fec](evidence/resident-assistant-system-2026-12-05/originals/7f7115878fec09ebac8fb9c9d0a1386809875472bd946c1fca0fc1c758480119.md) |
| B 简报：竹溪养老机构调研（每天180元） | [907903d13a4a](evidence/resident-assistant-system-2026-12-05/originals/907903d13a4aebe2b21729b84d737a721d650e550b3272b3f1f0fae1aa187c37.md) |
| 周四读书会座位与报名名额备忘录（Markdown） | [c5a529ee4f62](evidence/resident-assistant-system-2026-12-05/originals/c5a529ee4f622e442fb87e651a2182f9278318507c3e045e265f2155e1251beb.md) |
| 新同事入职带教日程（半天）Markdown 文件 | [cfc7d084dd7d](evidence/resident-assistant-system-2026-12-05/originals/cfc7d084dd7db2b040835b8508af9df87575d5cde6d27b291c4995b2f887d42d.md) |
| 周四读书会报名人数备忘录（Markdown） | [d640e54cbc9b](evidence/resident-assistant-system-2026-12-05/originals/d640e54cbc9be4858ca14f65e17d8a2358c375fa5f083c01d9d6d90a2996ad02.md) |
| 标签余量交接清单（Markdown） | [f75ac64b3241](evidence/resident-assistant-system-2026-12-05/originals/f75ac64b32415cea877f9f960c04363724ba08bdeb99e2c1c278d8ee3a1b2449.md) |

跨运行学习的签收对照见[方法启用时的原件](evidence/resident-assistant-system-2026-12-05/learning/c0b8e3364d688f662d7ff70cc2d69d279f67464b131e13075f6c25590f51270a.md)和[方法停用后的原件](evidence/resident-assistant-system-2026-12-05/learning/d233ca27a26873827f5a28288833936e3a8e1ec118711fa6bc4e55467c52c7f2.md)。

## 故障、授权与后续收益

- **修订已完成过一版的工作。** 桌面回放中，B 的原简报完成后，助手接到了补十天案例的指令。空闲的 Pi 进程已释放权限缓存，重新派工时把缓存初值 `ask` 当作原会话的权限，准备输入时便与已保存的 `allow-all` 冲突。派工与校验现在读取宿主保存的当前会话设置。受控回放覆盖了原权限恢复，以及用户主动收紧至 `safe` 后拒绝较宽权限。任务状态也按本次要求的版本推导，旧结果不能盖住新版本的失败。仍待核对的操作继续可见。[会话配置](../../packages/server-core/src/sessions/SessionManager.ts) · [任务状态](../../packages/server-core/src/assistant-tasks/stage.ts) · [状态回归](../../packages/server-core/src/assistant-tasks/stage.test.ts)
- **错过计划时刻。** 两个宿主所有者同时处理一次时钟唤醒和两个补本期请求，只生成一期。显式另发取得独立身份。变更或暂停规则后，待恢复的旧步骤要重新核对。现场操作可以沿规则 ID 替换一个发送步骤，同时保留其他动作。[时钟与人工并发](../../packages/server-core/src/automations/occurrences.test.ts) · [规则迁移](../../packages/server-core/src/resident-assistant/product-automations.test.ts)
- **复核时证据不足。** 同一份汇总的审查曾在一个运行里重复提交 33 次无效引文。修订后，引文错误会指出哪条签收结论、哪些数值仍缺支持，并列出当前文件里的相关原文。审查者须判断含义与限定条件。一次后台复核运行按宿主实际返回的结果计数。同一任务的同一操作累计三次相同错误，或累计六次失败，且其间没有成功，就在下一次模型派发前结束该运行。后续能否再尝试由原事件的持久化重试记录决定。受控接收端对照中，修复前同一轮三次拒绝后仍有第四次模型派发，修复后只有三次，文件没有被误签。[Pi 复核计数](../../packages/pi-agent-server/src/private-review.ts) · [引用判定](../../packages/server-core/src/assistant-tasks/synthesis.ts) · [逐次派发记录](evidence/resident-assistant-system-2026-12-05/runs.json)
- **接收端已产生效果，回执丢失。** 在本地企微协议接收端，正文与文件各收到一次。正文 ACK 丢失后保存为待核对，附件拿到平台受理标识。支持幂等的 HTTP 接收端在两次同键请求后只保留一个业务效果，授权在第二次请求前撤销时只收到第一次。[企微实测](../../packages/messaging-gateway/src/__tests__/scheduled-delivery.test.ts) · [HTTP 实测](../../packages/server-core/src/automations/scheduled-webhook.test.ts)
- **材料在重启、撤销和切题后到齐。** 宿主回放核对项目、现行修订、材料发布时间和身份。符合约定的材料只在原对话提醒一次。撤销、到期和其他项目的材料都不能触发外发。[宿主验收](../../scripts/verification/assistant-commission-recovery-workflow.ts)
- **纠正是否改变下一份成品。** 跨运行回放的 17 项检查通过。启用报价口径方法后，下一份签收原件区分了甲的未税报价与乙、丙的含税报价，并注明甲缺税额。方法停用后，新任务按原始清单交付。这是受控后续任务的实际产物，日常使用的返工率还需积累样本。[前后原件与签收索引](evidence/resident-assistant-system-2026-12-05/runs.json)

## 如何重跑

使用仓库锁定的 Bun，在工作区构建 Electron 的运行资源、渲染器、预加载及主进程。文中的候选参数属于 12 月 5 日的构建。现在使用 `bun run electron:build` 构建桌面与 Pi 子进程。随后在已配置模型连接的机器上运行 `bun run verify:assistant-resident-release`。此命令会调用真实模型。若已有两份完整日志，将它们的路径用系统路径分隔符写入 `PHANERIS_VERIFICATION_GATE_LOGS` 后运行同一命令，即可离线核验每次场景、工作区、模型、两项构建摘要和完整分母。宿主验证可用 `bun run verify:assistant-commission-recovery` 独立运行。[运行入口](../../scripts/verification/resident-assistant-release-gate.ts)

## 效果边界

企业微信隔离测试使用真实 WSClient 和本地协议收件端。ACK 证明平台受理了有该标识的请求，无法据此判断群成员已经收到或阅读。如果发件后 ACK 丢失且平台不提供该请求的回查，正文停留在待核对。Webhook 的重复请求只有在接收端履行幂等约定时才可用同一标识恢复。任意旧脚本的历史发送不能由新账本倒推。已有规则可以在核对原修订、账号、绑定和内容后，由原生能力替换指定的发送步骤。真实群投递和签名安装包属于另外的现场验证。[企微协议回放](../../packages/messaging-gateway/src/__tests__/scheduled-delivery.test.ts) · [Webhook 接收端故障注入](../../packages/server-core/src/automations/scheduled-webhook.test.ts)
