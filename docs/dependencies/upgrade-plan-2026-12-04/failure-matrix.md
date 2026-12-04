# 2026-12-04 依赖升级失败场景

源代码基线为 `3869f465c`。各批先保留当前可复现的行为，改动后使用当前入口重验并记录锁文件摘要、实际版本和产物路径。

| 批次 | 需要覆盖的失败 | 可重复验收 |
| --- | --- | --- |
| 安全 | tar 更新后插件无法安装，临时解压目录残留，无清单的包被误认为可安装。WebSocket 更新后鉴权、心跳、重连或关闭出现异常。应用或构建链仍解析到旧 tar，DOMPurify 和 minimatch 更新遗漏父链 | `test:plugin-consistency` 使用系统 tar 创建正常及缺清单归档。Web UI 鉴权、客户端重连和后台进程工作流。输出 Bun 签名化锁图、原始审计和门禁结果 |
| 运行时 | 开发、CI、容器、打包版本不一致。原生模块缺失或 ABI 不匹配。新的 uv 未解析精确 CPython，旧工具包装脚本仍在用 3.12 | `check:distribution`、`electron-pin:check`、`runtime:check`、`build:smoke`、Windows 打包脚本及现有原生客户端工作流 |
| Python | PDF、HEIC、Office 或 iCalendar 导入失败，错误退出不明确，已有文件内容变动。源代码与夹具误用旧 Python 及旧库 | 工具脚本与现有 PDF、HEIC、Office 工作流。打印实际解释器版本并保存代表性输出 |
| 网络与 SDK | HTTP 代理、绕过、取消与重连回归。自定义模型端点、MCP stdio/HTTP/OAuth 解析与动态工具不兼容。消息渠道丢失会话或重复发送 | 现有 Undici、端点、MCP 与消息持久化工作流，用回环服务验证。账号相关场景使用测试账号配置或保留未验记录 |
| 编辑、PDF 与构建 | 编辑器 schema、IME、撤销及 Markdown 持久化变化。PDF viewer 与 worker 版本分离。i18n 初始化失败、Gantt 编辑后状态丢失。构建或 lint 受 peer 约束影响 | 现有编辑器、PDF、日历、Gantt、i18n 和生产构建入口，保留日志及代表性文件 |
| 独立迁移 | WhatsApp worker 能加载却无法读取旧凭据或处理 LID。MCP v2 transport 与 v1 客户不兼容。Sentry 双 core 丢失上下文。FullCalendar 真实拖拽或调整时长无效。预览器、Croner、ExifTool 的已有数据无法读回 | 每个迁移可独立撤回。保留运行时行为和版本证据。验真实指针与磁盘结果，验证账号或签名需使用既有授权环境 |
| 桌面启动 | 插件技能元数据解析把 Pi SDK 带入 Electron 主进程 CJS 包。Pi 初始化依赖 `import.meta.url`，桌面程序在窗口打开前报错。替换解析入口可能破坏已有技能的 BOM、Windows 换行、多行描述或禁用模型主动调用标记 | `test:plugin-consistency` 安装带上述元数据的实际归档。重新打包并从 Windows 解包产物运行原生客户端和附件工作流 |
