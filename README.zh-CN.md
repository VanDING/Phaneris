<div align="center">

<img src="docs/assets/readme/banner.png" alt="Phaneris — 本地优先、执行持久、运行过程可审计的 Agent 工作空间" width="100%" />

<br />

# Phaneris

### 本地优先、执行持久、运行过程可审计的 Agent 工作空间。

让 AI Agent 在文件、工具、服务和文档之间完成真正的工作，并让每个关键动作都可以检查、理解和确认。

[![版本](https://img.shields.io/badge/版本-0.7.4-6d5bd0?style=flat-square)](apps/electron/resources/release-notes/0.7.4.md)
[![Pi SDK](https://img.shields.io/badge/Pi%20SDK-1.10.0-5b7cfa?style=flat-square)](docs/guides/pi-kernel.md)
[![Bun](https://img.shields.io/badge/Bun-1.4.5-f9f1e1?style=flat-square&logo=bun&logoColor=000)](https://bun.sh/)
[![License](https://img.shields.io/badge/license-Apache--2.0-2f80ed?style=flat-square)](LICENSE)
[![English](https://img.shields.io/badge/README-English-2f855a?style=flat-square)](README.md)

</div>

Phaneris 是一个面向严肃 Agent 工作的开源桌面与服务端工作空间。它把持久会话、多面板工作台、工具连接、自动化、文件 Artifact 和统一的 Pi Agent Runtime 组合在同一个产品里。

它最重要的差异是可信度：一次运行不只是一段逐字出现的回答。Phaneris 会记录执行边界、工具结果、上下文增长、Token、成本和恢复状态，让你知道发生了什么，也能决定接下来应该发生什么。

0.7.4 移除了 Pages 的预设布局，智能体会根据你的需求设计页面。会话输入区集中显示模型和上下文用量，窄窗口下可通过加号菜单使用各项工具。[版本说明](apps/electron/resources/release-notes/0.7.4.md)

## 它是工作空间，不是聊天窗口

桌面应用围绕持久工作组织，而不是围绕一次性对话组织。会话、项目、文件、Source 与自动化共用同一个工作台，右侧面板可以在终端、文件、审阅和预览之间切换，而不会打断正在进行的对话。

<img src="docs/assets/readme/workspace-overview.png" alt="Phaneris 桌面工作台：导航栏、会话列表、对话区域与终端面板" width="100%" />

| 能力 | 带来的体验 |
| --- | --- |
| **持久多会话工作空间** | 会话、项目、标签、状态、日历、看板和后台工作跨重启保留。 |
| **Content Workbench** | 对话、Review、文件、预览、Artifact、上下文、Run 和浏览器可以并排打开。 |
| **Sources 与 Skills** | 连接 MCP、REST API、本地目录和可复用的 `SKILL.md`，无需把每个服务硬编码进内核。 |
| **权限与恢复** | Explore、Ask to Edit、Execute 和可选的 Guarded 模式，与持久执行证据和显式恢复决策共同控制副作用。 |
| **自动化与消息入口** | 定时执行、事件触发，并通过支持的消息网关触达 Agent。 |
| **Headless 与 CLI** | 长任务可以运行在远程服务端，桌面端、Web UI 和 `phaneris` 都可以作为客户端。 |

## 工作过程始终可检查

Agent 的工作不应该消失在一个加载动画后面。每个会话都有一个 Run 工作区，用四个互相补充的视图还原真实发生过的过程。点击任意视图可以查看原图。

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/assets/readme/run-overview.png"><img src="docs/assets/readme/run-overview.png" width="100%" alt="Run 概览：耗时、Token、工具结果、运行形态与上下文增长" /></a></td>
    <td width="50%" valign="top"><a href="docs/assets/readme/run-trajectory.png"><img src="docs/assets/readme/run-trajectory.png" width="100%" alt="Run 轨迹：轮次泳道、请求、工具调用与错误" /></a></td>
  </tr>
  <tr>
    <td valign="top"><strong>概览（Overview）</strong><br />总耗时、首 Token 延迟、Token、成本、工具结果、上下文增长，以及所有需要关注的问题，包括失败和过慢的工具调用。</td>
    <td valign="top"><strong>轨迹（Trajectory）</strong><br />把轮次、模型响应、工具调用、失败、压缩和时间关系还原成可检查的执行账本。</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><a href="docs/assets/readme/run-context.png"><img src="docs/assets/readme/run-context.png" width="100%" alt="Run 上下文：单次模型请求是如何组装的" /></a></td>
    <td width="50%" valign="top"><a href="docs/assets/readme/run-map.png"><img src="docs/assets/readme/run-map.png" width="100%" alt="Run 关系图：相关会话、工具分支与子任务" /></a></td>
  </tr>
  <tr>
    <td valign="top"><strong>上下文（Context）</strong><br />展示每次模型请求如何组装：系统提示、用户消息、历史回复、工具结果和注入上下文各占多少，并给出逐次请求的增量。</td>
    <td valign="top"><strong>关系图（Map）</strong><br />把相关会话、工具分支和子任务呈现为可探索的图谱，每个节点都保留自己的运行记录。</td>
  </tr>
</table>

在界面之下，每个工作空间都有本地 SQLite/WAL 运行时，以明确的 T1/T2 边界记录模型和工具副作用。无法确定的副作用会停留在 `unknown`，不会被静默重试，也不会被伪装成已经完成。

[工作区助手](apps/electron/src/renderer/docs/guide/zh-Hans/core-concepts/assistant.md)负责协调委托、记录要求变化、审阅执行会话交回的结果。可以先讨论设计，确认后再启动执行。[运行记录](apps/electron/src/renderer/docs/guide/zh-Hans/go-further/run.md)可以查看已记录的动作、模型请求和可用的上下文明细。

## 文件阅读与审阅

文件阅读器可以打开现有文件和 Artifact 的指定修订。对报告、表格等托管交付物，Agent 可以先创建草稿，检查后提交审阅。经授权的代码仓库编辑可以直接改变工作树，请通过 Changed 和版本控制核对改动。

<img src="docs/assets/readme/workbench-changed-files.png" alt="Changed 视图：列出本次会话改动的全部文件与增删行数" width="100%" />

Artifact revision 带有校验结果和来源信息；支持的格式可以安全预览，并在你接受或丢弃之前保持待审阅状态。

统一格式注册表覆盖文本与源码、Markdown、结构化数据、图片、PDF、Office 与 OpenDocument、媒体、压缩包和未知二进制文件。现有文档工具仍负责真实编辑与转换，Artifact 只提供一条一致、可靠的审阅边界。

原生生图也遵循同一流程：一次工具调用生成一个经过验证的图片 Artifact，并记录 provider、model、connection、prompt、参数和 revision 来源。

可以在聊天中对比多张图片，引用图片继续提问，或框选区域并描述要修改的内容。局部修改会生成独立的 PNG 草稿，框外像素保持原样。

Markdown 草稿在能够无损往返时提供可视化编辑，复杂语法保留源码编辑入口。生图优先复用当前会话中支持生图的连接，包括 OpenAI、OpenRouter 和 Agnes AI。添加一次 Agnes AI 即可用同一把 API 密钥聊天和调用 Agnes Image 2.5 Flash。如需固定生图模型，可在「AI 设置 → 图像生成模型」中选择。模型图像限制只调整请求副本，原始文件保持完整。历史图像恢复由用户明确发起，并创建关联的纯文本会话。

MCP 工具保留输出 Schema 和结构化结果；`tool_search` 按需发现工具，沙箱 `codemode` 的每次嵌套调用都经过宿主权限与持久执行边界，模型访问关闭。配置、记账及条件式迁移结论见[能力采用指南](docs/architecture/capability-adoption-2026-10.md)，实测收益与验收范围见[闭合记录](docs/archive/capability-completion-2026-10-04.md)。

Pi SDK 1.10.0 提供原生 Source 工具、更多决策分类器，以及 OpenRouter 生图和参考图编辑。[Pi 内核维护基线](docs/guides/pi-kernel.md)

## 真正属于个人的工作空间

Profile 与外观都是本地产品能力，不依赖账户体系。Profile 根据本地会话形成活动概览，但不读取消息内容；用户明确填写的偏好与系统观察到的使用统计相互独立。语义主题引擎控制颜色、表面、深度、边框、排版、图标线宽和密度。Default 主题支持浅色和深色，可在「设置 → 外观」中切换，工作区继承应用设置。

<img src="docs/assets/readme/local-profile.png" alt="本地 Profile：私密活动概览、活跃度洞察与基础信息" width="100%" />

## 一个运行时，连接不同模型

所有 provider 共用同一个 Pi Agent 后台、事件协议、工具注册表、权限系统和会话生命周期。Pi Runtime 运行在隔离子进程中，provider 或 agent 故障不会演变成桌面端的第二套执行路径。

```text
Electron Desktop  ·  Web UI  ·  phaneris CLI
                    │
          server-core / Runtime Host
      sessions · permissions · sources · artifacts
                    │
              JSONL 子进程边界
                    │
          Pi SDK · provider APIs · tools
```

连接层支持主流托管 provider、OAuth 产品、云平台，以及兼容 OpenAI/Anthropic 协议的自定义端点。模型与思考等级来自 provider 能力，而不是另一套项目专用后台。

### 当前技术基线

| 层级 | 基线 |
| --- | --- |
| Agent 内核 | Pi SDK `1.10.0` |
| 桌面端 | Electron `45.6.1`、内嵌 Node.js `24.23.0`、React `19.3.1` |
| 运行时与工具链 | Bun `1.4.5`、TypeScript `7.0.2`、Vite `8.4.1` |
| 文档工具 | uv `0.13.12`、CPython `3.13.18` |
| 集成协议 | 模块化 MCP SDK `2.4.0`、原生 REST/本地文件/浏览器工具 |
| 存储 | 本地会话数据 + 工作空间级 SQLite/WAL Durable Runtime |

## 快速开始

### 环境要求

- 使用[根清单](package.json)中 `packageManager` 固定的 [Bun](https://bun.sh/) 版本
- Electron 工具和 WhatsApp Worker 使用 [.node-version](.node-version) 固定的 Node.js 版本
- 至少一个受支持模型 provider 的凭据
- macOS、Windows 或 Linux

```bash
git clone ssh://git@ssh.github.com:443/VanDING/Phaneris.git Phaneris
cd Phaneris
bun install --frozen-lockfile
bun run electron:start
```

首次启动后，添加 AI 连接、创建工作空间，并按需连接 Source 或本地目录。在会话中按 **Shift+Tab** 可以循环切换工作空间配置的权限模式。随包默认循环为 Explore 与 Execute。还可以选择 Ask to Edit，启用决策层的 Guarded 功能后也可以选择 Guarded。

### Headless Server 与 CLI

```bash
PHANERIS_SERVER_TOKEN=$(openssl rand -hex 32) bun run server:start
bun run apps/cli/src/index.ts run "Summarize this repository"
```

远程连接、TLS、脚本调用和验证方式见 [CLI 参考文档](docs/guides/cli.md)。

## 开发

```bash
bun run electron:dev       # 桌面端开发，Renderer HMR
bun run typecheck:all      # 检查所有 workspace package
bun run validate:dev       # 类型检查与运行时/文档聚焦测试
bun run validate:ci        # CI 验证与 i18n 一致性、覆盖检查
```

本仓库的依赖安装与本地工具统一使用 Bun（`bun run eslint`、`bun run vite`、`bun run electron-builder`）。依赖变更请一并提交 `bun.lock`，它是本仓库唯一的锁文件。依赖通过 npm registry 获取，Electron 工具链与 WhatsApp worker 使用 Node.js。版本选择、兼容例外和验证结果见 [2026 年 12 月依赖升级记录](docs/dependencies/dependency-upgrade-2026-12-04.md)。

建议从[文档索引](docs/README.md)、[贡献指南](CONTRIBUTING.md)和 [Pi 内核维护基线](docs/guides/pi-kernel.md)开始。

## 建立在 Craft 的开源基础之上

Phaneris 是一个独立项目，建立在 [`craft-ai-agents/craft-agents-oss`](https://github.com/craft-ai-agents/craft-agents-oss) 的开源代码库之上。原项目由 [Craft](https://www.craft.do/) 团队和社区贡献者创建；没有他们的开源工作，就不会有这个项目，我们对此深表感谢。

项目保留原始署名、许可证与 NOTICE，同时发展自己的 Runtime、审计、工作空间、Artifact、Profile 与主题方向。项目在 [`VanDING/Phaneris`](https://github.com/VanDING/Phaneris) 独立维护与发布，不是上游仓库的 GitHub fork。本项目未获得 Craft Docs Limited 的认可，也与其不存在从属关系。署名和名称使用说明见 [NOTICE](NOTICE) 与 [TRADEMARK.md](TRADEMARK.md)。

## License

采用 [Apache License 2.0](LICENSE) 开源。
