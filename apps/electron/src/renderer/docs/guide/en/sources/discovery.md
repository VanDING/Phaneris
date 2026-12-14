# Tool Discovery

Describe the outcome and name the source when it matters. For example, ask “Find the last two invoices in the Finance source and compare them. Leave the originals untouched.”

The model starts with a set of tools. It can look up other available tools by purpose with `tool_search`. In a long session the visible set can change. Search can reveal a schema and usage instructions. Access to an account, permission to write and successful execution are separate checks.

## If a tool is missing

1. Check the current workspace, the selected [source](phaneris://docs/sources/overview), its connection and any required sign-in.
2. Check whether the tool is supported on this platform and in this session. A remote session and a local desktop can expose different capabilities.
3. Inspect the search result and the next call in [Run](phaneris://docs/go-further/run). If the tool was found but the action was denied, inspect [Permissions](phaneris://docs/core-concepts/permissions) before retrying. Never paste credentials into the conversation.
