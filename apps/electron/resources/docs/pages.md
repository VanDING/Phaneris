# Pages

A Page is a persistent HTML document or app in a workspace. Choose the structure, visual design, interactions and implementation to fit the user's task and existing work.

## Authoring

Use `list_pages` and `get_page` to inspect pages. Use `create_page`, `update_page`, `write_page_data` and `delete_page` for changes. The host manages `pages/{slug}/`, including `page.json`, `index.html`, content digests, grants, thumbnails and data. Keep editable sources elsewhere in the workspace.

Deliver one complete HTML document with inline CSS, scripts and assets. Bundle dependencies locally. Make no external requests and reference no files beside the HTML. The sandbox has an opaque origin with no access to the parent DOM, cookies or localStorage. Keep transient state in memory.

| `kind` | Runtime |
|---|---|
| `static` | No scripts. Render all content into the HTML. |
| `interactive` (default) | Scripts, forms and the initial data snapshot. |
| `live` | Interactive capabilities plus replacement snapshots while open. |

- Supply `content` for inline HTML or `contentFile` for a UTF-8 `.html` or `.htm` file up to 5 MiB. Absolute and workspace-relative paths must resolve inside the workspace, including symlink targets. Omit both only to create a blank page or update metadata.
- `contentFile` copies the file once. Build first, then import the output without pasting bundled code into chat. Rebuild and use `update_page` with the same slug for later edits. Warn before changing HTML with active grants because a new digest requires reapproval.
- Check the final document in an opaque sandbox with the selected capabilities. Verify rendering, interactions, empty data and live updates where applicable.

## Data

`write_page_data` accepts a slug and one transactional patch up to 1 MiB. Use `set` (key to JSON value), `delete` (keys), `appendSeries` (series name to points) and `pruneSeries` (series name to exclusive cutoff time). Times are epoch milliseconds. An omitted point timestamp defaults to now. Reusing a series name and timestamp replaces that point.

A successful write regenerates `data/snapshot.json`. The bridge supplies `null` before data exists or a snapshot of this shape.

```ts
type Snapshot = {
  version: 1
  generatedAt: number
  kv: Record<string, unknown>
  series: Record<string, Array<{ t: number, v: number }>>
}
```

Use stable keys and series names. The store allows 1,000 keys and 100 series. Exceeding either limit rolls back the patch. Snapshots include the newest 1,000 points per series in ascending time order.

## Bridge

Use `phaneris-pages/v1` for new pages. Listen for `message` before sending `window.parent.postMessage({ protocol: 'phaneris-pages/v1', type: 'ready' }, '*')`. Accept messages only from `event.source === window.parent` with the expected `event.data.protocol`. The host also emits a legacy alias for older pages. Handle each update once.

| Host message `event.data.type` | `event.data.payload` |
|---|---|
| `init` on load or `ready` | `{ page: { slug, kind }, nonce, snapshot, grants }`. Allow repeated initialization. |
| `data` on live updates | `{ snapshot }` replaces the previous snapshot. |
| `grants` after approval, denial or revocation | `{ grants }` replaces the list of usable grants. |
| `action-result` | `{ result: { requestId, ok, status?, body?, error?, durationMs } }` |

Send further messages with `window.parent.postMessage({ protocol: 'phaneris-pages/v1', type, nonce, ...fields }, '*')`. Use the current `init` nonce. Fields go at the top level.

| Page message `type` | Fields |
|---|---|
| `open-url` | `url`, HTTP(S) only, sent directly from a user gesture |
| `grant-request` | `requests`, one to eight `{ key, description?, action }` entries with unique keys |
| `action` | Fresh `requestId`, approved `grantId` and matching `invocation` |
| `action-cancel` | `requestId` of the in-flight action |

## Action grants

The user approves capabilities in the host. Match each `{ id, action, expiresAt }` by descriptor. Request only missing capabilities. Never hardcode grant IDs or expose credentials. Respect denial for the rest of the render. Grants are revocable, expire after 30 days and bind to the exact HTML digest. `get_page` flags stale grants.

| Approved `action` descriptor | Allowed `invocation` |
|---|---|
| `{ kind: 'api', sourceSlug, method, pathPattern }` | `{ kind: 'api', method, path, params? }`. The full path must match the anchored regex. |
| `{ kind: 'mcp', sourceSlug, toolName }` | `{ kind: 'mcp', toolName, args? }` with the original tool name |
| `{ kind: 'script', script, runtime?, args? }` | `{ kind: 'script' }` only. Approval pins the workspace-relative path, runtime (`bun` by default, also `node` or `python3`) and ordered arguments. |

Only API `GET` may run without a fresh user gesture. Send all other actions synchronously from the gesture handler. Each frame permits five concurrent actions, one mutating action at a time and 30 starts per minute. For `source-auth-required`, allow a retry after the user reconnects.

Script actions run on the local host with fixed arguments and return `{ exitCode, stdout, stderr }` in the result body. They leave the scheduled refresh status unchanged. Explain the sharing restriction before adding a script action.

## Scheduled refresh

Set `refresh` on create or update with `{ cron, script, args?, timezone?, timeoutMs?, enabled? }`. Use a five-field cron with runs at least five minutes apart and an optional IANA timezone. The default is local time. Set `enabled: false` to pause or `refresh: null` on update to remove. Seed initial data with `write_page_data` if needed.

Refresh runs a workspace-relative Bun script without an agent session. The timeout defaults to 60 seconds and is clamped to 1 second through 15 minutes. Both refresh and action scripts run from the workspace root without a shell or inherited PATH. The restricted environment includes `PHANERIS_WORKSPACE_PATH`, `PHANERIS_PAGE_SLUG`, `PHANERIS_PAGE_DIR` and `PHANERIS_PAGE_DATA_DIR`.

In the refresh script, use `openPageDataStore(workspacePath, slug)` from `@phaneris/shared/pages/data-store` when resolvable. Write with `kvSet(key, value)` or `seriesAppend(name, point)`, call `exportSnapshot()` after success and `close()` in a finally block. The host records completion in `page.json`.

For a self-contained script, use `bun:sqlite` with `store.sqlite` in `PHANERIS_PAGE_DATA_DIR`. Only scripts access this private store. JSON-encode KV values and replace `snapshot.json` atomically via a temporary file and rename, preserving the snapshot shape and limits above.

```sql
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS timeseries (series TEXT NOT NULL, t INTEGER NOT NULL, v REAL NOT NULL, PRIMARY KEY (series, t)) WITHOUT ROWID;
```

## Sharing

Publication is disabled by default. When enabled, only the user can publish or revoke a shared copy. The HTML ships verbatim (5 MiB maximum). Including a snapshot is opt-in (2 MiB maximum). Public copies block external requests and actions (`public-actions-disabled`). Any script grant, even stale or expired, blocks publication until the user removes it. Check `publicCopyMayRemain` after `delete_page`.

## Optional React build

For client-rendered React in `interactive` or `live` mode, the bundled helper provides React, TypeScript, Vite and single-file output. Other implementations can supply HTML directly.

1. From the workspace root run `bun "$HOME/.phaneris/docs/pages-scaffold.mjs" page-projects/<slug>` with a new directory. The helper only creates source files and refuses to overwrite an existing project.
2. In that directory, implement `src/App.tsx` and set `title` and `lang` in the source `page.json`. The initial component renders nothing and `src/styles.css` is empty. For Tailwind 4, add `@import "tailwindcss";` to that file and use complete class names. Import local assets from `src/` for inlining.
3. For bridge data, import `usePageSnapshot` from `@/hooks/use-page`. It returns a snapshot or `null` and subscribes to live replacements. `postPageMessage({ type, ...fields })` adds the protocol and nonce after initialization. Listen separately for grants and action results.
4. Run `bun install`, `bun run typecheck` and `bun run build` (or `bun build.mjs` with Bun alone). Keep `bun.lock` for `bun install --frozen-lockfile` on repeat builds. The builder rejects external imports, separate assets, residual CSS URLs and oversized output. Check runtime requests separately.
5. Verify and import `page-projects/<slug>/dist/index.html` via `contentFile`. A failed build removes the previous output.
