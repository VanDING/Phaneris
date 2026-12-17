<div align="center">

<img src="docs/assets/readme/banner.png" alt="Phaneris — a local-first agent workspace with durable execution and inspectable runs" width="100%" />

<br />

# Phaneris

### A local-first agent workspace with durable execution and inspectable runs.

Run capable AI agents across your files, tools, services, and documents — with a desktop workspace that makes every important action reviewable.

[![Version](https://img.shields.io/badge/version-0.7.4-6d5bd0?style=flat-square)](apps/electron/resources/release-notes/0.7.4.md)
[![Pi SDK](https://img.shields.io/badge/Pi%20SDK-1.10.0-5b7cfa?style=flat-square)](docs/guides/pi-kernel.md)
[![Bun](https://img.shields.io/badge/Bun-1.4.5-f9f1e1?style=flat-square&logo=bun&logoColor=000)](https://bun.sh/)
[![License](https://img.shields.io/badge/license-Apache--2.0-2f80ed?style=flat-square)](LICENSE)
[![中文](https://img.shields.io/badge/README-中文-2f855a?style=flat-square)](README.zh-CN.md)

</div>

Phaneris is an open-source desktop and server workspace for serious agent work. It combines persistent sessions, a multi-panel workbench, connected tools, automation, file artifacts, and a single Pi-powered agent runtime.

The defining difference is trust: a run is not just a stream of prose. Phaneris records execution boundaries, tool outcomes, context growth, token usage, cost, and recovery state so you can understand what happened and decide what should happen next.

In 0.7.4, agents design Pages around your request without a preset layout. The chat composer groups tools under a plus menu in narrow panes and shows model and context usage together. [Release notes](apps/electron/resources/release-notes/0.7.4.md)

## A workspace, not a chat window

The desktop app is organized around durable work rather than disposable conversations. Sessions, projects, files, sources, and automations share one workbench, and the side panels switch between terminal, files, review, and previews without losing the conversation.

<img src="docs/assets/readme/workspace-overview.png" alt="Phaneris desktop workbench with navigation, session list, conversation, and a terminal panel" width="100%" />

| Capability | What it gives you |
| --- | --- |
| **Persistent multi-session workspace** | Sessions, projects, labels, statuses, calendar, board, and background work remain available across restarts. |
| **Content Workbench** | Open chat, review, files, previews, artifacts, context, Run views, and browser surfaces side by side. |
| **Sources and skills** | Connect MCP servers, REST APIs, local folders, and reusable `SKILL.md` instructions without hard-coding services into the agent. |
| **Permissions and recovery** | Explore, Ask to Edit, Execute, and optional Guarded mode combine with durable execution evidence and explicit recovery decisions. |
| **Automations and messaging** | Schedule work, react to events, and reach agents through supported messaging gateways. |
| **Headless and CLI operation** | Keep long-running sessions on a remote server while using the desktop app, Web UI, or `phaneris` as clients. |

The [Workspace Assistant](apps/electron/src/renderer/docs/guide/en/core-concepts/assistant.md) coordinates commissioned work, records changes to the brief and reviews worker results. You can ask for a design first and authorize execution later. [Run](apps/electron/src/renderer/docs/guide/en/go-further/run.md) shows recorded actions, model requests and the available context breakdown.

## Work that stays inspectable

Agent work should not disappear behind a spinner. Every session carries a Run workspace with four complementary views that reconstruct what actually happened. Select any view to open it full size.

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/assets/readme/run-overview.png"><img src="docs/assets/readme/run-overview.png" width="100%" alt="Run Overview with duration, tokens, tool outcomes, run shape, and context growth" /></a></td>
    <td width="50%" valign="top"><a href="docs/assets/readme/run-trajectory.png"><img src="docs/assets/readme/run-trajectory.png" width="100%" alt="Run Trajectory with turn lanes, requests, tool calls, and errors" /></a></td>
  </tr>
  <tr>
    <td valign="top"><strong>Overview</strong><br />Duration, time to first token, tokens, cost, tool outcomes, context growth, and everything needing attention — including failed and slow tool calls.</td>
    <td valign="top"><strong>Trajectory</strong><br />Turns, model responses, tool calls, failures, compaction, and timing reconstructed as an inspectable execution ledger.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><a href="docs/assets/readme/run-context.png"><img src="docs/assets/readme/run-context.png" width="100%" alt="Run Context showing how a single model request was assembled" /></a></td>
    <td width="50%" valign="top"><a href="docs/assets/readme/run-map.png"><img src="docs/assets/readme/run-map.png" width="100%" alt="Run Map with related sessions, tool branches, and sub-tasks" /></a></td>
  </tr>
  <tr>
    <td valign="top"><strong>Context</strong><br />How each model request was assembled — system prompt, user messages, assistant history, tool results, and injected context, with per-request deltas.</td>
    <td valign="top"><strong>Map</strong><br />Related sessions, tool branches, and sub-tasks as an explorable graph, each node carrying its own recorded history.</td>
  </tr>
</table>

Underneath the UI, a workspace-local SQLite/WAL runtime records model and tool effects across explicit T1/T2 boundaries. Ambiguous effects are parked as unknown instead of being silently replayed or presented as completed.

## Files and review

Open an existing file or a proposed Artifact revision in the file reader. For a report, spreadsheet or other managed deliverable, the agent can create a draft, verify it and submit a revision for your review. Authorized repository edits can change the working tree directly. Check Changed and version control for those edits.

<img src="docs/assets/readme/workbench-changed-files.png" alt="Changed view listing every file touched by the session with diff line counts" width="100%" />

Artifact revisions carry validation results and provenance, can be previewed safely when supported, and remain pending until you accept or discard them.

The shared format registry covers text and source files, Markdown, structured data, images, PDF, Office and OpenDocument formats, media, archives, and unknown binaries. Existing document tools continue to do the actual editing and conversion, while Artifact provides one consistent review boundary.

Native image generation follows the same path: one tool call produces a validated image Artifact with provider, model, connection, prompt, parameters, and revision metadata attached.

Compare images in chat, quote one for a follow-up, or select a rectangle and describe a change. Each region edit creates a separate PNG draft and leaves the surrounding pixels intact.

Markdown drafts support visual editing when serialization preserves the source, with a source editor for richer syntax. Image generation can reuse a supported chat connection, including OpenAI, OpenRouter and Agnes AI. Add Agnes AI once to use its chat models and Agnes Image 2.5 Flash with the same API key. Choose a specific image model under AI Settings to override automatic selection. Model-specific input limits resize request copies while preserving original files. Image-history recovery explicitly creates a linked text-only session.

Connected MCP tools retain output schemas and structured results. `tool_search` discovers deferred tools, and sandboxed `codemode` calls each tool through the host permission and durable execution boundary. Its model access is disabled. See the [capability adoption guide](docs/architecture/capability-adoption-2026-10.md) for configuration, accounting, and migration decisions, and the [completion record](docs/archive/capability-completion-2026-10-04.md) for measured benefits and verification scope.

Pi SDK 1.10.0 provides native Source tools, additional decision classifiers, and OpenRouter image generation and reference-image editing. [Pi kernel maintenance baseline](docs/guides/pi-kernel.md)

## Personal by design

Profile and appearance are local product surfaces, not account requirements. The profile summarizes local activity without including message content, and keeps user-authored preferences separate from observed usage. The semantic theme engine controls color, surfaces, depth, borders, typography, icon weight, and density. The Default theme supports light and dark modes in Settings → Appearance. Workspaces inherit the app setting.

<img src="docs/assets/readme/local-profile.png" alt="Local profile with a private activity summary, activity insights, and basic info" width="100%" />

## One runtime, many providers

Every provider uses the same Pi agent backend, event contract, tool registry, permissions, and session lifecycle. The Pi runtime runs in an isolated subprocess so provider or agent failures do not become a second desktop execution path.

```text
Electron Desktop  ·  Web UI  ·  phaneris CLI
                    │
          server-core / Runtime Host
      sessions · permissions · sources · artifacts
                    │
            JSONL subprocess boundary
                    │
          Pi SDK · provider APIs · tools
```

The connection layer supports major hosted providers, OAuth-backed products, cloud platforms, and OpenAI-/Anthropic-compatible custom endpoints. Models and thinking levels are resolved from provider capabilities instead of a project-specific second backend.

### Current foundation

| Layer | Baseline |
| --- | --- |
| Agent kernel | Pi SDK `1.10.0` |
| Desktop | Electron `45.6.1`, embedded Node.js `24.23.0`, React `19.3.1` |
| Runtime and tooling | Bun `1.4.5`, TypeScript `7.0.2`, Vite `8.4.1` |
| Document tools | uv `0.13.12` and CPython `3.13.18` |
| Integrations | Modular MCP SDK `2.4.0`, native REST/local/browser tools |
| Storage | Local session data plus workspace-local SQLite/WAL durable runtime |

## Quick start

### Requirements

- [Bun](https://bun.sh/) at the version pinned by the [root package manifest](package.json)
- Node.js at the version pinned in [.node-version](.node-version) for Electron tooling and the WhatsApp worker
- Credentials for at least one supported model provider
- macOS, Windows, or Linux

```bash
git clone ssh://git@ssh.github.com:443/VanDING/Phaneris.git Phaneris
cd Phaneris
bun install --frozen-lockfile
bun run electron:start
```

On first launch, add an AI connection, create a workspace, and optionally connect sources or local folders. Use **Shift+Tab** to cycle through the modes configured for the workspace. The bundled defaults cycle through Explore and Execute. You can also choose Ask to Edit, and Guarded is available when enabled in the decision layer.

### Headless server and CLI

```bash
PHANERIS_SERVER_TOKEN=$(openssl rand -hex 32) bun run server:start
bun run apps/cli/src/index.ts run "Summarize this repository"
```

See the [CLI reference](docs/guides/cli.md) for remote connections, TLS, scripting, and validation.

## Development

```bash
bun run electron:dev       # Desktop development with renderer HMR
bun run typecheck:all      # Type-check every workspace package
bun run validate:dev       # Type checks plus focused runtime/document tests
bun run validate:ci        # CI validation plus i18n parity and coverage
```

Use Bun for this repository's dependency installation and local tools (`bun run eslint`,
`bun run vite`, `bun run electron-builder`). Commit `bun.lock` with dependency changes
and keep it as the repository's only lockfile. The npm registry supplies packages.
Electron tooling and the WhatsApp worker use Node.js.
See the [December dependency upgrade record](docs/dependencies/dependency-upgrade-2026-12-04.md) for version choices, compatibility exceptions, and verification results.

Start with the [documentation index](docs/README.md), [contribution guide](CONTRIBUTING.md), and [Pi kernel maintenance baseline](docs/guides/pi-kernel.md).

## Built on Craft, with gratitude

Phaneris is an independent project built on the open-source codebase of [`craft-ai-agents/craft-agents-oss`](https://github.com/craft-ai-agents/craft-agents-oss), originally created by the [Craft](https://www.craft.do/) team and its contributors. Their open-source work made this project possible, and we are deeply grateful for that foundation.

The project keeps the original attribution, license, and NOTICE while pursuing its own runtime, auditability, workspace, Artifact, Profile, and theme direction. It is developed and released from [`VanDING/Phaneris`](https://github.com/VanDING/Phaneris) as a standalone repository, not a GitHub fork of the upstream project. It is not endorsed by or affiliated with Craft Docs Limited. See [NOTICE](NOTICE) and [TRADEMARK.md](TRADEMARK.md) for attribution and naming details.

## License

Licensed under [Apache License 2.0](LICENSE).
