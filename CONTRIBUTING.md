# Contributing to Phaneris (RE)

Thank you for helping improve Phaneris (RE). Contributions should preserve the project's central properties: one Pi agent backend, durable and auditable execution, explicit permission boundaries, local-first data, and a coherent desktop workspace.

## Set up the repository

### Requirements

- [Bun](https://bun.sh/) at the version pinned by the root [packageManager field](package.json)
- Node.js at the version pinned in [.node-version](.node-version) for Electron tooling and the WhatsApp worker
- macOS, Linux, or Windows
- Credentials for any provider or external service involved in the change

```bash
git clone ssh://git@ssh.github.com:443/VanDING/Phaneris.git
cd Phaneris
bun install --frozen-lockfile
cp .env.example .env
bun run electron:dev
```

Do not commit credentials, workspace data, session transcripts, or generated provider tokens.

## Understand the relevant contract

Start with the [documentation index](docs/README.md). Before changing runtime, provider, event, permission, or tool behavior, read:

- [Pi kernel maintenance baseline](docs/guides/pi-kernel.md)
- [Durable Agent Runtime ADR](docs/architecture/durable-agent-runtime.md)
- [Electron runtime guide](apps/electron/README.md)

Do not introduce a second provider-specific session lifecycle or treat compatibility transcripts as execution authority.

## Make a change

1. Create a focused `codex/` branch from `origin/main`. This is a standalone repository: push only to `origin`; `upstream` is read-only provenance. See [AGENTS.md](AGENTS.md) for namespaced upstream tags and the pre-push gate.
2. Follow the patterns and terminology already used in the affected package.
3. Write failure scenarios and observable acceptance checks before implementation. Prefer E2E with a repeatable artifact; never add unit tests after writing code. Keep existing regression suites working.
4. Update documentation when a public contract, setup step, or architecture boundary changes.
5. Add a concise entry to `apps/electron/resources/release-notes/next.md` for user-visible behavior.
6. Run the smallest validation that directly covers the change.

Prefer a focused test command over the full suite. Run broader checks when the change crosses packages, alters shared types, or affects packaging.

```bash
bun run typecheck:all      # All workspace type checks
bun run validate:dev       # Type checks and core runtime/document tests
bun run validate:ci        # CI validation plus i18n parity and coverage
bun run test:critical      # Curated runtime/streaming/recovery tests, one process per package
bun run build:smoke        # Linux/macOS: production bundlers and server-distribution smoke
```

For production builds on Windows, run `bun run electron:build`, `bun run webui:build`, and `bun run viewer:build`. The [Linux validation job](.github/workflows/validate.yml) assembles the server distribution, starts its production wrapper outside the repository, and exercises authenticated RPC.

Useful development commands:

```bash
bun run electron:dev
bun run electron:build
bun run server:dev
bun run webui:dev
```

Performance baseline (Playwright + fixture server; never touches your real config or credentials):

```bash
bun run perf:smoke     # 20/100/500-message fixtures, ~40 s, safe for pre-push checks
bun run perf:baseline  # 100/1,000/5,000-message fixtures with a 60 s idle soak
```

Both write `.cache/performance/<profile>.json` plus a `.failure.png` and server log on failure. They build the Web UI and Pi bundle first; `--skip-build` reuses whatever is already in `dist/`, and each report records the measured bundle sizes and timestamps under `builds`.

## Repository map

```text
apps/
├── electron/             Desktop application
├── cli/                  Terminal client
├── webui/                Headless-server Web UI
└── viewer/               Shared-session viewer

packages/
├── shared/               Agent, configuration, auth, sources, and shared contracts
├── server-core/          Sessions, Runtime Host, RPC handlers, and services
├── pi-agent-server/      Isolated Pi SDK subprocess
├── session-tools-core/   Canonical session tool definitions and handlers
├── ui/                   Shared React UI
├── core/                 Shared types and pure utilities
├── server/               Headless server entry point
├── messaging-gateway/    Messaging adapters
└── messaging-whatsapp-worker/  Node WhatsApp subprocess worker
```

## Pull requests

A pull request should explain:

- the user or maintenance problem;
- the chosen behavior and important trade-offs;
- tests and manual verification performed;
- screenshots or recordings for visible UI changes;
- migration, compatibility, permission, or recovery implications.

Keep generated files, unrelated formatting, and personal workspace artifacts out of the change. Preserve upstream attribution and third-party license notices when reusing code or assets.

## Reporting security issues

Do not disclose a vulnerability in a public issue or pull request. Follow the private process in [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contributions are licensed under the [Apache License 2.0](LICENSE).
