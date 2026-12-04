# 2026-12-04 依赖升级实施记录

基线为 Phaneris 0.6.15 的 `3869f465c`。本轮在工作树 `E:/Phaneris-upgrade-20261204`、本地分支 `codex/dependency-upgrade-20261204` 实施。Windows x64 产品构建和原生运行通过，未签名安装包及解包产物都保存在工作树的 `.cache/upgrade-20261204`。[升级评估](upgrade-plan-2026-12-04.md) · [逐项目标](upgrade-plan-2026-12-04/targets.md) · [机器可读验收记录](upgrade-plan-2026-12-04/implementation-evidence.json)

## 实施结果

- 79 个计划内同名 JavaScript 变更全部解析到目标，包括 73 个最高稳定版、5 个兼容线更新和 1 个现有 alpha 通道修订。MCP 另迁到 client/core/server 2.4.0 及 Node 适配器 2.1.2。`cross-spawn`、KaTeX 和 `markdown-it` 采用目标表记录的兼容线。Pi 1.8.0 自己固定的 OpenAI、Undici 和 minimatch 按父包声明解析。
- 桌面分发运行于 Electron 45.6.1、Bun 1.4.5、uv 0.13.12。开发 Node 固定在 24.23.0，与实际 Electron 内嵌版本一致。Node 26 独立服务入口升级需与容器一起验收。Python 八个工具同用 3.13.18，六个 PyPI 包的声明及包装脚本已同步更新。3.14 的 Intel Mac wheel 和 3.15 的 markitdown 版本约束见[升级评估](upgrade-plan-2026-12-04.md)。
- 安全批次通过定向规则同时治理插件导入的 tar 和打包链的 tar 7。当前正式锁文件通过仓库审计门禁。官方 npm 审计由基线的 38 条降到 4 条，高危由 22 条降到 0。其余为 OCR 本地补丁的严重公告版本命中、两条旧 minimatch 公告和一条旧 KaTeX 公告。
- i18next 27 调整了翻译函数的类型，SVAR Gantt 2.8.4 改用 core 的 Material 组件。FullCalendar 7.1.5 改用 table/cell 角色后，产品通过公开的 day cell、day lane 渲染钩子添加自有日期标记。真实拖动和调整时长均在最新版通过。
- Baileys 7.0.1 从 npm 解析 libsignal 6.0.0。已用旧版生成的合成凭据验证 v7 读回、LID 持久化和脱离 node_modules 的生产 worker 加载。Baileys 被 Bun 阻断的 preinstall 只检查 Node 主版本，24.23.0 达到包的 Node 20 下限。
- Electron Sentry 8.5.0 与 React SDK 11.16.0 使用同一份应用 core。Electron 45.6.1 的本地测试通过真实预加载和 IPC 将渲染进程事件送到回环服务，主进程也单独送达一次，两条事件的版本与标签正确。构建工具 Sentry 11.23.0 走构建期独立解析。Croner 11.0.1 的 12 个调度场景、ExifTool 39.4.0 的实际 PNG 文件读取已通过。
- 首个 Windows 包在启动时报错。基线的插件元数据解析从 Pi SDK 根入口导入工具函数，打包后 Pi 初始化在 CJS 主进程内读到空的 `import.meta.url`。解析已改用共享包已有的 `yaml` 依赖，真实插件归档验证了 BOM、Windows 换行、多行描述和禁用模型调用标记。修复后的包已从启动反馈进入工作区，并通过主进程、预加载与 RPC 交互。

## 验证记录

| 范围 | 结果 | 可复现入口或证据 |
| --- | --- | --- |
| 依赖与供应链 | 官方 npm registry 冻结安装完成，空缓存冷安装 6 项通过。最终锁图与 79 项清单逐一相符，OCR 参数边界及 HTTP 缓存 25 项通过 | `bun install --frozen-lockfile`、`test:clean-install`、`audit:dependencies`、`verify-dependency-upgrade-security.cjs` |
| 仓库门禁 | 全仓类型、会话基础、lint、i18n、身份和分发版本检查通过。axe-core 4.14.1 浏览器审计 6 项通过 | `validate:ci`、`test:a11y` |
| 插件归档和 RPC | 插件工作流 18 项通过。WebSocket 服务 11 项、Web UI 鉴权 14 项、服务进程生命周期 12 项通过 | `test:plugin-consistency`、`server-lifecycle.test.ts`、`test:auth-lifecycle` |
| Python | CPython 3.13.18 的 8 类工具场景、20 次实际命令通过。42 个 Windows wheel 按 PyPI SHA-256 校验后用于隔离验收 | `scripts/verification/upgrade-0153-document-tools-workflow.ts` |
| 编辑器、日历和 PDF | 编辑器 4 项、FullCalendar 5 项、预览及复制 5 项通过，Gantt 保存和失败恢复通过 | `upgrade-0153-editor-workflow.ts`、`upgrade-0153-calendar-drag-workflow.ts`、`preview-copy-workflow.ts`、`test:gantt-reschedule` |
| Office 离线预览 | DOCX、XLSX、PPTX 均显示了文件内标记，且错误输入被拒绝。试验阻断了外部网络请求 | `office-preview-workflow.ts` |
| 代理与 Source | Undici 3 项。MCP 的 stdio、HTTP、OAuth 以及 Source 原生桥接、资源和工具变化均通过 | `upgrade-0153-undici-workflow.ts`、`upgrade-0153-mcp-workflow.ts`、`native-mcp-source-workflow.ts`、`source-access-workflow.ts` |
| 原生图像依赖 | Sharp 0.35.6 实际加载 libvips 8.18.8，本地图片请求、实际 PNG 和格式拒绝共 5 项通过 | `dependency-upgrade-20261107-images-workflow.ts` |
| 生产构建 | Electron main/preload/renderer、Web UI、Viewer 的生产构建全部完成。`build:smoke` 的独立服务端封装要求 Linux 或 macOS | `build:smoke`、修复后 `electron:build:main`、`electron:build:validate` |
| Windows 桌面运行 | 解包产物的分发检查 15 项、原生客户端 35 项、HEIC 附件 7 项、窗口重开 6 项通过。实际 Electron 主进程加载了包内 node-pty，ConPTY 子进程退出码为 0 | `verify-packaged-client.cjs`、`native-client-workflow.ts`、`upgrade-0153-native-attachments-workflow.ts`、`windows-reopen-workflow.ts` |
| Windows 安装包 | 生成未签名 x64 NSIS 安装包。解出主程序、主进程、预加载、Bun、uv、Pi、WhatsApp 和 ConPTY 共 8 个文件，SHA-256 均与已验解包产物一致 | `win-installer-final/Phaneris-0.6.15-win-x64.exe`、`windows-installer-payload.json` |

Web UI 鉴权首轮在新旧依赖下都触发了服务启动超时，最终 14 项通过。附件工作流首轮打开了概览，移入会话恢复夹具后从目标会话验证选取、拖放、粘贴及损坏文件。编辑器工作流的 4 项通过，日志仍有已知的 schema 警告。

本机验收范围为 Windows x64。Linux 和 macOS 的独立服务端封装及原生运行、Docker 实际启动、NSIS 安装到用户系统的过程、签名、真实 WhatsApp 账号和 Sentry 实际上报仍待对应环境验收。
