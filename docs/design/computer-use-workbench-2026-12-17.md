# Windows 窗口预览、输入让路与受限观察

2026-12-17 · 本地 Windows x64 · 延续[会话权限与输入能力](computer-use-session-permissions-2026-12-14.md)

## 做了哪些取舍

保留 Phaneris 已接入的 `@trycua/cua-driver` 0.73.7、单轮授权、目标校验和逐次写入回执。参考 [DSH 的 Windows 输入空隙策略](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.3/packages/computer-use/cua-windows/README.zh.md#L78-L87) 与[应用、窗口对象的分层](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.3/packages/computer-use/cua/README.zh.md#L10-L14)，在现有进程内实现了适合 Phaneris 的接口。没有引入第二个桌面服务、通用脚本执行器或自动授权。

| 使用场景 | 处理方式 | 失败时 |
| --- | --- | --- |
| 参考一个应用，编辑另一个 | 发送前勾选「此应用只读」。进程号与启动时间共同标识应用实例，同一进程的其他已选窗口和后续归属对话框继承限制。写权限同时在目标组和驱动清单中收窄 | 全部只读时本轮不提供写工具。只读目标也不能提供拖拽源、接收投递或生成资源管理器文件引用 |
| 人正在用键鼠 | 可能抢占前台的动作先等待 500 毫秒输入空隙，等待总计最多 3 秒。后台读取和控件填值不排队。目标内的物理按键、点击和滚轮会让先前观察失效 | 超时或撤销后丢弃待执行动作。按键和手势中断后不重放。未确认结果时保留待核对状态 |
| 暂停、接管和停止 | 暂停废弃旧引用和预览凭证。结束时停止接受输入，保留桌面锁直至操作进程和跨窗口手势完成清理。单窗进程退出宽限 1.5 秒 | 挂起的进程可被终止。只成对释放本次主动按下的输入，无法确认时不代替用户释放全局按键。已经交付给应用的操作不能撤回 |
| 同一窗口连续观察 | `changesOnly:true` 只用于同窗的完整文字观察。工作进程保留行摘要。仅本次返回的控件引用可以用于写入 | 首次读取、窗口切换、布局或控件结构变化、暂停、比较后返回完整视图。截断、降级、搜索和截图不建立增量基准。空变化不能证明业务成功 |
| 对比多个窗口 | `targets:["w1","w2"]` 按顺序读取 2 至 4 个不同的普通窗口，可带 `query`。每窗最多 40 行，标明截断，不含可执行引用、文件或图像 | 不支持管理员窗口。任何一项失败就丢弃比较结果。比较完成后必须重新观察写入目标 |

应用限制只作用于本轮选定的进程实例，选择整个桌面时不提供逐应用限制。不同进程即便同名也需要分别选择。管理员窗口继续走原有的受限通道。

## 本机预览的数据边界

预览仅从输入区手动打开。工作台绑定会话和本轮标识。主进程对每次请求复核发送方、会话、有效期、目标和临时凭证。独立辅助进程对绑定窗口调用 `PrintWindow`，对照进程出生时间、DPI、边界以及 UI Automation 暴露的密码控件。仅截取 DWM 可见边框内的区域。截图失败、窗口不再可用或检测到密码控件时隐藏画面。自绘控件可能无法标记敏感内容，打开预览前仍需检查环境。

本机 JPEG 经专用 IPC 返回可见面板，不经过 Pi、会话记录或通用 RPC。隐藏面板会停止拉取，预览不续期。视觉模型主动请求的窗口截图仍走原有观察路径。活动列表最多保留本轮最近 40 步，只显示窗口代号、时刻、动作和回执。指针用操作位置和驱动的运动采样绘制，跨窗口操作仅标出落点，预览不接收远程点击。

## 程序化操作的边界

本轮先实现按清单批量读取、单步写入后自动回读。组合任务可以先对比报表和草稿，再观察草稿、填写一个字段、核对回执。下一个字段使用新的引用。每次写入继续独立走权限判断、写前登记与写后结算。若要开放多步写入，应先让每一步都能单独中断、核对和记录部分成功，并验证中途出现权限卡、弹窗或人工介入后不会继续执行余下动作。

[DSH 的 MCP 入口](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.3/packages/computer-use/cua-mcp/README.zh.md)支持向客户端转交授权请求。现有客户端验证中未完成 `elicitation/create` 往返，因此保持该入口断开。后续若接入，需先把请求绑定到当前窗口、会话和操作，验证取消、拒绝和断开都能结束授权。

## macOS 可行性

结论为可做独立适配，当前没有启用。固定版本的 [Cua Node SDK](https://www.npmjs.com/package/@trycua/cua-driver/v/0.73.7) 发布了 Darwin arm64 和 x64 依赖，说明要求 macOS 13 及以上。现有[构建脚本](../../scripts/build/computer-use.ts)和[打包钩子](../../apps/electron/scripts/afterPack.cjs)只交付 Windows x64 运行时。

1. 先在签名的 Electron 宿主中验证身份归属。使用 SDK 的 Electron 权限接口，分别核验 Apple 的[辅助功能](https://support.apple.com/guide/mac-help/allow-accessibility-apps-to-access-your-mac-mh43185/mac)和[屏幕录制](https://support.apple.com/guide/mac-help/control-access-to-screen-and-system-audio-recording-mchld6aa7d23/mac)授权。用户拒绝时保持不可用，撤销权限时结束现有授权。
2. 先跑单窗口只读验证，覆盖应用重启、窗口重建、辅助功能元素失效、Retina 与普通屏幕切换。单窗画面可评估 [ScreenCaptureKit](https://developer.apple.com/documentation/screencapturekit/capturing-screen-content-in-macos)。窗口筛选、身份校验、输入中断和安全输入框需要平台实现。
3. 再验证背景填值、焦点切换与逐次回读。arm64、x64 的原生依赖、签名、公证和权限变化都通过实机验收后再开放入口。Windows 的管理员通道和资源管理器文件引用不跨平台复用。

## 复测入口

- `bun run test:computer-use` 覆盖权限、观察参数、超时与撤销、坐标投影、会话流程和持久化检查。
- `bun run test:computer-use:windows` 需要空闲的 Windows 交互桌面。仅操作临时测试窗口，使用本机模拟模型。管理员路径使用普通窗口和模拟 UAC 拒绝，不能代替真实提权验收。
