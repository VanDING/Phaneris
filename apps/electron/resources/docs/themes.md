# Appearance and Default Theme

**Default** is the only bundled theme and supports System, Light and Dark. In **Settings → Appearance → Color theme**, you can also select any installed local theme.

Default pairs white paper and violet accents in light mode with a near-black canvas, charcoal panels and a lighter violet for accents and keyboard focus in dark mode. Amber, green and red mark attention, success and failure.

## Local themes

Place a valid theme JSON file in `~/.phaneris/themes/`. The picker displays its `name` and saves the filename stem as the theme ID. The built-in ID `default` and the legacy alias `twilight` are reserved. When a selected file changes, the app reloads it. If it is missing or invalid, Appearance shows a warning and uses Default until the file is restored or another theme is selected.

Workspaces inherit the app theme. Font preferences, workspace avatars, project identity and kanban colors remain independently configurable.

## Color responsibilities

| Token | Purpose |
| --- | --- |
| `--accent`, `--info`, `--success`, `--destructive` | Original colors for icons, borders and fills |
| `--*-text` | Readable semantic text on shared surfaces and status washes |
| `--on-*` | Text on the matching solid semantic fill |
| `--foreground`, `--muted-foreground` | Primary and secondary text |

Readable original colors are retained. Text is adjusted only when contrast is insufficient, using the shared color policy. Each solid fill has its own black or white on-color. The same algorithm generates startup CSS and runtime snapshots.

## Engineering contract

`packages/shared/src/config/theme.ts` owns Default. `theme-color-policy.ts` owns derivation and contrast thresholds. Generated CSS, bundled JSON and contract documentation must be regenerated together with `bun run theme:generate`; `bun run check:themes` rejects drift. `bun run check:contrast-floor` checks text at 4.5:1 and meaningful graphics at 3:1.

User-authored HTML, PDFs, terminal ANSI output and vendor logos retain their own colors.
