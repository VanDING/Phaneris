## Asset Types

| Folder/File | Synced To | Sync Behavior |
|-------------|-----------|---------------|
| `docs/` | `~/.phaneris/docs/` | Always overwrite on launch |
| `permissions/default.json` | `~/.phaneris/permissions/default.json` | Install if missing or invalid. Merge new patterns and hints on a version upgrade. Workspace and source files stay user-owned. |
| `tool-icons/` | `~/.phaneris/tool-icons/` | Copy missing files and migrate the unchanged legacy application mapping. Preserve custom artwork and mappings. |
| `release-notes/` | `~/.phaneris/release-notes/` | Sync bundled versioned notes on launch. `next.md` is for unreleased changes only. |
| `config-defaults.json` | `~/.phaneris/config-defaults.json` | Always overwrite on launch |

## Single Source of Truth

The files in this folder are the **source of truth** for bundled defaults:
- Edit `config-defaults.json` here to change default settings
- Edit `docs/` to update Agent manuals. Register new guides in `packages/shared/src/docs/index.ts`. Maintain user help separately in `apps/electron/src/renderer/docs/guide/{en,zh-Hans}/` and its navigation manifest.
- Record user-visible changes in `release-notes/next.md`. Leave versioned release notes to the release process.
- Run `bun run check:docs` and `bun run test:prompt-contract` after changes to tools, their manuals or model-facing instructions.
- Edit `themes/default.json` together with the canonical `DEFAULT_THEME_FILE`
  snapshot to update Default; a test prevents them from drifting
- Run `theme:generate` to publish the Default resource and `check:themes` to verify it.

`~/.phaneris/themes/*.json` is user-owned. Never seed, overwrite, reset, or
delete files in that directory. The application only ensures the directory exists.

Default has a canonical TypeScript snapshot used at runtime and a
matching JSON resource for packaging/documentation. Keep them identical; the
theme test enforces the invariant.
