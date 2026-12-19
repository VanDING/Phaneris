# Phaneris documentation

## Start here

| 开发时要做的事 | 从哪里开始 |
| --- | --- |
| 安装并启动 | [中文快速开始](../README.zh-CN.md#快速开始) · [English quick start](../README.md#quick-start) · [贡献与工具链约定](../CONTRIBUTING.md) |
| 找到实现边界 | [架构总览](architecture/overview.md) · [Pi 内核](guides/pi-kernel.md) · [会话存储](architecture/session-storage.md) · [任务调度提案与已交付部分](architecture/task-lifecycle-and-dispatch-2026-11-29.md) |
| 验证改动 | [验证入口和证据](verification/README.md) · [根脚本](../package.json) · [主线 CI](../.github/workflows/validate.yml) |
| 确认当前工作和历史决定 | [已批准工作与重启条件](process/implementation-value-register-2026-10-13.md) · [版本记录](../apps/electron/resources/release-notes/) · [历次实施与审查](archive/development-history.md) |

模型请求的组装与复核见[系统提示词与产品文档](architecture/prompt-and-documentation.md)。应用内帮助由[双语页面](../apps/electron/src/renderer/docs/guide/)和[导航清单](../apps/electron/src/renderer/docs/manifest.ts)编译。供 Agent 查阅的[内置手册](../apps/electron/resources/docs/)在启动时同步。[研究报告](../analysis/README.md)和[交互原型](prototypes/README.md)记录各自的评审基线。

## Collections

| Directory | Holds |
| --- | --- |
| [`architecture/`](architecture/) | ADRs and current technical baselines |
| [`guides/`](guides/) | Current, stable reference for users and maintainers |
| [`dependencies/`](dependencies/) | Dependency audits, upgrade records, and the dependency graph |
| [`design/`](design/) | Product and feature design records |
| [`verification/`](verification/) | Pre-implementation failure matrices, acceptance procedures, and recorded results |
| [`process/`](process/) | One current implementation queue, current references, and two legacy link redirects |
| [`archive/`](archive/) | Completed/closed plans, dated research and retired material; bulky media was pruned on 2026-10-13 (see the [verification index](verification/README.md#档案裁剪)) |

| Document | Status | Purpose |
| --- | --- | --- |
| [Project README](../README.md) / [中文](../README.zh-CN.md) | Current | Product introduction, capabilities, screenshots, setup, and positioning. |
| [Architecture overview](architecture/overview.md) | Current baseline | Repository topology, ownership, process/protocol boundaries, request path and persistence. Current follow-ups are selected in the [value register](process/implementation-value-register-2026-10-13.md); historical governance plans are archived. |
| [Electron app](../apps/electron/README.md) | Current | Desktop runtime, build, event contract, and diagnostics. |
| [Contributing](../CONTRIBUTING.md) | Current | Local setup, validation, and contribution workflow. |
| [Security](../SECURITY.md) | Current | Supported versions and private vulnerability reporting. |
| [Implementation value register](process/implementation-value-register-2026-10-13.md) | Accepted — current implementation register | R01–R07 implemented and locally verified; explicit closures, five reopening conditions and fifteen release gates, with L01/L02 verified locally on Windows. |
| [CLI reference](guides/cli.md) | Current | Headless server client, commands, TLS, and scripting. |
| [Pi kernel baseline](guides/pi-kernel.md) | Current | Single-backend runtime contract, lifecycle, tool synchronization, and upgrade checks. |

## Architecture

[Workspace assistant design](architecture/assistant-refactor-final-2026-12-18.md) and [implementation evidence](architecture/assistant-refactor-validation-2026-12-18.md) · December 2026.

Historical upstream integration (October 2026): [0.15.0 / 0.15.1 non-UI implementation](verification/upstream-0.15-non-ui-implementation-2026-10-15.md), with the [pre-implementation failure matrix](verification/upstream-0.15-non-ui-failure-matrix-2026-10-15.md). The [Pi kernel guide](guides/pi-kernel.md) tracks the current runtime.

| Document | Status | Scope |
| --- | --- | --- |
| [Chat popout card failure matrix](verification/markdown-popout-card-failure-matrix-2026-10-12.md) | Written before implementation; browser verified | Restore centered cards and Markdown source mode; 18 browser scenes and archived before/after evidence. [Results](verification/results/markdown-popout-card-2026-10-12/README.md). |
| [Governance domain ownership](architecture/governance-domain-ownership.md) | Accepted | Configuration, protocol, Pi and product assembly ownership. |
| [常驻助手 0.6.x 产品复盘与下一阶段主规划](architecture/resident-assistant-product-plan-2026-12-03.md) | 工作区可显式启用 | 从开发原意和实际 Worker 记录确定协调职责。默认入口实测通过七场、两场需介入，已恢复兼容默认。[桌面基线与实施验收](verification/assistant-commission-2026-12-03.md) |
| [系统提示词与产品文档](architecture/prompt-and-documentation.md) | Accepted | 角色选择、动态说明、请求诊断、手册与帮助的维护入口。 |
| [Model-facing harness](architecture/model-facing-harness.md) | Accepted in 0.5.0 | Prompt compilation, tool contracts/discovery/effects, task continuity, explicit skills and source/plugin boundaries; evidence limits are explicit. |
| [Architecture overview](architecture/overview.md) | Current baseline | Structural map; §10 lists the known drift and tech debt without owners. |
| [Durable Agent Runtime ADR](architecture/durable-agent-runtime.md) | Accepted, implemented baseline | Runtime Host authority, T1/T2 effects, recovery and projections. Compatibility storage remains; target expansions and read-model retirement are governed by the value register. |
| [Authentication and process lifecycle](architecture/authentication-process-lifecycle.md) | Accepted, implemented | Persistent cookie revocation scope, exact Origin/proxy trust, fail-closed storage and bounded global-failure shutdown. Native-platform limits are explicit. |
| [Durable Runtime boundary redesign](architecture/durable-runtime-boundary.md) | Implemented — B0–B5 | Runtime Kernel/Host ownership, restricted APIs, external adapters, resolved dependency gate and independent Pi/crash verification. Replaces the earlier nine-service split; evidence and coverage limits are linked from the document. |
| [Session snapshot storage and bounded reads](architecture/session-snapshot-reads.md) | Accepted | Immutable snapshots, 512 KiB chunked reads, lease limits, and the compact snapshot-reference format. |
| [Capability adoption and operating conventions](architecture/capability-adoption-2026-10.md) | Accepted | What was adopted from upstream 0.14.0 and Pi 1.0.2, plus four deliberate deferrals with the evidence each needs before re-evaluation. |
| [Phase A identity freeze](architecture/phaneris-phase-a-identity-freeze.md) | Completed stage record | Frozen identity list and drift-check machinery. Namespace availability was only partly verified — unverified items are listed in-file. |
| [Phase B brand identity](architecture/phaneris-phase-b-brand-identity.md) | Completed stage record | Independent package/application/data identity. Optional services are null with no upstream fallback; external ownership, signing and release acceptance remain conditional release work. |
| [OpenUI intelligent UI target architecture](architecture/openui-intelligent-ui.md) | Proposed — documentation only; not approved for implementation | Target architecture, fence contract, security invariants, phased exit criteria and the rejected-design list for optional generated reply blocks. Expands the [design record](design/openui-reply-presentation-plan-2026-10-13.md); measurements live in the [evidence record](verification/openui-adoption-evidence-2026-10-14.md). |

## Guides

| Document | Status | Purpose |
| --- | --- | --- |
| [CLI reference](guides/cli.md) | Current | Commands, remote connections, TLS, scripting, and validation. |
| [Pi kernel baseline](guides/pi-kernel.md) | Current | Kernel version, run chain, lifecycle constraints, tools and sources, model discovery, prompt cache. |
| [Theme authoring prompt](guides/theme-authoring-prompt.md) | Current | Copy-paste prompt encoding the 39-token field set, schema limits, and the Shiki theme whitelist. |
| [Graphite theme](guides/graphite-theme.md) | Implemented | A deliberately colourless theme: token choices, the density decision, and its verification measurements. |

## Dependencies

| Document | Status | Scope |
| --- | --- | --- |
| [依赖退役与架构审计](dependencies/dependency-retirement-2026-12-09.md) | 2026-12-09 评估 | 全量锁图、正式弃用项、依赖归属、无头分发、Office 与编辑器构建，以及 Bun 与 Node 的兼容性和性能对照。 |
| [Dependency relationship analysis](dependencies/dependency-graph-2026-10-06.md) | Historical measurements; cleanup continued through governance | Workspace/subpath declarations, borrowed dependencies and lock ownership have been adjudicated. Current results are in the [governance ledger](process/governance-completion-2026-10-11.md). |
| [Full dependency audit](dependencies/dependency-audit-2026-10-03.md) | Dated audit (2026-10-03) | Per-item version and security assessment across 186 direct controls, with evidence CSVs. |
| [全项目依赖升级计划](dependencies/upgrade-plan-2026-12-04.md) | 2026-12-04 评估 | 最新稳定目标、兼容例外及分批验收。 |
| [September 2026 dependency upgrade](dependencies/dependency-upgrade-2026-09.md) | Point-in-time record | Direct-package versions, Python pins, and the exceptions kept. |
| [October 2026 dependency upgrade](dependencies/dependency-upgrade-2026-10-03.md) | Implemented (batches A–F), point-in-time record | Upgrade execution and artifact limits. Historical pending dependency/renderer suggestions do not override current source, budgets or ownership decisions. |

## Design records

| Document | Status | Scope |
| --- | --- | --- |
| [用户消息中的引用](design/message-references-2026-12-17.md) | 已接入 | 聊天、计划、阅读器和媒体选段的展示、发送、恢复、搜索与分享。 |
| [原生电脑操作与 Cua Driver 集成](design/computer-use-native-integration-2026-12-14.md) | Windows x64 首版记录 | 首版选窗和驱动接入记录。现行权限与操作范围见下一篇。 |
| [Computer Use 继承会话权限](design/computer-use-session-permissions-2026-12-14.md) | Windows x64 已接入 | 会话权限、文字和键盘输入、资源管理器、跨屏拖拽、文件投递与临时管理员窗口。含使用方法与验收范围。 |
| [窗口预览、输入让路与受限观察](design/computer-use-workbench-2026-12-17.md) | Windows x64 已接入 | 本机工作台、按应用只读、增量观察和多窗对比。附程序化操作边界与 macOS 适配评估。 |
| [OpenUI reply presentation assessment and plan](design/openui-reply-presentation-plan-2026-10-13.md) | Proposed — documentation only; not approved for implementation | Optional generated reply blocks, custom Phaneris components, text fallback, compatibility and evidence gates. Proposal status is recorded in the [value register](process/implementation-value-register-2026-10-13.md); no prototype or dependency installation is authorized. |
| [AI settings replan](design/ai-settings-replan.md) | Implemented | Connections → Conversation → Advanced structure, verified by 20 acceptance scenarios. |
| [Decision assistance and Run](design/decision-assistance-run-plan.md) | Retired | Configuration responsibilities, session decisions, application evidence and accounting; current results in verification. |
| [Default redesign](design/default-redesign/README.md) | Implemented | The built-in Default theme (light/dark palettes, canonical JSON, static styles) with preview assets. |
| [Plugin bundles design](design/plugin-bundles-design.md) | Implemented | Aggregating skills, sources, and a prompt fragment into an Agent Plugins 1.0.0 package. |
| [Plugin bundles decision register](design/plugin-bundles-decisions.md) | 0 open / 0 REC | The decisions the plugin-bundle implementation rests on, with the alternative each rejected. |
| [Theme engine design](design/theme-engine-design.md) | Implemented | Semantic theme engine decisions and implementation history. Current fields live in [`theme.ts`](../packages/shared/src/config/theme.ts). |
| [Generated theme contract](design/theme-contract.generated.md) | Accepted / generated | Current fields, four built-ins, runtime validation and motion parity. |
| [Theme hosts and rollout](design/theme-hosts-and-rollout.md) | Accepted | Host/content ownership, visual debt and rollback boundaries. |
| [New-session hero design](design/new-session-hero-design.md) | Implemented | Design record for the empty-session landing. |

## Verification

Reproducible browser and packaged-client checks live in [`scripts/verification/`](../scripts/verification/); recorded JSON results live in [`verification/results/`](verification/results/). See the [verification index](verification/README.md) for commands and platform notes.

| Document | Status | Scope |
| --- | --- | --- |
| [Pi SDK 1.5.0 upgrade](verification/pi-sdk-1.5.0-upgrade.md) | Implemented; Windows kernel verification | Exact SDK graph, JSON Schema coercion, large streamed tool calls, real 1.3.0 history recovery, codemode and validation evidence. |
| [Pi SDK 1.2.0 upgrade](verification/pi-sdk-1.2.0-upgrade.md) | Implemented; Windows kernel verification passed; full-suite baseline exceptions recorded | Exact SDK graph, codemode result compatibility, real 1.1.0 history recovery, bundled runtime hashes and verification limits. |
| [Session title and image sharing](verification/session-image-sharing.md) | Implemented; Windows client and browser verified | Inline rename, shared header controls, per-message image export, memory-only preview/copy and explicit session-local save. |
| [Theme and frontend visual audit failure matrix](verification/frontend-theme-visual-audit-failure-matrix-2026-10-12.md) | Written before audit probes; audit evidence recorded | Independent theme/CSS/interaction checks and remaining real-host E2E. [Reproduction evidence](verification/results/frontend-theme-visual-audit-2026-10-12/README.md). |
| [Scale & theme consistency failure matrix](verification/scale-theme-consistency-failure-matrix.md) | Written before implementation; evidence status per row | 20 failure modes for scale tiers, theme radius/density, hairlines, masks, motion collapse, IME and sash guards. |
| [State matrix](verification/state-matrix.md) | Maintained | Five states × ten surfaces; recovery path required for every cell. |
| [Scale & theme system implementation](verification/frontend-scale-contract-implementation-2026-10-17.md) | Implemented; contract and real-app evidence recorded | Four-wave delivery: baseline, DESIGN.md/PRODUCT.md constitution, ESLint scale gate, primitive convergence, optical and motion upgrades. [Screenshots](verification/results/scale-contract-2026-10-17/). |
| [Frontend P2 fixes](verification/frontend-p2-fixes-2026-10-17.md) | Implementation and browser verification | Copy feedback with reduced motion, scroll viewport masks, and runtime high-DPI hairlines. |
| [Frontend design wave 1 (focus, contrast, drift gates)](verification/frontend-design-w1-failure-matrix-2026-10-20.md) | Implemented; rendered-browser evidence recorded | Focus visibility for composite fields and separators, 391 sub-AA text sites migrated to `--text-secondary`, the Ink dark palette corrected, two new gates (`check:design-drift`, `check:contrast-floor`) plus a cleaned motion vocabulary. [Recorded results](verification/results/frontend-design-w1-2026-10-20/README.md). |
| [Frontend design wave 2 (metrics, status colour, icons)](verification/frontend-design-w2-failure-matrix-2026-10-20.md) | Implemented; rendered-browser evidence recorded | One type scale (832 sites renamed, Tailwind's rem scale aliased onto the tiers), one control-geometry model with a user-facing interface scale, 172 raw palette classes replaced by the four status roles, and one icon-stroke source plus a shared mono file glyph. [Recorded results](verification/results/frontend-design-w2-2026-10-20/README.md). |
| [Frontend design wave 3–4 (accessibility policy, author tooling, draw budget)](verification/frontend-design-w34-failure-matrix-2026-10-20.md) | Implemented; rendered-browser evidence recorded | Dialog focus policy replaces every `autoFocus` with a declared `useInitialFocus()` ref (22 occurrences, ledger −18), label/media/separator semantics, an axe-core audit over a real surface with a 44px touch-target sweep, theme-compiler contrast warnings for authored tokens, and a frozen 200-turn draw-cost budget that found a 100 ms append stall. [Recorded budget](verification/results/long-session-budget-2026-10-20/README.md) · [axe run](verification/results/a11y-audit-2026-10-20/README.md) · [visual baselines](verification/visual-baselines/README.md). |
| [Frontend system audit and optimization plan](verification/results/ui-system-audit-2026-10-21/FRONTEND-SYSTEM-AUDIT.md) | Audit complete; W0–W5 implementation in progress | Design-system audit (merge layer, control heights, chrome stack, board palette, workbench width) and the merged optimization plan it produced: [plan](verification/results/ui-system-audit-2026-10-21/FRONTEND-OPTIMIZATION-PLAN-2026-10-21.md). Gates added along the way: `audit:ui-merge`, `test:ui:primitives`, `test:ui:chrome`. Evidence: [primitives](verification/results/ui-primitives-w0/ui-primitives.json) · [chrome](verification/results/panel-chrome/panel-chrome.json) · [draw budget](verification/results/long-session-budget-w1/long-session-budget.json) · [shell](verification/results/shell-visual-w2-surface/shell-visual.json). |
| [Theme contract failure matrix](verification/theme-contract-failure-matrix-2026-10-12.md) | Written before W2–W5 implementation | Validation, roles, domains, adapters and governance mutation gates. |
| [Governance completion failure matrix](verification/governance-completion-failure-matrix.md) | Written before implementation | G3–G8 failure cases and actual workflow acceptance. |
| [Verification index](verification/README.md) | Maintained | Commands, platform notes, and result locations. |
| [Governance first wave failure matrix](verification/governance-first-wave-failure-matrix.md) | Written before implementation; locally verified | G1 evidence isolation, CI/coverage/warning canaries, Babel type-import detection, plugin transactions and Runtime branch lifecycle. [Evidence](verification/results/governance-first-wave-2026-10-11/README.md). |
| [Governance authentication/lifecycle failure matrix](verification/governance-auth-lifecycle-failure-matrix.md) | Written before corresponding fixes; locally verified | Real process restart/logout, canonical JWT replay, Origin/proxy/body limits, fatal exits, Runtime quiesce and cleanup ownership. [Evidence](verification/results/governance-second-wave-2026-10-11/README.md). |
| [Durable Runtime boundary failure matrix](verification/durable-runtime-boundary-failure-matrix.md) | Written before implementation; coverage recorded | Independent Host/Pi execution, real T1/T2 process crashes, delivery, settlement, adapters and lifecycle. Links repeatable evidence and explicitly untested combinations. |
| [Theme and architecture gate failure matrix](verification/theme-and-architecture-gate-failure-matrix.md) | Written before implementation; coverage recorded (19 mutations) | Failure modes for the theme-declaration invariant (FA01–FA12) and the architecture gate (FB01–FB11). §1 records the pre-implementation facts, including that CI was red on `main`; §4 records what was and was not verified, and the sandbox limit on `test:doc-tools`. |
| [Dependency and declaration cleanup failure matrix](verification/dependency-declaration-cleanup-failure-matrix.md) | Written before implementation; coverage recorded | Failure modes for batch C (FC01–FC15): the local replacement for `incr-regex-package`, which declarations are genuinely dead versus peer providers, lockfile consistency, and the 26 undeclared cross-package subpaths. §4 records what was and was not verified, including that the lock's orphaned entries were **not** pruned. |
| [Bundle hygiene and event surface failure matrix](verification/bundle-hygiene-and-event-surface-failure-matrix.md) | Written before implementation; coverage recorded | Batch D (FD01–FD05): removing the playground packaging input, the `main.cjs` ratchet, and the katex evaluation. Batch E (FE01–FE04): the automation-event emitter gate. §4 records that the initial graph also shrank 89 → 71 chunks, and that the eight unemitted events stay in the vocabulary on purpose. |
| [Server security hardening failure matrix](verification/server-security-hardening-failure-matrix.md) | Written before implementation; coverage recorded | Batch F (FF01–FF13): the failure-only rate limiter, opt-in token printing, request-body ceiling, cookie rename with legacy read, and trusted-proxy peer check. §4 lists what remains open — JWT revocation persistence, Origin validation, secret rotation. |
| [Motion audit](verification/motion-audit.md) | Implemented | Coverage map, confirmed issues (M01–M16), design differences, and deferred risks (V01–V08). |
| [Motion specification](verification/motion-specification.md) | Landed as the implementation baseline | Shared motion semantics, parameters, states, and lifecycle contract. |
| [Motion validation matrix](verification/motion-validation.md) | Historical per-path coverage; selected gaps retained | Its P markers record unexecuted checks at that wave. Current key-path verification is R03; supported-platform and physical-device scope is conditional C01 in the value register. |
| [Motion implementation status](verification/motion-implementation-status.md) | Implemented; coverage limits retained | M01–M16/V01–V08 history and known untested paths. Remaining entries are not an independent promise to exhaust the full matrix. |
| [AI settings structure](verification/ai-settings-structure.md) | Implemented | Acceptance for the Connections → Conversation → Advanced structure. |
| [Session decisions](verification/session-decisions.md) | Retired | Session, browser and isolated Electron acceptance, scope and accounting evidence. |
| [Decision Run failure matrix](verification/decision-run-failure-matrix.md) | Retired | Failure cases for session ownership, real application, costs, persistence and UI. |
| [AI settings structure failure matrix](verification/ai-settings-structure-failure-matrix.md) | Written before implementation | Failure scenarios recorded before product code changed. |
| [AI settings runtime refinement](verification/ai-settings-runtime-refinement.md) | Implemented | Default theme and script-runtime verification. |
| [AI settings runtime failure matrix](verification/ai-settings-runtime-failure-matrix.md) | Written before implementation | Acceptance conditions recorded before product code changed. |
| [Default theme application](verification/default-theme-application.md) | Implemented | Built-in Default replacement, local packaged client, macOS x64. |
| [Default theme application failure matrix](verification/default-theme-application-failure-matrix.md) | Written before implementation | Failure conditions for the built-in Default swap. |
| [Default purple sidebar](verification/default-purple-sidebar.md) | Implemented | Exact Default purple restoration and New Session surface. |
| [Default purple sidebar failure matrix](verification/default-purple-sidebar-failure-matrix.md) | Written before implementation | Acceptance conditions for the Default purple restoration. |
| [Installer skin refinement](verification/installer-skin-refinement.md) | Procedure; **no recorded result in `results/`** | Acceptance checks and native capture commands for the branded NSIS skin. |
| [UI refinement failure matrix](verification/ui-refinement-failure-matrix.md) | Written before implementation | Scope and failure conditions for the Twilight/Gantt/installer work. |
| [OpenUI adoption evidence](verification/openui-adoption-evidence-2026-10-14.md) | Recorded measurements — documentation only; not an implementation authorization | Resolves the unknowns the OpenUI proposal left open: real dependency install and peer compatibility, the `openui-lang` fence contract, measured prompt cost (built-in vs curated library), package/build footprint, telemetry source behaviour, and the tool-execution constraint points. Adds suggested scenes OU19–OU24. Discloses a scratch-directory install outside the authorized scope. |

## Current implementation queue

| Document | Status | Scope |
| --- | --- | --- |
| [Implementation value register](process/implementation-value-register-2026-10-13.md) | Accepted, updated 2026-10-14 | Sole current record of R01–R07 completion, C01–C05, L01–L15, closed proposals, source evidence and exit criteria. |

Twenty-three former plans, placeholders and dated research documents were moved to `archive/`. Their full source list and adjudications are in the [register](process/implementation-value-register-2026-10-13.md). The archive preserves original proposals and historical facts; a historical “next step” does not reopen work.

## Process — current references and evidence

| Document | Status | Scope |
| --- | --- | --- |
| [Second project governance audit and plan](process/project-governance-round2-plan-2026-10-16.md) / [implementation results](verification/project-governance-round2-implementation-2026-10-16.md) | Implemented — local verification, 2026-10-16 | Four bounded fixes; 24 new and 52 existing scenes, full workspace tests, typecheck, lint and current performance budgets pass. Startup/compiler intermittency and the Windows server distribution limit remain explicitly recorded. |
| [Project governance audit and plan](process/project-governance-audit-plan-2026-10-16.md) / [implementation results](verification/project-governance-implementation-2026-10-16.md) | Implemented — local verification, 2026-10-16 | Eight bounded fixes, 19 targeted scenes, 33 existing scenes and full workspace tests passing; cold navigation and Windows server distribution limits remain. Obsolete icon design notes were removed at the user's request; documentation checks now pass. |
| [Governance ownership inventory](process/governance-ownership-inventory-2026-10-11.md) | Accepted reference | Configuration ports, SessionManager ownership, dependencies, cycles and presentation-storage decisions. |
| [Governance completion ledger](process/governance-completion-2026-10-11.md) | Implemented; maintained reference | G0–G8 source adjudication, local acceptance and external verification limits; no separate open implementation queue. |
| [Governance G3–G8 evidence](verification/results/governance-completion-2026-10-11/README.md) | Pre-audit snapshot | Frozen manifests, archive selection and independent SHA verification. |
| [Governance closeout evidence](verification/results/governance-closeout-2026-10-11/README.md) | Locally verified | Audit fixes and original acceptance artifacts; current unfinished work is selected in the register. |
| [Historical governance-plan redirect](process/architecture-code-governance-implementation-plan-2026-10-11.md) | Link compatibility only | Keeps frozen evidence links valid; the full plan is archived. |
| [Historical theme-plan redirect](process/theme-engine-frontend-governance-plan-2026-10-12.md) | Link compatibility only | Keeps frozen evidence links valid; W1–W5 implementation is complete within recorded scope. |

## Archive — superseded or retired

[历次实施、验证与归档方案](archive/development-history.md)按原日期保存各阶段的证据与适用范围。

## Release history

- Versioned user-visible history lives in [`apps/electron/resources/release-notes/`](../apps/electron/resources/release-notes/).
- The unreleased changelog is [`next.md`](../apps/electron/resources/release-notes/next.md).
- Release notes are immutable history after release; do not rewrite older entries to match current architecture.

## Documentation maintenance rules

1. Current guides describe observable behavior, not the development story that produced it.
2. Architecture documents must declare one of: `proposed`, `accepted`, `deferred`, `superseded`, or `historical` — on an explicit `Status:` line. `bun run check:docs` enforces this.
3. Completed, closed and superseded plans move to `archive/` with an archival note. Unfinished work is maintained only in the [implementation value register](process/implementation-value-register-2026-10-13.md), with evidence, benefit, scope and exit criteria; reopening a closed proposal requires a concrete trigger. Current architecture/guides/ownership references stay in their own categories. Frozen evidence and released notes retain their original bytes; only necessary legacy link redirects remain. Media policy is in the [verification index](verification/README.md#档案裁剪).
4. User-visible changes update `release-notes/next.md` in the same change.
5. README screenshots live in `docs/assets/readme/`; use descriptive filenames and remove superseded assets rather than accumulating galleries.

### The gate

`bun run check:docs` (wired into `validate:ci`) fails on:

- a broken relative Markdown link in the maintained docs, root documents, workspace READMEs, [research index](../analysis/README.md) or bundled help, or a machine-specific absolute path;
- an architecture document without a rule-2 `Status:` line;
- a maintained Markdown file under `docs/` that is unreachable from this index
- stale README version pins, missing bundled references or translated topics, and selected obsolete platform or permission claims.

Use `bun run check:docs --changed` for local review suggestions. The CI task `bun run test:prompt-contract` also checks live tool schemas, role selection, help links and request metadata.

Both text and `--json` output return a nonzero exit code for a failed check.

Fix current documents. A missing frozen artifact may only use an [exact source/target SHA exception](../scripts/doc-artifact-exceptions.json) with owner and recovery condition; the warning remains visible and does not certify the missing evidence. Newly broken links still fail.
