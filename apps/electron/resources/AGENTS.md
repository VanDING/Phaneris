## Asset Types

| Folder/File | Synced To | Sync Behavior |
|-------------|-----------|---------------|
| `docs/` | `~/.phaneris/docs/` | Always overwrite on launch |
| `permissions/` | `~/.phaneris/permissions/` | Always overwrite on launch |
| `tool-icons/` | `~/.phaneris/tool-icons/` | Always overwrite on launch |
| `release-notes/` | `~/.phaneris/release-notes/` | Always overwrite on launch |
| `config-defaults.json` | `~/.phaneris/config-defaults.json` | Always overwrite on launch |

## Single Source of Truth

The files in this folder are the **source of truth** for bundled defaults:
- Edit `config-defaults.json` here to change default settings
- Edit files in `docs/` to update documentation
- Edit `themes/default.json` together with the canonical `DEFAULT_THEME_FILE`
  snapshot to update Default; a test prevents them from drifting
- Run `theme:generate` to publish the Default resource and `check:themes` to verify it.

`~/.phaneris/themes/*.json` is user-owned. Never seed, overwrite, reset, or
delete files in that directory. The application only ensures the directory exists.

Default has a canonical TypeScript snapshot used at runtime and a
matching JSON resource for packaging/documentation. Keep them identical; the
theme test enforces the invariant.
