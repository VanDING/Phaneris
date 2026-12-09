# Phaneris 依赖退役与架构审计

2026-12-09，Windows x64，Phaneris 0.6.20。源码基线为当前工作区 `09326f89d`，比本地记录的 `origin/main`（`758f6df56`）领先两个提交。12 月 4 日已经完成一次版本升级，本轮重新核查每个工作区的依赖、上游维护状态、实际调用及分发成本。[上次实施记录](dependency-upgrade-2026-12-04.md) · [完整逐包清单](dependency-retirement-2026-12-09/inventory.json) · [实验数据](dependency-retirement-2026-12-09/experiments.json)

运行时补充核验发现，审计基线的 WhatsApp 依赖在 Bun 和 Node 下都错误接受了签名负例。下文保留审计阶段的建议，本轮落地情况见[实施结果](#实施结果)。[Bun 与 Node 专项评估](#bun-与-node-的退役边界)

## 建议先做的五件事

| 顺序 | 决策 | 当前证据 | 实施边界 |
| --- | --- | --- | --- |
| 1 | 把服务端分发的依赖选择与桌面宿主解耦 | 无头打包函数在本机选中 `electron`、`typescript` 和 `@types/node`。单是被选中的 Windows Electron 目录就有 **358.90 MiB** | 用 Linux/macOS 实包验收；Docker 独立处理构建层 |
| 2 | 把 Office 文本转换移出 Electron 主入口，再退役 `markitdown-js` | 同源构建的 `main.cjs` 减少 **7.09 MiB（36.7%）**。现有转换器对合法的单格 XLSX 报错 | 先保留原实现作独立转换器，再用真实文件决定切换范围 |
| 3 | 清理 5 处无须维持的 JS 声明和 1 条失效 override | 隔离解析中外部锁路径 **1,607 → 1,596**，消失 6 个不同的包名与版本组合 | 收益主要在安装、分发归属及后续更新 |
| 4 | 退役旧 Tiptap Markdown 引擎，Pi 子进程收敛 TypeBox | 编辑器静态加载图可少 **128.0 KiB**。四个生产工具用同版新版包生成的 JSON Schema 均与现状等价 | 分成两个改动，分别验编辑写回及 Pi 工具调用 |
| 5 | 消息通道按启用状态加载 SDK | 飞书、企微、Telegram 三个 SDK 一起移出主入口，可单独减少 **1.78 MiB**。和 Office 一起分出时主入口为 **10.30 MiB** | 保留通道和 WhatsApp 的独立进程。worker 的运行时可独立试换 |

## 清单、版本和上游状态

| 检查范围 | 本轮结果 |
| --- | --- |
| JavaScript 声明 | 根与 13 个工作区共 14 份 manifest。334 条声明分为 211 条 dependencies、71 条 dev、44 条 peer、8 条 optional。含 29 条内部工作区边，305 条外部声明涉及 **164 个直接包名** |
| 锁图 | **1,395 个外部包名、1,607 条锁路径、1,532 个不同包名与版本组合**。105 个名字出现多个版本。同名多路径也会来自同版本重新提升。锁图含其他平台的二进制 |
| 项目控制 | 18 条 override，3 个已挂载 patch，9 个安装脚本信任声明。合并直接依赖及仅受 override/patch 控制的名字，共 **180 项** |
| 维护状态 | 对 1,394 个 npm 锁包名逐一查询发布者元数据，SheetJS 单独核对官方 CDN 来源。164 个直接包的当前直接解析版本均无 npm 弃用标记；有 46 个顶层版本低于各自最高未弃用稳定版。7 个传递包名的特定版本被发布者弃用，共 8 条锁路径 |
| 源码与非 JS | 对 2,986 个受 Git 跟踪的 JS/TS/CSS 等文件扫描字面量导入、类型、动态导入及 CSS 引用，再核对候选的脚本、配置、生成模板、peer 和原生资源。8 个 Python 工具、13 个直接包，以及运行时、CI 和容器分别核对 |

逐包数据包含版本、声明位置、消费者样例和处置建议。锁实例含直接父依赖、请求范围和原始弃用信息。命令行、CSS 插件、按路径复制的二进制、生成给用户的工程各有自己的分发入口。[依赖与父链清单](dependency-retirement-2026-12-09/inventory.json)

### 发布者已标为弃用的传递依赖

| 锁定包 | 引入路径 | 处置 |
| --- | --- | --- |
| `fluent-ffmpeg 2.1.3` | `markitdown-js` | 随 Office 提取器退役。上游已归档，当前 Office 入口承担了多媒体工具链的维护成本。[上游说明](https://github.com/fluent-ffmpeg/node-fluent-ffmpeg) |
| `lodash.isequal 4.5.0` | `electron-updater` | 由 updater 上游替换；变更时复验差分更新。发布者推荐的 Node 比较函数需要调用方适配 |
| `boolean 3.2.0` | 构建链 `@electron/get → global-agent`，含 `roarr` | 随 builder 的下载代理链更新，验代理环境下的原生包下载 |
| `rimraf 2.6.3`、`glob 7.2.3`、`inflight 1.0.6` | `electron-winstaller → temp → rimraf → glob`；`@electron/asar` 另持一份 glob 7，两条 glob 路径均通向 inflight | 优先升级或裁剪打包父链。删 shared 的 glob 15 仍会保留这些旧实例 |
| `node-domexception 1.0.0` | `fetch-blob`，来自 `gaxios/node-fetch` 及 `formdata-polyfill` | 跟踪父包转向宿主 DOMException；保留其现有异常和流处理语义 |

使用项目固定的 Bun 1.4.5 重新运行公共 npm 审计，得到 **1 critical、3 moderate、1 low**，合计 5 条，比 12 月 4 日多一条 glob 公告。仓库门禁通过，因为新增项均未到 high。Critical 来自 `markitdown-js → node-tesseract-ocr 2.2.1`，仓库已有改用 `execFile` 的补丁；版本扫描依旧命中。另两条 moderate 涉及旧 minimatch，low 涉及旧 KaTeX。迁移 Office 父包可以收回 OCR 的补丁和公告例外。原始审计退出码为 1，仓库策略退出码为 0。[OCR 公告](https://github.com/advisories/GHSA-8j44-735h-w4w2) · [glob 公告](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) · [项目审计规则](../../scripts/audit-dependencies.ts)

## 可先移除或改变归属的声明

| 位置 | 建议 | 依据与影响 |
| --- | --- | --- |
| 根 dev 的 `@sentry/vite-plugin` | 移除 | 上传插件的导入与配置均在注释中。单独移除后少 8 条锁路径、4 个包版本。应用实际使用的 `@sentry/electron`、`@sentry/react` 继续维持同一 core 版本。[Vite 配置](../../apps/electron/vite.config.ts) |
| shared 的 `glob` | 移除 | 没有找到包 API 或 CLI 调用。代码中的 Glob 工具名称、Vite 的 `import.meta.glob`、脚本的 `Bun.Glob` 各有自己的实现。单项试算移除了 `glob 15.0.0` 和 `path-scurry 4.1.0` 两个包版本 |
| Electron 的 `@svar-ui/react-grid`、`unist-util-visit` | 移除两处直接声明 | Gantt 自身精确依赖 Grid 2.7.8；`visit` 的三个导入均在 `packages/ui`，该工作区已有直接声明。桌面 Gantt 和 Markdown 仍各有真实依赖所有者 |
| UI 的 `jotai` 可选 peer 及其 meta | 移除 | UI 工作区目前没有 Jotai 消费者。Electron、WebUI 和验证脚本仍使用它 |
| 根 `@shikijs/transformers` override | 移除 | 全部锁路径中没有该包。上述 5 处声明一起移除得到 1,596 个外部实例，另除这条 override 后结果相同 |
| `patches/http-cache-semantics@4.2.0.patch`、信任列表的 `koffi` 和 `@sentry/cli` | 清理旧补丁文件及两个无锁实例的安装脚本授权 | 当前挂载 `http-cache-semantics@4.3.0`。Koffi 还有可选打包兼容代码，撤销信任与退役该兼容路径可分开进行。[补丁及 trust 清单](../../package.json) |

下一批只调整归属。根 `playwright` 被浏览器验收及性能脚本使用，`semver` 被 Electron pin 检查使用，`@types/ws` 提供编译期类型，均适合 dev。根 `js-yaml` 的唯一直接入口是治理脚本，可用现有 `yaml` 对照解析同一批文件后迁移，再撤 `@types/js-yaml`。shared 的 `gray-matter` 仍为技能和配置读取 front matter，后续统一时要比较 BOM、分隔符、多行字段及正文的原样保留。[治理脚本](../../scripts/check-governance.ts) · [已有 YAML 解析入口](../../packages/shared/src/plugins/storage.ts)

另有一处终端时代遗留的类型声明。`marked-terminal` 已无锁实例，仓内自有代码对 `marked` 的唯一引用来自 `packages/shared/src/types/marked-terminal.d.ts`。建议退役该声明，并复核 shared 与根的 `marked` 直接声明。Office viewer、Tiptap、Mermaid 和 Pi 仍有各自的解析器约束。

## Office 转换和 Electron 主进程

附件上传与制品 Markdown 预览各自动态导入、实例化 `markitdown-js 0.0.14`。Electron 主进程打成单一 CJS 文件，动态导入推迟了执行，转换器的代码仍进入主文件。esbuild 的逐输入归因显示，来自这个父包的 `pdf-parse-tt-message-gone` 单独贡献 **4,118,958 字节**。附件已有单独的 PDF 路径，Office 的两个入口都不需要为普通启动支付这项体积。[附件上传](../../packages/server-core/src/handlers/rpc/files.ts) · [制品预览](../../packages/server-core/src/services/artifact-preview.ts) · [主进程打包配置](../../scripts/electron-build-main.ts)

| 同一源码、同一 esbuild 参数 | 主入口原始大小 | gzip | 比基线少 |
| --- | ---: | ---: | ---: |
| 当前主入口 | 19.34 MiB | 4.99 MiB | — |
| 把 `markitdown-js` 标为外部依赖 | 12.25 MiB | 2.85 MiB | 7.09 MiB |
| 仅分出飞书 SDK | 17.77 MiB | 4.88 MiB | 1.57 MiB |
| 分出飞书、企微、Telegram 三个 SDK | 17.56 MiB | 4.82 MiB | 1.78 MiB |
| 同时分出 Office 和三个消息 SDK | **10.30 MiB** | **2.65 MiB** | **9.04 MiB，46.7%** |

这是入口字节的对照实验。真正交付需要为按需模块提供独立产物及分发路径；当前 electron-builder 显式排除了常规 `node_modules`。仅添加 external 会留下运行时找不到模块的风险。现有 Mermaid companion 与 WhatsApp worker 提供了两种可复用的打包方式。当前工作区现存产物也通过了仓库体积门禁，实测 main 19.35 MiB、初始 renderer 1.02 MiB、Pi bundle 12.87 MiB。[打包规则](../../apps/electron/electron-builder.yml) · [WhatsApp worker 构建](../../scripts/build-wa-worker.ts) · [对照参数与原始字节](dependency-retirement-2026-12-09/experiments.json)

### 一张真实可读的表格，区分了两种后端

| 本地样本 | 当前产品的制品预览入口 | 项目自带 Python `markitdown_cli.py` |
| --- | --- | --- |
| DOCX 正文 | 生成预览，读到正文标记 | 读到同一标记 |
| XLSX，仅 A1 有文本 | **转换失败**。读取表头后没有数据行，转换器对不存在的第一行调用 `Object.keys` | **成功读到 A1 文本** |
| 三页 PPTX | 生成预览，读到第二页标记 | 读到同一标记 |

复用了仓库既有离线 Office 夹具。单格 XLSX 的 SHA-256 以 `7868d5a4` 开头，工作表范围为 `A1:A1`。该失败在 Bun 和 Node 的正式 ESM 导入入口均出现，也经过了项目注册制品、生成新修订和调用 `renderOfficeArtifactPreview` 的路径。现有多行 XLSX 测试通过。Python 的 DOCX 快速路径用 `python-docx` 提取段落和表格，样本只证明标记可读；两种实现的格式及版面仍须逐项比对。[现有 XLSX 验收](../../packages/server-core/src/services/artifact-preview.test.ts) · [Python 转换入口](../../apps/electron/resources/scripts/markitdown_cli.py) · [样本指纹](dependency-retirement-2026-12-09/experiments.json)

**速度取决于格式。** 在同一台 Windows 机器上串行运行两个常驻进程，每个样本预热一次、正式读取七次并校验标记。DOCX 的本地转换中位数是 JS **32.89 ms**、Python **8.28 ms**；三页 PPTX 则是 JS **7.92 ms**、Python **234.94 ms**。计时范围为读取及提取，不含拉起进程、准备解释器、RPC 和落盘。建议先迁有正确性收益的 XLSX；PPTX 先保留独立转换器，通过真实演示文稿的格式与延迟验收后再切。[每轮原始计时](dependency-retirement-2026-12-09/experiments.json)

**建议迁移顺序。** 先让附件和制品共用一个本地文本提取接口，保留各自的失败语义、修订缓存、超时及取消；把当前 JS 提取器放入按需的子进程或独立 bundle。随后优先对照现有 Python 工具，补齐标准表格、空表、公式、合并单元格、演示文稿备注、损坏/加密文档、产品声明的旧 `.doc/.xls/.ppt` 与 OpenDocument 格式。用断网且未预热的安装验证首次使用，分别量首次调用与已预热调用。切换成功后，独立锁试算可消掉 **51 条锁路径、45 个包版本**，包括旧 PDF 解析器、OCR、FFmpeg、ExifTool 和这条 Azure 身份链。届时复核两处 patch 及其专属 overrides。测试仍直接使用官方 CDN 的 SheetJS。[产品格式定义](../../packages/shared/src/artifacts/file-formats.ts) · [Microsoft MarkItDown](https://github.com/microsoft/markitdown) · [SheetJS 官方分发](https://docs.sheetjs.com/docs/getting-started/installation/nodejs/)

**更激进的试验是 Xberg。** 它提供 Rust 文档提取引擎、CLI 和 Node 接口，适合作为同一接口下的第三个参赛者。npm 上 `@xberg-io/xberg 1.5.5` 对应的 Windows x64 原生包解包约 **152.17 MiB**，该版 Node 包可选预构建列表还缺 Darwin x64。适合先试服务端或按需能力包，比较离线格式覆盖、首次响应、峰值内存和各平台交付尺寸。以上是发布元数据，此次实际文件对照测的是项目已有的两个后端。[官方项目与 CLI](https://github.com/xberg-io/xberg) · [Node 包声明](https://registry.npmjs.org/@xberg-io/xberg/1.5.5) · [Windows 原生包](https://registry.npmjs.org/@xberg-io/xberg-win32-x64-msvc/1.5.5)

## 编辑器、工具协议与交互

| 领域 | 建议 | 证据与放行条件 |
| --- | --- | --- |
| Tiptap Markdown | **退役 `tiptap-markdown 0.9.0`**，统一到已用的 `@tiptap/markdown` | 旧包作者已明确建议使用官方实现，停止处理问题和 PR。仓内富文本制品入口和 playground 均传 `official`，公开编辑器子入口默认仍为 `legacy`。先改变默认值并评估外部消费者，保留无法无损往返时的源码编辑回退。官方扩展仍标注 Beta。[产品调用](../../apps/electron/src/renderer/components/content-panels/MarkdownArtifactEditor.tsx) · [公开组件](../../packages/ui/src/components/markdown/TiptapMarkdownEditor.tsx) · [旧包维护说明](https://github.com/aguingand/tiptap-markdown) · [官方限制](https://tiptap.dev/docs/editor/markdown) |
| Pi 工具 schema | **用 Pi 已锁的 `typebox 1.3.27` 取代 `@sinclair/typebox 0.34.52`**，在 Pi 工作区显式声明 | 对源码中网页搜索、网页提取、工具发现、进度报告的四个 schema 逐个比对。序列化后的结构全部深度相等，用项目已有的 `pi-schema.compile` 校验，每个的正常与无效输入结果一致。试算可除去旧包的唯一实例。实施时再验 TS 推导、Pi 子进程打包及工具调用。[Pi 的包声明](https://registry.npmjs.org/@earendil-works/pi-coding-agent/1.8.0) · [TypeBox](https://github.com/sinclairzx81/typebox) |
| 拖拽 | 把生产看板和 sortable list 迁至新 `@dnd-kit/react 0.5.3`，届时收回旧 core/sortable/utilities | 当前新 `@dnd-kit/dom 0.5.3` 只在 playground 使用，桌面生产构建未包含该入口。若暂缓迁移，先把 dom 归入 Electron 开发依赖。以跨列、同列重排、键盘、取消、焦点恢复和拖动帧时间验收。[排序组件](../../apps/electron/src/renderer/components/ui/sortable-list.tsx) · [看板](../../apps/electron/src/renderer/components/app-shell/kanban/KanbanBoard.tsx) · [官方迁移指南](https://dndkit.com/react/guides/migration/) |
| Shiki 和 JSON 查看器 | 共用语言加载策略，让大 JSON 的树组件仅在阅读 JSON 时装载 | Markdown 已有 worker 及有界缓存，另有代码查看器、Tiptap 代码块和 diff 渲染。可试 `shiki/core`、按语言加载及两种正则引擎，分别量首个代码块、长 diff 和自选主题。文件阅读器目前静态导入 `@uiw/react-json-view`，PDF/Office 已懒加载；v2 alpha 被多个入口使用，先量首开和大树展开后再考虑换库。[高亮 worker](../../packages/ui/src/components/markdown/syntax-highlight.worker.ts) · [文件阅读器](../../apps/electron/src/renderer/components/content-panels/FilePreviewContent.tsx) · [Shiki 性能指南](https://shiki.style/guide/best-performance) |
| Bash 解析 | 为 `bash-parser 0.5.0` 设退役试验，可选 Tree-sitter Bash | npm 最新版本发布于 2017 年，权限检查、读路径判断、前置条件都依赖其 AST。先在本地对已有命令语料并行生成新旧判定，保持拒绝和解析失败时的现有语义，再测冷启动、解析延迟及 WASM 体积。`shell-quote` 用于 CLI 图标分词，可独立保留。[权限判定](../../packages/shared/src/agent/bash-validator.ts) · [发布记录](https://registry.npmjs.org/bash-parser) · [Bash grammar](https://github.com/tree-sitter/tree-sitter-bash) |

对编辑器另做了两次 Vite 生产构建，第二次仅在内存替换旧引擎的静态导入。编辑器入口及其静态依赖从 **3,521,357 → 3,390,265 字节**，少 128.0 KiB 原始、53.1 KiB gzip。应用主页面初始 JS 两次都是 **1,069,667 字节**。删旧引擎属于编辑器按需加载收益；单独重解锁图少 15 条路径、13 个包版本，当前图中的 `markdown-it` 也退出，可再撤其 override。现有数学、围栏、任务列表、图片等官方引擎测试均通过；公开默认值、IME、粘贴及历史文档写回仍是实施门槛。[往返测试](../../packages/ui/src/components/markdown/__tests__/official-markdown-math-foundation.test.ts) · [构建结果](dependency-retirement-2026-12-09/experiments.json)

两处 Tiptap 任务节点 wrapper 本身只转出 `@tiptap/extension-list` 的同版实现，可改为直接声明并从该包导入。`@tiptap/extension-text-style` 则是 FileHandler 的精确 peer。根的四个 `prosemirror-*` 仍被三端类型路径显式锚定，收敛至 `@tiptap/pm` 应先检查运行时实例身份、选区和插件状态。[TaskItem 官方入口](https://tiptap.dev/docs/editor/extensions/nodes/task-item) · [FileHandler peer](https://registry.npmjs.org/@tiptap/extension-file-handler/3.35.1)

## 分发和工作区边界

**无头归档的根因在复制算法。** `copyProductionDeps` 把 7 个工作区的源代码、dependencies 和所有 peer 纳入起点。递归时继续无差别遍历 peer、optional 和已安装的嵌套目录；源码扫描还会读到与源码同目录的 `*.test.ts` 及类型导入。`shared` 把 Electron 声明为可选 peer，且 `openUrl` 对桌面有合法的动态导入。用实际函数、Windows 安装树和 linux/x64 目标参数做只读演练，拦截复制操作后观察到 403 个实际源包路径，其中包括 Electron、TypeScript 和 Node 类型包。这里的 **358.90 MiB** 是 Windows 安装树中 Electron 源目录的实测大小，Linux 发布包的可节省字节仍需实包确定。[分发算法](../../scripts/build-server.ts) · [宿主可选导入](../../packages/shared/src/utils/open-url.ts) · [采样结果](dependency-retirement-2026-12-09/experiments.json)

建议以服务入口、适配器与显式的平台原生资产定义运行闭包，先在 Linux x64、macOS 和另一架构做新旧归档对照。按文件名统一过滤 `electron` 会遗漏根因，也可能漏掉真实平台资源。验服务启动、WebUI、Pi、Sharp、ripgrep、WhatsApp Node worker、Python/uv 和异构平台原生模块。Docker 当前单阶段安装全仓依赖，构建工具、桌面开发树与运行应用处于同一最终层；可采用多阶段构建，基于同一个已验的运行闭包生成最终镜像，分别记录镜像压缩体积、解包体积和首次启动。[Dockerfile](../../Dockerfile.server) · [Docker 多阶段构建](https://docs.docker.com/build/building/multi-stage/)

**桌面另有可直接拿回的分发空间。** 现有 `2db1fb605` 的 0.6.20 Windows 解包产物里，`resources/app/dist/resources` 装有 macOS 的三张 DMG 背景，共 **13,421,614 字节（12.80 MiB）**。资源脚本整体复制目录，Windows 包会继承这些文件。按目标平台筛掉安装器美术资源即可，保留 macOS 构建输入。数字对应已解包文件；NSIS 的压缩收益须重打包测量。[资源复制](../../apps/electron/scripts/copy-assets.ts) · [平台分发配置](../../apps/electron/electron-builder.yml)

**根依赖的责任也需要收紧。** 当前使用 Bun hoisted 链接器，WebUI 还通过别名复用桌面组件。UI 样式直接导入三个 Fontsource 包，声明在根；WebUI 的 CSS 直接消费 Tailwind、Typography 及两个字体包。仓库治理脚本直接使用 `@babel/parser`、`@babel/types`、`postcss`，UI 数学测试直接使用 `remark-parse`，目前都依靠传递安装。另有一条更实质的缺口，`session-tools-core` 从 `@phaneris/core/types` 读取运行时常量 `EXECUTION_PROMPT_PRESETS`，本工作区没有声明 core。建议先补实际消费者，再以 Bun catalog 统一版本。shared 与 session-tools-core 之间的纯类型反向边可以下沉到公共契约，避免引入新的双向运行依赖。[类型与值导入](../../packages/session-tools-core/src/delegation-contracts.ts) · [UI 字体](../../packages/ui/src/styles/typography.css) · [WebUI 样式](../../apps/webui/src/index.css) · [Bun 工作区文档](https://bun.sh/docs/pm/workspaces)

## Python、宿主工具与应保留的依赖

| 范围 | 判断 |
| --- | --- |
| Python 文档工具 | 用产品 CPython 3.13.18 对 8 个 PEP 723 脚本的并集在 Windows x64 从 PyPI 重新解析，13 个直接包得到 42 个包。42 个精确版本在 PyPI 元数据中均未标 yanked，公开漏洞字段为空。采样时直接包中 pypdf 可由 7.2.0 升至 7.3.1，icalendar 可由 7.3.2 升至 7.3.3；分别验读写、时区和重复规则。[逐脚本版本](dependency-retirement-2026-12-09/inventory.json) |
| Python 的一个具体精简项 | **只从 `docx_tool.py` 的声明移除 Pillow 是有实验证据的候选。** 在只装 python-docx、click 及它们传递依赖的隔离环境中，确认 PIL 不可导入，仍可通过项目实际 CLI 把 PNG、JPEG 写入 DOCX，解包后的两张图片与原文件逐字节相同。实施时补验其他承诺格式。图像、PDF 和 Excel 工具各自仍需 Pillow。同名包在不同 PEP 723 环境中可能承担不同职责。[DOCX 实现](../../apps/electron/resources/scripts/docx_tool.py) · [图片校验](dependency-retirement-2026-12-09/experiments.json) |
| Python 的合理共存 | `pypdf` 做结构读写，`pypdfium2` 做页面渲染，`img2pdf` 用于图片转 PDF；`diff-match-patch` 提供语义字符差异，`difflib` 提供逐行视图。PyPI 版 diff-match-patch 已跟踪维护分支，Google 原仓归档不足以判该依赖废弃。[PDF 工具](../../apps/electron/resources/scripts/pdf_tool.py) · [文档差异实现](../../apps/electron/resources/scripts/doc_diff.py) · [PyPI 维护说明](https://pypi.org/project/diff-match-patch/20241021/) |
| 前端与原生能力 | React-PDF 与 PDF.js worker 已通过别名按版本配对，Pi 另有无界面 PDF 提取。Sharp、各平台 libvips optional、HEIC 解码回退、`node-pty`、ripgrep、Pi codemode WASM 都有真实打包或运行消费者。Fontsource 的中文子集服务于离线显示。调整分发边界时逐个验证。[PDF 别名](../../scripts/build/react-pdf-alias.ts) · [Pi 资源打包](../../packages/pi-agent-server/scripts/build.ts) · [HEIC 加载](../../packages/server-core/src/services/heic.ts) |
| 业务与测试 | 图形化 Office 预览、附件文本抽取分别承担版面及内容需求；SVAR Gantt、TanStack Table 与 FullCalendar 分别支持甘特、通用表格及日历。FullCalendar 需要宿主提供 `temporal-polyfill`。根 dev 的 `@radix-ui/react-slot` 还支撑 Pages 的离线测试，该测试把模板的 node_modules 指到仓库根。上述依赖均有保留理由。[Office 视图](../../apps/electron/src/renderer/components/content-panels/OfficeFilePreview.tsx) · [FullCalendar peer](https://registry.npmjs.org/@fullcalendar/react/7.1.5) · [Pages 测试](../../apps/electron/src/main/__tests__/pages-react-build.test.js) |
| 核心和构建 | Pi 家族 1.8.0，MCP v2 的 client/core/server 及 Node transport 各有入口。自有 OpenAI 图像服务和 Pi 自带 provider 分别使用两个 OpenAI SDK 版本，当前锁中 React、React DOM、PDF.js 和 Shiki 各只有一个版本。Sentry Electron 精确依赖 11.16.0 系列，升级 React SDK 时应一起验事件去重。Vite、esbuild 分别打包 renderer 和 Node/CJS 程序，根 Babel/ESLint 还有检查脚本消费者。[图像服务](../../packages/server-core/src/services/image-generation.ts) · [Sentry 版本契约](https://registry.npmjs.org/@sentry/electron/8.5.0) |
| 宿主与 CI | Bun 1.4.5、Electron 45.6.1、Node 24.23.0、uv 0.13.12、Python 3.13.18 分别固定。4 个 GitHub Actions 均有提交 SHA。Docker 的 9 个 apt 包、NodeSource 24.x、CI 的 bubblewrap/Xvfb、浏览器资产、签名工具及宿主可选 RTK/Tesseract 已逐项登记。真实镜像和其他平台的系统包版本应从各自产物读取。[环境项清单](dependency-retirement-2026-12-09/inventory.json) · [CI 配置](../../.github/workflows/validate.yml) |

## Bun 与 Node 的退役边界

**建议让标准无头服务只要求 Bun 这一种 JavaScript 运行时，桌面保留 Electron 内置 Node，把用户主动选择的 Node 工具作为可选能力。** 对纯浏览器用户，现有 WebUI 就是一条绕开桌面宿主的交付路径。文档工具仍有独立的 uv 和 Python 依赖。

### 产品运行时

| 范围 | 已确认的边界 | 项目影响 |
| --- | --- | --- |
| 无头服务、WebUI、Pi | Windows 上将系统 Node 移出 PATH，用 Bun 1.4.5 启动真实服务入口。健康检查返回 HTTP 200 和 `ok`，登录页返回 HTML，WebSocket 接受有效凭据、拒绝无效凭据。Pi 的离线构建产物测试 **2/2** 通过。Pi 已按 Bun 目标构建，SQLite 在无头端使用 `bun:sqlite` | 核心服务和 Pi 已能按此方式运行。部署侧的直接收益是减少必装组件。这组测试覆盖源码启动和 Pi 产物，Linux 最终镜像仍需单独验收。[Pi 构建](../../packages/pi-agent-server/scripts/build.ts) · [SQLite 双宿主](../../packages/server-core/src/runtime/sqlite.ts) · [实测记录](dependency-retirement-2026-12-09/runtime-compatibility.json) |
| 两种服务端分发 | 根 Dockerfile 在同一阶段安装 NodeSource 24、执行构建，再以 Bun 启动服务。独立归档的启动器使用随包 Bun，WhatsApp 仍默认执行 `node`。生产资源检查在服务启动时也要求 worker 文件存在 | 可让构建阶段保留 Node，先提供以 Bun 运行的最终镜像。保留 worker 资源并明确通道是否可用。此前的 **358.90 MiB** 属于误选的 Windows Electron 目录。移除 Linux Node 的体积收益待两份镜像实测。[根镜像](../../Dockerfile.server) · [归档启动器](../../scripts/build-server.ts) · [生产资源检查](../../packages/server/src/distribution-resources.ts) |
| Electron 桌面 | 现有 Windows 0.6.20 解包样本有 **1 个 `bun.exe`、0 个独立 `node.exe`**。实跑主程序读取到 Electron 45.6.1 内置 Node 24.23.0。桌面 Pi 使用随包 Bun，WhatsApp 默认复用 Electron 的 Node。主窗口由 Chromium 渲染 | 保留 Electron 就要保留它的 Node。桌面用户为这些内置能力无需再装 Node。改构建命令也省不掉 Electron 内置的字节。[Electron 进程模型](https://www.electronjs.org/docs/latest/tutorial/process-model) · [Pi 路径解析](../../packages/shared/src/agent/backend/internal/runtime-resolver.ts) · [消息适配器](../../packages/messaging-gateway/src/adapters/whatsapp/index.ts) |
| 工作区与第三方工具 | 自动化脚本默认 Bun，也支持显式 `runtime: node`。脚本沙箱和数据转换工具公开 Node 选项。MCP stdio 按配置启动命令，已有 Pages 模板会生成 `node build.mjs` | 无头版保留显式 Node 的解析和报错。打包模式实测可通过绝对路径 `PHANERIS_NODE` 启用真正的 Node。依赖 `npx` 的 MCP 还需要对应命令可用。新模板可以改用 Bun，已有用户脚本和第三方工具需保留原语义。[脚本解析](../../packages/session-tools-core/src/runtime/resolve-script-runtime.ts) · [自动化执行](../../packages/shared/src/automations/script-executor.ts) · [MCP stdio](../../packages/shared/src/mcp/client.ts) · [Pages 模板](../../apps/electron/resources/docs/pages-scaffold.mjs) |

`node:fs` 等导入标明所用 API。判断是否需要独立 Node，要看实际执行文件、原生模块和调用约定。当前内部字段 `nodeRuntimePath` 在 Pi 的打包路径上指向 Bun。区分 Pi 启动器和用户脚本运行时，比批量改写导入更能消除架构歧义。[运行时解析](../../packages/shared/src/agent/backend/internal/runtime-resolver.ts) · [Bun 的 Node API 兼容表](https://bun.com/docs/runtime/nodejs-compat)

### WhatsApp 的兼容性与验签

现有构建注释把 Baileys 的加密依赖列为 Bun 无法启动 worker 的原因。将同一份 CJS 产物复制到工作区外，以 Bun 1.4.5 和 Node 24.23.0 分别启动，两者都返回了预期的未连接响应，都加载了 Baileys 并走到预设的状态目录错误分支。另测 Baileys 7.0.1 的公开 ESM 入口，密钥协商、WASM HKDF 和临时身份状态写入读回在两端均通过。这些结果支持用现有的 `PHANERIS_MESSAGING_NODE_BIN` 指向 Bun 做通道试验。[构建脚本](../../scripts/build-wa-worker.ts) · [无头配置入口](../../packages/server/src/index.ts) · [运行结果与产物指纹](dependency-retirement-2026-12-09/runtime-compatibility.json)

**两种运行时都有同一个验签错误。** 正常签名返回成功，应当拒绝的负例也返回成功。当前 Baileys 包装层按异常判断失败，所装的 libsignal 6.0.0 可以用布尔值报告失败。应修正依赖组合或适配层，并锁定负例回归。再用测试账号逐项验配对、双向收发、媒体、断线重连和进程重启后的会话恢复，最后切换该 worker 的默认解释器。本次仅使用合成材料和离线协议，未验证线上会话。[专项实验数据](dependency-retirement-2026-12-09/runtime-compatibility.json)

### 构建性能与桌面替代

Windows x64 上用两个固定运行时直接执行 Vite 8.4.1 的三份生产配置，六次均成功。Viewer、WebUI、桌面 renderer 各生成 **421、543、555** 个 JS 文件，两组文件数量分别相同，每组的 Bun 产物 JS 总量都比 Node 多 **2 字节**，产物哈希有差异。另用桌面配置及相同输出路径测试 Git Bash、`pipefail` 和 `tee`，两端各预热一次再各测三次。Bun 中位 **20.47 秒**（13.46–30.59），Node 中位 **17.84 秒**（17.03–26.13）。这组数据支持 Bun 构建的可行性，还不足以判定速度优势。网页加载时间、应用启动、内存和吞吐量需要单独的产品测量。[构建原始数据](dependency-retirement-2026-12-09/runtime-compatibility.json) · [历史 Windows 管道问题](../verification/ci-repair-2026-10-16.md)

可以先让日常构建显式使用 Bun，在三平台 CI 保留 Node 对照。当前桌面构建脚本显式运行 Node 版 Vite，多处用 `node --check` 验证 CJS，发布与原生验收还用到 electron-builder、Playwright 和 `node-pty`。Bun 的 CLI 默认遵循工具的 Node shebang，普通 `bunx vite` 也可能启动 Node。签名、自动更新及原生终端验收通过后，再决定哪些开发机或 CI 任务可以撤掉独立 Node。[renderer 构建脚本](../../scripts/electron-build-renderer.ts) · [CI 配置](../../.github/workflows/validate.yml) · [bunx 解释器选择](https://bun.com/docs/pm/bunx)

桌面也要移除内置 Node，可以单独做 **Electrobun** 原型。它用 Bun 跑主进程，默认使用系统 WebView，也支持随包 CEF。原型可复用 React 界面与现有 RPC。用同一条工作流验收工作区窗口、浏览器面板操控、PTY 启动和调整尺寸、关闭后恢复状态，再验签名更新。现有浏览器面板直接依赖 Electron 的 `webContents.debugger` 和 Chromium CDP。选择系统 WebView 时，macOS、Linux 和 Windows 需分别验证。若必须随包 Chromium，需重新测量安装体积。原型应同时比较冷启动至可交互、完整进程树内存和更新包大小。[浏览器面板](../../apps/electron/src/main/browser-cdp.ts) · [原生终端](../../apps/electron/src/main/terminal-manager.ts) · [更新链](../../apps/electron/src/main/auto-update.ts) · [Electrobun 官方架构](https://docs.electrobun.dev/electrobun/guides/what-is-electrobun/)

## 实施和验收

1. **先交付低风险清理。** 把 5 处声明、失效 override 和未挂载补丁单列。复核锁差异后做干净 frozen install，跑三端生产构建、Gantt 与 Markdown、Pages 夹具和 Sentry 事件冒烟。旧 trust、类型归属和 Python 单脚本精简便于另行回退。
2. **并列处理分发与 Office。** 分别建立无头归档文件清单以及主进程体积基线。Office 先只改变加载边界，再改变转换后端；以离线文件、旧格式与有界失败验收。Windows 的 DMG 资源过滤可以单独交付。
3. **收口编辑器与 Pi 的旧协议层。** 先以现有原始 Markdown 语料比较写回，再切换公开默认值。Pi 单独以四份 schema、类型检查、子进程工具清单及调用回包验收。
4. **较大迁移按测量排序。** 先测消息 SDK 分出后的未启用通道冷启动和已启用通道首连，再评估拖拽与高亮。性能比较固定同一机器与发布配置，分别记录冷启动到可交互的 p50/p95、主进程与 worker 峰值内存、第一次文件预览耗时、安装包和无头归档体积。每个候选沿同一测试集与当前版本比较。

以上是审计阶段的样本和基线。实施阶段的实际选择及验证见下文。[实验记录](dependency-retirement-2026-12-09/experiments.json)

## 实施结果

外部锁路径从 **1,607 降到 1,517**，不同外部包名从 **1,395 降到 1,344**。Windows 桌面主入口由对照基线的 **19.34 MiB 降到 10.35 MiB**，约少 **46.5%**。移出桌面运行目录的三张 DMG 背景原先解包占 **12.80 MiB**。历史本地 NSIS 安装包为 **200.08 MiB**，本轮未签名产物为 **197.58 MiB**。`main.cjs` 的新回归门禁是 13,000,000 字节。公共 npm 审计剩 **3 条中危和 1 条低危**，OCR 的严重公告已退出。[打包体积门禁](../../scripts/bundle-report.ts) · [依赖审计门禁](../../scripts/audit-dependencies.ts)

另用同一台 Windows 机器上的 Node 24.23.0，在新进程里交替用 `vm.Script` 编译旧 0.6.20 解包产物与新 `main.cjs`，各测七次。中位数由 **850 ms 降到 374 ms**，样本 p95 由 **1,042 ms 降到 564 ms**。计时只覆盖 V8 编译，进程启动、读盘、模块执行和窗口呈现另行计量。Windows 无头装配记录 **265 个外部包路径**，目录约 **279 MiB**，包含运行资源。

在同一台 Windows 机器上，用 Electron 45.6.1 交替运行 `09326f89d` 基线与当前的桌面生产构建。每版预跑一次，再用五份新建的测试配置测量，关闭消息通道。进程启动到工作区可交互的中位数由 **7.76 秒降到 6.80 秒**，五次样本的 p95 由 **8.70 秒降到 7.65 秒**。主进程在该时点的 RSS 中位数由 **213.4 MiB 降到 190.3 MiB**。旧版启动用时为 7.030、7.425、7.763、8.124、8.700 秒，新版为 6.414、6.461、6.795、7.583、7.651 秒。

| 范围 | 实施决策 |
| --- | --- |
| 依赖归属 | 移除了无消费者的直接声明、旧 Markdown 引擎、废弃的 terminal 类型、未挂载补丁和无实例的信任授权。Fontsource、WebUI 样式、治理脚本和测试依赖在实际消费者处声明，共享版本用 Bun catalog 管理。工作准备契约归入 core。技能与配置读取复用 YAML，Markdown 正文保留换行。[根声明](../../package.json) · [前置元数据解析](../../packages/shared/src/utils/front-matter.ts) |
| Office | 先试了 OfficeParser，再选用 MdGate 0.6.26 的六个格式转换器。附件与制品预览共用独立、有超时的 worker。样本覆盖单格 XLSX、XLS、DOC、PPT、ODT、ODS、ODP，离线确认旧 PPT 的演讲者备注可读。Office 文本提取包由构建阶段编入 worker，服务端无需再复制转换器安装树。[Office 边界](../../packages/server-core/src/services/office-text.ts) · [格式入口](../../packages/server-core/src/services/office-text-worker.ts) · [MdGate 格式说明](https://github.com/mdgate/converters/) |
| 无头分发 | 以服务工作区的运行时声明为起点，遵循实际的包解析位置，保留嵌套版本和目标平台原生资源。归档与 Docker 共用装配器。Docker 的最终阶段只接收运行目录、WebUI 与 uv，WhatsApp 仍使用系统 Node。桌面安装器直接消费 DMG 原画资源，应用运行目录省去三份背景。[运行闭包](../../scripts/build/server-runtime-deps.ts) · [分层镜像](../../Dockerfile.server) · [桌面资源](../../apps/electron/scripts/copy-assets.ts) |
| 编辑器和交互 | Tiptap 统一使用官方 Markdown，保留有损导入时的源码编辑。Pi 使用新版 TypeBox。看板和列表迁到同一版 dnd-kit。文件阅读器与 Markdown 共用高亮 worker 和缓存，JSON 树由所有入口按需装载。[编辑器](../../packages/ui/src/components/markdown/TiptapMarkdownEditor.tsx) · [高亮队列](../../packages/ui/src/components/markdown/code-highlight.ts) · [拖拽验收](../../scripts/verification/drag-reorder-workflow.ts) |
| 消息通道 | 飞书、企微和 Telegram 的 SDK 在通道启动时加载。Windows 桌面构建带齐三个独立模块。WhatsApp 在已锁定版本上修正签名校验，并加上离线回归。试装 Baileys 7.2.0 时其要求的 `baileys-core ^0.6.1` 无法由注册表解析。[桌面构建](../../scripts/electron-build-main.ts) · [验签回归](../../packages/messaging-whatsapp-worker/src/baileys-crypto.test.ts) |
| Python | 仅移除了 DOCX 工具的 Pillow 声明，pypdf 升到 7.3.1，icalendar 升到 7.3.3，文档工具测试 24/24 通过。[文档工具测试](../../scripts/test-doc-tools.ts) |

同机用 Node 24.23.0 在常驻进程中预热一次、计时七次，MdGate 对原来的 DOCX、单格 XLSX 与 PPTX 样本中位约 **27.11、1.60、8.85 ms**，OfficeParser 对照为 **386.11、10.49、47.34 ms**。计时包含解析和序列化。六个旧 Office 与 OpenDocument 样本另经同一份编译产物在 Bun 和 Node 下验证。新版 Office worker 原始大小 **365,621 字节**。

用两代 Windows 解包产物各上传一次四单元格 XLSX，均通过真实附件 RPC 写出预期 Markdown。首次提取单次用时由 **531 ms 到 687 ms**，覆盖附件 RPC、文件读写及转换。新版在同一进程内启动 Office worker。

**候选试验。** Tree-sitter Bash 在 15 条普通命令上的热解析约 **0.032 ms/条**，当前解析器约 **0.466 ms/条**。两个 WASM 文件共 **1,586,987 字节**。既有权限判断还依赖 AST 节点和失败语义，生产仍使用现有 Bash 解析器。Shiki 的 JavaScript 正则引擎在 15 个语言与主题组合中有 14 个输出和 Oniguruma 一致，应用继续用 Oniguruma。Bun/Node 统一按协作决定暂缓。[Tree-sitter WASM](https://github.com/microsoft/vscode-tree-sitter-wasm) · [Shiki 引擎](https://shiki.style/guide/regex-engines)

**Windows 验收。** 干净安装、全工作区类型检查、lint、三端生产构建和脱离源码目录的 10 项无头验证通过。Windows x64 解包产物通过 7 项原生启动检查。原生客户端长流程在第二次按 Escape 关闭阅读器时超时，干净构建的 `09326f89d` 基线在同一断言复现。[打包烟测](../../scripts/build-smoke.ts) · [原生启动验收](../../scripts/verification/local-startup-native-workflow.ts) · [原生会话验收](../../scripts/verification/native-client-workflow.ts)

**跨平台验收。** Linux x64、Linux ARM64 和 macOS 的归档解包与离线启动已接入手动验证矩阵。本轮执行环境为 Windows x64。真实消息账号、签名更新与最终 Linux 容器镜像需要对应环境。[归档验证矩阵](../../.github/workflows/validate-server.yml) · [容器验收](../../scripts/verification/container-workflow.ts)
