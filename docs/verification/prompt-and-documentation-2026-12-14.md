# 系统提示词与文档核对记录

2026-12-14，Windows x64，Bun 1.4.5，Pi SDK 1.10.0。对照版本为本次修改前的 `49921acc1`。实现与维护入口见[系统提示词与产品文档](../architecture/prompt-and-documentation.md)。

## 同一输入下的前缀长度

用[提示词编译器](../../packages/shared/src/prompts/system.ts)分别读取对照版本和本次工作树的实现。取 `workspaceRootPath = '/workspace/harness'`、空偏好、无项目和调试块，关闭 CLI 和开发反馈。按 `compiled.text.length` 比较 UTF-16 代码单元。对照版本没有分开的执行角色和审阅分支，使用当时对应的普通或助手前缀。

| 角色 | 修改前 | 修改后 | 变化 |
| --- | ---: | ---: | ---: |
| 普通会话 | 9,441 | 7,417 | −21.4% |
| 委托执行 | 9,441 | 7,644 | −19.0% |
| 无人值守 | 9,441 | 7,079 | −25.0% |
| 工作区助手 | 13,387 | 5,473 | −59.1% |
| 任务审阅 | 13,387 | 2,674 | −80.0% |
| 目标审阅 | 13,387 | 2,348 | −82.5% |
| 快速编辑 | 1,177 | 1,267 | +7.6% |

快速编辑多出 90 个字符，用于明确范围、验证器和失败处理。同一工作区中，[会话工具代理](../../packages/shared/src/agent/backend/pi/session-tool-defs.ts)交给[工具目录](../../packages/pi-agent-server/src/tool-composition.ts)后，快速编辑的初始会话工具从 21 个减为 6 个。普通会话仍为 21 个，助手仍为 32 个。其他能力可按需发现。该口径不含 Pi 自带工具或用户连接的外部来源。前缀数字不含工作目录、仓库身份、SDK 附加内容、工具参数、本轮材料、历史和按需说明，无法直接换算成实际用量或费用。

## 自动验证

| 检查 | 结果与边界 |
| --- | --- |
| `bun run test:prompt-contract` | 两个隔离进程合计通过 73 项。两个依赖 POSIX 特殊文件名的用例在 Windows 跳过。涵盖编译、权限示例、工具参数、角色、手册、双语导航和请求明细 |
| `bun run verify:model-harness` | 17 个验证工作流合计 173 个场景。含 48 种平台与开关组合、实际 Pi 子进程请求、工具效果、材料范围、压缩、恢复与故障注入 |
| `bun run scripts/verification/assistant-commission-recovery-workflow.ts` | 61 个场景，覆盖变更、澄清、审阅、交付、受控外部回执和自动化补跑 |
| `bun run verify:session-foundation` | 7 个工作流、53 个场景，涵盖分支、转移、元数据、草稿、文件和恢复 |
| `bun run test:docs-locale` | 53 个中文页面加 5 项导航与交互检查。包括中文搜索、深链、保留当前页面切换英文、窄屏键盘导航和关闭 |
| `bun run check:docs` 及翻译校验 | 检查本地链接、索引、双语工具链版本、关键能力说明、手册引用、界面翻译键一致性、排序、覆盖和废弃项 |
| 其他检查 | `typecheck:all`、`lint`、`version:check`、`test:shared:all` 通过。额外覆盖权限、调度、上下文和 Pi 工具代理，Windows 权限测试使用仓库的 PowerShell 校验器初始化 |

## 回归判定

1. 只讨论设计时，普通会话与协调助手都收到明确的范围边界。用户后续确认执行时保留原任务约束。
2. [Pi 回环](../../scripts/verification/model-harness-pi-workflow.ts)检查普通请求没有预载 Artifact 工作流，Pages 说明随搜索结果出现，下一轮撤回。工作流可见性与工具本身是否可调用分别验证。
3. [助手补跑](../../packages/server-core/src/resident-assistant/product-automations.test.ts)使用调度器的校验结果计算版本。同一输入不重复执行，独立授权可以另行运行，规则变化后旧版本不能继续派发。
4. [文档反例测试](../../scripts/check-product-docs.test.ts)在内存中替换版本、移除手册或放回过期权限描述，检查各问题能独立触发失败。

## 尚未验证

受控提供方按脚本返回响应。该测试可以检查送入模型的内容和宿主执行路径，无法证明自然语言理解、成功率或费用有改善。未调用外部付费模型。做线上对照时应使用同一模型和工具集，分别记录只设计后确认、局部更正、权限判断不可用、切换任务、中断后重试、交付物复核等任务的实际工具动作、遗漏与令牌用量。
