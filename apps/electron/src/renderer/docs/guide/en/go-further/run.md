# Run

Open Run for a session to see the steps behind a reply. Select the relevant turn and follow the model calls, tool results and permission decisions in order. A plan describes intent. Check the result of each consequential action before relying on it.

## What reached the model

Open the context of a model request. When the runtime recorded a system prompt breakdown, expand its modules to see their sources, sizes and changes. A tool discovered partway through a turn may add guidance on the **next** request. The tool can stay available after the guidance leaves.

Sizes in characters measure text length. Token usage, when provided, comes from separate accounting. Older runs, compacted history or other providers may lack a breakdown. Missing detail alone cannot establish what the model saw.

## Troubleshooting

1. Find the first failed or blocked action and check its arguments, result and approval state.
2. For a missing tool, check [Tool Discovery](phaneris://docs/sources/discovery) and the source connection. For a write, check [Permissions](phaneris://docs/core-concepts/permissions).
3. Before retrying, check whether the original action had an effect. An interruption can happen after a file or remote record changed. Check the [file revision](phaneris://docs/go-further/file-reader) or the service itself.
