# Themes

**Default** is the only bundled theme and supports System, Light and Dark. In **Settings → Appearance → Color theme**, you can also select any installed local theme.

Default pairs white paper and violet accents in light mode with a near-black canvas, charcoal panels and a lighter violet for accents and keyboard focus in dark mode. Amber, green and red mark attention, success and failure.

## Local themes

Place a valid theme JSON file in `~/.phaneris/themes/`. The picker displays its `name` and saves the filename stem as the theme ID. The built-in ID `default` and the legacy alias `twilight` are reserved. When a selected file changes, the app reloads it. If it is missing or invalid, Appearance shows a warning and uses Default until the file is restored or another theme is selected.

Workspaces inherit the app theme. Font preferences, workspace avatars, project identity and kanban colors remain independently configurable.

## Color and readability

Icons, borders and fills use original semantic colors. Text has separate contrast-safe colors; text on solid fills uses the matching fill's own on-color. Readable original colors are retained, with text adjusted only when needed. Status washes and hover states participate in the same checks.

Startup CSS, runtime snapshots and fallback colors share one derivation policy. Text requires 4.5:1 contrast and meaningful graphics 3:1. User-authored HTML, PDFs, terminal ANSI output and vendor marks retain their own colors.

## Configuration and troubleshooting

`themeMode`, `colorTheme` and `themeFont` in `config.json` are authoritative preferences. The renderer cache only assists startup.

If the mode is unexpected, check whether Appearance follows the operating system. If an individual control looks wrong, report the control and its state. The internal theme schema, compiler diagnostics and contrast gates remain available for engineering verification and future work.

## Next steps

- [Colors](phaneris://docs/customisation/colors)
- [App settings](phaneris://docs/reference/config-file)
- [Workspaces](phaneris://docs/go-further/workspaces)
