# Craft Agents 历史缺陷修复吸收方案

2026-12-07 · Phaneris · 第一批与第二批已实施

**建议先批准三项。** 让发行包中的 Pi 正确读取图片，让模型和凭据始终属于用户选定的连接，让已经排队的消息先于新消息执行。另有八项可独立吸收，其中两项是 11 月评估时因范围限制而搁置的桌面修复。

## 评估口径

| 对象 | 核对结果 |
| --- | --- |
| Phaneris 基线 | 远端 `origin/main` 为 `4a52ec1588`，项目版本 0.6.15，Pi SDK 1.8.0。本地 `main` 另有 12 个提交，涉及部分相同文件。以下源码链接固定到远端基线。[Phaneris 快照][local-commit] |
| 上游范围 | GitHub 公开发布共 103 个，最早 v0.2.19，最新 v0.16.3，标签提交为 `4c7a8ea3b1`。采用发布页的 **Bug Fixes** 栏目，包括栏目为空的版本。[发布索引][releases] |
| 共同历史 | 其中 83 个发布标签的提交均为 Phaneris 基线的祖先，最近共同提交为 v0.13.3 的 `e8963854c3`。对这段历史以提交包含关系判定是否已引入，再抽查分叉后改写的路径。v0.12.1 的网页搜索修复发现一处回归。[共同版本][r133] · [搜索修复原文][r121] |
| 分叉后 | 逐版核对其余 20 个公开版本，共 104 条原始发布条目。v0.15.8 和 v0.15.9 重复刊载四条自动化修复，实施建议只计一次。最近五个版本 v0.15.11 至 v0.16.3 合计 21 条。逐版结论见文末。 |

## 第一批 · 发行包、连接隔离与消息顺序

### 1. Pi 图片处理随发行包完整交付

**本地证据。** 打包脚本生成的 `worker.js` 是 CodeMode 的执行器，随包的 WASM 属于 QuickJS。Pi SDK 1.8.0 处理图片还用到独立的缩放 worker 和 Photon WASM。Electron 的复制清单及独立服务端的分发检查均未覆盖这两项。本机已有的 0.6.17 Windows 解包目录也未发现对应的独立资源。12 月 4 日的七项 HEIC 验收针对附件转换，模型实际收到图片内容仍需单独验证。[上游 v0.16.0][r160] · [Pi 构建][image-build] · [Electron 资源][electron-stage] · [服务端校验][server-stage] · [12 月验收][dec]

**吸收与验收。** 按 Pi 1.8.0 的实际入口打包图片资源，让解析位置固定在应用安装目录。分别从 Electron 解包产物和独立服务端启动，在源码树外的普通会话目录，覆盖上传图片、Read 读图和工具截图。用本地模型协议接收端检查最终请求中可解码的图像、尺寸与内容，另覆盖缺资源时报错；保留现有 CodeMode 工作流程。

### 2. 将 Pi 主模型与凭据绑定到当前连接

**本地证据。** 自定义端点的搜索已使用无凭据的公共实现，辅助模型查询也有限制。剩余缺口在主模型解析与旧凭据回退。自定义目录找不到某个模型时，解析器仍能选中同名内置模型，热切换只有在“完全找不到模型”时才补注册。离线注册表输入分别得到 `custom-endpoint` 和 `openai` 两种结果。另有一条原生连接路径，在缺少 `piAuth` 时仍可能读取全局 Anthropic key。这些证据定位了可能选错提供方的分支，实际外部凭据传输未经观测。[上游 v0.16.1][r161] · [解析器][model] · [热切换][hot] · [认证入口][pi-auth] · [旧凭据读取][key] · [搜索][search-boundary] · [辅助查询][mini]

**吸收与验收。** 将连接的提供方身份与其有无显式凭据分开传递。创建、恢复、更新配置、热切换模型都按该连接的目录和地址解析，未知模型按连接能力注册或报错。离线测试使用不同提供方的记录器，覆盖同名模型、端点模型列表变化、缺凭据、合法 Anthropic 连接、Bedrock 环境认证，以及搜索和标题调用，核对实际选中的模型、目标和凭据归属。

### 3. 让已排队消息先于同会话的新输入执行

**本地证据。** RuntimeHost 已逐会话串行接纳请求。剩余窗口在上一回合结束后，旧队列通过 `setImmediate` 恢复，新的请求此时能看到会话空闲。用实际 RuntimeHost 在内存中演练后，新输入先获得执行，旧输入仍在队列。这个结果证明顺序会倒置；该演练没有观察到两个模型回合重叠。[上游 v0.16.0][r160] · [队列恢复][queue] · [会话入口][admission] · [重启恢复][restore]

**吸收与验收。** 让接纳与取队首使用同一套会话执行权。覆盖正常结束、失败释放和重启恢复后立即收到新输入，要求旧消息先执行、相同输入 ID 只执行一次、用户收到的持久化回执仍可立即返回。单独观察 Pi 刚启动时的回合中途追加（steer），以模型实际消费消息为准。如果适配层的“已排队”最终会被正常消费，则只保留该项回归验证。[Pi 追加入口][steer]

## 第二批 · 八项可独立吸收的修复

| 修复 | Phaneris 上的证据 | 建议改动与验收 |
| --- | --- | --- |
| OpenAI 欧洲／美国连接 · v0.16.1 | 通用设置入口能选这两个预设，保存时可能丢弃区域地址并写入 `openai-eu` 或 `openai-us`。当前模型查询对两个标识均返回 0 个，对 `openai` 返回 35 个。 | 使用 Pi 支持的提供方标识，同时保存并传递所选区域地址。只迁移能确定来源的旧预设，保留连接标识、模型及显式自定义设置。核对新建、旧连接重开、切换和辅助调用的实际目的地。[预设提交][region-setup] · [提供方映射][region-id] · [模型查询][model-list] |
| Microsoft 重复授权与自定义 scopes · v0.16.1 | 两个登录入口强制 `prompt=consent`。Graph 来源只配置 scopes 时，工具会在打开授权卡前报错。离线验证还发现未知服务名默认取得 Outlook 的权限列表。 | 两个入口改用账号选择，由 Microsoft 根据实际授权决定是否请求同意。允许仅指定 scopes 的 Graph 来源，明确拒绝非法服务名。验证已有授权、增加权限、合法别名和错误服务名，核对授权 URL 中的准确权限集合。[登录与 scopes][oauth] · [来源工具][ms-tool] |
| ChatGPT 网页搜索跟随当前模型 · v0.12.1 | 搜索提供方仍支持把当前模型放在候选首位。分叉后的调用处只传认证和地址，漏了当前模型。账号若接受默认候选，问题会被掩盖。 | 每次搜索时读取活动会话模型。验证首次搜索、会话内换模、首选模型被拒后有界回退，并复查自定义端点的搜索凭据边界。[上游修复][r121] · [本地调用][active-search] · [候选排序][search-models] |
| 父会话残留已删除的项目 ID · v0.16.1 | 正常删除会解除会话绑定。历史或导入会话仍可能带孤立 ID。创建层已能容忍失效的继承关系，`spawn_session` 却提前把父项目填成了显式参数。 | 只向创建层传调用方显式指定的项目。核对三种结果：有效父项目照常继承，失效父项目产生无项目子会话，显式给错 ID 仍有错误。复核子会话权限和工作目录。[工具入口][spawn] · [创建层][create] · [删除流程][delete-project] |
| 开启建议时兼容消息选项为 `null` · v0.16.2 | 上游报告发生在 Crafty。我们的 RPC 也接受并保留旧客户端传入的空位置参数，在有人值守的普通会话中传给通用建议判断。用真实参数校验器接建议函数，普通文本触发 `TypeError`。当前 Electron 主发送入口会传选项对象。 | 在消息输入边界统一处理缺省选项。用实际 RPC 覆盖省略、显式 `null`、正常选项、隐藏消息及关闭建议，验证用户回合进入模型一次。[上游原文][r162] · [RPC 契约][rpc-options] · [处理器][rpc-handler] · [建议入口][suggestion-entry] · [过滤函数][suggestion] |
| 分组后找不到较旧会话 · v0.15.5 | 当前先按全局最近顺序截到 50 个，再按状态、未读或项目分组。用 51 个会话验证，唯一属于另一组的第 51 个在三种分组的首屏均缺失。 | 按分组决定可见成员和数量，按日期视图延续现有时间序。覆盖折叠、展开、加载更多、父子会话和键盘导航。[上游原文][r155] · [分页][groups] · [分组显示][list] |
| 正式桌面包缺少系统右键编辑菜单 · v0.15.5 | 菜单注册被 `!app.isPackaged` 整体包住。开发运行可用，安装包内的编辑框缺少同一路径。 | 在正式包按可编辑区域、选区或链接提供对应原生操作。用 Windows 解包版验证复制、剪切、粘贴，以及与自定义菜单共存；开发者检查项继续按开发模式控制。[上游原文][r155] · [窗口菜单][context-menu] |
| 紧凑输入框仍显示桌面快捷键提示 · v0.15.0 | 组件算出了过滤结果，实际轮播读取的却是原始候选，默认候选也含桌面快捷键。 | 按提示用途选择默认候选，并让显示结果跟随布局和语言。覆盖中英文、窄宽切换和默认提示，验证桌面仍显示适用快捷键。[上游原文][r150] · [输入组件][composer] |

## 需要平台或运行证据的项目

| 项目 | 当前证据与纳入条件 |
| --- | --- |
| 云盘会话占位文件拖慢启动 · v0.15.8 | 启动仍同步列举会话并读取 JSONL 头。先用真实 iCloud 或 OneDrive 占位文件确认初始化受阻，再改成有限并发、可恢复的读取。暂不可用的会话须能重试，超过 8 KiB 的已有长头、Durable 状态和任务恢复均要保留。[11 月评估][nov-assess] · [启动][startup] · [存储][directory] · [读头][jsonl] |
| macOS HEIC 颜色与方向 · v0.15.8 | 现有 worker 使用通用解码器。Windows 的既有验收覆盖可读性与附件处理。取得有参考结果的 Display P3 和 EXIF 方向样本后，在 macOS 对照系统转换结果，再决定是否引入 ImageIO 路径。[上游原文][r158] · [本地转换][heic] · [12 月验收][dec] |
| 移动 Web 软键盘遮住输入框 · v0.13.4 | 当前输入框按 `window.innerHeight` 限高，历史评估明确搁置过软键盘适配。用 iOS Safari、Android Chrome 检查唤起键盘、输入法候选、滚动和发送位置。第二批的占位文字修复可独立交付。[历史取舍][arc134] · [本地限高][keyboard] |
| 旧 Windows 窗口背景 · v0.15.0 | 本地仍按系统 build 选择 Mica 或 Acrylic。需要受影响的 Windows 版本验证透明、黑底或不可读问题，再决定回退材质。[历史取舍][oct] · [本地系统判断][windows] |
| 跨回合子代理活动归组 · v0.15.0 | 渲染器会把找不到父调用的活动放到根层。Phaneris 的 Worker 通常是独立会话。待取得本地 Pi 子活动跨回合且能定位父调用的记录，再修复对应显示路径。[上游原文][r150] · [本地活动归组][orphan] |

## 已有机制与产品边界

- **消息投递。** 跨会话发送、Telegram 和 Lark 文本入口均在输入持久化后返回。Telegram 的交互还按相应请求 ID 清理按钮。Pi 初始化失败已有回合收尾路径。这些上游条目适合保留本地回归验证，外部平台真实时延本轮没有实测。[上游 v0.16.0][r160] · [跨会话][session-delivery] · [消息网关][gateway] · [交互请求][gateway-prompt] · [失败释放][failed-turn]
- **既有吸收。** 11 月已实施 OpenAI 严格工具结构、自动化事件变量和 Webhook、坏配置隔离、Git 扫描、Pi 分支会话以及来源撤销等。10 月已有权限、任务、压缩与用量修复。本次优先级依据当前源码和剩余缺口。[10 月实施][oct] · [升级跟进][oct-follow] · [11 月实施][nov]
- **旧版本的差异。** v0.12.1 的自定义端点 `store` 兼容保护仍在，网页搜索则出现上面列出的回归。v0.9.0 对回环端点传真实 key 的行为与 Phaneris 明确规定的凭据策略冲突，建议保留本地策略。[v0.12.1][r121] · [端点兼容][store] · [v0.9.0][r090] · [本地凭据规则][loopback]
- **产品专属能力。** Claude SDK 专用的登录进程、Coding 的状态报告、Crafty 的窗口和错误面板各自依赖上游产品路径。v0.16.2 的空选项能够穿过我们的公共 RPC，因此已单独纳入第二批。[v0.16.1][r161] · [v0.16.2][r162] · [v0.16.3][r163]

## 分叉后的逐版核对

数量按发布页原始条目计，一条可能包含多个修复点。早于此表的 83 个公开标签按 Git 祖先关系核对，当前行为仅对分叉后改写的重点路径做了抽查。

| 上游发布 | Bug Fixes 条数 | 本地结论 |
| --- | ---: | --- |
| [v0.13.4](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.13.4) | 3 | Pi 回合中途追加已有实现。Claude 上下文统计对应上游后端。移动 Web 软键盘仍值得真机验证。[当时的取舍][arc134] |
| [v0.13.5](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.13.5) | 0 | 无单列 Bug Fixes。 |
| [v0.13.6](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.13.6) | 13 | 现有吸收记录及代码覆盖连接测试、API 头、MCP OAuth、路径、压缩期间输入等适用项。ChatGPT 标题的小模型回退与下文的网页搜索分属两个入口。[吸收记录][arc136] · [辅助查询][mini] |
| [v0.14.0](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.14.0) | 14 | 权限记忆、只读模式、子会话权限上限、来源启用、停止与快速连发等已有本地实现。本次会话顺序问题发生在旧队列交接时。[吸收记录][arc140] |
| [v0.14.1](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.14.1) | 4 | Guarded 风险判断不可用时的处理、决策超时与复用、侧栏长名称已有实施记录。[实施记录][arc141] |
| [v0.15.0](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.15.0) | 11 | Pi 扩展隔离、标签、时区、来源测试等已有处理。紧凑输入提示列入第二批。旧 Windows 窗口和跨回合子代理显示列入条件项。[实施记录][oct] |
| [v0.15.1](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.15.1) | 3 | 已有任务中断／依赖、超大附件提示与草稿、API 认证头的对应处理。[实施记录][oct] |
| [v0.15.2](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.15.2) | 5 | Anthropic 工具结构、Pi 用量与分支成本、会话信息滚动已有本地处理。自定义 Claude agent 选模涉及上游专属执行路径。[升级与回归记录][oct-follow] |
| [v0.15.3](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.15.3) | 1 | Pi 压缩阈值已有实现及回归记录。[升级与回归记录][oct-follow] |
| [v0.15.4](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.15.4) | 1 | 已处理 detached HEAD 误显示分支名与同步 Git 查询。[11 月实施记录][nov] |
| [v0.15.5](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.15.5) | 3 | 正式包右键菜单、旧会话在分组中消失，两项都适用。Docker 镜像和仓库链接属于上游发行身份。[11 月评估][nov-assess] |
| [v0.15.6](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.15.6) | 1 | 修复作用于上游 Claude Coding、扩展上下文等配置路径。 |
| [v0.15.8](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.15.8) | 15 | 自动化、Pi 分支、来源撤销等已有处理。云盘占位和 HEIC 色彩仍有平台验证缺口。Claude 专属来源、拒答与 Monitor 行为随对应后端评估。[11 月评估][nov-assess] · [实施记录][nov] |
| [v0.15.9](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.15.9) | 4 | 四条自动化说明在 v0.15.8 已出现，11 月有对应的本地实施与验证。[实施记录][nov] |
| [v0.15.10](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.15.10) | 5 | OpenAI 严格工具结构与大 Git 仓库扫描已有修复。三条 Claude 登录修复属于上游账号路径。Pi 的连接隔离单独列在第一批。[实施记录][nov] |
| [v0.15.11](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.15.11) | 0 | 无单列 Bug Fixes。 |
| [v0.16.0](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.16.0) | 8 | 八条中，图片两条合并处理，会话队列有剩余顺序缺口，Pi 启动瞬间追加待验证。启动失败收尾、跨会话投递、Telegram 和 Lark 已有对应机制。 |
| [v0.16.1](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.16.1) | 8 | 自定义端点、Pi 提供方隔离、OpenAI 区域连接、孤立项目、两条 Microsoft OAuth 均有关联。Claude 进程环境和个人／工作账号判重属于上游专属路径。 |
| [v0.16.2](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.16.2) | 4 | 四条中，首问携带空选项也能触发我们的通用建议函数。其余三条依赖 Crafty 面板、窗口路由与错误展示。 |
| [v0.16.3](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.16.3) | 1 | Coding 会话向上级报告状态、结果的问题依赖上游 Coding 配置。Phaneris 的 Worker 交付使用自己的回执机制。 |

## 实施顺序与确认范围

1. **建议先确认第一批三项。** 各自独立提交。先固定相应的失败样例，然后分别验证打包产物、连接实际选择和同会话消息消费顺序。Pi 保持 1.8.0，以本地原有架构承接修复。
2. **第二批可整批或按行确认。** 区域连接排在连接隔离之后，以便共用目的地验证。其余项相互独立，桌面交互用实际解包版验收。
3. **实施前复核远端与本地 12 个提交的重叠。** 以届时确认的集成基线保留已有修改，每项列出修改前后证据。平台项待具备相应环境后另行确认。

本轮证据包含发布原文、Git 祖先关系、固定提交源码、已有验收记录、现存 Windows 解包目录，以及使用实际模块的离线检查。真实供应商请求、OAuth 账户授权、操作系统云盘和完整安装包端到端运行属于实施验收范围。

## 实施验证

在本地 `9d07c219d` 上实施，包含评估时领先远端的 12 个提交。Windows 使用仓库锁定的 Electron 45.6.1 和发行包自带的 Bun 1.4.5。

| 范围 | 结果 |
| --- | --- |
| 发行包 | Windows 解包版通过 15 项分发检查。用包内 Pi 从独立临时目录调用本地模型协议，验证上传附件、Read 读图、代理工具截图三条路径送达模型。Read 对 2400×300 图片输出可解码的 2000×250 图片。构建烟测覆盖缺失两种资源时的启动失败。 |
| Pi 连接 | 模型解析与辅助模型回归通过。离线截获欧洲、美国聊天和辅助调用的实际地址，普通 OpenAI 连接仍使用全球地址。模拟凭据和提供方不一致时在发出请求前拒绝。 |
| 会话 | 验证旧输入先于新输入启动，重试返回同一输入 ID。独立的 Host、Pi、SQLite 联调通过 6 项。在首个模型请求准备阶段提交 steer，模型收到一次，因此保留既有追加实现。项目创建层覆盖有效父项目继承、失效父项目创建无项目的子会话、显式无效 ID 报错。 |
| RPC 与 Microsoft | 使用实际注册的消息处理器验证省略、空值、普通和隐藏选项四种情况。Microsoft 离线检查覆盖账号选择参数、精确 scopes 和仅配置 scopes 时的授权卡。 |
| 桌面 | Windows 解包版验证可编辑区原生菜单包含剪切、复制、粘贴，链接有复制地址，应用自有菜单可接管。会话分组回归覆盖状态、未读、项目、折叠和日期视图。 |

验证限制包括真实外部模型及 OAuth 账户、完整 Linux/macOS 独立服务端发行包，以及紧凑输入框的原生窗口手工验证。本地 RPC 清单生成可解析 456 个通道和 76 个输入契约。清单对照仍报告本地既有提交造成的处理器行号漂移。

[local-commit]: https://github.com/VanDING/Phaneris/commit/4a52ec1588e57089ce9ee7be316090e6ac037df8
[releases]: https://github.com/craft-ai-agents/craft-agents-oss/releases
[r133]: https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.13.3
[r121]: https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.12.1
[r090]: https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.9.0
[r150]: https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.15.0
[r155]: https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.15.5
[r158]: https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.15.8
[r160]: https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.16.0
[r161]: https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.16.1
[r162]: https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.16.2
[r163]: https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.16.3
[image-build]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/pi-agent-server/scripts/write-launcher.ts#L11
[electron-stage]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/scripts/electron-build-main.ts#L204
[server-stage]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/server/src/distribution-resources.ts#L5
[model]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/pi-agent-server/src/model-resolution.ts#L30
[hot]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/pi-agent-server/src/index.ts#L2319
[pi-auth]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/shared/src/agent/pi-agent.ts#L663
[key]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/shared/src/agent/pi-agent.ts#L1133
[search-boundary]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/pi-agent-server/src/tools/search/resolve-provider.ts#L63
[mini]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/pi-agent-server/src/mini-model-query.ts#L39
[queue]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/server-core/src/durable-runtime/execution/host.ts#L200
[admission]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/server-core/src/sessions/SessionManager.ts#L9173
[restore]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/server-core/src/sessions/SessionManager.ts#L3009
[steer]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/shared/src/agent/pi-agent.ts#L3289
[region-setup]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/apps/electron/src/renderer/components/apisetup/ApiKeyInput.tsx#L337
[region-id]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/apps/electron/src/renderer/components/apisetup/submit-helpers.ts#L9
[model-list]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/shared/src/config/models-pi.ts#L108
[oauth]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/shared/src/auth/microsoft-oauth.ts#L237
[ms-tool]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/session-tools-core/src/handlers/source-oauth.ts#L323
[spawn]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/server-core/src/sessions/SessionManager.ts#L6935
[create]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/server-core/src/sessions/SessionManager.ts#L4905
[delete-project]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/server-core/src/projects/workspace-projects.ts#L19
[rpc-options]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/shared/src/protocol/input-contracts.ts#L34
[rpc-handler]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/server-core/src/handlers/rpc/sessions.ts#L358
[suggestion]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/server-core/src/decisions/suggestions.ts#L55
[suggestion-entry]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/server-core/src/sessions/SessionManager.ts#L13398
[active-search]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/pi-agent-server/src/index.ts#L749
[search-models]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/pi-agent-server/src/tools/search/providers/chatgpt.ts#L192
[groups]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/apps/electron/src/renderer/hooks/useSessionSearch.ts#L141
[list]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/apps/electron/src/renderer/components/app-shell/SessionList.tsx#L284
[context-menu]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/apps/electron/src/main/window-manager.ts#L329
[composer]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/apps/electron/src/renderer/components/app-shell/input/FreeFormInput.tsx#L454
[startup]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/server-core/src/sessions/SessionManager.ts#L2340
[directory]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/shared/src/sessions/storage.ts#L309
[jsonl]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/shared/src/sessions/jsonl.ts#L85
[heic]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/server-core/src/services/heic.ts#L430
[keyboard]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/apps/electron/src/renderer/components/app-shell/input/FreeFormInput.tsx#L551
[windows]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/apps/electron/src/main/window-manager.ts#L23
[orphan]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/ui/src/components/chat/turn-utils.ts#L1238
[session-delivery]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/server-core/src/sessions/SessionManager.ts#L8840
[gateway]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/messaging-gateway/src/router.ts#L137
[gateway-prompt]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/messaging-gateway/src/gateway.ts#L396
[failed-turn]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/server-core/src/sessions/SessionManager.ts#L9783
[loopback]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/pi-agent-server/src/custom-endpoint-auth.ts#L59
[store]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/packages/pi-agent-server/src/custom-endpoint-models.ts#L105
[oct]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/docs/verification/upstream-0.15-non-ui-implementation-2026-10-15.md
[oct-follow]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/docs/dependencies/upgrade-followup-2026-10-20.md
[nov]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/docs/verification/upstream-bugfix-2026-11-17-implementation.md
[nov-assess]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/docs/dependencies/upstream-bugfix-assessment-2026-11-17.md
[dec]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/docs/dependencies/dependency-upgrade-2026-12-04.md
[arc134]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/docs/archive/upstream-0.13.4-absorption.md
[arc136]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/docs/archive/upstream-0.13.5-0.13.6-absorption.md
[arc140]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/docs/archive/upstream-0.14.0-absorption.md
[arc141]: https://github.com/VanDING/Phaneris/blob/4a52ec1588e57089ce9ee7be316090e6ac037df8/docs/archive/pi-sdk-1.1.0-upstream-0.14.1-implementation.md
