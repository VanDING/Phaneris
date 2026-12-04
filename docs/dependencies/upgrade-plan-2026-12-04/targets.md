# 逐项升级目标

适用快照为 Phaneris 0.6.15，2026-12-04。173 个 JavaScript 控制项按包名排序。阶段字母对应主报告中的实施顺序。每个包的官方元数据、工作区位置、声明范围、锁实例和直接父依赖均可在数据文件中按名称查询。[升级计划](../upgrade-plan-2026-12-04.md) · [可检索清单](inventory.json)

## JavaScript

| 包或控制项 | 当前 | 最高稳定 | 本轮目标 | 阶段 | 决定与依据 |
| --- | --- | --- | --- | --- | --- |
| `@azure/identity` | 4.14.1 | 4.14.1 | 4.14.1 | — | 已是稳定目标 |
| `@babel/core` | 8.1.0 | 8.1.5 | 8.1.5 | E | 联动升至最新。构建与验证工具随同族更新。运行类型、lint、生产构建和浏览器工作流。 |
| `@babel/eslint-parser` | 8.0.7 | 8.1.5 | 8.1.5 | E | 联动升至最新。构建与验证工具随同族更新。运行类型、lint、生产构建和浏览器工作流。 |
| `@babel/preset-react` | 8.0.1 | 8.1.5 | 8.1.5 | E | 联动升至最新。构建与验证工具随同族更新。运行类型、lint、生产构建和浏览器工作流。 |
| `@babel/preset-typescript` | 8.0.7 | 8.1.5 | 8.1.5 | E | 联动升至最新。构建与验证工具随同族更新。运行类型、lint、生产构建和浏览器工作流。 |
| `@base-ui/react` | 1.9.0 | 1.9.0 | 1.9.0 | — | 已是稳定目标 |
| `@dnd-kit/core` | 6.3.1 | 6.3.1 | 6.3.1 | — | 已是稳定目标 |
| `@dnd-kit/dom` | 0.5.3 | 0.5.3 | 0.5.3 | — | 已是稳定目标 |
| `@dnd-kit/sortable` | 10.0.0 | 10.0.0 | 10.0.0 | — | 已是稳定目标 |
| `@dnd-kit/utilities` | 3.2.2 | 3.2.2 | 3.2.2 | — | 已是稳定目标 |
| `@earendil-works/pi-agent-core` | 1.8.0 | 1.8.0 | 1.8.0 | — | 已是稳定目标。Pi 1.8.0 同族精确锁定。 |
| `@earendil-works/pi-ai` | 1.8.0 | 1.8.0 | 1.8.0 | — | 已是稳定目标。Pi 1.8.0 同族精确锁定。 |
| `@earendil-works/pi-codemode` | 1.8.0 | 1.8.0 | 1.8.0 | — | 已是稳定目标。Pi 1.8.0 同族精确锁定。 |
| `@earendil-works/pi-coding-agent` | 1.8.0 | 1.8.0 | 1.8.0 | — | 已是稳定目标。Pi 1.8.0 同族精确锁定。 |
| `@earendil-works/pi-mcp` | 1.8.0 | 1.8.0 | 1.8.0 | — | 已是稳定目标。Pi 1.8.0 同族精确锁定。 |
| `@earendil-works/pi-schema` | 1.8.0 | 1.8.0 | 1.8.0 | — | 已是稳定目标。Pi 1.8.0 同族精确锁定。 |
| `@fontsource-variable/inter` | 5.3.0 | 5.3.0 | 5.3.0 | — | 已是稳定目标 |
| `@fontsource-variable/jetbrains-mono` | 5.3.0 | 5.3.0 | 5.3.0 | — | 已是稳定目标 |
| `@fontsource-variable/noto-sans-sc` | 5.3.1 | 5.3.1 | 5.3.1 | — | 已是稳定目标 |
| `@fullcalendar/react` | 7.1.0 | 7.1.5 | 7.1.5 | F | 专项迁移至最新。7.1.3 曾破坏 gridcell 拖拽，7.1.5 须以真实指针、调整时长、持久化放行。 |
| `@img/sharp-darwin-arm64` | 0.35.5 | 0.35.6 | 0.35.6 | B | 联动升至最新。Sharp 0.35.6 和 libvips 1.3.5 配套，分别验各平台原生模块。 |
| `@img/sharp-darwin-x64` | 0.35.5 | 0.35.6 | 0.35.6 | B | 联动升至最新。Sharp 0.35.6 和 libvips 1.3.5 配套，分别验各平台原生模块。 |
| `@img/sharp-libvips-darwin-arm64` | 1.3.4 | 1.3.5 | 1.3.5 | B | 联动升至最新。Sharp 0.35.6 和 libvips 1.3.5 配套，分别验各平台原生模块。 |
| `@img/sharp-libvips-darwin-x64` | 1.3.4 | 1.3.5 | 1.3.5 | B | 联动升至最新。Sharp 0.35.6 和 libvips 1.3.5 配套，分别验各平台原生模块。 |
| `@img/sharp-libvips-linux-arm64` | 1.3.4 | 1.3.5 | 1.3.5 | B | 联动升至最新。Sharp 0.35.6 和 libvips 1.3.5 配套，分别验各平台原生模块。 |
| `@img/sharp-libvips-linux-x64` | 1.3.4 | 1.3.5 | 1.3.5 | B | 联动升至最新。Sharp 0.35.6 和 libvips 1.3.5 配套，分别验各平台原生模块。 |
| `@img/sharp-linux-arm64` | 0.35.5 | 0.35.6 | 0.35.6 | B | 联动升至最新。Sharp 0.35.6 和 libvips 1.3.5 配套，分别验各平台原生模块。 |
| `@img/sharp-linux-x64` | 0.35.5 | 0.35.6 | 0.35.6 | B | 联动升至最新。Sharp 0.35.6 和 libvips 1.3.5 配套，分别验各平台原生模块。 |
| `@larksuiteoapi/node-sdk` | 1.76.0 | 1.77.0 | 1.77.0 | C | 升至最新稳定版。覆盖相应的消息、鉴权或内容解析入口。 |
| `@leeoniya/ufuzzy` | 1.0.19 | 1.0.19 | 1.0.19 | — | 已是稳定目标 |
| `@modelcontextprotocol/sdk` | 1.32.2 | 1.32.2 | 1.32.2 | C | 维护 v1，另迁 v2。同名包 v1 已最新。项目自有 client/server 导入另迁到新包 2.4.0。 |
| `@open-file-viewer/core` | 0.1.49 | 1.0.0 | 1.0.0 | F | 专项迁移至最新。检验 Office 文件、样式导出、离线加载与包体，安全更新 DOMPurify 可先行。 |
| `@paper-design/shaders-react` | 0.0.82 | 0.0.84 | 0.0.84 | D | 升至最新稳定版。发布线已有维护版本。随对应产品入口做渲染、交互或解析回归。 |
| `@pierre/diffs` | 1.6.4 | 1.7.2 | 1.7.2 | D | 升至最新稳定版。发布线已有维护版本。随对应产品入口做渲染、交互或解析回归。 |
| `@radix-ui/react-slot` | 1.3.0 | 1.5.0 | 1.5.0 | D | 升至最新稳定版。发布线已有维护版本。随对应产品入口做渲染、交互或解析回归。 |
| `@rolldown/plugin-babel` | 0.2.4 | 0.3.2 | 0.3.2 | E | 联动升至最新。构建与验证工具随同族更新。运行类型、lint、生产构建和浏览器工作流。 |
| `@sentry/electron` | 7.20.2 | 8.5.0 | 8.5.0 | F | 专项迁移至最新。Electron/main、preload、renderer 升级。应用内的 React SDK 先配对 core 11.16.0。 |
| `@sentry/react` | 10.75.0 | 11.23.0 | 11.16.0 | F | 先升兼容版本。8.5.0 的 Electron SDK 精确使用 core/browser 11.16.0。11.23.0 等待同核或验证可共存。 |
| `@sentry/vite-plugin` | 5.4.1 | 11.23.0 | 11.23.0 | F | 专项迁移至最新。构建期插件可单独锁版本。用私有测试项目或离线 sourcemap 产物验收。 |
| `@shikijs/transformers` | 4.6.0（配置） | 4.6.0 | 4.6.0 | D | 无锁实例。配置仍为 4.6.0，当前没有消费者。 |
| `@sinclair/typebox` | 0.34.52 | 0.34.52 | 0.34.52 | — | 已是稳定目标 |
| `@svar-ui/react-core` | 2.6.1 | 2.6.4 | 2.6.2 | D | 先升兼容版本。Gantt 2.8.4 和 Grid 2.7.8 均精确声明 2.6.2。等父包对齐后再升 2.6.4。 |
| `@svar-ui/react-gantt` | 2.8.2 | 2.8.4 | 2.8.4 | D | 联动升至最新。与 Grid 2.7.8、core 2.6.2 一起验拖拽、滚动与保存。 |
| `@svar-ui/react-grid` | 2.7.6 | 2.7.8 | 2.7.8 | D | 联动升至最新。Gantt 2.8.4 精确依赖本版。 |
| `@tailwindcss/typography` | 0.5.20 | 0.5.20 | 0.5.20 | — | 已是稳定目标 |
| `@tailwindcss/vite` | 4.3.5 | 4.3.5 | 4.3.5 | — | 已是稳定目标 |
| `@tanstack/react-table` | 9.3.1 | 9.3.1 | 9.3.1 | — | 已是稳定目标 |
| `@tanstack/table-core` | 9.3.1 | 9.3.1 | 9.3.1 | — | 已是稳定目标 |
| `@tiptap/core` | 3.33.0 | 3.35.1 | 3.35.1 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `@tiptap/extension-file-handler` | 3.33.0 | 3.35.1 | 3.35.1 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `@tiptap/extension-image` | 3.33.0 | 3.35.1 | 3.35.1 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `@tiptap/extension-mathematics` | 3.33.0 | 3.35.1 | 3.35.1 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `@tiptap/extension-placeholder` | 3.33.0 | 3.35.1 | 3.35.1 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `@tiptap/extension-task-item` | 3.33.0 | 3.35.1 | 3.35.1 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `@tiptap/extension-task-list` | 3.33.0 | 3.35.1 | 3.35.1 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `@tiptap/extension-text-style` | 3.33.0 | 3.35.1 | 3.35.1 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `@tiptap/markdown` | 3.33.0 | 3.35.1 | 3.35.1 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `@tiptap/pm` | 3.33.0 | 3.35.1 | 3.35.1 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `@tiptap/react` | 3.33.0 | 3.35.1 | 3.35.1 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `@tiptap/starter-kit` | 3.33.0 | 3.35.1 | 3.35.1 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `@tiptap/suggestion` | 3.33.0 | 3.35.1 | 3.35.1 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `@types/bun` | 1.4.4 | 1.4.5 | 1.4.5 | B | 联动升至最新。与 Bun 1.4.5、CI、Docker 和捆绑版本同步。 |
| `@types/heic-convert` | 2.1.1 | 2.1.1 | 2.1.1 | — | 已是稳定目标 |
| `@types/js-yaml` | 4.0.9 | 4.0.9 | 4.0.9 | — | 已是稳定目标 |
| `@types/katex` | 0.16.8 | 0.16.8 | 0.16.8 | — | 已是稳定目标 |
| `@types/linkify-it` | 5.0.0 | 5.0.0 | 5.0.0 | — | 已是稳定目标 |
| `@types/mdast` | 4.0.4 | 4.0.4 | 4.0.4 | — | 已是稳定目标 |
| `@types/node` | 24.19.2 | 26.6.11 | 24.19.4 | B | 先升兼容版本。Electron 和 worker 的公共 API 下限为 Node 24。26.6.11 随纯 Node 26 入口评估。 |
| `@types/react` | 19.3.0 | 19.3.3 | 19.3.3 | E | 联动升至最新。构建与验证工具随同族更新。运行类型、lint、生产构建和浏览器工作流。 |
| `@types/react-dom` | 19.3.0 | 19.3.0 | 19.3.0 | — | 已是稳定目标 |
| `@types/semver` | 7.8.0 | 7.8.0 | 7.8.0 | — | 已是稳定目标 |
| `@types/shell-quote` | 1.7.5 | 1.7.5 | 1.7.5 | — | 已是稳定目标 |
| `@types/ws` | 8.18.2 | 8.18.2 | 8.18.2 | — | 已是稳定目标 |
| `@uiw/react-json-view` | 2.0.0-alpha.43 | 1.12.2 | 2.0.0-alpha.46 | D | 沿既有预发布线。已使用 v2 专属主题和 JsonView.Copied。保留既选通道，单独验证新 alpha。 |
| `@vitejs/plugin-react` | 6.2.1 | 6.3.1 | 6.3.1 | E | 联动升至最新。构建与验证工具随同族更新。运行类型、lint、生产构建和浏览器工作流。 |
| `@vscode/ripgrep` | 1.18.0 | 1.18.0 | 1.18.0 | — | 已是稳定目标 |
| `@wecom/aibot-node-sdk` | 1.0.7 | 1.0.7 | 1.0.7 | — | 已是稳定目标 |
| `@whiskeysockets/baileys` | 6.7.24 | 7.0.1 | 7.0.1 | F | 专项迁移至最新。7 已稳定。现有 worker 可打包并离线加载。老凭据、PN/LID、配对与重连须验。 |
| `@xterm/addon-fit` | 0.11.0 | 0.11.0 | 0.11.0 | — | 已是稳定目标 |
| `@xterm/xterm` | 6.0.0 | 6.0.0 | 6.0.0 | — | 已是稳定目标 |
| `ag-psd` | 31.0.1 | 34.2.3 | 31.0.3 | F | 先升兼容版本。现有 override 为 31.x，预览器 1.0.0 仍声明 ^30.2.0。34.x 要先验证 PSD 解析。 |
| `axe-core` | 4.14.0 | 4.14.1 | 4.14.1 | E | 联动升至最新。构建与验证工具随同族更新。运行类型、lint、生产构建和浏览器工作流。 |
| `bash-parser` | 0.5.0 | 0.5.0 | 0.5.0 | — | 已是稳定目标 |
| `beautiful-mermaid` | 1.1.3 | 1.1.3 | 1.1.3 | — | 已是稳定目标 |
| `chrono-node` | 2.10.3 | 2.10.3 | 2.10.3 | — | 已是稳定目标 |
| `class-variance-authority` | 0.7.1 | 0.7.1 | 0.7.1 | — | 已是稳定目标 |
| `clsx` | 2.1.1 | 2.1.1 | 2.1.1 | — | 已是稳定目标 |
| `croner` | 10.0.1 | 11.0.1 | 11.0.1 | F | 专项迁移至最新。现有 cron 表达式、时区/DST、下一次触发与重启恢复。 |
| `cross-spawn` | 7.1.2 | 8.0.0 | 7.1.2 | C | 保留兼容版本。Pi coding-agent、pi-mcp 精确钉 7.1.2，其他父包仍声明 7.x。 |
| `date-fns` | 4.4.0 | 4.4.0 | 4.4.0 | — | 已是稳定目标 |
| `electron` | 45.2.3 | 45.6.1 | 45.6.1 | B | 联动升至最新。更新根声明和 electron-builder.yml 精确 pin，启动实际二进制核对。 |
| `electron-builder` | 26.18.1 | 26.18.1 | 26.18.1 | B | 保持较高稳定版。当前版本高于 latest 标签 26.18.0。其 app-builder-lib 是本轮 tar 验收重点。 |
| `electron-log` | 5.4.4 | 5.4.4 | 5.4.4 | — | 已是稳定目标 |
| `electron-updater` | 6.8.12 | 6.8.12 | 6.8.12 | B | 保持较高稳定版。当前版本高于 latest 标签 6.8.11。 |
| `esbuild` | 0.28.2 | 0.28.2 | 0.28.2 | — | 已是稳定目标 |
| `eslint` | 10.14.0 | 10.16.0 | 10.16.0 | E | 联动升至最新。构建与验证工具随同族更新。运行类型、lint、生产构建和浏览器工作流。 |
| `eslint-plugin-jsx-a11y` | 6.10.2 | 6.10.2 | 6.10.2 | — | 已是稳定目标 |
| `eslint-plugin-react` | 7.37.5 | 7.37.5 | 7.37.5 | — | 已是稳定目标 |
| `eslint-plugin-react-hooks` | 7.1.1 | 7.1.1 | 7.1.1 | — | 已是稳定目标 |
| `exiftool-vendored` | 38.3.0 | 39.4.0 | 39.4.0 | F | 专项迁移至最新。markitdown-js 原范围为 ^29.1.0，当前已由项目接管到 38.x。用带元数据样本和打包二进制验 39。 |
| `fflate` | 0.8.3 | 0.8.3 | 0.8.3 | — | 已是稳定目标 |
| `filtrex` | 3.1.0 | 3.1.0 | 3.1.0 | — | 已是稳定目标 |
| `follow-redirects` | 1.16.2 | 1.16.3 | 1.16.3 | C | 升至最新稳定版。更新现有 override，复验代理及跨来源敏感请求头。 |
| `glob` | 14.0.4 | 15.0.0 | 15.0.0 | A | 专项迁移至最新。自有文件枚举升至 15。逐项解锁可修的旧 glob/minimatch 分支，覆盖 Windows 路径。 |
| `grammy` | 1.46.0 | 1.48.0 | 1.48.0 | C | 升至最新稳定版。覆盖相应的消息、鉴权或内容解析入口。 |
| `gray-matter` | 4.0.3 | 4.0.3 | 4.0.3 | — | 已是稳定目标 |
| `heic-convert` | 2.1.0 | 2.1.0 | 2.1.0 | — | 已是稳定目标 |
| `http-cache-semantics` | 4.3.0 | 4.3.0 | 4.3.0 | A | 保留补丁。保留私有响应缓存加固，验收缓存与正常共享响应。 |
| `husky` | 9.1.7 | 9.1.7 | 9.1.7 | — | 已是稳定目标 |
| `i18next` | 26.7.2 | 27.2.10 | 27.2.10 | D | 联动升至最新。与 react-i18next 18.0.3、UI peer 和语言检测器联动。 |
| `i18next-browser-languagedetector` | 8.3.0 | 8.3.1 | 8.3.1 | D | 升至最新稳定版。发布线已有维护版本。随对应产品入口做渲染、交互或解析回归。 |
| `jose` | 6.2.15 | 6.2.19 | 6.2.19 | C | 升至最新稳定版。覆盖相应的消息、鉴权或内容解析入口。 |
| `jotai` | 3.0.1 | 3.1.0 | 3.1.0 | D | 升至最新稳定版。发布线已有维护版本。随对应产品入口做渲染、交互或解析回归。 |
| `jotai-babel` | 0.3.0 | 0.3.0 | 0.3.0 | — | 已是稳定目标 |
| `jotai-family` | 1.1.0 | 1.1.0 | 1.1.0 | — | 已是稳定目标 |
| `js-yaml` | 5.5.0 | 5.5.0 | 5.5.0 | — | 已是稳定目标 |
| `katex` | 0.18.10 | 0.19.1 | 0.18.10 | D | 保留兼容版本。Tiptap 数学扩展 3.35.1 的 peer 上限为 0.18.x。另管旧 0.16 渲染链。 |
| `linkify-it` | 6.1.0 | 6.1.0 | 6.1.0 | — | 已是稳定目标 |
| `lucide-react` | 1.70.0 | 1.87.0 | 1.87.0 | D | 升至最新稳定版。发布线已有维护版本。随对应产品入口做渲染、交互或解析回归。 |
| `markdown-it` | 14.3.3 | 15.0.3 | 14.3.3 | D | 保留兼容版本。ProseMirror Markdown 与 tiptap-markdown 均声明 14.x。待父包支持 15 或适配解析器。 |
| `marked` | 18.1.3 | 18.4.0 | 18.4.0 | D | 升至最新稳定版。发布线已有维护版本。随对应产品入口做渲染、交互或解析回归。 |
| `markitdown-js` | 0.0.14 | 0.0.14 | 0.0.14 | D | 保留补丁。SheetJS 从 buffer 读取的补丁须随安装和文件转换复验。 |
| `motion` | 14.10.1 | 14.14.0 | 14.14.0 | D | 升至最新稳定版。发布线已有维护版本。随对应产品入口做渲染、交互或解析回归。 |
| `nice-ticks` | 1.0.2 | 1.0.2 | 1.0.2 | — | 已是稳定目标 |
| `node-html-parser` | 9.0.7 | 9.0.10 | 9.0.10 | C | 升至最新稳定版。覆盖相应的消息、鉴权或内容解析入口。 |
| `node-pty` | 1.1.0 | 1.1.0 | 1.1.0 | — | 已是稳定目标 |
| `node-tesseract-ocr` | 2.2.1 | 2.2.1 | 2.2.1 | A | 保留补丁。继续用 execFile 补丁，保留可见的已知 critical 公告。 |
| `open` | 11.0.4 | 11.0.4 | 11.0.4 | — | 已是稳定目标 |
| `openai` | 7.53.0 | 7.69.0 | 7.69.0 | C | 升至最新稳定版。只升级项目直接 SDK。Pi AI 精确依赖的 7.59.0 跟随 Pi。 |
| `pdfjs-dist` | 6.3.289 | 6.5.438 | 6.5.438 | D | 联动升至最新。与 react-pdf 11.1.0、应用固定值和 UI peer 配对。 |
| `playwright` | 1.65.0 | 1.65.2 | 1.65.2 | E | 联动升至最新。构建与验证工具随同族更新。运行类型、lint、生产构建和浏览器工作流。 |
| `postcss-selector-parser` | 6.1.5 | 7.2.1 | 6.1.6 | E | 先升兼容版本。只改命中 6.0.10 的回补规则，保留 Typography 的 6.x 接口。 |
| `prosemirror-model` | 1.25.12 | 1.25.13 | 1.25.13 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `prosemirror-state` | 1.4.4 | 1.4.4 | 1.4.4 | — | 已是稳定目标 |
| `prosemirror-transform` | 1.12.5 | 1.12.8 | 1.12.8 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `prosemirror-view` | 1.42.9 | 1.44.1 | 1.44.1 | D | 联动升至最新。Tiptap 全族固定同版，检查 Markdown 往返、输入法、撤销和样式。 |
| `qrcode.react` | 4.2.0 | 4.2.0 | 4.2.0 | — | 已是稳定目标 |
| `react` | 19.3.1 | 19.3.1 | 19.3.1 | — | 已是稳定目标 |
| `react-colorful` | 5.8.1 | 5.9.0 | 5.9.0 | D | 升至最新稳定版。发布线已有维护版本。随对应产品入口做渲染、交互或解析回归。 |
| `react-day-picker` | 10.0.2 | 10.0.2 | 10.0.2 | — | 已是稳定目标 |
| `react-dom` | 19.3.1 | 19.3.1 | 19.3.1 | — | 已是稳定目标 |
| `react-i18next` | 17.1.13 | 18.0.3 | 18.0.3 | D | 联动升至最新。peer 要求 i18next >=27.0.1。检查命名空间和切换语言。 |
| `react-markdown` | 10.1.0 | 10.1.0 | 10.1.0 | — | 已是稳定目标 |
| `react-pdf` | 11.0.0 | 11.1.0 | 11.1.0 | D | 联动升至最新。该版本精确依赖 PDF.js 6.5.438，所有 worker 与 Pi PDF 抽取同步。 |
| `rehype-katex` | 7.0.1 | 7.0.1 | 7.0.1 | — | 已是稳定目标 |
| `rehype-raw` | 7.0.0 | 7.0.0 | 7.0.0 | — | 已是稳定目标 |
| `rehype-sanitize` | 6.0.0 | 6.0.0 | 6.0.0 | — | 已是稳定目标 |
| `remark` | 15.0.1 | 15.0.1 | 15.0.1 | — | 已是稳定目标 |
| `remark-gfm` | 4.0.1 | 4.0.1 | 4.0.1 | — | 已是稳定目标 |
| `remark-math` | 6.0.0 | 6.0.0 | 6.0.0 | — | 已是稳定目标 |
| `semver` | 7.8.6 | 7.8.6 | 7.8.6 | — | 已是稳定目标 |
| `sharp` | 0.35.5 | 0.35.6 | 0.35.6 | B | 联动升至最新。Sharp 0.35.6 和 libvips 1.3.5 配套，分别验各平台原生模块。 |
| `shell-quote` | 1.12.0 | 1.12.0 | 1.12.0 | — | 已是稳定目标 |
| `shiki` | 4.6.0 | 4.6.0 | 4.6.0 | — | 已是稳定目标 |
| `strip-markdown` | 6.0.0 | 6.0.0 | 6.0.0 | — | 已是稳定目标 |
| `tailwind-merge` | 3.7.0 | 3.7.3 | 3.7.3 | D | 升至最新稳定版。发布线已有维护版本。随对应产品入口做渲染、交互或解析回归。 |
| `tailwindcss` | 4.3.5 | 4.3.5 | 4.3.5 | — | 已是稳定目标 |
| `tar` | 7.5.22 | 8.1.2 | 8.1.2 | A | 升至最新稳定版。插件导入直接解压归档。同步根与 shared，另处理 builder 和 node-gyp 的 7.x 范围。 |
| `temporal-polyfill` | 1.0.8 | 1.0.9 | 1.0.9 | D | 升至最新稳定版。发布线已有维护版本。随对应产品入口做渲染、交互或解析回归。 |
| `tiptap-extension-code-block-shiki` | 1.2.0 | 1.2.0 | 1.2.0 | — | 已是稳定目标 |
| `tiptap-markdown` | 0.9.0 | 0.9.0 | 0.9.0 | — | 已是稳定目标 |
| `turndown` | 7.2.5 | 7.2.5 | 7.2.5 | — | 已是稳定目标 |
| `typescript` | 7.0.2 | 7.0.2 | 7.0.2 | — | 已是稳定目标 |
| `undici` | 8.12.4 | 8.14.0 | 8.14.0 | C | 升至最新稳定版。升级 Electron 使用的实例。Pi coding-agent 精确依赖 8.12.4。 |
| `unified` | 11.0.5 | 11.0.5 | 11.0.5 | — | 已是稳定目标 |
| `unist-util-visit` | 5.2.0 | 5.2.0 | 5.2.0 | — | 已是稳定目标 |
| `uuid` | 11.1.1 | 14.0.3 | 14.0.3 | D | 联动升至最新。当前使用此锁实例的 Mermaid 已在声明范围中包含 14。验离线图表和打包导入。 |
| `vite` | 8.3.6 | 8.4.1 | 8.4.1 | E | 联动升至最新。构建与验证工具随同族更新。运行类型、lint、生产构建和浏览器工作流。 |
| `ws` | 8.22.1 | 8.23.1 | 8.23.1 | A | 升至最新稳定版。服务端 RPC 和多个消息 SDK 共用。覆盖重连、心跳与正常关闭。 |
| `xlsx` | 0.20.3 | 0.20.3 | 0.20.3 | D | 保持官方 CDN。跟随 SheetJS 官方 CDN 和现有 buffer 补丁。 |
| `xmldom` | 0.9.12 | 0.9.12 | 0.9.12 | — | 已是稳定目标 |
| `yaml` | 2.9.1 | 2.9.1 | 2.9.1 | — | 已是稳定目标 |
| `zod` | 4.6.7 | 4.6.7 | 4.6.7 | — | 已是稳定目标 |

## Python 工具包

以下为八个 PEP 723 脚本的并集，文件名对应 apps/electron/resources/scripts。

| 包 | 当前 | 目标 | 脚本与 extras |
| --- | --- | --- | --- |
| `click` | 8.5.1 | 8.5.1 | docx_tool.py、doc_diff.py、ical_tool.py、img_tool.py、markitdown_cli.py、pdf_tool.py、pptx_tool.py、xlsx_tool.py |
| `diff-match-patch` | 20241021 | 20241021 | doc_diff.py |
| `icalendar` | 7.3.0 | 7.3.2 | ical_tool.py |
| `img2pdf` | 0.6.3 | 0.6.3 | pdf_tool.py |
| `markitdown` | 0.1.9 | 0.1.10 | doc_diff.py、markitdown_cli.py [pdf,pptx,docx,xlsx] |
| `openpyxl` | 3.1.5 | 3.1.5 | xlsx_tool.py |
| `pillow` | 13.0.0 | 13.0.0 | docx_tool.py、img_tool.py、pdf_tool.py、xlsx_tool.py |
| `pillow-heif` | 1.8.1 | 1.9.0 | img_tool.py |
| `pypdf` | 6.21.4 | 7.2.0 | pdf_tool.py |
| `pypdfium2` | 5.15.0 | 5.15.2 | pdf_tool.py |
| `python-dateutil` | 2.9.0.post0 | 4.0.0 | ical_tool.py |
| `python-docx` | 1.2.0 | 1.2.0 | docx_tool.py、doc_diff.py、markitdown_cli.py、pdf_tool.py |
| `python-pptx` | 1.0.2 | 1.0.2 | pdf_tool.py、pptx_tool.py |

## 运行时、分发和外部工具

版本随环境解析的项目以基线和目标的实际构建日志为准。

| 项目 | 当前 | 本轮目标 | 说明 |
| --- | --- | --- | --- |
| Bun | 1.4.4 | 1.4.5 | 根、CI、Docker、打包和 @types/bun 同步 |
| uv | 0.13.7 | 0.13.12 | 打包工具与两处 CI version 一起更新 |
| CPython（产品工具） | 3.12.16 | 3.13.18 | 官方最高稳定为 3.15.2。六组 3.13 候选均能解析，3.14 Intel Mac 和 3.15 存在约束。 |
| Node（项目 / 桌面兼容线） | 24.22.2 | 24.23.0 | Electron 45.6.1 内嵌 24.23.0。单独验证 Node 26.14.0 LTS 的开发与容器，worker 保持 node24 编译目标。 |
| 容器 NodeSource | 24.x 动态 | 24.x，对照 24.23.0 | 实际安装版本以重建后的 node -v 为准。另做 26 LTS 兼容验证。 |
| Docker oven/bun | 1.4.4-slim | 1.4.5-slim | 已核对 linux/amd64、linux/arm64 镜像索引。记录构建 digest 与实际 OS 包。 |
| actions/checkout | 7.0.1 | 7.0.1 | 保留现有完整 SHA。 |
| oven-sh/setup-bun | 2.2.0 | 2.2.0 | 保留现有完整 SHA。 |
| astral-sh/setup-uv | 10.3.3 | 10.4.2 | 新 tag 的完整 SHA 为 36300bab3f61b84e19f32b6bd26b7897f3c7e951。 |
| actions/upload-artifact | 7.0.2 | 7.0.2 | 保留现有完整 SHA。 |
| Docker APT ca-certificates | 随基础镜像/仓库动态解析 | 重建取配置源候选 | 以镜像内 dpkg-query 和源策略采样。nodejs 使用 NodeSource 24.x。 |
| Docker APT git | 随基础镜像/仓库动态解析 | 重建取配置源候选 | 以镜像内 dpkg-query 和源策略采样。nodejs 使用 NodeSource 24.x。 |
| Docker APT ripgrep | 随基础镜像/仓库动态解析 | 重建取配置源候选 | 以镜像内 dpkg-query 和源策略采样。nodejs 使用 NodeSource 24.x。 |
| Docker APT curl | 随基础镜像/仓库动态解析 | 重建取配置源候选 | 以镜像内 dpkg-query 和源策略采样。nodejs 使用 NodeSource 24.x。 |
| Docker APT gnupg | 随基础镜像/仓库动态解析 | 重建取配置源候选 | 以镜像内 dpkg-query 和源策略采样。nodejs 使用 NodeSource 24.x。 |
| Docker APT python3 | 随基础镜像/仓库动态解析 | 重建取配置源候选 | 以镜像内 dpkg-query 和源策略采样。nodejs 使用 NodeSource 24.x。 |
| Docker APT make | 随基础镜像/仓库动态解析 | 重建取配置源候选 | 以镜像内 dpkg-query 和源策略采样。nodejs 使用 NodeSource 24.x。 |
| Docker APT g++ | 随基础镜像/仓库动态解析 | 重建取配置源候选 | 以镜像内 dpkg-query 和源策略采样。nodejs 使用 NodeSource 24.x。 |
| Docker APT nodejs | 随基础镜像/仓库动态解析 | 重建取配置源候选 | 以镜像内 dpkg-query 和源策略采样。nodejs 使用 NodeSource 24.x。 |
| CI bubblewrap / Xvfb | 随 Linux runner | 跟随 runner 的发行版 | 隔离与图形验收分别使用 bwrap、xvfb-run。 |
| CI 托管 runner | ubuntu/windows/macos-latest | 维持现有标签 | 记录实际 OS 和架构以归属原生测试。 |
| Playwright 浏览器资产 | 由 Playwright 1.65.0 选定 | 随 1.65.2 构建 | 同步下载对应 revision，跑真实浏览器工作流。 |
| Windows C++ / SDK、NSIS 与签名 | 由宿主和 electron-builder 提供 | 随兼容宿主/构建器维护 | 以打包日志采样 MSVC/SDK、NSIS 及签名工具版本。 |
| 可选 Tesseract | 用户环境提供 | 5.5.5（上游参考） | 实际 OCR 入口与本地补丁需联测。 |
| 可选 RTK | 用户环境提供 | 1.3.0（上游参考） | 按宿主实际安装采样。 |

## 传递依赖

数据文件的 byPackage 包含 1428 个外部名称和 1771 条真实锁实例。parents 保留声明该实例的包、依赖类别、接受范围，以及该单条范围允许的最高稳定版。代理包名、精确 override 和多个父范围可以让最终选择进一步收窄。[锁图与实验证据](inventory.json)
