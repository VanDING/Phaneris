# Browser

Phaneris has a real browser built in, and the agent can drive it: navigate, read
a page, click, fill a form, take a screenshot, and inspect the network traffic it
produced.

It is the fallback that makes "connect to anything" true. When a service has no
MCP server and no usable API, the agent can still work with it — the same way you
would.

## What it is

A separate browser pane inside the app, with its own tabs and its own session.
It is not a webview of the page you are reading; it is a browser the agent
operates, visible while it happens.

Because it is visible, it is reviewable. You can watch a form being filled in
rather than discovering afterwards what was submitted.

## When to use it

**One-off tasks.** "Look up the current price of X" does not need an integration.

**UI-driven work.** Some things genuinely have no API — an internal admin panel,
a legacy tool, a report that only exists as a rendered page.

**When a source is brittle.** Some services' authentication is painful enough
that a browser session is more reliable than a token you will be re-authorizing
monthly.

**To discover an API.** Point the browser at a web app and watch the network
traffic; the requests it makes are the API you would otherwise have had to find
in documentation. See [API discovery](phaneris://docs/browser/api-discovery).

## When not to use it

**Anything recurring.** A browser session re-derives the interaction every time,
and re-derives it wrong occasionally. If you will do this weekly, build a source.

**Anything where the exact request matters.** A click is a click; a source names
the endpoint, the method, and the parameters. On anything consequential, the
explicit form is worth the setup.

**Background work.** A browser session needs the app open. An automation with a
source does not.

## Permissions — read this part

Whether the agent may drive the browser at all is a setting
(`browserToolEnabled`). Remote agents are constrained further: running arbitrary
script inside a page is separately gated, because that is the step that turns
"read this page" into "execute code in a logged-in session".

Explore blocks file upload, clipboard writes and paste, and unrestricted JavaScript evaluation. Ask to Edit and Guarded require confirmation for these operations. Limited read-only expressions can still run when supported.

A click that opens a menu and one that submits an order can look identical to the tool. For a strict boundary, disable the browser or use a source with limited access. Specify when to stop and review actions involving payments, publication, deletion or sending.

## Reviewing what it did

A browser turn records the navigation, the actions, and the network requests. If
something unexpected happened, the request log is usually the explanation — a
POST you did not expect is easier to spot there than in a screenshot.

## Next steps

- [Examples and recipes](phaneris://docs/browser/examples) — what this looks like in practice.
- [API discovery](phaneris://docs/browser/api-discovery) — turning a UI into a source.
- [Permissions](phaneris://docs/core-concepts/permissions) — what Explore mode allows here.
