## Current scope
- Type exports for workspaces, sessions, messages, and agent events. `AgentEvent.text_discard` targets one unfinished assistant by `turnId`; `retry` reports backoff/active/end explicitly. Stream consumers must discard failed partials without touching completed history.
- Lightweight shared utility exports (for cross-package consistency).

## Source of truth
- Public exports: `packages/core/src/index.ts`
- Type definitions: `packages/core/src/types/`
- Utility exports: `packages/core/src/utils/`
