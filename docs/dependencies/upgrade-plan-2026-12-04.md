# Phaneris 全项目依赖评估与升级计划

采样于 2026-12-04 上海时间，本地 `main` 的 `a1798a850`，Phaneris 0.6.15。评估期间分支前进至 `3869f465c`，差异仅涉及两份测试和一份视觉检查记录。14 份 manifest 和锁文件的 SHA-256 再次核对一致。

**建议启动本轮升级。** 173 个 JavaScript 直接控制项中，81 个有更高稳定版。73 个以最新稳定版为目标，5 个先升到已知兼容线，3 个保留当前版本。另有 1 个已在使用 v2 专属 API 的包沿既有 alpha 通道维护。优先处理安全门禁，然后升级运行时、按功能成组更新，最后处理需要迁移数据或接口的模块。[逐项目标](upgrade-plan-2026-12-04/targets.md) · [版本、锁图与验证数据](upgrade-plan-2026-12-04/inventory.json)

## 一、先修当前失败的安全门禁

用项目指定的 Bun 1.4.4 对官方 npm registry 实跑，得到 **38 条公告，其中 1 条 critical、22 条 high、13 条 moderate、2 条 low**。22 条 high 均触发仓库相对既有基线的失败。19 条 high 集中在 `tar`。Phaneris 导入插件时直接调用 `tar.x()`，WebSocket 则承载服务端 RPC。两条路径都应先处理。[插件导入入口](../../packages/shared/src/plugins/import.ts) · [仓库审计规则](../../scripts/audit-dependencies.ts) · [tar 公告](https://github.com/advisories/GHSA-7c32-79xj-j3jp) · [ws 公告](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)

在独立临时目录复制 14 份 manifest、锁文件、Bun 配置和补丁，用 `bun install --lockfile-only --ignore-scripts` 解析。各行均重新运行 `bun audit`。

| 已验证的候选锁图 | 公告数 | high | 结果 |
| --- | ---: | ---: | --- |
| 当前工作区 | 38 | 22 | 仓库门禁失败 |
| 仅把自有 `tar 7.5.22 → 8.1.2`、`ws 8.22.1 → 8.23.1` | 37 | 21 | 插件和 RPC 顶层到目标。`app-builder-lib/tar`、`node-gyp/tar` 仍是 7.5.22 |
| 再将请求范围 `tar@^7.5.7`、`tar@^7.5.4` 定向到 8.1.2 | 17 | 2 | 锁图只剩 tar 8.1.2。这两处跨越构建工具声明的主版本 |
| 再将 DOMPurify 更新到 3.5.1，将 `minimatch@^11.0.5` 更新到 11.0.10 | **13** | **0** | 仓库门禁退出码 **0**。仍有 1 critical、10 moderate、2 low |

**实施条件。** 先提交产品入口的 `tar`、`ws`，再单独处理构建链。当前 `app-builder-lib 26.18.1` 和更新的 `node-gyp 13.1.0` 仍请求 tar 7。7.x 的最高稳定版 7.5.24 也低于多条公告的修复线。定向覆盖已证实能消除扫描命中，仍需用实际原生模块构建、Electron 安装包和干净安装验收。DOMPurify 的两个父范围及 glob 对 minimatch 的范围均已允许目标，优先在这些范围内更新锁实例。若需要复现试算，`verification.p0.over` 记录全部选择器。保留 Pi 自己精确锁定的 minimatch 11.0.9。[builder 依赖](https://registry.npmjs.org/app-builder-lib/26.18.1) · [node-gyp 依赖](https://registry.npmjs.org/node-gyp/13.1.0) · [DOMPurify 公告](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j) · [minimatch 公告](https://github.com/advisories/GHSA-cf2h-pxjq-68xw)

剩余 critical 来自 `node-tesseract-ocr 2.2.1`，该包暂无更高稳定版。仓库补丁和本机安装源码均使用 `execFile`，发版前复跑现有 OCR/缓存验证。其余公告按父链继续清理，重点是 `hono 4.13.11 → 4.13.23`、`@hono/node-server 2.1.3 → 2.1.11`、自有 `glob 14.0.4 → 15.0.0`，以及旧 minimatch 和 KaTeX 副本。保留现有安全基线，逐项记录剩余来源。[OCR 补丁](../../patches/node-tesseract-ocr@2.2.1.patch) · [现有验证](../../scripts/verification/verify-dependency-upgrade-security.cjs)

## 二、升级顺序与验收

| 顺序 | 主要目标与必要性 | 合并前应取得的结果 |
| --- | --- | --- |
| A · 安全 | 上述 tar、ws、DOMPurify、minimatch 和 glob。消除当前 22 条新增 high | 插件导入和错误清理、RPC 心跳与断线恢复、预览文件清洗、打包与原生模块构建通过。附候选锁图、原始审计与门禁结果 |
| B · 运行时与分发 | Electron **45.2.3 → 45.6.1**，Bun **1.4.4 → 1.4.5**，uv **0.13.7 → 0.13.12**。Sharp **0.35.5 → 0.35.6** 与 libvips **1.3.4 → 1.3.5** 成组。Python 独立变更见下节 | 根声明、builder 精确 pin、Bun 类型、CI、Docker 和打包工具同步。空缓存 frozen install、三平台启动、node-pty/koffi/Sharp 加载、容器和安装包验收。记录二进制实际版本和产物哈希 |
| C · 网络与消息 | 自有 OpenAI **7.53.0 → 7.69.0**、Undici **8.12.4 → 8.14.0**、jose **6.2.15 → 6.2.19**、Lark **1.76.0 → 1.77.0**、grammY **1.46.0 → 1.48.0**。MCP 先治理现有 HTTP 父链 | 代理与 NO_PROXY、取消、鉴权续期、消息收发、子进程与重连通过。Pi AI 精确依赖的 OpenAI 7.59.0 和 Pi coding-agent 精确依赖的 Undici 8.12.4 继续由 Pi 维护 |
| D · 编辑器、预览与交互 | Tiptap **3.33.0 → 3.35.1** 与 core/pm、ProseMirror 成组。React-PDF **11.1.0** 与 PDF.js **6.5.438** 成组。i18next **27.2.10** 配 react-i18next **18.0.3**。Gantt **2.8.4** 配 Grid **2.7.8**。其余组件、图标、动画、解析器按清单更新 | Markdown 往返、输入法、撤销、公式、PDF 离线渲染与提取、语言切换、时间线拖拽及保存通过。旧版创建的数据在升级后可重开 |
| E · 构建与验证工具 | Vite **8.3.6 → 8.4.1**、React 插件 **6.3.1**、Babel 四包 **8.1.5**、ESLint **10.16.0**、Playwright **1.65.2**、axe-core **4.14.1**。CI 的 setup-uv **10.3.3 → 10.4.2** | Electron、Web UI、viewer 的生产构建通过。同步 Playwright 浏览器 revision，跑类型、lint、i18n、无障碍及体积门禁。setup-uv 固定新 tag 的完整 SHA |
| F · 独立迁移 | WhatsApp/Baileys **7.0.1**、MCP **2.4.0**、Sentry Electron **8.5.0**、FullCalendar **7.1.5**、Office 预览器 **1.0.0**、Croner **11.0.1**、ExifTool **39.4.0** 各自留回退点 | 分别验证已有凭据、协议兼容、事件上报、真实日历拖拽、离线 Office 打开、历史 cron 与夏令时、带元数据文件读取。按功能独立放行 |

**整组版本也做了隔离试算。** 将 73 个最新稳定目标、5 个兼容更新、1 个既有 alpha 更新合并为 79 个同名包变更，沿用 A 批定向规则。Bun 1.4.4 对 **79/79** 个包解析到预定版本。PDF.js 为 6.5.438，Gantt/Grid 使用 core 2.6.2，应用内 Sentry core 为 11.16.0，构建插件另带 11.23.0。此时 npm 审计剩 11 条。再在 MCP v1 已允许的范围内解锁 Hono 4.13.23 与 Node 适配器 2.1.11，**最终剩 4 条，仓库门禁通过**。余项为已打补丁的 OCR 1 条 critical、旧 minimatch 父链 2 条 moderate、旧 KaTeX 父链 1 条 low。[整组锁结果与逐条公告](upgrade-plan-2026-12-04/inventory.json)

两次直接请求官方 registry 的整组解析超时。成功试算通过临时本地端点传递相同的官方元数据，再向官方 registry 审计。最后一轮取 playwright-core 元数据时有一次超时，解析随后成功，锁中 1.65.2 的 integrity 与官方发布记录相符。实施时从正式源生成发布锁并完成空缓存安装。MCP 换包、解释器和真实业务 E2E 单独验收。

Electron 45.6.1 带 Chromium 156.0.8078.129 和 Node 24.23.0。项目 `.node-version` 先从 24.22.2 对齐到 **24.23.0**，共享类型对齐 24.19.4。最新生产 LTS 为 **26.14.0**，可另外对开发环境、独立服务端和容器做 Node 24/26 双版本验证。通过后将独立入口升 26。桌面 WhatsApp worker 仍要能在 Electron 内嵌的 Node 24 上运行。Docker Hub 已确认 Bun 1.4.5-slim 有 amd64 与 arm64 镜像。实际系统包版本在本轮容器重建时采样。[Electron 发布页](https://releases.electronjs.org/release/v45.6.1) · [Node 发行索引](https://nodejs.org/dist/index.json) · [Bun 发行说明](https://github.com/oven-sh/bun/releases/tag/bun-v1.4.5) · [Docker 镜像元数据](https://hub.docker.com/v2/repositories/oven/bun/tags/1.4.5-slim)

阶段 D 要同步更新传递的 `@tiptap/extensions` 和 `@tiptap/extension-list` 至 3.35.1，分别满足 placeholder 和 task 扩展的精确 peer。阶段 E 要复核两条已有的声明冲突。React 和 jsx-a11y 的 ESLint 插件只声明支持到 ESLint 9，项目已在用 10.14.0。markitdown-js 声明 TypeScript ^5.7.3，项目已在用 7.0.2。保留 Electron/可访问性规则和文档转换的真实执行结果。仅消除安装警告不足以放行。[ESLint React 插件声明](https://registry.npmjs.org/eslint-plugin-react/7.37.5) · [jsx-a11y 插件声明](https://registry.npmjs.org/eslint-plugin-jsx-a11y/6.10.2) · [markitdown-js 声明](https://registry.npmjs.org/markitdown-js/0.0.14)

## 三、重新评估以往暂缓的项目

- **PDF 解除旧限制。** 旧 react-pdf 11.0.0 精确依赖 PDF.js 6.3.289，新版 11.1.0 精确依赖 6.5.438，恰好是本次最高稳定版。同步 Electron、Pi agent server、UI peer 及所有 react-pdf 消费者，验三个渲染入口使用的 worker 和 Pi 的无界面 PDF 文本提取。[React-PDF 发布](https://github.com/wojtekmaj/react-pdf/releases/tag/v11.1.0) · [发布包声明](https://registry.npmjs.org/react-pdf/11.1.0)
- **WhatsApp 可以进入迁移。** Baileys 6.7.24 可升到正式版 7.0.1。新包使用 npm 的 libsignal 6.0.0，替代当前 Git 提交 `bcea72d`。以现有 worker 源码、esbuild 0.28.2、生产 CJS/node24 参数在隔离目录构建成功。产物脱离 node_modules，在当前 Electron 的 Node 24.22.2 中成功加载 Baileys，并到达预设的本地凭据目录错误分支。该探针在联网配对前结束。首次隔离 Bun 安装超时，探针使用 npm 安装官方包并禁用生命周期脚本。实施时还需通过 Bun frozen install，并用旧凭据副本验 LID/电话号码映射、媒体、重连及回退。[官方迁移指南](https://github.com/WhiskeySockets/docs/blob/main/migration/v7.mdx) · [现有 worker 构建入口](../../scripts/build-wa-worker.ts)
- **MCP v2 是换包迁移。** 旧包 `@modelcontextprotocol/sdk` 已到其最新 1.32.2。将自有调用迁至 `@modelcontextprotocol/client`、`@modelcontextprotocol/server` 2.4.0，并按实际 transport 补齐适配。先覆盖 stdio、Streamable HTTP、OAuth、动态工具和断线重连，再清理旧导入。`@google/genai` 当前仍声明 v1，可保有独立传递副本。[官方迁移文档](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/migration/index.md) · [v2.4.0 发行](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.4.0)
- **FullCalendar 可试 7.1.5。** 它精确带 core 7.1.5，要求 temporal-polyfill ^1.0.7，项目 1.0.8 已满足，本轮可同升 1.0.9。历史实测失败的是 7.1.3。当前业务仍读取 `[role='gridcell'][data-date]`。用 7.1.0 与 7.1.5 对照实测日、周、月视图的真实指针拖拽、调整时长和刷新后保存。既有工作流含 7.1.0 版本断言和回调回退路径，更新候选版本断言时应保留真实操作的单独结果。[历史复核](../verification/upgrade-2026-10-19-review.md) · [当前工作流](../../scripts/verification/upgrade-0153-calendar-drag-workflow.ts)
- **Office 预览器 1.0.0 可单独升级。** 当前入口直接导入 viewer、officePlugin 和 CSS。先在旧预览器树内修 DOMPurify，再用实际 DOCX、XLSX、PPTX 和离线场景验导出、资源加载与体积。CAD 模块为上游可选 peer，按启用的能力处理。[Office 入口](../../apps/electron/src/renderer/components/content-panels/OfficeFilePreview.tsx) · [预览器包声明](https://registry.npmjs.org/@open-file-viewer/core/1.0.0)

### 八项暂不能采用最高稳定版的控制项

| 控制项 | 当前 → 本轮目标 | 最高稳定 | 放行更高版本的条件 |
| --- | --- | --- | --- |
| `@sentry/react` | 10.75.0 → **11.16.0** | 11.23.0 | Electron SDK 8.5.0 固定 core/browser 11.16.0，与 React SDK 11.16.0 同核。待 Electron 跟进或证明双核的事件上下文与去重正确。Vite 插件在构建进程可升 11.23.0 |
| `@svar-ui/react-core` | 2.6.1 → **2.6.2** | 2.6.4 | 新 Gantt 与 Grid 均精确依赖 2.6.2。待两者上调或验证重复实例下的编辑、选择和拖拽 |
| `@types/node` | 24.19.2 → **24.19.4** | 26.6.11 | 共享代码仍运行于 Node 24。纯 Node 26 入口可独立切换 |
| `postcss-selector-parser` 限定覆盖 | 6.1.5 → **6.1.6** | 7.2.1 | Typography 精确请求 6.0.10。该覆盖保持在已采用的 6.x 回补线，等待父包接受 7 |
| `ag-psd` | 31.0.1 → **31.0.3** | 34.2.3 | 项目已有 31.x override，新预览器仍要求 ^30.2.0。34.x 须验证代表性 PSD 文件及上游调用契约 |
| `cross-spawn` | **7.1.2** | 8.0.0 | Pi coding-agent 和 pi-mcp 精确固定 7.1.2，MCP 及构建工具亦请求 7.x。等父包解除约束 |
| `katex` | **0.18.10** | 0.19.1 | Tiptap 数学扩展 3.35.1 的 peer 接受到 0.18.x。旧的 0.16.47 另由 Mermaid、remark/rehype 父链维护 |
| `markdown-it` | **14.3.3** | 15.0.3 | ProseMirror Markdown 与 tiptap-markdown 均只声明 14.x。待父包适配，或以解析、往返语义验证替代实现 |

这些约束来自发布包自身声明。项目另有 `uuid` 的 11.1.1 override，当前锁实例的消费者 Mermaid 明确接受 14，可升 **14.0.3**，验图表和打包导入。已有的 `@uiw/react-json-view 2.0.0-alpha.43` 则用了 v2 主题与组合组件，可单独升 **alpha.46**。稳定线 1.12.2 会要求改写这些接口。[Sentry Electron](https://registry.npmjs.org/@sentry/electron/8.5.0) · [Gantt](https://registry.npmjs.org/@svar-ui/react-gantt/2.8.4) · [Tiptap 数学扩展](https://registry.npmjs.org/@tiptap/extension-mathematics/3.35.1) · [JSON 预览入口](../../packages/ui/src/components/overlay/JSONPreviewOverlay.tsx)

## 四、Python 工具与平台边界

八个脚本共用 13 个直接包。**6 个有新版本，均以最新稳定版为目标**。pypdf **6.21.4 → 7.2.0**，pypdfium2 **5.15.0 → 5.15.2**，markitdown **0.1.9 → 0.1.10**，pillow-heif **1.8.1 → 1.9.0**，icalendar **7.3.0 → 7.3.2**，python-dateutil **2.9.0.post0 → 4.0.0**。Pillow 13.0.0 等其余 7 个已是目标。按原 PEP 723 声明保留 markitdown 的 pdf、pptx、docx、xlsx extras。[Python 逐脚本清单](upgrade-plan-2026-12-04/targets.md) · [markitdown 的 Python 范围](https://pypi.org/project/markitdown/0.1.10/)

| 解释器与依赖组合 | 本轮重新解析的结果 | 决定 |
| --- | --- | --- |
| 3.12.16，当前 / 六项更新后 | Windows x64 分别为 43 / 42 包 | 可先升级工具包，保留解释器回退点 |
| **3.13.18**，六项更新后 | Windows x64/arm64、Linux x64/arm64 各 42 包。macOS arm64/x64 各 46 包。六个目标全部成功 | **建议作为共同运行时目标**。更新 resolver 常量、8 组包装入口和验证夹具，各平台再执行真实文件转换 |
| 3.14.10，六项更新后 | Windows x64、Linux x64 成功。macOS 13 arm64 的 onnxruntime 平台条件不匹配。即便以 macOS 14 为下限，Intel Mac 仍缺少 cp314 wheel | 等候兼容 wheel 或调整依赖后重测 |
| 3.15.2，六项更新后 | markitdown 0.1.10 声明 `>=3.10,<3.15`，Windows 候选也未解析成功 | 等待 markitdown 与相关二进制依赖支持 |

使用当前固定的 uv 0.13.7，以实际 3.12.16 解释器和显式目标版本、平台解析。有成功结果的组合共含 55 对不同的 PyPI 包名与版本，逐对查询官方 PyPI 元数据及 OSV，均无公告命中。运行时验收仍需在目标解释器下覆盖 PDF、HEIC、Office、iCalendar 时区和重复事件。[Python 发行列表](https://www.python.org/downloads/) · [OSV 查询接口](https://google.github.io/osv.dev/post-v1-querybatch/) · [解析结果](upgrade-plan-2026-12-04/inventory.json)

验收夹具也有内嵌的 PEP 723 声明。升级时应核对 PDF 工作流和样本生成器中的固定值，让用于验证新版本的场景实际装入新库。历史结果复现脚本保有自己的版本基线。[PDF 工作流](../../scripts/verification/upgrade-0153-pdf-workflow.ts) · [样本生成器](../../scripts/verification/upgrade-0153-pdf-fixtures.ts)

## 五、覆盖范围与交付判断

- **JavaScript。** 根及 13 个工作区，共 14 份 manifest。检查 dependencies、dev、optional、peer、11 条 overrides 和 3 个有效 patch。161 个唯一外部直接包名，合并仅由 override/patch 控制的名字后为 173 项。全部 1,771 个外部锁实例对应 1,428 个名字，其中 1,426 个来自 npm，另有 SheetJS 官方 CDN 与 libsignal Git。684 个名字至少有一个较旧副本，共 952 个实例低于各自最高稳定版。逐父依赖列出的可用版本供实施时解锁，精确约束继续由声明方维护。[完整锁图](upgrade-plan-2026-12-04/inventory.json)
- **已对齐的基础依赖。** Pi 1.8.0 在锁中有 8 个同版包，6 个由项目直接声明。React/DOM 19.3.1、TypeScript 7.0.2、esbuild 0.28.2、Zod 4.6.7 均已对齐。electron-builder 26.18.1、electron-updater 6.8.12 比各自 latest 标签高一个补丁，本轮保留已用的稳定版本。SheetJS 保持官方 CDN 0.20.3。3 个有效补丁分别保护 OCR、HTTP 缓存和 SheetJS buffer 读取。目录里旧的 4.2.0 缓存补丁没有挂载。`@shikijs/transformers` 只有配置，没有锁实例。[Pi 发行](https://github.com/earendil-works/pi/releases/tag/v1.8.0) · [SheetJS 官方分发](https://docs.sheetjs.com/docs/getting-started/installation/nodejs/)
- **宿主和 CI。** 4 个 Actions、Docker 标签与 9 个 APT 项、CI 图形与隔离工具、Windows 构建/签名以及可选的 RTK、Tesseract 均列入环境表。APT 和宿主工具在构建时解析，当前没有实际镜像内系统包清单。本机默认 Bun 1.4.3、Node 24.15.0 与项目 pin 分开记录。静态字体、图标和用户自行接入的服务按各自资产或配置管理。[环境逐项表](upgrade-plan-2026-12-04/targets.md)
- **合并与回退。** 每批提交保持 manifest、锁文件、pin 和必要适配一致。在独立 checkout 保存旧锁与产物。每批跑对应 E2E，合并前跑 `bun install --frozen-lockfile`、`bun run audit:dependencies`、`bun run validate:ci`、`bun run build:smoke`、`bun run test:clean-install`。桌面批次另跑 `electron-pin:check`、`runtime:check` 和原生打包，涉及凭据格式时用副本验证恢复。报告中的实测范围为元数据、隔离锁解析、审计、Python 跨目标解析和 WhatsApp 离线加载。完整 E2E、三平台二进制及真实账号仍属于实施验收。

[实施失败场景](upgrade-plan-2026-12-04/failure-matrix.md)

[实施与验收记录](dependency-upgrade-2026-12-04.md)
